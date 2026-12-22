-- =============================================================================
-- APEX: 0800 WhatsApp message templates and notification queue
--   * Events queue notifications automatically (appointment confirmed /
--     rescheduled / cancelled; reminders via cron). Website enquiries are NOT
--     auto-acknowledged: the number is unverified, so staff send
--     'request_received' after reviewing the request.
--   * While WhatsApp is not configured (clinic_settings.whatsapp_status <>
--     'configured') rows are created as 'awaiting_configuration'. Nothing is
--     marked sent unless the provider accepted it, or staff confirm a manual
--     wa.me send ('sent_manually').
-- =============================================================================

create table public.message_templates (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  body text not null check (length(body) between 1 and 1024),
  -- name of the approved template in WhatsApp Manager (Cloud API template message)
  wa_template_name text check (wa_template_name is null or wa_template_name ~ '^[a-z0-9_]{1,512}$'),
  -- ordered list of variable names mapped to the WhatsApp template body parameters {{1}}, {{2}}, ...
  wa_variables text[] not null default '{}',
  language text not null default 'en' check (language ~ '^[a-z]{2}(_[A-Z]{2})?$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger message_templates_updated_at before update on public.message_templates
  for each row execute function public.set_updated_at();
create trigger message_templates_audit after insert or update or delete on public.message_templates
  for each row execute function public.audit_row();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  channel public.notification_channel not null default 'whatsapp',
  to_phone text not null check (to_phone ~ '^\+91[6-9][0-9]{9}$'),
  template_key text references public.message_templates (key),
  variables jsonb not null default '{}'::jsonb check (jsonb_typeof(variables) = 'object'),
  rendered_body text not null check (length(rendered_body) between 1 and 4096),
  status public.notification_status not null default 'queued',
  provider_message_id text,
  error text,
  appointment_id uuid references public.appointments (id) on delete set null,
  lead_id uuid references public.leads (id) on delete set null,
  patient_id uuid references public.patients (id),
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  status_updated_at timestamptz not null default now(),
  -- delivery attempts through the Cloud API (failed messages are retried in place)
  attempts integer not null default 0 check (attempts >= 0),
  last_attempt_at timestamptz,
  -- 'system' = queued by a trigger/job; 'manual' = queued by a staff member (rate-limited)
  origin text not null default 'system' check (origin in ('system', 'manual'))
);
create index notifications_manual_rate_idx on public.notifications (created_by, created_at) where origin = 'manual';
create index notifications_status_idx on public.notifications (status, created_at);
create index notifications_patient_idx on public.notifications (patient_id, created_at desc);
create index notifications_appt_idx on public.notifications (appointment_id, template_key);
create index notifications_lead_idx on public.notifications (lead_id);
create unique index notifications_provider_id_key on public.notifications (provider_message_id) where provider_message_id is not null;

-- Staff (through the API) may only mark a message as sent manually after
-- opening wa.me; every other status change belongs to the Edge Functions.
create or replace function public.notifications_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.to_phone := public.normalize_phone_in(new.to_phone);
    if auth.uid() is not null then
      new.created_by := auth.uid();
      if new.status not in ('queued', 'awaiting_configuration') then
        raise exception 'New messages must be queued' using errcode = '42501';
      end if;
      new.provider_message_id := null;
      new.sent_at := null;
      new.attempts := 0;
      new.last_attempt_at := null;
    end if;
    new.created_at := now();
    new.status_updated_at := now();
    return new;
  end if;

  if not public.is_privileged_context() then
    if (to_jsonb(new) - array['status', 'sent_at', 'status_updated_at']) is distinct from
       (to_jsonb(old) - array['status', 'sent_at', 'status_updated_at'])
       or new.status <> 'sent_manually'
       or old.status not in ('queued', 'awaiting_configuration', 'failed') then
      raise exception 'Staff can only mark a queued or failed message as sent manually'
        using errcode = '42501', hint = 'notification_locked';
    end if;
    new.sent_at := now();
  end if;
  if new.status is distinct from old.status then
    new.status_updated_at := now();
  end if;
  return new;
end;
$$;

create trigger notifications_before_write before insert or update on public.notifications
  for each row execute function public.notifications_before_write();

-- Replaces {{variable}} placeholders; unknown placeholders are removed.
create or replace function public.render_template(p_body text, p_vars jsonb)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := p_body;
  kv record;
begin
  for kv in select key, value from jsonb_each_text(coalesce(p_vars, '{}'::jsonb)) loop
    v := replace(v, '{{' || kv.key || '}}', coalesce(kv.value, ''));
  end loop;
  return regexp_replace(v, '\{\{\s*[a-zA-Z0-9_]+\s*\}\}', '', 'g');
end;
$$;

-- Standard variables for an appointment message.
create or replace function public.appointment_message_vars(p_appointment_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'patient_name', p.full_name,
    'appointment_date', to_char(a.starts_at at time zone 'Asia/Kolkata', 'Dy, DD Mon YYYY'),
    'appointment_time', to_char(a.starts_at at time zone 'Asia/Kolkata', 'HH12:MI AM'),
    'appt_no', a.appt_no,
    'doctor_name', coalesce(s.full_name, ''),
    'service_name', coalesce(sv.name, ''),
    'reason', coalesce(a.status_reason, ''),
    'clinic_name', coalesce(cs.name, ''),
    'clinic_phone', coalesce(cs.phone, ''),
    'clinic_address', coalesce(cs.address, '')
  )
  from public.appointments a
  join public.patients p on p.id = a.patient_id
  left join public.staff s on s.id = a.dermatologist_id
  left join public.services sv on sv.id = a.service_id
  left join public.clinic_settings cs on cs.id
  where a.id = p_appointment_id;
$$;

-- Internal: creates a notification row (no role checks; callers are triggers,
-- cron jobs and the role-checked public wrapper below). Returns NULL when the
-- template is missing/inactive or there is no phone number.
create or replace function public.enqueue_notification_internal(
  p_template_key text,
  p_to_phone text,
  p_vars jsonb,
  p_patient_id uuid default null,
  p_appointment_id uuid default null,
  p_lead_id uuid default null,
  p_origin text default 'system'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  v_status public.notification_status;
  v_id uuid;
begin
  if p_to_phone is null then
    return null;
  end if;
  select mt.body, mt.is_active into t from public.message_templates mt where mt.key = p_template_key;
  if not found or not t.is_active then
    return null;
  end if;
  select case when cs.whatsapp_status = 'configured' then 'queued' else 'awaiting_configuration' end::public.notification_status
    into v_status from public.clinic_settings cs where cs.id;
  insert into public.notifications (channel, to_phone, template_key, variables, rendered_body, status,
                                    appointment_id, lead_id, patient_id, created_by, origin)
  values ('whatsapp', p_to_phone, p_template_key, coalesce(p_vars, '{}'::jsonb),
          public.render_template(t.body, p_vars), coalesce(v_status, 'awaiting_configuration'),
          p_appointment_id, p_lead_id, p_patient_id, auth.uid(),
          case when p_origin = 'manual' then 'manual' else 'system' end)
  returning id into v_id;
  return v_id;
end;
$$;

-- NOTE: website enquiries are deliberately not auto-acknowledged (security
-- review H2d): an unverified number must not receive clinic messages before a
-- person has reviewed the request. Staff queue 'request_received' from the
-- requests queue with queue_notification(..., p_lead_id => ...).

create trigger notifications_audit after insert or update or delete on public.notifications
  for each row execute function public.audit_row();

-- Appointment confirmed / rescheduled / cancelled -> notification.
create or replace function public.appointments_queue_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_phone text;
begin
  if new.patient_id is null then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if new.status = 'confirmed' then v_key := 'appointment_confirmed'; end if;
  elsif new.status = 'confirmed' and old.status = 'requested' then
    v_key := 'appointment_confirmed';
  elsif new.status = 'confirmed' and old.status = 'confirmed'
        and (new.starts_at is distinct from old.starts_at) then
    v_key := 'appointment_rescheduled';
  elsif new.status = 'cancelled' and old.status in ('confirmed', 'requested') then
    v_key := 'appointment_cancelled';
  end if;
  if v_key is null then
    return null;
  end if;
  select p.phone_e164 into v_phone from public.patients p where p.id = new.patient_id;
  perform public.enqueue_notification_internal(
    v_key, v_phone, public.appointment_message_vars(new.id), new.patient_id, new.id, new.lead_id
  );
  return null;
end;
$$;

create trigger appointments_queue_notifications after insert or update on public.appointments
  for each row execute function public.appointments_queue_notifications();
