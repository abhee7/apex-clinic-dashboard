-- =============================================================================
-- APEX: 1000 RPCs (the API used by the admin app and Edge Functions)
--
-- SECURITY INVOKER (RLS applies) unless stated. SECURITY DEFINER functions
-- check the caller's role first and only touch the rows they are about.
-- Business-rule errors carry a machine code in HINT.
-- =============================================================================

-- Internal helper: raise unless the caller has one of the roles.
create or replace function public.require_role(variadic p_roles public.staff_role[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_role(variadic p_roles) then
    raise exception 'You do not have permission to do this' using errcode = '42501', hint = 'forbidden';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public website enquiry (service_role only; called by Edge Function public-enquiry)
-- p_payload keys: full_name, phone, email, age, date_of_birth, gender, concern,
-- service (exact service name), preferred_date, preferred_time, message,
-- heard_via, page, consent. Hashes are salted SHA-256 hex computed by the Edge
-- Function (the raw IP address is never stored).
-- Rate limits: 5 per hour per IP hash, 3 per 24 hours per phone hash.
-- ---------------------------------------------------------------------------
create or replace function public.create_website_enquiry(p_payload jsonb, p_ip_hash text, p_phone_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := public.clinic_today();
  v_service uuid;
  v_date date;
  v_dob date;
  v_age int;
  v_ref text;
  v_service_name text := coalesce(nullif(trim(p_payload ->> 'service'), ''), 'General Skin Consultation');
begin
  if not public.is_privileged_context() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if coalesce(length(p_ip_hash), 0) < 16 or coalesce(length(p_phone_hash), 0) < 16 then
    raise exception 'Missing rate-limit keys' using errcode = '22023';
  end if;

  -- serialise concurrent submissions per key, then check windows
  perform pg_advisory_xact_lock(hashtextextended('apex-enquiry-ip:' || p_ip_hash, 0));
  perform pg_advisory_xact_lock(hashtextextended('apex-enquiry-phone:' || p_phone_hash, 0));
  if (select count(*) from public.enquiry_rate_limits r
      where r.bucket = 'ip' and r.key_hash = p_ip_hash and r.created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.enquiry_rate_limits r
      where r.bucket = 'phone' and r.key_hash = p_phone_hash and r.created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Too many requests' using errcode = 'AP429', hint = 'rate_limited';
  end if;
  -- clinic-wide brake against distributed floods (clinic_settings.enquiry_hourly_cap)
  perform pg_advisory_xact_lock(hashtextextended('apex-enquiry-global', 0));
  if (select count(*) from public.leads l
      where l.source = 'website' and l.created_at > now() - interval '1 hour')
     >= coalesce((select cs.enquiry_hourly_cap from public.clinic_settings cs where cs.id), 30) then
    raise exception 'Too many requests' using errcode = 'AP429', hint = 'rate_limited';
  end if;

  if coalesce((p_payload ->> 'consent')::boolean, false) is not true then
    raise exception 'Consent is required' using errcode = '22023', hint = 'consent';
  end if;

  select s.id into v_service from public.services s where s.name = v_service_name and s.is_active;
  if v_service is null then
    raise exception 'Unknown service' using errcode = '22023', hint = 'service';
  end if;

  v_date := (p_payload ->> 'preferred_date')::date;
  if v_date is null or v_date < v_today or v_date > v_today + 90 or extract(isodow from v_date) = 7 then
    raise exception 'Preferred date must be between today and 90 days ahead, and not a Sunday'
      using errcode = '22023', hint = 'preferred_date';
  end if;
  if exists (select 1 from public.clinic_holidays h where h.holiday_date = v_date) then
    raise exception 'The clinic is closed on the preferred date' using errcode = '22023', hint = 'preferred_date';
  end if;

  v_dob := nullif(p_payload ->> 'date_of_birth', '')::date;
  if v_dob is not null and (v_dob > v_today or v_dob < v_today - interval '110 years') then
    raise exception 'Invalid date of birth' using errcode = '22023', hint = 'date_of_birth';
  end if;
  v_age := nullif(p_payload ->> 'age', '')::int;

  insert into public.leads (
    full_name, phone_e164, email, date_of_birth, age_years, gender, concern, service_id,
    preferred_date, preferred_time_window, message, heard_via, source_page,
    source, status, consent_at, consent_version
  ) values (
    left(trim(p_payload ->> 'full_name'), 120),
    p_payload ->> 'phone',
    nullif(trim(p_payload ->> 'email'), ''),
    v_dob,
    v_age,
    nullif(p_payload ->> 'gender', '')::public.gender,
    nullif(trim(p_payload ->> 'concern'), ''),
    v_service,
    v_date,
    coalesce(nullif(p_payload ->> 'preferred_time', ''), 'Any time'),
    nullif(trim(p_payload ->> 'message'), ''),
    nullif(trim(p_payload ->> 'heard_via'), ''),
    nullif(trim(p_payload ->> 'page'), ''),
    'website', 'appointment_requested', now(),
    left(nullif(trim(p_payload ->> 'consent_version'), ''), 40)
  )
  returning enquiry_ref into v_ref;

  insert into public.enquiry_rate_limits (bucket, key_hash) values ('ip', p_ip_hash), ('phone', p_phone_hash);
  return v_ref;
end;
$$;

-- ---------------------------------------------------------------------------
-- Leads
-- ---------------------------------------------------------------------------

-- Adds a 'system' activity to a lead (front desk / admin).
create or replace function public.log_lead_event(p_lead_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_role('owner', 'admin', 'receptionist');
  insert into public.lead_activities (lead_id, kind, body, created_by)
  values (p_lead_id, 'system', left(p_body, 2000), auth.uid());
end;
$$;

-- Finds or creates the patient for a lead (SECURITY INVOKER; RLS applies).
--   p_patient_id given     -> link that (active) patient;
--   p_create_new           -> always create a new patient;
--   otherwise: an active patient with the same phone AND the same name is
--   linked (no duplicate); the same phone with a different name raises
--   hint 'duplicate_phone' (families share numbers; the UI must ask).
create or replace function public.lead_resolve_patient(
  p_lead_id uuid,
  p_patient_id uuid default null,
  p_create_new boolean default false
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  l public.leads;
  v_id uuid;
  v_count int;
begin
  perform public.require_role('owner', 'admin', 'receptionist');
  select * into l from public.leads where id = p_lead_id;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;

  if p_patient_id is not null then
    select p.id into v_id from public.patients p where p.id = p_patient_id and p.status = 'active';
    if v_id is null then
      raise exception 'Patient not found or not active' using errcode = 'P0002', hint = 'patient_not_found';
    end if;
  elsif l.patient_id is not null and not p_create_new then
    v_id := l.patient_id;
  elsif not p_create_new then
    select p.id into v_id from public.patients p
    where p.phone_e164 = l.phone_e164 and p.status = 'active'
      and lower(regexp_replace(trim(p.full_name), '\s+', ' ', 'g')) = lower(regexp_replace(trim(l.full_name), '\s+', ' ', 'g'))
    order by p.created_at
    limit 1;
    if v_id is null then
      select count(*) into v_count from public.patients p where p.phone_e164 = l.phone_e164 and p.status = 'active';
      if v_count > 0 then
        raise exception 'Another patient (%) already uses this phone number; choose the patient to link or create a new one', v_count
          using errcode = 'AP409', hint = 'duplicate_phone';
      end if;
    end if;
  end if;

  if v_id is null then
    insert into public.patients (full_name, phone_e164, email, date_of_birth, age_years, gender, source,
                                 consent_at, consent_version, consent_channel)
    values (l.full_name, l.phone_e164, l.email, l.date_of_birth, l.age_years, l.gender, l.source,
            l.consent_at, l.consent_version, case when l.consent_at is not null then l.source::text end)
    returning id into v_id;
  elsif l.consent_at is not null then
    -- carry the enquiry's consent over when the patient has none recorded yet
    update public.patients
       set consent_at = l.consent_at, consent_version = l.consent_version, consent_channel = l.source::text
     where id = v_id and consent_at is null;
  end if;
  return v_id;
end;
$$;

create or replace function public.convert_lead(
  p_lead_id uuid,
  p_patient_id uuid default null,
  p_create_new boolean default false
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  l public.leads;
  v_patient uuid;
begin
  perform public.require_role('owner', 'admin', 'receptionist');
  select * into l from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if l.status = 'converted' and l.patient_id is not null and p_patient_id is null then
    return l.patient_id;
  end if;
  v_patient := public.lead_resolve_patient(p_lead_id, p_patient_id, p_create_new);
  update public.leads set patient_id = v_patient, status = 'converted' where id = p_lead_id;
  return v_patient;
end;
$$;

-- Confirms a pending request into a real slot, in one transaction:
-- resolves/creates the patient, creates (or confirms the existing requested)
-- appointment, and moves the lead to appointment_scheduled.
-- Clinic hours, holidays, leave, availability and double-booking are enforced
-- by the appointments triggers/constraint.
create or replace function public.confirm_appointment_request(
  p_lead_id uuid,
  p_dermatologist_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_type public.appointment_type default 'first_consultation',
  p_service_id uuid default null,
  p_fee numeric default null,
  p_patient_id uuid default null,
  p_create_new_patient boolean default false,
  p_notes text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  l public.leads;
  v_patient uuid;
  v_service uuid;
  v_minutes int;
  v_ends timestamptz;
  v_appt uuid;
begin
  perform public.require_role('owner', 'admin', 'receptionist');
  select * into l from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if l.status not in ('new', 'contacted', 'interested', 'appointment_requested') then
    raise exception 'This request is already %', replace(l.status::text, '_', ' ')
      using errcode = '23514', hint = 'lead_not_pending';
  end if;

  v_patient := public.lead_resolve_patient(p_lead_id, p_patient_id, p_create_new_patient);
  v_service := coalesce(p_service_id, l.service_id);
  if p_ends_at is null then
    select s.default_duration_min into v_minutes from public.services s where s.id = v_service;
    v_ends := p_starts_at + make_interval(mins => coalesce(v_minutes, 30));
  else
    v_ends := p_ends_at;
  end if;

  select a.id into v_appt from public.appointments a
  where a.lead_id = p_lead_id and a.status = 'requested'
  order by a.created_at desc limit 1
  for update;

  if v_appt is not null then
    update public.appointments
       set status = 'confirmed', patient_id = v_patient, dermatologist_id = p_dermatologist_id,
           starts_at = p_starts_at, ends_at = v_ends, type = p_type, service_id = v_service,
           fee = coalesce(p_fee, fee), notes = coalesce(p_notes, notes)
     where id = v_appt;
  else
    insert into public.appointments (patient_id, lead_id, dermatologist_id, type, service_id,
                                     starts_at, ends_at, fee, status, notes)
    values (v_patient, p_lead_id, p_dermatologist_id, p_type, v_service,
            p_starts_at, v_ends, p_fee, 'confirmed', p_notes)
    returning id into v_appt;
  end if;

  update public.leads
     set patient_id = v_patient, status = 'appointment_scheduled', proposed_starts_at = null
   where id = p_lead_id;
  return v_appt;
end;
$$;

-- Records an alternative time offered to the enquirer (the request stays
-- pending until confirmed). The slot is validated but not held.
create or replace function public.propose_appointment_time(
  p_lead_id uuid,
  p_starts_at timestamptz,
  p_dermatologist_id uuid default null,
  p_message text default null
)
returns void
language plpgsql
set search_path = ''
as $$
declare
  l public.leads;
begin
  perform public.require_role('owner', 'admin', 'receptionist');
  select * into l from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if l.status not in ('new', 'contacted', 'interested', 'appointment_requested') then
    raise exception 'This request is already %', replace(l.status::text, '_', ' ')
      using errcode = '23514', hint = 'lead_not_pending';
  end if;
  if p_starts_at < now() then
    raise exception 'The proposed time is in the past' using errcode = '23514', hint = 'in_past';
  end if;
  perform public.assert_bookable(p_dermatologist_id, p_starts_at, p_starts_at + interval '15 minutes');
  update public.leads set proposed_starts_at = p_starts_at, status = 'appointment_requested' where id = p_lead_id;
  perform public.log_lead_event(
    p_lead_id,
    'Proposed alternative time: ' || to_char(p_starts_at at time zone 'Asia/Kolkata', 'Dy DD Mon YYYY, HH12:MI AM')
      || coalesce(' - ' || nullif(trim(p_message), ''), '')
  );
end;
$$;

create or replace function public.reject_appointment_request(p_lead_id uuid, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  l public.leads;
begin
  perform public.require_role('owner', 'admin', 'receptionist');
  if nullif(trim(p_reason), '') is null then
    raise exception 'A reason is required' using errcode = '23514', hint = 'reason_required';
  end if;
  select * into l from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'Lead not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if l.status not in ('new', 'contacted', 'interested', 'appointment_requested') then
    raise exception 'This request is already %', replace(l.status::text, '_', ' ')
      using errcode = '23514', hint = 'lead_not_pending';
  end if;
  update public.appointments set status = 'rejected', status_reason = p_reason
   where lead_id = p_lead_id and status = 'requested';
  update public.leads set status = 'lost', lost_reason = left('Request declined: ' || trim(p_reason), 300)
   where id = p_lead_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Appointments
-- ---------------------------------------------------------------------------
create or replace function public.set_appointment_status(
  p_appointment_id uuid,
  p_status public.appointment_status,
  p_reason text default null
)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  r public.appointments;
begin
  update public.appointments
     set status = p_status,
         status_reason = case when p_reason is not null then left(p_reason, 300) else status_reason end
   where id = p_appointment_id
  returning * into r;
  if r.id is null then
    raise exception 'Appointment not found or you cannot change it' using errcode = 'P0002', hint = 'not_found';
  end if;
  return r;
end;
$$;

create or replace function public.reschedule_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_dermatologist_id uuid default null,
  p_reason text default null
)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  r public.appointments;
begin
  update public.appointments
     set starts_at = p_starts_at,
         ends_at = coalesce(p_ends_at, p_starts_at + (ends_at - starts_at)),
         dermatologist_id = coalesce(p_dermatologist_id, dermatologist_id),
         status_reason = coalesce(left(p_reason, 300), status_reason)
   where id = p_appointment_id
  returning * into r;
  if r.id is null then
    raise exception 'Appointment not found or you cannot change it' using errcode = 'P0002', hint = 'not_found';
  end if;
  return r;
end;
$$;

-- Free slots for a dermatologist on a clinic date (Asia/Kolkata), honouring
-- clinic hours, holidays, availability, leave and existing active bookings.
create or replace function public.available_slots(
  p_date date,
  p_dermatologist_id uuid,
  p_duration_min integer default null
)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with cfg as (
    select cs.weekly_hours, cs.slot_minutes,
           make_interval(mins => coalesce(p_duration_min, cs.slot_minutes)) as dur,
           make_interval(mins => cs.slot_minutes) as step
    from public.clinic_settings cs where cs.id
  ),
  ranges as (
    select (p_date + (r ->> 0)::time) at time zone 'Asia/Kolkata' as rs,
           (p_date + (r ->> 1)::time) at time zone 'Asia/Kolkata' as re
    from cfg, jsonb_array_elements(cfg.weekly_hours -> (array['mon','tue','wed','thu','fri','sat','sun'])[extract(isodow from p_date)::int]) r
  ),
  cands as (
    select g as s, g + cfg.dur as e
    from cfg, ranges, generate_series(ranges.rs, ranges.re - cfg.dur, cfg.step) g
  )
  select c.s, c.e
  from cands c
  where c.s >= now()
    and not exists (select 1 from public.clinic_holidays h where h.holiday_date = p_date)
    and not exists (select 1 from public.staff_leave sl where sl.staff_id = p_dermatologist_id and sl.period @> p_date)
    and (
      not exists (select 1 from public.staff_availability a where a.staff_id = p_dermatologist_id)
      or exists (
        select 1 from public.staff_availability a
        where a.staff_id = p_dermatologist_id
          and a.weekday = extract(isodow from p_date)::int
          and a.start_time <= (c.s at time zone 'Asia/Kolkata')::time
          and a.end_time >= (c.e at time zone 'Asia/Kolkata')::time
      )
    )
    and not exists (
      select 1 from public.appointments ap
      where ap.dermatologist_id = p_dermatologist_id
        and ap.status in ('requested', 'confirmed', 'checked_in', 'in_consultation', 'completed')
        and ap.slot && tstzrange(c.s, c.e, '[)')
    )
  order by c.s;
$$;

-- ---------------------------------------------------------------------------
-- Patients
-- ---------------------------------------------------------------------------

-- Groups of active patients sharing a phone number (for duplicate review).
create or replace function public.patient_duplicate_candidates()
returns table (phone_e164 text, patient_ids uuid[], full_names text[], patient_count bigint)
language sql
stable
set search_path = ''
as $$
  select p.phone_e164, array_agg(p.id order by p.created_at), array_agg(p.full_name order by p.created_at), count(*)
  from public.patients p
  where p.status = 'active'
  group by p.phone_e164
  having count(*) > 1
  order by count(*) desc, p.phone_e164;
$$;

-- Merges p_merge_id into p_keep_id (owner/admin). Every relation is re-pointed
-- to the kept record; the merged record becomes status 'merged'. Finalised
-- clinical records and issued invoices keep their content; only patient_id
-- changes, inside a system context. Fully audited.
create or replace function public.merge_patients(p_keep_id uuid, p_merge_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.patients;
  m public.patients;
begin
  if not public.is_admin() then
    raise exception 'Only an owner or admin can merge patients' using errcode = '42501', hint = 'admin_only';
  end if;
  perform public.require_mfa_ok();
  if p_keep_id = p_merge_id then
    raise exception 'Choose two different patients' using errcode = '22023';
  end if;
  select * into k from public.patients where id = p_keep_id for update;
  select * into m from public.patients where id = p_merge_id for update;
  if k.id is null or m.id is null then
    raise exception 'Patient not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if k.status = 'merged' or m.status = 'merged' then
    raise exception 'A merged record cannot be merged again' using errcode = '23514', hint = 'patient_merged';
  end if;

  perform public.enter_system_context('merge_patients');

  update public.appointments set patient_id = p_keep_id where patient_id = p_merge_id;
  update public.consultations set patient_id = p_keep_id where patient_id = p_merge_id;
  update public.prescriptions set patient_id = p_keep_id where patient_id = p_merge_id;
  update public.invoices set patient_id = p_keep_id where patient_id = p_merge_id;
  update public.patient_packages set patient_id = p_keep_id where patient_id = p_merge_id;
  update public.patient_documents set patient_id = p_keep_id where patient_id = p_merge_id;
  update public.leads set patient_id = p_keep_id where patient_id = p_merge_id;
  update public.notifications set patient_id = p_keep_id where patient_id = p_merge_id;

  -- keep details the surviving record is missing
  update public.patients set
    email = coalesce(email, m.email),
    date_of_birth = coalesce(date_of_birth, m.date_of_birth),
    age_years = coalesce(age_years, m.age_years),
    gender = coalesce(gender, m.gender),
    address_city = coalesce(address_city, m.address_city),
    alt_phone = coalesce(alt_phone, case when m.phone_e164 <> k.phone_e164 then m.phone_e164 end)
  where id = p_keep_id;

  update public.patients set status = 'merged', merged_into = p_keep_id where id = p_merge_id;

  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, changed)
  values (auth.uid(), public.audit_actor_role(), 'patients', p_merge_id::text, 'MERGE',
          jsonb_build_object('merged_into', p_keep_id, 'merged_patient_no', m.patient_no, 'kept_patient_no', k.patient_no));

  perform public.leave_system_context();
end;
$$;

-- ---------------------------------------------------------------------------
-- Clinical
-- ---------------------------------------------------------------------------
create or replace function public.finalise_consultation(p_consultation_id uuid)
returns public.consultations
language plpgsql
set search_path = ''
as $$
declare
  r public.consultations;
begin
  update public.consultations set status = 'final'
   where id = p_consultation_id and status = 'draft'
  returning * into r;
  if r.id is null then
    raise exception 'Draft consultation not found or not yours' using errcode = 'P0002', hint = 'not_found';
  end if;
  return r;
end;
$$;

create or replace function public.finalise_prescription(p_prescription_id uuid)
returns public.prescriptions
language plpgsql
set search_path = ''
as $$
declare
  r public.prescriptions;
begin
  update public.prescriptions set status = 'final'
   where id = p_prescription_id and status = 'draft'
  returning * into r;
  if r.id is null then
    raise exception 'Draft prescription not found or not yours' using errcode = 'P0002', hint = 'not_found';
  end if;
  return r;
end;
$$;

-- Voids a finalised prescription; optionally creates a draft replacement
-- (copying the medicines) that references it. Returns the replacement id.
create or replace function public.void_prescription(
  p_prescription_id uuid,
  p_reason text,
  p_create_replacement boolean default false
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  r public.prescriptions;
  v_new uuid;
begin
  update public.prescriptions set status = 'void', voided_reason = left(p_reason, 500)
   where id = p_prescription_id and status = 'final'
  returning * into r;
  if r.id is null then
    raise exception 'Finalised prescription not found or not yours' using errcode = 'P0002', hint = 'not_found';
  end if;
  if not p_create_replacement then
    return null;
  end if;
  insert into public.prescriptions (patient_id, consultation_id, dermatologist_id, diagnosis, general_instructions,
                                    follow_up_advice, follow_up_date, replaces_id)
  values (r.patient_id, r.consultation_id, r.dermatologist_id, r.diagnosis, r.general_instructions,
          r.follow_up_advice, r.follow_up_date, r.id)
  returning id into v_new;
  insert into public.prescription_items (prescription_id, position, medication_name, strength, dosage, frequency,
                                         duration, route, instructions)
  select v_new, i.position, i.medication_name, i.strength, i.dosage, i.frequency, i.duration, i.route, i.instructions
  from public.prescription_items i where i.prescription_id = r.id;
  return v_new;
end;
$$;

-- Internal: writes one ACCESS audit row for the current caller.
create or replace function public.write_access_log(p_table text, p_row_id uuid, p_purpose text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, changed)
  values (auth.uid(), public.audit_actor_role(), p_table, p_row_id::text, 'ACCESS',
          jsonb_build_object('purpose', left(coalesce(nullif(trim(p_purpose), ''), 'view'), 200)));
$$;

-- Records that a staff member viewed a clinical/PHI record (read-access audit).
-- Only rows the caller is actually allowed to read can be logged (L2): the
-- check mirrors the table's RLS policies (including soft-deleted documents
-- and the MFA gate). Owner/admin reads of consultations and prescriptions go
-- through open_consultation() / open_prescription(), which log themselves.
create or replace function public.log_access(p_table text, p_row_id uuid, p_purpose text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  ok boolean := false;
begin
  if not public.is_staff() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_table not in ('consultations', 'prescriptions', 'patient_documents', 'patients', 'consultation_addenda') then
    raise exception 'Unsupported record type' using errcode = '22023';
  end if;
  if public.mfa_ok() then
    if p_table = 'patients' then
      ok := exists (select 1 from public.patients p where p.id = p_row_id);
    elsif p_table = 'consultations' then
      ok := public.is_clinical() and exists (select 1 from public.consultations c where c.id = p_row_id);
    elsif p_table = 'consultation_addenda' then
      ok := public.is_clinical() and exists (select 1 from public.consultation_addenda a where a.id = p_row_id);
    elsif p_table = 'prescriptions' then
      ok := exists (
        select 1 from public.prescriptions r
        where r.id = p_row_id and (public.is_clinical() or (public.is_front_desk() and r.status = 'final'))
      );
    elsif p_table = 'patient_documents' then
      ok := exists (
        select 1 from public.patient_documents d
        where d.id = p_row_id
          and (public.has_role('owner', 'admin', 'dermatologist')
               or (public.is_front_desk() and not public.is_clinical_document_category(d.category)))
          and (d.deleted_at is null or public.is_admin())
      );
    end if;
  end if;
  if not ok then
    raise exception 'Record not found or not visible to you' using errcode = '42501', hint = 'not_found';
  end if;
  perform public.write_access_log(p_table, p_row_id, p_purpose);
end;
$$;

-- Owner/admin (and dermatologists) open a consultation: the access is logged
-- FIRST, then the record and its addenda are returned. Owner/admin have no
-- direct SELECT on clinical tables (security review M2b).
create or replace function public.open_consultation(p_id uuid, p_purpose text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.consultations;
begin
  perform public.require_role('owner', 'admin', 'dermatologist');
  perform public.require_mfa_ok();
  select * into c from public.consultations where id = p_id;
  if not found then
    raise exception 'Consultation not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.write_access_log('consultations', p_id, coalesce(p_purpose, 'open'));
  return jsonb_build_object(
    'consultation', to_jsonb(c),
    'addenda', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at)
      from public.consultation_addenda a where a.consultation_id = p_id), '[]'::jsonb)
  );
end;
$$;

-- Same for prescriptions (owner/admin/dermatologist; receptionist: finalised only).
create or replace function public.open_prescription(p_id uuid, p_purpose text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.prescriptions;
begin
  perform public.require_role('owner', 'admin', 'dermatologist', 'receptionist');
  perform public.require_mfa_ok();
  select * into r from public.prescriptions where id = p_id;
  if not found or (public.is_front_desk() and r.status <> 'final') then
    raise exception 'Prescription not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.write_access_log('prescriptions', p_id, coalesce(p_purpose, 'open'));
  return jsonb_build_object(
    'prescription', to_jsonb(r),
    'items', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.position)
      from public.prescription_items i where i.prescription_id = p_id), '[]'::jsonb)
  );
end;
$$;

-- PHI-minimised indexes for listing clinical records (owner/admin/dermatologist).
-- Metadata only: no complaint, diagnosis, notes or medicines. Full content is
-- behind open_consultation() / open_prescription(), which log the access.
-- Dates filter on the clinic date (Asia/Kolkata); p_limit is capped at 200.
create or replace function public.list_consultation_index(
  p_patient_id uuid default null,
  p_status text default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  appointment_id uuid,
  patient_id uuid,
  patient_name text,
  patient_no text,
  dermatologist_id uuid,
  status public.consultation_status,
  consulted_at timestamptz,
  finalised_at timestamptz,
  has_addenda boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_role('owner', 'admin', 'dermatologist');
  perform public.require_mfa_ok();
  if p_status is not null and p_status not in ('draft', 'final') then
    raise exception 'Invalid status filter' using errcode = '22023';
  end if;
  return query
    select c.id, c.appointment_id, c.patient_id, p.full_name, p.patient_no, c.dermatologist_id, c.status,
           c.consulted_at, c.finalised_at,
           exists (select 1 from public.consultation_addenda a where a.consultation_id = c.id),
           count(*) over ()
    from public.consultations c
    join public.patients p on p.id = c.patient_id
    where (p_patient_id is null or c.patient_id = p_patient_id)
      and (p_status is null or c.status::text = p_status)
      and (p_from is null or (c.consulted_at at time zone 'Asia/Kolkata')::date >= p_from)
      and (p_to is null or (c.consulted_at at time zone 'Asia/Kolkata')::date <= p_to)
    order by c.consulted_at desc, c.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.list_prescription_index(
  p_patient_id uuid default null,
  p_status text default null,
  p_from date default null,
  p_to date default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  id uuid,
  rx_no text,
  patient_id uuid,
  patient_name text,
  patient_no text,
  consultation_id uuid,
  dermatologist_id uuid,
  status public.prescription_status,
  created_at timestamptz,
  finalised_at timestamptz,
  item_count bigint,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_role('owner', 'admin', 'dermatologist');
  perform public.require_mfa_ok();
  if p_status is not null and p_status not in ('draft', 'final', 'void') then
    raise exception 'Invalid status filter' using errcode = '22023';
  end if;
  return query
    select r.id, r.rx_no, r.patient_id, p.full_name, p.patient_no, r.consultation_id, r.dermatologist_id, r.status,
           r.created_at, r.finalised_at,
           (select count(*) from public.prescription_items i where i.prescription_id = r.id),
           count(*) over ()
    from public.prescriptions r
    join public.patients p on p.id = r.patient_id
    where (p_patient_id is null or r.patient_id = p_patient_id)
      and (p_status is null or r.status::text = p_status)
      and (p_from is null or (r.created_at at time zone 'Asia/Kolkata')::date >= p_from)
      and (p_to is null or (r.created_at at time zone 'Asia/Kolkata')::date <= p_to)
    order by r.created_at desc, r.id
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- Records a data export (owner/admin). Only the filter KEYS are stored, never
-- their values (which may contain names or phone numbers).
create or replace function public.log_export(p_kind text, p_rows integer, p_filters jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an owner or admin can export data' using errcode = '42501', hint = 'admin_only';
  end if;
  if p_kind is null or p_kind !~ '^[a-z_]{1,40}$' then
    raise exception 'Invalid export kind' using errcode = '22023';
  end if;
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, changed)
  values (auth.uid(), public.audit_actor_role(), p_kind, null, 'EXPORT',
          jsonb_build_object(
            'rows', greatest(coalesce(p_rows, 0), 0),
            'filter_keys', coalesce((
              select jsonb_agg(k order by k)
              from jsonb_object_keys(case when jsonb_typeof(p_filters) = 'object' then p_filters else '{}'::jsonb end) k
              where k ~ '^[a-zA-Z0-9_]{1,40}$'), '[]'::jsonb)));
end;
$$;

-- Internal: permanently removes leads with their activities, their messages
-- that are not tied to a patient, and every audit copy of that data. Runs
-- inside a system context so the append-only audit guard allows the delete.
-- Returns the number of leads removed. Callers check permissions.
create or replace function public.erase_leads_internal(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acts text[];
  v_notes text[];
  n integer;
begin
  if cardinality(coalesce(p_ids, '{}')) = 0 then
    return 0;
  end if;
  select coalesce(array_agg(a.id::text), '{}') into v_acts from public.lead_activities a where a.lead_id = any (p_ids);
  select coalesce(array_agg(nt.id::text), '{}') into v_notes from public.notifications nt
   where nt.lead_id = any (p_ids) and nt.patient_id is null;

  delete from public.notifications nt where nt.lead_id = any (p_ids) and nt.patient_id is null;
  delete from public.leads l where l.id = any (p_ids);   -- lead_activities cascade
  get diagnostics n = row_count;

  perform public.enter_system_context('erase_leads');
  perform set_config('apex.audit_purge', 'on', true);
  delete from public.audit_log al
   where (al.table_name = 'leads' and al.row_id = any (select unnest(p_ids)::text))
      or (al.table_name = 'lead_activities' and al.row_id = any (v_acts))
      or (al.table_name = 'notifications' and al.row_id = any (v_notes));
  perform set_config('apex.audit_purge', 'off', true);
  perform public.leave_system_context();
  return n;
end;
$$;

-- Right-to-erasure for an enquiry (owner/admin): deletes the lead, its
-- activities, its patient-less messages and their audit copies, then writes a
-- single ERASE audit row that contains no personal data. A patient record
-- created from the lead is NOT touched (clinical records follow their own
-- retention rules).
create or replace function public.erase_lead(p_lead_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an owner or admin can erase an enquiry' using errcode = '42501', hint = 'admin_only';
  end if;
  perform public.require_mfa_ok();
  if not exists (select 1 from public.leads l where l.id = p_lead_id) then
    raise exception 'Enquiry not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.erase_leads_internal(array[p_lead_id]);
  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, changed)
  values (auth.uid(), public.audit_actor_role(), 'leads', p_lead_id::text, 'ERASE', null);
end;
$$;

-- Soft-deletes a patient document (hidden from everyone but owner/admin; the
-- file stays in storage until the owner removes it). Allowed for owner/admin,
-- dermatologists, and the front desk for non-clinical categories.
create or replace function public.delete_patient_document(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.patient_documents;
begin
  perform public.require_role('owner', 'admin', 'dermatologist', 'receptionist');
  perform public.require_mfa_ok();
  select * into d from public.patient_documents where id = p_id and deleted_at is null for update;
  if not found or (public.is_front_desk() and public.is_clinical_document_category(d.category)) then
    raise exception 'Document not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  perform public.enter_system_context('delete_patient_document');
  update public.patient_documents set deleted_at = now(), deleted_by = auth.uid() where id = p_id;
  perform public.leave_system_context();
end;
$$;

-- ---------------------------------------------------------------------------
-- Billing
-- ---------------------------------------------------------------------------
create or replace function public.issue_invoice(p_invoice_id uuid)
returns public.invoices
language plpgsql
set search_path = ''
as $$
declare
  r public.invoices;
begin
  update public.invoices set status = 'issued' where id = p_invoice_id and status = 'draft'
  returning * into r;
  if r.id is null then
    raise exception 'Draft invoice not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  return r;
end;
$$;

create or replace function public.void_invoice(p_invoice_id uuid, p_reason text)
returns public.invoices
language plpgsql
set search_path = ''
as $$
declare
  r public.invoices;
begin
  update public.invoices set status = 'void', void_reason = left(p_reason, 500)
   where id = p_invoice_id and status <> 'void'
  returning * into r;
  if r.id is null then
    raise exception 'Invoice not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  return r;
end;
$$;

create or replace function public.record_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_method public.payment_method,
  p_reference text default null,
  p_received_at timestamptz default null
)
returns public.payments
language plpgsql
set search_path = ''
as $$
declare
  r public.payments;
begin
  insert into public.payments (invoice_id, amount, method, reference, received_at)
  values (p_invoice_id, p_amount, p_method, nullif(trim(p_reference), ''), coalesce(p_received_at, now()))
  returning * into r;
  return r;
end;
$$;

create or replace function public.refund_payment(
  p_payment_id uuid,
  p_amount numeric,
  p_reason text,
  p_method public.payment_method default null
)
returns public.refunds
language plpgsql
set search_path = ''
as $$
declare
  r public.refunds;
  v_method public.payment_method;
begin
  select p.method into v_method from public.payments p where p.id = p_payment_id;
  if v_method is null then
    raise exception 'Payment not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  insert into public.refunds (invoice_id, payment_id, amount, method, reason)
  select p.invoice_id, p.id, p_amount, coalesce(p_method, p.method), p_reason
  from public.payments p where p.id = p_payment_id
  returning * into r;
  return r;
end;
$$;

-- ---------------------------------------------------------------------------
-- Packages
-- ---------------------------------------------------------------------------

-- Sells a package: creates the patient package and adds a package line to the
-- given draft invoice (or a new draft invoice). The invoice is issued separately.
create or replace function public.sell_package(
  p_patient_id uuid,
  p_package_id uuid,
  p_invoice_id uuid default null
)
returns table (patient_package_id uuid, invoice_id uuid)
language plpgsql
security definer  -- the only way non-admins create patient_packages (L9)
set search_path = ''
as $$
declare
  pkg public.packages;
  v_invoice uuid := p_invoice_id;
  v_pp uuid;
  v_inv_patient uuid;
begin
  perform public.require_role('owner', 'admin', 'receptionist');
  perform public.require_mfa_ok();
  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.status = 'active') then
    raise exception 'Patient not found or not active' using errcode = 'P0002', hint = 'patient_not_found';
  end if;
  select * into pkg from public.packages where id = p_package_id;
  if not found then
    raise exception 'Package not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if v_invoice is null then
    insert into public.invoices (patient_id) values (p_patient_id) returning id into v_invoice;
  else
    select i.patient_id into v_inv_patient from public.invoices i where i.id = v_invoice and i.status = 'draft';
    if v_inv_patient is null then
      raise exception 'Draft invoice not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    if v_inv_patient <> p_patient_id then
      raise exception 'The invoice belongs to a different patient' using errcode = '23514';
    end if;
  end if;
  insert into public.patient_packages (patient_id, package_id, invoice_id)
  values (p_patient_id, p_package_id, v_invoice)
  returning id into v_pp;
  insert into public.invoice_items (invoice_id, kind, package_id, description, qty, unit_price, gst_rate)
  values (v_invoice, 'package', p_package_id, pkg.name || ' (' || pkg.sessions_count || ' sessions)', 1, pkg.price, pkg.gst_rate);
  patient_package_id := v_pp;
  invoice_id := v_invoice;
  return next;
end;
$$;

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------

-- Records a stock movement. For stock-outs without a batch, quantity is taken
-- first-expiry-first-out from unexpired batches (may produce several rows).
create or replace function public.record_stock_movement(
  p_item_id uuid,
  p_qty numeric,
  p_reason public.stock_reason,
  p_batch_id uuid default null,
  p_note text default null,
  p_appointment_id uuid default null,
  p_invoice_item_id uuid default null
)
returns setof public.stock_movements
language plpgsql
set search_path = ''
as $$
declare
  v_remaining numeric := -p_qty;
  b record;
  v_take numeric;
  r public.stock_movements;
begin
  if p_qty is null or p_qty = 0 then
    raise exception 'Quantity must not be zero' using errcode = '22023';
  end if;
  if p_batch_id is not null or p_qty > 0 then
    if p_batch_id is null then
      raise exception 'Choose a batch for stock coming in' using errcode = '22023', hint = 'batch_required';
    end if;
    insert into public.stock_movements (item_id, batch_id, qty, reason, note, appointment_id, invoice_item_id)
    values (p_item_id, p_batch_id, p_qty, p_reason, p_note, p_appointment_id, p_invoice_item_id)
    returning * into r;
    return next r;
    return;
  end if;
  if p_reason = 'expired' then
    raise exception 'Choose the expired batch to write off' using errcode = '22023', hint = 'batch_required';
  end if;

  for b in
    select s.batch_id, s.qty_on_hand
    from public.stock_on_hand s
    where s.item_id = p_item_id and s.qty_on_hand > 0
      and (s.expiry_date is null or s.expiry_date >= public.clinic_today())
    order by s.expiry_date nulls last, s.batch_no
  loop
    exit when v_remaining <= 0;
    v_take := least(v_remaining, b.qty_on_hand);
    insert into public.stock_movements (item_id, batch_id, qty, reason, note, appointment_id, invoice_item_id)
    values (p_item_id, b.batch_id, -v_take, p_reason, p_note, p_appointment_id, p_invoice_item_id)
    returning * into r;
    v_remaining := v_remaining - v_take;
    return next r;
  end loop;
  if v_remaining > 0 then
    raise exception 'Insufficient unexpired stock (short by %)', v_remaining
      using errcode = '23514', hint = 'stock_negative';
  end if;
end;
$$;

-- Receives stock (admin): finds or creates the batch and records a purchase.
create or replace function public.receive_stock(
  p_item_id uuid,
  p_batch_no text,
  p_qty numeric,
  p_unit_cost numeric default 0,
  p_expiry_date date default null,
  p_supplier_id uuid default null,
  p_received_on date default null,
  p_note text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_batch uuid;
begin
  perform public.require_role('owner', 'admin');
  if p_qty is null or p_qty <= 0 then
    raise exception 'Quantity must be positive' using errcode = '22023';
  end if;
  select b.id into v_batch from public.stock_batches b where b.item_id = p_item_id and b.batch_no = trim(p_batch_no);
  if v_batch is null then
    insert into public.stock_batches (item_id, batch_no, expiry_date, supplier_id, unit_cost, received_on)
    values (p_item_id, trim(p_batch_no), p_expiry_date, p_supplier_id, coalesce(p_unit_cost, 0),
            coalesce(p_received_on, public.clinic_today()))
    returning id into v_batch;
  end if;
  insert into public.stock_movements (item_id, batch_id, qty, reason, note)
  values (p_item_id, v_batch, p_qty, 'purchase', p_note);
  return v_batch;
end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

-- Queues a WhatsApp message from a template for a patient/lead/appointment.
-- Hardening (security review M1):
--   * recipient: the patient's own phone or alt phone, or the lead's phone;
--     any other number only for owner/admin (hint 'recipient_not_allowed');
--   * p_variables may only ADD keys matching ^[a-z_]{1,40}$ with text values
--     capped at 200 characters; variables derived from the records always win;
--   * at most 60 manually queued messages per staff member per hour (AP429).
-- Returns the notification id (status queued or awaiting_configuration).
create or replace function public.queue_notification(
  p_template_key text,
  p_patient_id uuid default null,
  p_lead_id uuid default null,
  p_appointment_id uuid default null,
  p_variables jsonb default '{}'::jsonb,
  p_to_phone text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vars jsonb := '{}'::jsonb;
  v_extra jsonb := '{}'::jsonb;
  v_phone text;
  v_allowed text[] := '{}';
  v_patient uuid := p_patient_id;
  v_id uuid;
  cs record;
  kv record;
begin
  perform public.require_role('owner', 'admin', 'receptionist', 'dermatologist');
  perform public.require_mfa_ok();
  if not exists (select 1 from public.message_templates t where t.key = p_template_key and t.is_active) then
    raise exception 'Unknown or inactive template' using errcode = '22023', hint = 'template_not_found';
  end if;

  -- per-user rate limit (serialised per user)
  perform pg_advisory_xact_lock(hashtextextended('apex-queue-notification:' || auth.uid()::text, 0));
  if (select count(*) from public.notifications n
      where n.created_by = auth.uid() and n.origin = 'manual' and n.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Too many messages queued in the last hour' using errcode = 'AP429', hint = 'rate_limited';
  end if;

  -- caller variables: additive, validated, capped
  if jsonb_typeof(coalesce(p_variables, '{}'::jsonb)) <> 'object' then
    raise exception 'Variables must be an object' using errcode = '22023', hint = 'invalid_variables';
  end if;
  for kv in select key, value from jsonb_each_text(coalesce(p_variables, '{}'::jsonb)) loop
    if kv.key !~ '^[a-z_]{1,40}$' then
      raise exception 'Invalid variable name' using errcode = '22023', hint = 'invalid_variables';
    end if;
    v_extra := v_extra || jsonb_build_object(kv.key, left(coalesce(kv.value, ''), 200));
  end loop;

  select s.name, s.phone into cs from public.clinic_settings s where s.id;
  v_vars := jsonb_build_object('clinic_name', coalesce(cs.name, ''), 'clinic_phone', coalesce(cs.phone, ''));

  if p_appointment_id is not null then
    select a.patient_id into v_patient from public.appointments a where a.id = p_appointment_id;
    if not found then
      raise exception 'Appointment not found' using errcode = 'P0002', hint = 'not_found';
    end if;
    v_vars := v_vars || coalesce(public.appointment_message_vars(p_appointment_id), '{}'::jsonb);
  end if;
  if v_patient is not null then
    select p.phone_e164, array_remove(array[p.phone_e164, p.alt_phone], null),
           v_vars || jsonb_build_object('patient_name', p.full_name, 'patient_no', p.patient_no)
      into v_phone, v_allowed, v_vars
    from public.patients p where p.id = v_patient;
    if not found then
      raise exception 'Patient not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  elsif p_lead_id is not null then
    select l.phone_e164, array[l.phone_e164],
           v_vars || jsonb_build_object(
             'patient_name', l.full_name,
             'enquiry_ref', l.enquiry_ref,
             'preferred_date', coalesce(to_char(l.preferred_date, 'Dy, DD Mon YYYY'), ''),
             'preferred_time', coalesce(l.preferred_time_window, ''))
      into v_phone, v_allowed, v_vars
    from public.leads l where l.id = p_lead_id;
    if not found then
      raise exception 'Lead not found' using errcode = 'P0002', hint = 'not_found';
    end if;
  end if;

  if p_to_phone is not null then
    v_phone := public.normalize_phone_in(p_to_phone);
    if not (v_phone = any (v_allowed)) and not public.is_admin() then
      raise exception 'Messages can only be sent to the patient''s or enquirer''s own number'
        using errcode = '42501', hint = 'recipient_not_allowed';
    end if;
  end if;
  if v_phone is null then
    raise exception 'No phone number to send to' using errcode = '22023', hint = 'no_phone';
  end if;

  v_vars := v_extra || v_vars;  -- record-derived (system) variables win
  v_id := public.enqueue_notification_internal(p_template_key, v_phone, v_vars, v_patient, p_appointment_id, p_lead_id, 'manual');
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff self-service and invitation status
-- ---------------------------------------------------------------------------

-- Lets any active staff member change their own display name and phone.
-- Nothing else on the row can change here (role/activation stay admin-only).
-- Audited by the staff audit trigger.
create or replace function public.update_my_profile(p_full_name text, p_phone text default null)
returns public.staff
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.staff;
  v_name text := trim(coalesce(p_full_name, ''));
  v_phone text := nullif(trim(coalesce(p_phone, '')), '');
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Not allowed' using errcode = '42501', hint = 'forbidden';
  end if;
  if length(v_name) not between 1 and 120 then
    raise exception 'Enter your name (1-120 characters)' using errcode = '22023', hint = 'invalid_name';
  end if;
  update public.staff
     set full_name = v_name,
         phone = public.normalize_phone_in(v_phone)
   where id = auth.uid() and is_active
  returning * into r;
  if r.id is null then
    raise exception 'Not allowed' using errcode = '42501', hint = 'forbidden';
  end if;
  return r;
end;
$$;

-- Invitation / sign-in status of staff accounts for the Staff page
-- (owner/admin only). Exposes only these three auth timestamps.
create or replace function public.staff_auth_status()
returns table (
  staff_id uuid,
  invited_at timestamptz,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only an owner or admin can view account status' using errcode = '42501', hint = 'admin_only';
  end if;
  return query
    select s.id, u.invited_at, u.email_confirmed_at, u.last_sign_in_at
    from public.staff s
    join auth.users u on u.id = s.id
    order by s.full_name;
end;
$$;

-- ---------------------------------------------------------------------------
-- First-owner bootstrap (run once from the Supabase SQL editor).
-- Works only while no owner exists. Not executable through the API.
-- ---------------------------------------------------------------------------
create or replace function public.bootstrap_owner(p_email text, p_full_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_email text := lower(trim(p_email));
begin
  if exists (select 1 from public.staff s where s.role = 'owner') then
    raise exception 'An owner already exists; bootstrap_owner can only be used once' using errcode = '42501', hint = 'owner_exists';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = v_email;
  if v_user is null then
    raise exception 'No auth user with that email. Create the user in Authentication > Users first.'
      using errcode = 'P0002', hint = 'user_not_found';
  end if;
  insert into public.staff (id, full_name, role, email, is_active)
  values (v_user, coalesce(nullif(trim(p_full_name), ''), split_part(v_email, '@', 1)), 'owner', v_email, true)
  on conflict (id) do update set role = 'owner', is_active = true;
  return v_user;
end;
$$;
