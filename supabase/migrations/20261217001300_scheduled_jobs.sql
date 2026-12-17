-- =============================================================================
-- APEX: 1300 scheduled jobs
-- The job functions are always created (and are tested). Scheduling with
-- pg_cron happens only if the extension is available; otherwise this
-- migration just prints a notice and the jobs can be scheduled later
-- (see README "Scheduled jobs").
--   apex-appointment-reminders  daily 18:00 IST: queue reminders for tomorrow
--   apex-daily-maintenance      daily 03:00 IST: purge stale website enquiries
--                               (clinic_settings.enquiry_retention_days), purge
--                               rate-limit rows older than 24 h, expire packages
-- =============================================================================

-- Queues an 'appointment_reminder' for every confirmed appointment tomorrow
-- (clinic date) that has not had one yet. Returns the number queued.
create or replace function public.queue_appointment_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  a record;
  n integer := 0;
  v_id uuid;
begin
  if not public.is_privileged_context() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  for a in
    select ap.id, ap.patient_id, ap.lead_id, p.phone_e164
    from public.appointments ap
    join public.patients p on p.id = ap.patient_id
    where ap.status = 'confirmed'
      and (ap.starts_at at time zone 'Asia/Kolkata')::date = public.clinic_today() + 1
      and not exists (
        select 1 from public.notifications nt
        where nt.appointment_id = ap.id and nt.template_key = 'appointment_reminder'
      )
  loop
    v_id := public.enqueue_notification_internal(
      'appointment_reminder', a.phone_e164, public.appointment_message_vars(a.id), a.patient_id, a.id, a.lead_id
    );
    if v_id is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

-- Deletes website enquiries that never became patients and are older than the
-- retention period, together with their queued messages and the copies of
-- their data in the audit log. Writes one PURGE audit row (counts only).
create or replace function public.purge_stale_enquiries()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer;
  v_ids uuid[];
  n integer;
begin
  if not public.is_privileged_context() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select coalesce(cs.enquiry_retention_days, 180) into v_days from public.clinic_settings cs where cs.id;
  v_days := coalesce(v_days, 180);

  select coalesce(array_agg(l.id), '{}') into v_ids
  from public.leads l
  where l.source = 'website'
    and l.patient_id is null
    and l.status not in ('converted', 'appointment_scheduled')
    and l.created_at < now() - make_interval(days => v_days)
    and not exists (select 1 from public.appointments a where a.lead_id = l.id and a.patient_id is not null);

  n := cardinality(v_ids);
  if n = 0 then
    return 0;
  end if;

  delete from public.notifications nt where nt.lead_id = any (v_ids) and nt.patient_id is null;
  delete from public.leads l where l.id = any (v_ids);   -- lead_activities cascade

  perform set_config('apex.audit_purge', 'on', true);
  delete from public.audit_log al
  where al.table_name in ('leads') and al.row_id = any (select unnest(v_ids)::text);
  perform set_config('apex.audit_purge', 'off', true);

  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, changed)
  values (null, 'system', 'leads', null, 'PURGE',
          jsonb_build_object('purged_count', n, 'retention_days', v_days));
  return n;
end;
$$;

create or replace function public.run_daily_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_purged integer;
  v_rate integer;
  v_expired integer;
begin
  if not public.is_privileged_context() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_purged := public.purge_stale_enquiries();

  delete from public.enquiry_rate_limits r where r.created_at < now() - interval '24 hours';
  get diagnostics v_rate = row_count;

  -- re-derive status of packages past their expiry date
  update public.patient_packages pp set updated_at = now()
  where pp.status = 'active' and pp.expires_on < public.clinic_today();
  get diagnostics v_expired = row_count;

  return jsonb_build_object('enquiries_purged', v_purged, 'rate_limit_rows_deleted', v_rate, 'packages_expired', v_expired);
end;
$$;

-- Schedule with pg_cron when available (Supabase: Database > Extensions > pg_cron).
do $outer$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      execute $sql$select cron.schedule('apex-appointment-reminders', '30 12 * * *', 'select public.queue_appointment_reminders()')$sql$;
      execute $sql$select cron.schedule('apex-daily-maintenance', '30 21 * * *', 'select public.run_daily_maintenance()')$sql$;
    exception when others then
      raise notice 'pg_cron scheduling skipped: %', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available; schedule the APEX jobs manually (see supabase/README.md).';
  end if;
end;
$outer$;
