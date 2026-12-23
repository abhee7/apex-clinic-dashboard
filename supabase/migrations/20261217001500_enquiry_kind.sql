-- =============================================================================
-- APEX: 1500 enquiry kinds (appointment requests + general questions)
--
-- The public enquiry endpoint now accepts two kinds of submission:
--   * 'appointment' - an appointment request (unchanged behaviour; the default
--                     when the payload has no "kind", so the existing site keeps
--                     working): status appointment_requested, front desk confirms.
--   * 'question'    - a general contact-form question: status 'new', message
--                     required, no service / preferred date / preferred time.
-- Applies on top of 0100-1400 (already live). create_website_enquiry keeps its
-- signature, so its EXECUTE privileges from 1400 are preserved; they are
-- re-stated below so this migration is self-contained.
-- =============================================================================

alter table public.leads
  add column enquiry_kind text not null default 'appointment'
  constraint leads_enquiry_kind_check check (enquiry_kind in ('appointment', 'question'));

-- A question has no requested slot: front desk books it directly (confirm_appointment_request
-- from 'new'/'contacted'/'interested' still works), so it never waits in the
-- appointment-request queue. Keeps the queue, sidebar badge and report_overview's
-- pending_requests (status = 'appointment_requested') counting the same rows.
alter table public.leads
  add constraint leads_question_not_requested check (enquiry_kind = 'appointment' or status <> 'appointment_requested');

comment on column public.leads.enquiry_kind is
  'What the enquirer asked for: appointment (appointment request) or question (general contact-form question). Manual leads default to appointment.';

-- ---------------------------------------------------------------------------
-- Public website enquiry (service_role only; called by Edge Function public-enquiry)
-- p_payload keys: kind ('appointment' | 'question'; missing = 'appointment'),
-- full_name, phone, email, age, date_of_birth, gender, concern, service (exact
-- service name), preferred_date, preferred_time, message, heard_via, page,
-- consent, consent_version. Hashes are salted SHA-256 hex computed by the Edge
-- Function (the raw IP address is never stored).
--   appointment: service / preferred_date validated as before; status appointment_requested.
--   question:    message required (trimmed 1-500); service, preferred date and
--                time are ignored and stored as null; status 'new'.
-- Rate limits (both kinds): 5 per hour per IP hash, 3 per 24 hours per phone
-- hash, plus the clinic-wide hourly cap on website leads.
-- ---------------------------------------------------------------------------
create or replace function public.create_website_enquiry(p_payload jsonb, p_ip_hash text, p_phone_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := public.clinic_today();
  v_kind text := coalesce(p_payload ->> 'kind', 'appointment');
  v_status public.lead_status;
  v_service uuid;
  v_date date;
  v_time text;
  v_message text := nullif(trim(p_payload ->> 'message'), '');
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

  if v_kind not in ('appointment', 'question') then
    raise exception 'Unknown enquiry kind' using errcode = '22023', hint = 'kind';
  end if;

  if v_kind = 'appointment' then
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
    v_time := coalesce(nullif(p_payload ->> 'preferred_time', ''), 'Any time');
    v_status := 'appointment_requested';
  else
    -- general question: no service, date or time (ignored if sent)
    if v_message is null or length(v_message) > 500 then
      raise exception 'Please write your question (up to 500 characters)' using errcode = '22023', hint = 'message';
    end if;
    v_service := null;
    v_date := null;
    v_time := null;
    v_status := 'new';
  end if;

  v_dob := nullif(p_payload ->> 'date_of_birth', '')::date;
  if v_dob is not null and (v_dob > v_today or v_dob < v_today - interval '110 years') then
    raise exception 'Invalid date of birth' using errcode = '22023', hint = 'date_of_birth';
  end if;
  v_age := nullif(p_payload ->> 'age', '')::int;

  insert into public.leads (
    full_name, phone_e164, email, date_of_birth, age_years, gender, concern, service_id,
    preferred_date, preferred_time_window, message, heard_via, source_page,
    source, status, enquiry_kind, consent_at, consent_version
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
    v_time,
    v_message,
    nullif(trim(p_payload ->> 'heard_via'), ''),
    nullif(trim(p_payload ->> 'page'), ''),
    'website', v_status, v_kind, now(),
    left(nullif(trim(p_payload ->> 'consent_version'), ''), 40)
  )
  returning enquiry_ref into v_ref;

  insert into public.enquiry_rate_limits (bucket, key_hash) values ('ip', p_ip_hash), ('phone', p_phone_hash);
  return v_ref;
end;
$$;

-- Same privileges as 1400 (create or replace keeps them; restated for clarity):
-- never callable by anon/authenticated, only by the Edge Function (service_role).
revoke execute on function public.create_website_enquiry(jsonb, text, text) from public, anon, authenticated;
grant execute on function public.create_website_enquiry(jsonb, text, text) to service_role;
