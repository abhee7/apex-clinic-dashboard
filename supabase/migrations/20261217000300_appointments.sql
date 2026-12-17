-- =============================================================================
-- APEX: 0300 appointments, status history, scheduling validation
-- =============================================================================

create sequence public.appt_no_seq as bigint start 1;

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  appt_no text not null unique,
  patient_id uuid references public.patients (id),
  lead_id uuid references public.leads (id) on delete set null,
  dermatologist_id uuid references public.staff (id),
  type public.appointment_type not null default 'first_consultation',
  service_id uuid references public.services (id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- half-open range used by the double-booking exclusion constraint
  slot tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  fee numeric(10, 2) check (fee is null or fee >= 0),
  status public.appointment_status not null default 'confirmed',
  status_reason text check (status_reason is null or length(status_reason) <= 300),
  notes text check (notes is null or length(notes) <= 2000),
  created_by uuid references public.staff (id),
  confirmed_by uuid references public.staff (id),
  confirmed_at timestamptz,
  checked_in_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_time_order check (ends_at > starts_at),
  constraint appointments_max_length check (ends_at - starts_at <= interval '8 hours'),
  constraint appointments_patient_required check (status in ('requested', 'rejected', 'cancelled') or patient_id is not null),
  constraint appointments_dermatologist_required check (status in ('requested', 'rejected', 'cancelled') or dermatologist_id is not null),
  -- No two active appointments for the same dermatologist may overlap.
  -- Cancelled, rejected and no-show appointments free the slot.
  constraint appointments_no_double_booking exclude using gist (
    dermatologist_id with =,
    slot with &&
  ) where (status in ('requested', 'confirmed', 'checked_in', 'in_consultation', 'completed'))
);
create index appointments_starts_idx on public.appointments (starts_at);
create index appointments_patient_idx on public.appointments (patient_id, starts_at desc);
create index appointments_derm_idx on public.appointments (dermatologist_id, starts_at);
create index appointments_lead_idx on public.appointments (lead_id);
create index appointments_status_idx on public.appointments (status, starts_at);

create table public.appointment_status_history (
  id bigint generated always as identity primary key,
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  from_status public.appointment_status,
  to_status public.appointment_status not null,
  reason text,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index appointment_status_history_appt_idx on public.appointment_status_history (appointment_id, changed_at);

-- Legal status transitions. Terminal: completed, cancelled, rejected, no_show.
create or replace function public.appointment_transition_allowed(
  p_from public.appointment_status,
  p_to public.appointment_status
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_from = p_to or (p_from, p_to) in (
    ('requested'::public.appointment_status, 'confirmed'::public.appointment_status),
    ('requested', 'rejected'),
    ('requested', 'cancelled'),
    ('confirmed', 'checked_in'),
    ('confirmed', 'cancelled'),
    ('confirmed', 'no_show'),
    ('checked_in', 'in_consultation'),
    ('checked_in', 'completed'),
    ('checked_in', 'cancelled'),
    ('in_consultation', 'completed')
  );
$$;

-- Raises unless [p_starts, p_ends) is bookable for the dermatologist:
-- inside clinic hours for that weekday (Asia/Kolkata), not a holiday, inside the
-- dermatologist's availability (if any is configured), not on leave, same day.
-- SECURITY DEFINER: reads staff/availability rows the caller may not see.
create or replace function public.assert_bookable(
  p_dermatologist_id uuid,
  p_starts timestamptz,
  p_ends timestamptz
)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tz constant text := 'Asia/Kolkata';
  l_start timestamp := p_starts at time zone tz;
  l_end timestamp := p_ends at time zone tz;
  l_date date := (p_starts at time zone tz)::date;
  dow int := extract(isodow from (p_starts at time zone tz))::int;
  day_key text := (array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[extract(isodow from (p_starts at time zone tz))::int];
  hours jsonb;
  ok boolean;
  derm record;
begin
  if p_starts is null or p_ends is null or p_ends <= p_starts then
    raise exception 'Appointment end must be after its start' using errcode = '23514', hint = 'invalid_time_range';
  end if;
  if l_end::date <> l_date and l_end::time <> time '00:00' then
    raise exception 'Appointments must start and end on the same day' using errcode = '23514', hint = 'outside_clinic_hours';
  end if;

  if exists (select 1 from public.clinic_holidays h where h.holiday_date = l_date) then
    raise exception 'The clinic is closed on % (holiday)', to_char(l_date, 'DD Mon YYYY')
      using errcode = '23514', hint = 'clinic_holiday';
  end if;

  select cs.weekly_hours into hours from public.clinic_settings cs where cs.id;
  if hours is null then
    raise exception 'Clinic settings are missing; run seed-config.sql' using errcode = '55000', hint = 'settings_missing';
  end if;

  select exists (
    select 1 from jsonb_array_elements(hours -> day_key) r
    where (r ->> 0)::time <= l_start::time
      and (r ->> 1)::time >= l_end::time
      and l_end::date = l_date
  ) into ok;
  if not ok then
    raise exception 'Outside clinic hours'
      using errcode = '23514', hint = 'outside_clinic_hours';
  end if;

  if p_dermatologist_id is not null then
    select s.role, s.is_active into derm from public.staff s where s.id = p_dermatologist_id;
    if not found or derm.role <> 'dermatologist' or not derm.is_active then
      raise exception 'The selected doctor is not an active dermatologist' using errcode = '23514', hint = 'invalid_dermatologist';
    end if;

    if exists (
      select 1 from public.staff_leave sl
      where sl.staff_id = p_dermatologist_id and sl.period @> l_date
    ) then
      raise exception 'The dermatologist is on leave on %', to_char(l_date, 'DD Mon YYYY')
        using errcode = '23514', hint = 'dermatologist_on_leave';
    end if;

    if exists (select 1 from public.staff_availability a where a.staff_id = p_dermatologist_id) then
      if not exists (
        select 1 from public.staff_availability a
        where a.staff_id = p_dermatologist_id
          and a.weekday = dow
          and a.start_time <= l_start::time
          and a.end_time >= l_end::time
      ) then
        raise exception 'Outside the dermatologist''s availability'
          using errcode = '23514', hint = 'dermatologist_unavailable';
      end if;
    end if;
  end if;
end;
$$;

-- Validates and stamps appointments. SECURITY DEFINER for the number sequence
-- and to read the caller's role; it never trusts client-supplied audit columns.
create or replace function public.appointments_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.staff_role := public.auth_role();
  v_schedule_changed boolean;
  v_fee numeric;
begin
  if tg_op = 'INSERT' then
    new.appt_no := public.format_human_no('AP', nextval('public.appt_no_seq'));
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
    new.confirmed_by := null;
    new.confirmed_at := null;
    new.checked_in_at := null;
    new.completed_at := null;
    if new.status not in ('requested', 'confirmed') then
      raise exception 'New appointments must be requested or confirmed' using errcode = '23514', hint = 'invalid_status_transition';
    end if;
    if new.fee is null then
      select s.default_price into v_fee from public.services s where s.id = new.service_id;
      if v_fee is null then
        select cs.default_consultation_fee into v_fee from public.clinic_settings cs where cs.id;
      end if;
      new.fee := v_fee;
    end if;
    v_schedule_changed := true;
  else
    new.id := old.id;
    new.appt_no := old.appt_no;
    new.created_by := old.created_by;
    new.created_at := old.created_at;

    -- Dermatologists may only update status/notes of their own appointments
    -- (row ownership is enforced by RLS; the column limit is enforced here).
    if v_role = 'dermatologist' then
      if (to_jsonb(new) - array['status', 'status_reason', 'notes', 'updated_at', 'slot',
                                'confirmed_by', 'confirmed_at', 'checked_in_at', 'completed_at'])
         is distinct from
         (to_jsonb(old) - array['status', 'status_reason', 'notes', 'updated_at', 'slot',
                                'confirmed_by', 'confirmed_at', 'checked_in_at', 'completed_at']) then
        raise exception 'Dermatologists may only update the status and notes of their appointments'
          using errcode = '42501', hint = 'column_not_allowed';
      end if;
    end if;

    if not public.appointment_transition_allowed(old.status, new.status) then
      raise exception 'Cannot change an appointment from % to %', old.status, new.status
        using errcode = '23514', hint = 'invalid_status_transition';
    end if;

    v_schedule_changed := new.starts_at is distinct from old.starts_at
                       or new.ends_at is distinct from old.ends_at
                       or new.dermatologist_id is distinct from old.dermatologist_id;
    if v_schedule_changed and old.status not in ('requested', 'confirmed') then
      raise exception 'Only requested or confirmed appointments can be rescheduled or reassigned'
        using errcode = '23514', hint = 'not_reschedulable';
    end if;
    if new.status = 'confirmed' and old.status = 'requested' then
      v_schedule_changed := true;  -- re-validate when confirming a request
    end if;
    if new.patient_id is distinct from old.patient_id and old.patient_id is not null
       and not public.is_privileged_context() then
      raise exception 'The patient of an appointment cannot be changed' using errcode = '42501';
    end if;
    -- audit stamps are system-managed
    new.confirmed_by := old.confirmed_by;
    new.confirmed_at := old.confirmed_at;
    new.checked_in_at := old.checked_in_at;
    new.completed_at := old.completed_at;
  end if;

  if new.status in ('cancelled', 'rejected')
     and (tg_op = 'INSERT' or new.status is distinct from old.status)
     and nullif(trim(new.status_reason), '') is null then
    raise exception 'A reason is required to % an appointment',
      case new.status when 'cancelled' then 'cancel' else 'reject' end
      using errcode = '23514', hint = 'reason_required';
  end if;

  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status <> 'confirmed') then
    new.confirmed_by := auth.uid();
    new.confirmed_at := now();
  elsif new.status = 'checked_in' and old.status <> 'checked_in' then
    new.checked_in_at := now();
  elsif new.status = 'completed' and old.status <> 'completed' then
    new.completed_at := now();
    if new.checked_in_at is null then new.checked_in_at := now(); end if;
  end if;

  if v_schedule_changed and new.status in ('requested', 'confirmed') then
    -- bookings may not be placed in the past (1 hour grace for walk-ins)
    if new.starts_at < now() - interval '1 hour' and not public.is_privileged_context() then
      raise exception 'Appointments cannot be booked in the past' using errcode = '23514', hint = 'in_past';
    end if;
    perform public.assert_bookable(new.dermatologist_id, new.starts_at, new.ends_at);
  end if;
  return new;
end;
$$;

create trigger appointments_before_write before insert or update on public.appointments
  for each row execute function public.appointments_before_write();
create trigger appointments_updated_at before update on public.appointments
  for each row execute function public.set_updated_at();
create trigger appointments_audit after insert or update or delete on public.appointments
  for each row execute function public.audit_row();

-- History of every status change (and reschedules). Written by trigger only.
create or replace function public.appointments_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.appointment_status_history (appointment_id, from_status, to_status, reason, changed_by)
    values (new.id, null, new.status, new.status_reason, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.appointment_status_history (appointment_id, from_status, to_status, reason, changed_by)
    values (new.id, old.status, new.status, new.status_reason, auth.uid());
  elsif new.starts_at is distinct from old.starts_at or new.dermatologist_id is distinct from old.dermatologist_id then
    insert into public.appointment_status_history (appointment_id, from_status, to_status, reason, changed_by)
    values (
      new.id, old.status, new.status,
      'Rescheduled from ' || to_char(old.starts_at at time zone 'Asia/Kolkata', 'DD Mon YYYY HH12:MI AM')
        || coalesce(' (' || nullif(trim(new.status_reason), '') || ')', ''),
      auth.uid()
    );
  end if;
  return null;
end;
$$;

create trigger appointments_history after insert or update on public.appointments
  for each row execute function public.appointments_history();

create trigger appointment_status_history_append_only before update or delete on public.appointment_status_history
  for each row execute function public.reject_modification('Appointment history');
