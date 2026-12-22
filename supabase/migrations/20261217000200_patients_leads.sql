-- =============================================================================
-- APEX: 0200 patients, patient documents, leads, lead activities, rate limits
-- =============================================================================

create sequence public.patient_no_seq as bigint start 1;
create sequence public.lead_no_seq as bigint start 1;

create or replace function public.format_human_no(p_prefix text, p_n bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_prefix || '-' || lpad(p_n::text, 6, '0');
$$;

-- ---------------------------------------------------------------------------
-- Patients
-- ---------------------------------------------------------------------------
create table public.patients (
  id uuid primary key default gen_random_uuid(),
  patient_no text not null unique,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  phone_e164 text not null check (phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  alt_phone text check (alt_phone is null or alt_phone ~ '^\+91[6-9][0-9]{9}$'),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  date_of_birth date check (date_of_birth is null or date_of_birth between date '1900-01-01' and date '2100-01-01'),
  age_years smallint check (age_years is null or age_years between 0 and 120),
  gender public.gender,
  address_city text check (address_city is null or length(address_city) <= 80),
  status public.patient_status not null default 'active',
  merged_into uuid references public.patients (id),
  source public.lead_source not null default 'walk_in',
  admin_notes text check (admin_notes is null or length(admin_notes) <= 2000),
  -- data-processing consent (DPDP): when, which notice version, through which channel
  consent_at timestamptz,
  consent_version text check (consent_version is null or length(consent_version) <= 40),
  consent_channel text check (consent_channel is null or consent_channel ~ '^[a-z_]{1,40}$'),
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patients_merge_consistent check ((status = 'merged') = (merged_into is not null)),
  constraint patients_not_merged_into_self check (merged_into is null or merged_into <> id)
);
create index patients_phone_idx on public.patients (phone_e164);
create index patients_name_idx on public.patients (lower(full_name));
create index patients_created_idx on public.patients (created_at desc);

-- Number assignment + phone normalisation + protected columns.
-- SECURITY DEFINER only to draw from the number sequence.
create or replace function public.patients_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.phone_e164 := public.normalize_phone_in(new.phone_e164);
  new.alt_phone := public.normalize_phone_in(nullif(trim(new.alt_phone), ''));
  new.email := nullif(lower(trim(new.email)), '');
  new.full_name := trim(new.full_name);

  if tg_op = 'INSERT' then
    new.patient_no := public.format_human_no('PT', nextval('public.patient_no_seq'));
    if auth.uid() is not null then
      new.created_by := auth.uid();
    end if;
    if new.status = 'merged' then
      raise exception 'New patients cannot be created as merged' using errcode = '23514';
    end if;
  else
    new.id := old.id;
    new.patient_no := old.patient_no;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    -- Merging is only done by merge_patients(); a merged record is frozen.
    if not public.is_privileged_context() then
      if old.status = 'merged' then
        raise exception 'This patient record was merged and can no longer be edited'
          using errcode = '42501', hint = 'patient_merged';
      end if;
      if new.status = 'merged' or new.merged_into is distinct from old.merged_into then
        raise exception 'Use merge_patients() to merge patient records' using errcode = '42501', hint = 'use_merge_patients';
      end if;
    end if;
  end if;
  return new;
end;
$$;

create trigger patients_before_write before insert or update on public.patients
  for each row execute function public.patients_before_write();
create trigger patients_updated_at before update on public.patients
  for each row execute function public.set_updated_at();
create trigger patients_audit after insert or update or delete on public.patients
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Patient documents (metadata; files live in storage bucket patient-documents)
-- Path convention: patients/<patient_id>/<category>/<uuid>-<filename>
-- Non-clinical categories (front desk may upload/read): consent, id_proof.
-- ---------------------------------------------------------------------------
create or replace function public.is_clinical_document_category(p_category public.document_category)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_category not in ('consent', 'id_proof');
$$;

create table public.patient_documents (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id),
  category public.document_category not null,
  storage_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 200),
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  notes text check (notes is null or length(notes) <= 500),
  uploaded_by uuid references public.staff (id),
  uploaded_at timestamptz not null default now(),
  -- soft delete (delete_patient_document()); hidden from non-admins once set
  deleted_at timestamptz,
  deleted_by uuid references public.staff (id),
  constraint patient_documents_deleted_consistent check ((deleted_at is null) = (deleted_by is null)),
  constraint patient_documents_path_format check (
    storage_path ~ ('^patients/[0-9a-f-]{36}/' || category::text || '/[0-9a-f-]{36}-[^/]{1,200}$')
  )
);
create index patient_documents_patient_idx on public.patient_documents (patient_id, uploaded_at desc);

create or replace function public.patient_documents_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.uploaded_by := auth.uid();
    end if;
    new.uploaded_at := now();
    new.deleted_at := null;
    new.deleted_by := null;
    -- the path must point at this patient's folder
    if split_part(new.storage_path, '/', 2) <> new.patient_id::text then
      raise exception 'storage_path must be under patients/<patient_id>/' using errcode = '23514', hint = 'bad_storage_path';
    end if;
  else
    -- only notes may change (plus patient_id during a privileged merge)
    if new.storage_path is distinct from old.storage_path or new.category is distinct from old.category
       or new.mime is distinct from old.mime or new.size_bytes is distinct from old.size_bytes
       or new.file_name is distinct from old.file_name
       or (new.patient_id is distinct from old.patient_id and not public.is_privileged_context()) then
      raise exception 'Document metadata cannot be changed; upload a new document instead' using errcode = '42501';
    end if;
    -- soft delete only through delete_patient_document() (system context)
    if (new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by)
       and not public.is_privileged_context() then
      raise exception 'Use delete_patient_document() to remove a document' using errcode = '42501', hint = 'forbidden';
    end if;
    new.uploaded_by := old.uploaded_by;
    new.uploaded_at := old.uploaded_at;
  end if;
  return new;
end;
$$;

create trigger patient_documents_before_write before insert or update on public.patient_documents
  for each row execute function public.patient_documents_before_write();
create trigger patient_documents_audit after insert or update or delete on public.patient_documents
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Leads
-- ---------------------------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  lead_no text not null unique,
  enquiry_ref text not null unique,
  full_name text not null check (length(trim(full_name)) between 1 and 120),
  phone_e164 text not null check (phone_e164 ~ '^\+91[6-9][0-9]{9}$'),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  date_of_birth date check (date_of_birth is null or date_of_birth between date '1900-01-01' and date '2100-01-01'),
  age_years smallint check (age_years is null or age_years between 1 and 110),
  gender public.gender,
  concern text check (concern is null or length(concern) <= 200),
  service_id uuid references public.services (id),
  preferred_date date,
  preferred_time_window text check (
    preferred_time_window is null
    or preferred_time_window in ('11 AM – 1 PM', '1 PM – 4 PM', '4 PM – 7 PM', '7 PM – 9 PM', 'Any time')
  ),
  message text check (message is null or length(message) <= 500),
  heard_via text check (heard_via is null or length(heard_via) <= 60),
  source_page text check (source_page is null or length(source_page) <= 80),
  source public.lead_source not null default 'manual',
  status public.lead_status not null default 'new',
  lost_reason text check (lost_reason is null or length(lost_reason) <= 300),
  proposed_starts_at timestamptz,
  assigned_to uuid references public.staff (id),
  follow_up_date date,
  patient_id uuid references public.patients (id),
  consent_at timestamptz,
  consent_version text check (consent_version is null or length(consent_version) <= 40),
  archived_at timestamptz,
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_lost_needs_reason check (status <> 'lost' or nullif(trim(lost_reason), '') is not null),
  constraint leads_converted_needs_patient check (status not in ('converted', 'appointment_scheduled') or patient_id is not null),
  constraint leads_website_consent check (source <> 'website' or consent_at is not null)
);
create index leads_status_idx on public.leads (status, created_at desc);
create index leads_phone_idx on public.leads (phone_e164);
create index leads_follow_up_idx on public.leads (follow_up_date) where follow_up_date is not null;
create index leads_assigned_idx on public.leads (assigned_to);
create index leads_created_idx on public.leads (created_at desc);

-- Public reference shown to the enquirer, e.g. APX-7K2Q9F (no 0/O/1/I).
create or replace function public.generate_enquiry_ref()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  ref text;
  i int;
begin
  loop
    b := extensions.gen_random_bytes(6);
    ref := 'APX-';
    for i in 0..5 loop
      ref := ref || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.leads l where l.enquiry_ref = ref);
  end loop;
  return ref;
end;
$$;

create or replace function public.leads_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.phone_e164 := public.normalize_phone_in(new.phone_e164);
  new.email := nullif(lower(trim(new.email)), '');
  new.full_name := trim(new.full_name);

  if tg_op = 'INSERT' then
    new.lead_no := public.format_human_no('LD', nextval('public.lead_no_seq'));
    new.enquiry_ref := public.generate_enquiry_ref();
    new.created_by := auth.uid();  -- NULL for website enquiries (service role)
    new.created_at := now();
  else
    new.id := old.id;
    new.lead_no := old.lead_no;
    new.enquiry_ref := old.enquiry_ref;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.consent_at := old.consent_at;
    new.consent_version := old.consent_version;
    if old.source = 'website' then
      new.source := old.source;  -- provenance of public enquiries is fixed
    end if;
  end if;
  return new;
end;
$$;

create trigger leads_before_write before insert or update on public.leads
  for each row execute function public.leads_before_write();
create trigger leads_updated_at before update on public.leads
  for each row execute function public.set_updated_at();
create trigger leads_audit after insert or update or delete on public.leads
  for each row execute function public.audit_row();

create table public.lead_activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  kind public.lead_activity_kind not null default 'note',
  body text not null check (length(trim(body)) between 1 and 2000),
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);
create index lead_activities_lead_idx on public.lead_activities (lead_id, created_at desc);

create trigger lead_activities_created_by before insert or update on public.lead_activities
  for each row execute function public.stamp_actor('created_by');
create trigger lead_activities_audit after insert or update or delete on public.lead_activities
  for each row execute function public.audit_row();

-- Status changes are written to the lead's activity history automatically.
create or replace function public.leads_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.lead_activities (lead_id, kind, body, created_by)
    values (
      new.id,
      'status_change',
      'Status changed from ' || old.status::text || ' to ' || new.status::text
        || case when new.status = 'lost' then ': ' || coalesce(new.lost_reason, '') else '' end,
      auth.uid()
    );
  elsif tg_op = 'INSERT' then
    insert into public.lead_activities (lead_id, kind, body, created_by)
    values (new.id, 'system', 'Enquiry received (' || new.source::text || ')', auth.uid());
  end if;
  return null;
end;
$$;

create trigger leads_after_write after insert or update on public.leads
  for each row execute function public.leads_after_write();

-- ---------------------------------------------------------------------------
-- Rate limits for the public enquiry endpoint (service role only; hashed keys)
-- ---------------------------------------------------------------------------
create table public.enquiry_rate_limits (
  id bigint generated always as identity primary key,
  bucket text not null check (bucket in ('ip', 'phone')),
  key_hash text not null check (length(key_hash) between 16 and 128),
  created_at timestamptz not null default now()
);
create index enquiry_rate_limits_lookup_idx on public.enquiry_rate_limits (bucket, key_hash, created_at desc);
