-- =============================================================================
-- APEX Speciality Clinic: 0100 foundation
-- Extensions, enums, shared utility functions, clinic settings, staff and roles,
-- services catalogue, audit log.
--
-- Conventions used in every migration:
--   * every function pins `search_path = ''` and fully qualifies names;
--   * SECURITY DEFINER is used only where a function must read/write data the
--     caller cannot (numbers, audit, derived rows) and never runs SQL built from
--     user input;
--   * errors raised for business rules carry a stable machine code in HINT
--     (e.g. hint = 'outside_clinic_hours') so the UI can map them.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.staff_role as enum ('owner', 'admin', 'dermatologist', 'receptionist', 'staff');
create type public.service_category as enum ('skin', 'hair', 'cosmetic', 'laser');
create type public.gender as enum ('female', 'male', 'other', 'prefer_not_to_say');
create type public.lead_source as enum ('website', 'walk_in', 'phone', 'whatsapp', 'instagram', 'referral', 'manual');
create type public.lead_status as enum ('new', 'contacted', 'interested', 'appointment_requested', 'appointment_scheduled', 'converted', 'lost');
create type public.lead_activity_kind as enum ('note', 'call', 'whatsapp', 'email', 'status_change', 'system');
create type public.patient_status as enum ('active', 'inactive', 'merged');
create type public.document_category as enum ('consent', 'lab_report', 'referral', 'id_proof', 'other');
create type public.appointment_type as enum ('first_consultation', 'follow_up', 'skin_assessment', 'hair_consultation', 'cosmetic_procedure', 'laser_session', 'treatment_review');
create type public.appointment_status as enum ('requested', 'confirmed', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'rejected', 'no_show');
create type public.consultation_status as enum ('draft', 'final');
create type public.concern_area as enum ('skin', 'hair', 'nails', 'other');
create type public.prescription_status as enum ('draft', 'final', 'void');
create type public.medication_route as enum ('topical', 'oral', 'injection', 'other');
create type public.invoice_status as enum ('draft', 'issued', 'partially_paid', 'paid', 'void', 'refunded');
create type public.invoice_item_kind as enum ('service', 'package', 'product', 'other');
create type public.payment_method as enum ('upi', 'cash', 'card', 'net_banking');
create type public.patient_package_status as enum ('active', 'completed', 'expired', 'cancelled');
create type public.inventory_category as enum ('medicine', 'consumable', 'retail_product', 'equipment_supply');
create type public.stock_reason as enum ('purchase', 'sale', 'consumption', 'adjustment', 'expired', 'return');
create type public.notification_channel as enum ('whatsapp');
create type public.notification_status as enum ('queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'awaiting_configuration', 'sent_manually');
create type public.whatsapp_status as enum ('not_configured', 'configured', 'error');

-- ---------------------------------------------------------------------------
-- Generic utilities
-- ---------------------------------------------------------------------------

-- Keeps updated_at current on every UPDATE.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Transactions in which trusted SECURITY DEFINER code (e.g. merge_patients)
-- performs a narrowly-scoped system update. Only definer code writes here
-- (no grants to API roles), so a row for the current transaction id cannot be
-- forged by a client.
create table public.system_context (
  txid bigint primary key,
  purpose text not null,
  created_at timestamptz not null default now()
);

create or replace function public.enter_system_context(p_purpose text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.system_context (txid, purpose) values (txid_current(), p_purpose)
  on conflict (txid) do update set purpose = excluded.purpose;
$$;

create or replace function public.leave_system_context()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.system_context where txid = txid_current();
$$;

-- True when the request is NOT a signed-in staff member acting through the API:
-- service_role (Edge Functions), postgres (SQL editor, pg_cron), or a
-- system-context transaction opened by trusted definer code. Note: the `role`
-- setting reflects SET ROLE done by PostgREST and is not changed by SECURITY
-- DEFINER, unlike current_user.
create or replace function public.is_privileged_context()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(current_setting('role', true), 'none'), session_user::text) not in ('authenticated', 'anon')
      -- txid_current_if_assigned(): never assigns an xid (safe in read-only requests);
      -- a system-context transaction always has one because it wrote its marker row.
      or exists (select 1 from public.system_context sc where sc.txid = txid_current_if_assigned());
$$;

-- Normalises an Indian mobile number to +91XXXXXXXXXX or raises.
create or replace function public.normalize_phone_in(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  d text;
begin
  if p_phone is null then
    return null;
  end if;
  d := regexp_replace(p_phone, '\D', '', 'g');
  if length(d) = 12 and left(d, 2) = '91' then
    d := substr(d, 3);
  elsif length(d) = 11 and left(d, 1) = '0' then
    d := substr(d, 2);
  end if;
  if d !~ '^[6-9][0-9]{9}$' then
    raise exception 'Invalid Indian mobile number (expected 10 digits starting 6-9)'
      using errcode = '22023', hint = 'invalid_phone';
  end if;
  return '+91' || d;
end;
$$;

-- The clinic's current local date (clinic logic always runs in Asia/Kolkata).
create or replace function public.clinic_today()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

-- Indian financial year label for a date: 2026-12-17 -> '2026-27'.
create or replace function public.financial_year(p_date date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when extract(month from p_date) >= 4
      then extract(year from p_date)::int::text || '-' || lpad(((extract(year from p_date)::int + 1) % 100)::text, 2, '0')
    else (extract(year from p_date)::int - 1)::text || '-' || lpad((extract(year from p_date)::int % 100)::text, 2, '0')
  end;
$$;

-- Validates the weekly_hours structure:
-- {"mon":[["12:00","21:00"]], ..., "sun":[]} (all 7 keys, HH:MM, start < end).
create or replace function public.is_valid_weekly_hours(p_hours jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  d text;
  r jsonb;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'object' then
    return false;
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_hours) k
    where k not in ('mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun')
  ) then
    return false;
  end if;
  foreach d in array array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] loop
    if not (p_hours ? d) or jsonb_typeof(p_hours -> d) <> 'array' then
      return false;
    end if;
    for r in select value from jsonb_array_elements(p_hours -> d) loop
      if jsonb_typeof(r) <> 'array' or jsonb_array_length(r) <> 2 then
        return false;
      end if;
      if coalesce(r ->> 0, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
         or coalesce(r ->> 1, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        return false;
      end if;
      if (r ->> 0)::time >= (r ->> 1)::time then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end;
$$;

-- Generic "who did this" stamp: on INSERT sets column TG_ARGV[0] to auth.uid()
-- (when called through the API); on UPDATE keeps the original value.
-- The column name comes from the trigger definition, never from user input.
create or replace function public.stamp_actor()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  col text := tg_argv[0];
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new := jsonb_populate_record(new, jsonb_build_object(col, auth.uid()));
    end if;
  else
    new := jsonb_populate_record(new, jsonb_build_object(col, to_jsonb(old) -> col));
  end if;
  return new;
end;
$$;

-- Blocks UPDATE/DELETE on append-only tables (payments, refunds, movements,
-- addenda, status history). TG_ARGV[0] is a human label for the error.
create or replace function public.reject_modification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% records are append-only and cannot be changed or deleted', tg_argv[0]
    using errcode = '42501', hint = 'append_only';
end;
$$;

-- ---------------------------------------------------------------------------
-- Clinic settings (single row)
-- ---------------------------------------------------------------------------
create table public.clinic_settings (
  id boolean primary key default true check (id),
  name text not null default 'APEX Speciality Clinic',
  legal_name text,
  address text,
  phone text,
  email text,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  invoice_prefix text not null default 'APX' check (invoice_prefix ~ '^[A-Z0-9]{1,10}$'),
  slot_minutes integer not null default 15 check (slot_minutes between 5 and 120),
  weekly_hours jsonb not null default '{"mon":[["12:00","21:00"]],"tue":[["12:00","21:00"]],"wed":[["12:00","21:00"]],"thu":[["12:00","21:00"]],"fri":[["12:00","21:00"]],"sat":[["11:00","21:00"]],"sun":[]}'::jsonb
    check (public.is_valid_weekly_hours(weekly_hours)),
  default_consultation_fee numeric(10, 2) not null default 500 check (default_consultation_fee >= 0),
  -- Clinic logic is fixed to India Standard Time (design §1).
  timezone text not null default 'Asia/Kolkata' check (timezone = 'Asia/Kolkata'),
  whatsapp_status public.whatsapp_status not null default 'not_configured',
  enquiry_retention_days integer not null default 180 check (enquiry_retention_days between 30 and 3650),
  idle_timeout_minutes integer not null default 30 check (idle_timeout_minutes between 5 and 240),
  -- owner/admin/dermatologist must have completed MFA (JWT aal2) to touch PHI
  require_mfa boolean not null default true,
  -- clinic-wide cap on website enquiries per rolling hour (abuse brake)
  enquiry_hourly_cap integer not null default 30 check (enquiry_hourly_cap between 1 and 1000),
  prescription_footer text,
  invoice_footer text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.clinic_settings is 'Single-row clinic configuration. No secrets are stored here.';

create trigger clinic_settings_updated_at before update on public.clinic_settings
  for each row execute function public.set_updated_at();

create table public.clinic_holidays (
  holiday_date date primary key,
  reason text not null check (length(trim(reason)) between 1 and 200),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------
create table public.staff (
  id uuid primary key references auth.users (id) on delete restrict,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  role public.staff_role not null default 'staff',
  email text not null,
  phone text,
  registration_no text check (registration_no is null or length(registration_no) <= 60),
  calendar_tone text check (calendar_tone is null or calendar_tone ~ '^[a-z0-9_-]{1,24}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index staff_email_key on public.staff (lower(email));

create trigger staff_updated_at before update on public.staff
  for each row execute function public.set_updated_at();

-- Role helpers. SECURITY DEFINER so that policies can consult the staff table
-- without the caller needing to read it; inactive staff resolve to NULL (no access).
create or replace function public.auth_role()
returns public.staff_role
language sql
stable
security definer
set search_path = ''
as $$
  select s.role from public.staff s where s.id = auth.uid() and s.is_active;
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.auth_role() is not null;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.auth_role() in ('owner', 'admin'), false);
$$;

-- Clinical = dermatologist (design §4: consultations/prescriptions are theirs).
create or replace function public.is_clinical()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.auth_role() = 'dermatologist', false);
$$;

-- Front desk = receptionist.
create or replace function public.is_front_desk()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.auth_role() = 'receptionist', false);
$$;

create or replace function public.has_role(variadic p_roles public.staff_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.auth_role() = any (p_roles), false);
$$;

-- MFA gate used by RESTRICTIVE policies on every PHI table and by SECURITY
-- DEFINER functions that return PHI: owner/admin/dermatologist sessions must be
-- aal2 (TOTP verified) while clinic_settings.require_mfa is on (default).
-- Receptionist and staff roles are not gated. Missing settings row = required.
create or replace function public.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not public.has_role('owner', 'admin', 'dermatologist')
      or not coalesce((select cs.require_mfa from public.clinic_settings cs where cs.id), true);
$$;

create or replace function public.require_mfa_ok()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_privileged_context() and not public.mfa_ok() then
    raise exception 'Two-factor authentication is required for this account' using errcode = '42501', hint = 'mfa_required';
  end if;
end;
$$;

-- Guards on staff changes made through the API:
--  * only an owner may grant/alter/remove the owner or admin role, or
--    deactivate an admin;
--  * only an owner may grant/alter/remove the owner role;
--  * nobody may change their own role or deactivate themselves;
--  * at least one active owner must remain.
create or replace function public.guard_staff_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_role public.staff_role := public.auth_role();
begin
  if tg_op = 'INSERT' then
    if new.role in ('owner', 'admin') and auth.uid() is not null and actor_role is distinct from 'owner' then
      raise exception 'Only an owner can create an owner or admin account' using errcode = '42501', hint = 'owner_only';
    end if;
    new.email := lower(trim(new.email));
    return new;
  end if;

  new.id := old.id;
  new.created_at := old.created_at;
  new.email := lower(trim(new.email));

  if auth.uid() is not null then
    if (old.role in ('owner', 'admin') or new.role in ('owner', 'admin')) and new.role is distinct from old.role
       and actor_role is distinct from 'owner' then
      raise exception 'Only an owner can grant or remove the owner or admin role' using errcode = '42501', hint = 'owner_only';
    end if;
    if old.role in ('owner', 'admin') and actor_role is distinct from 'owner'
       and (new.is_active is distinct from old.is_active or new.email is distinct from old.email) then
      raise exception 'Only an owner can deactivate or re-address an owner or admin account' using errcode = '42501', hint = 'owner_only';
    end if;
    if old.id = auth.uid() and (new.role is distinct from old.role or new.is_active is distinct from old.is_active) then
      raise exception 'You cannot change your own role or deactivate yourself' using errcode = '42501', hint = 'self_change';
    end if;
  end if;

  if old.role = 'owner' and old.is_active and (new.role <> 'owner' or not new.is_active) then
    if not exists (
      select 1 from public.staff s where s.role = 'owner' and s.is_active and s.id <> old.id
    ) then
      raise exception 'At least one active owner must remain' using errcode = '23514', hint = 'last_owner';
    end if;
  end if;
  return new;
end;
$$;

create trigger staff_guard before insert or update on public.staff
  for each row execute function public.guard_staff_change();

-- Weekly availability (ISO weekday 1 = Monday ... 7 = Sunday). If a
-- dermatologist has no rows at all, clinic hours apply.
create table public.staff_availability (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index staff_availability_staff_idx on public.staff_availability (staff_id, weekday);

create table public.staff_leave (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff (id) on delete cascade,
  period daterange not null check (not isempty(period) and lower(period) is not null and upper(period) is not null),
  reason text check (reason is null or length(reason) <= 200),
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);
create index staff_leave_staff_idx on public.staff_leave using gist (staff_id, period);

create trigger staff_leave_created_by before insert or update on public.staff_leave
  for each row execute function public.stamp_actor('created_by');

-- Directory of staff names/roles for every signed-in staff member. The staff
-- table itself is only readable for one's own row (or by admins), so the rows
-- come from a SECURITY DEFINER function that returns nothing to non-staff and
-- exposes no contact details. The view is security_invoker like every view.
create or replace function public.staff_directory_rows()
returns table (
  id uuid,
  full_name text,
  role public.staff_role,
  calendar_tone text,
  is_active boolean,
  registration_no text
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.full_name, s.role, s.calendar_tone, s.is_active, s.registration_no
  from public.staff s
  where public.is_staff()
  order by s.full_name;
$$;

create view public.staff_directory with (security_invoker = true) as
  select * from public.staff_directory_rows();
comment on view public.staff_directory is 'Names, roles and calendar tones of all staff, visible to any active staff member. No contact details.';

-- ---------------------------------------------------------------------------
-- Services catalogue
-- ---------------------------------------------------------------------------
create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  category public.service_category not null,
  default_duration_min integer not null default 30 check (default_duration_min between 5 and 480),
  -- NULL = price not yet set by the clinic (the clinic default consultation fee applies to appointments).
  default_price numeric(10, 2) check (default_price is null or default_price >= 0),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index services_name_key on public.services (lower(name));

create trigger services_updated_at before update on public.services
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  table_name text not null,
  row_id text,
  action text not null,           -- INSERT | UPDATE | DELETE | ACCESS | PURGE | <RPC event>
  changed_columns text[] not null default '{}',
  -- UPDATE: {"col": {"old": .., "new": ..}} for changed columns only;
  -- INSERT: the new row; DELETE: the old row; ACCESS: {"purpose": ..}.
  changed jsonb
);
create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_row_idx on public.audit_log (table_name, row_id);
create index audit_log_actor_idx on public.audit_log (actor_id, at desc);

-- Role label for audit: staff role, else the database role (service_role, postgres).
create or replace function public.audit_actor_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    public.auth_role()::text,
    nullif(current_setting('role', true), 'none'),
    session_user::text
  );
$$;

create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_changed jsonb := '{}'::jsonb;
  v_cols text[] := '{}';
  k text;
begin
  if tg_op in ('UPDATE', 'DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT', 'UPDATE') then v_new := to_jsonb(new); end if;

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k <> 'updated_at' and (v_new -> k) is distinct from (v_old -> k) then
        v_cols := v_cols || k;
        v_changed := v_changed || jsonb_build_object(k, jsonb_build_object('old', v_old -> k, 'new', v_new -> k));
      end if;
    end loop;
    if cardinality(v_cols) = 0 then
      return null;  -- touch-only update (e.g. derived totals unchanged): nothing to audit
    end if;
  elsif tg_op = 'INSERT' then
    v_changed := v_new;
  else
    v_changed := v_old;
  end if;

  insert into public.audit_log (actor_id, actor_role, table_name, row_id, action, changed_columns, changed)
  values (
    auth.uid(),
    public.audit_actor_role(),
    tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'key', v_old ->> 'key', v_new ->> 'holiday_date', v_old ->> 'holiday_date'),
    tg_op,
    v_cols,
    v_changed
  );
  return null;
end;
$$;

-- The audit log itself is append-only. Deletion is permitted only to the
-- retention purge (which sets a transaction-local flag and runs as the
-- migration owner; API roles have no DELETE privilege on this table at all).
create or replace function public.protect_audit_log()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('apex.audit_purge', true) = 'on' and public.is_privileged_context() then
    return old;
  end if;
  raise exception 'The audit log is append-only' using errcode = '42501', hint = 'append_only';
end;
$$;

create trigger audit_log_protect before update or delete on public.audit_log
  for each row execute function public.protect_audit_log();

-- TRUNCATE bypasses row triggers: block it with a statement trigger.
create or replace function public.protect_audit_log_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The audit log cannot be truncated' using errcode = '42501', hint = 'append_only';
end;
$$;

create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.protect_audit_log_truncate();

create trigger staff_audit after insert or update or delete on public.staff
  for each row execute function public.audit_row();
create trigger clinic_settings_audit after insert or update on public.clinic_settings
  for each row execute function public.audit_row();
create trigger staff_leave_audit after insert or update or delete on public.staff_leave
  for each row execute function public.audit_row();
create trigger staff_availability_audit after insert or update or delete on public.staff_availability
  for each row execute function public.audit_row();
create trigger clinic_holidays_audit after insert or update or delete on public.clinic_holidays
  for each row execute function public.audit_row();
create trigger services_audit after insert or update or delete on public.services
  for each row execute function public.audit_row();
