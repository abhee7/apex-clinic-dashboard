-- =============================================================================
-- APEX: 0400 consultations, addenda, prescriptions, medication favourites
-- Clinical data: dermatologists write their own; admins read (audited);
-- receptionists see finalised prescriptions only; nobody edits finalised records.
-- No AI generates diagnoses or prescriptions.
-- =============================================================================

create sequence public.rx_no_seq as bigint start 1;

create table public.consultations (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments (id),
  patient_id uuid not null references public.patients (id),
  dermatologist_id uuid not null references public.staff (id),
  status public.consultation_status not null default 'draft',
  chief_complaint text check (chief_complaint is null or length(chief_complaint) <= 1000),
  duration_of_concern text check (duration_of_concern is null or length(duration_of_concern) <= 200),
  concern_area public.concern_area,
  medical_history text check (medical_history is null or length(medical_history) <= 5000),
  allergies text check (allergies is null or length(allergies) <= 1000),
  examination text check (examination is null or length(examination) <= 5000),
  diagnosis text check (diagnosis is null or length(diagnosis) <= 2000),
  treatment_plan text check (treatment_plan is null or length(treatment_plan) <= 5000),
  follow_up_advice text check (follow_up_advice is null or length(follow_up_advice) <= 2000),
  follow_up_date date,
  clinical_notes text check (clinical_notes is null or length(clinical_notes) <= 10000),
  consulted_at timestamptz not null default now(),
  finalised_at timestamptz,
  finalised_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint consultations_final_stamped check (status = 'draft' or (finalised_at is not null and finalised_by is not null))
);
create index consultations_patient_idx on public.consultations (patient_id, consulted_at desc);
create index consultations_derm_idx on public.consultations (dermatologist_id, status);

create or replace function public.consultations_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  appt record;
begin
  if tg_op = 'DELETE' then
    if old.status = 'final' then
      raise exception 'A finalised consultation cannot be deleted' using errcode = '42501', hint = 'consultation_final';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    select a.patient_id, a.status, a.dermatologist_id into appt
    from public.appointments a where a.id = new.appointment_id;
    if not found then
      raise exception 'Appointment not found' using errcode = '23503';
    end if;
    if appt.status not in ('checked_in', 'in_consultation', 'completed') then
      raise exception 'A consultation can only be opened for a checked-in appointment'
        using errcode = '23514', hint = 'appointment_not_checked_in';
    end if;
    new.patient_id := appt.patient_id;
    if auth.uid() is not null then
      -- only the dermatologist the visit is booked with opens its consultation
      if appt.dermatologist_id is distinct from auth.uid() then
        raise exception 'This appointment is booked with another dermatologist'
          using errcode = '42501', hint = 'not_your_appointment';
      end if;
      new.dermatologist_id := auth.uid();
    end if;
    if new.status <> 'draft' then
      raise exception 'Consultations start as drafts; use finalise_consultation()' using errcode = '23514';
    end if;
    new.finalised_at := null;
    new.finalised_by := null;
    new.created_at := now();
    return new;
  end if;

  -- UPDATE
  if old.status = 'final' then
    -- merge_patients may re-point patient_id (privileged, nothing else changes)
    if public.is_privileged_context()
       and (to_jsonb(new) - array['patient_id', 'updated_at']) = (to_jsonb(old) - array['patient_id', 'updated_at']) then
      return new;
    end if;
    raise exception 'This consultation is finalised and cannot be edited; add an addendum instead'
      using errcode = '42501', hint = 'consultation_final';
  end if;

  new.id := old.id;
  new.appointment_id := old.appointment_id;
  new.dermatologist_id := old.dermatologist_id;
  new.created_at := old.created_at;
  if not public.is_privileged_context() then
    new.patient_id := old.patient_id;
  end if;

  if new.status = 'final' then
    if nullif(trim(new.chief_complaint), '') is null then
      raise exception 'Chief complaint is required before finalising' using errcode = '23514', hint = 'chief_complaint_required';
    end if;
    if auth.uid() is not null and auth.uid() <> old.dermatologist_id then
      raise exception 'Only the authoring dermatologist can finalise this consultation' using errcode = '42501';
    end if;
    new.finalised_at := now();
    new.finalised_by := coalesce(auth.uid(), old.dermatologist_id);
  else
    new.finalised_at := null;
    new.finalised_by := null;
  end if;
  return new;
end;
$$;

create trigger consultations_before_write before insert or update or delete on public.consultations
  for each row execute function public.consultations_before_write();
create trigger consultations_updated_at before update on public.consultations
  for each row execute function public.set_updated_at();
create trigger consultations_audit after insert or update or delete on public.consultations
  for each row execute function public.audit_row();

create table public.consultation_addenda (
  id uuid primary key default gen_random_uuid(),
  consultation_id uuid not null references public.consultations (id),
  body text not null check (length(trim(body)) between 1 and 5000),
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);
create index consultation_addenda_idx on public.consultation_addenda (consultation_id, created_at);

create or replace function public.consultation_addenda_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_privileged_context() and not public.is_clinical() then
    raise exception 'Only dermatologists can add addenda' using errcode = '42501', hint = 'forbidden';
  end if;
  if not exists (select 1 from public.consultations c where c.id = new.consultation_id and c.status = 'final') then
    raise exception 'Addenda can only be added to finalised consultations (edit the draft instead)'
      using errcode = '23514', hint = 'consultation_not_final';
  end if;
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  new.created_at := now();
  return new;
end;
$$;

create trigger consultation_addenda_before_insert before insert on public.consultation_addenda
  for each row execute function public.consultation_addenda_before_insert();
create trigger consultation_addenda_append_only before update or delete on public.consultation_addenda
  for each row execute function public.reject_modification('Consultation addenda');
create trigger consultation_addenda_audit after insert on public.consultation_addenda
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Prescriptions
-- ---------------------------------------------------------------------------
create table public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  rx_no text unique,                    -- assigned when finalised
  patient_id uuid not null references public.patients (id),
  consultation_id uuid references public.consultations (id),
  dermatologist_id uuid not null references public.staff (id),
  status public.prescription_status not null default 'draft',
  diagnosis text check (diagnosis is null or length(diagnosis) <= 2000),
  general_instructions text check (general_instructions is null or length(general_instructions) <= 5000),
  follow_up_advice text check (follow_up_advice is null or length(follow_up_advice) <= 2000),
  follow_up_date date,
  replaces_id uuid references public.prescriptions (id),
  finalised_at timestamptz,
  voided_at timestamptz,
  voided_by uuid references public.staff (id),
  voided_reason text check (voided_reason is null or length(voided_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint prescriptions_final_numbered check (status = 'draft' or (rx_no is not null and finalised_at is not null)),
  constraint prescriptions_void_reason check (status <> 'void' or nullif(trim(voided_reason), '') is not null)
);
create index prescriptions_patient_idx on public.prescriptions (patient_id, created_at desc);
create index prescriptions_consultation_idx on public.prescriptions (consultation_id);
create unique index prescriptions_single_replacement on public.prescriptions (replaces_id) where replaces_id is not null;

create table public.prescription_items (
  id uuid primary key default gen_random_uuid(),
  prescription_id uuid not null references public.prescriptions (id) on delete cascade,
  position smallint not null default 1 check (position between 1 and 100),
  medication_name text not null check (length(trim(medication_name)) between 1 and 200),
  strength text check (strength is null or length(strength) <= 100),
  dosage text check (dosage is null or length(dosage) <= 200),
  frequency text check (frequency is null or length(frequency) <= 200),
  duration text check (duration is null or length(duration) <= 100),
  route public.medication_route not null default 'topical',
  instructions text check (instructions is null or length(instructions) <= 1000),
  created_at timestamptz not null default now()
);
create index prescription_items_rx_idx on public.prescription_items (prescription_id, position);

create or replace function public.prescriptions_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient uuid;
  v_replaced record;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Only draft prescriptions can be deleted; void it instead' using errcode = '42501', hint = 'prescription_final';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Prescriptions start as drafts; use finalise_prescription()' using errcode = '23514';
    end if;
    if auth.uid() is not null then
      new.dermatologist_id := auth.uid();
    end if;
    if new.consultation_id is not null then
      select c.patient_id into v_patient from public.consultations c where c.id = new.consultation_id;
      if not found then
        raise exception 'Consultation not found' using errcode = '23503';
      end if;
      new.patient_id := v_patient;
    end if;
    if new.replaces_id is not null then
      select p.status, p.patient_id into v_replaced from public.prescriptions p where p.id = new.replaces_id;
      if not found or v_replaced.status <> 'void' or v_replaced.patient_id <> new.patient_id then
        raise exception 'A replacement must reference a voided prescription of the same patient'
          using errcode = '23514', hint = 'invalid_replacement';
      end if;
    end if;
    new.rx_no := null;
    new.finalised_at := null;
    new.voided_at := null;
    new.voided_by := null;
    new.voided_reason := null;
    new.created_at := now();
    return new;
  end if;

  -- UPDATE
  if old.status <> 'draft'
     and public.is_privileged_context()
     and (to_jsonb(new) - array['patient_id', 'updated_at']) = (to_jsonb(old) - array['patient_id', 'updated_at']) then
    return new;  -- merge_patients re-pointing
  end if;

  if old.status = 'void' then
    raise exception 'This prescription is void and cannot be changed' using errcode = '42501', hint = 'prescription_void';
  end if;

  if old.status = 'final' then
    if new.status <> 'void'
       or (to_jsonb(new) - array['status', 'voided_reason', 'voided_at', 'voided_by', 'updated_at'])
          is distinct from (to_jsonb(old) - array['status', 'voided_reason', 'voided_at', 'voided_by', 'updated_at']) then
      raise exception 'This prescription is finalised; void it and issue a new version instead'
        using errcode = '42501', hint = 'prescription_final';
    end if;
    if nullif(trim(new.voided_reason), '') is null then
      raise exception 'A reason is required to void a prescription' using errcode = '23514', hint = 'reason_required';
    end if;
    new.voided_at := now();
    new.voided_by := auth.uid();
    return new;
  end if;

  -- draft
  new.id := old.id;
  new.dermatologist_id := old.dermatologist_id;
  new.created_at := old.created_at;
  new.consultation_id := old.consultation_id;
  new.patient_id := old.patient_id;
  new.replaces_id := old.replaces_id;
  new.voided_at := null;
  new.voided_by := null;
  if new.status = 'void' then
    raise exception 'Draft prescriptions are deleted, not voided' using errcode = '23514', hint = 'invalid_status_transition';
  elsif new.status = 'final' then
    if not exists (select 1 from public.prescription_items i where i.prescription_id = old.id) then
      raise exception 'Add at least one medicine before finalising' using errcode = '23514', hint = 'prescription_empty';
    end if;
    if auth.uid() is not null and auth.uid() <> old.dermatologist_id then
      raise exception 'Only the prescribing dermatologist can finalise this prescription' using errcode = '42501';
    end if;
    new.rx_no := public.format_human_no('RX', nextval('public.rx_no_seq'));
    new.finalised_at := now();
  else
    new.rx_no := null;
    new.finalised_at := null;
  end if;
  return new;
end;
$$;

create trigger prescriptions_before_write before insert or update or delete on public.prescriptions
  for each row execute function public.prescriptions_before_write();
create trigger prescriptions_updated_at before update on public.prescriptions
  for each row execute function public.set_updated_at();
create trigger prescriptions_audit after insert or update or delete on public.prescriptions
  for each row execute function public.audit_row();

-- Items may only change while the parent prescription is a draft.
create or replace function public.prescription_items_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.prescription_status;
  v_parent uuid := case when tg_op = 'DELETE' then old.prescription_id else new.prescription_id end;
begin
  select p.status into v_status from public.prescriptions p where p.id = v_parent;
  -- cascading delete of a draft parent: parent row is already gone
  if v_status is null and tg_op = 'DELETE' then
    return old;
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'Medicines can only be changed while the prescription is a draft'
      using errcode = '42501', hint = 'prescription_final';
  end if;
  if tg_op = 'UPDATE' and new.prescription_id <> old.prescription_id then
    raise exception 'Items cannot be moved between prescriptions' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger prescription_items_guard before insert or update or delete on public.prescription_items
  for each row execute function public.prescription_items_guard();
create trigger prescription_items_audit after insert or update or delete on public.prescription_items
  for each row execute function public.audit_row();

create table public.medication_favourites (
  id uuid primary key default gen_random_uuid(),
  dermatologist_id uuid not null references public.staff (id) on delete cascade,
  medication_name text not null check (length(trim(medication_name)) between 1 and 200),
  strength text check (strength is null or length(strength) <= 100),
  dosage text check (dosage is null or length(dosage) <= 200),
  frequency text check (frequency is null or length(frequency) <= 200),
  duration text check (duration is null or length(duration) <= 100),
  route public.medication_route not null default 'topical',
  instructions text check (instructions is null or length(instructions) <= 1000),
  created_at timestamptz not null default now()
);
create index medication_favourites_derm_idx on public.medication_favourites (dermatologist_id, medication_name);

create or replace function public.medication_favourites_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.dermatologist_id := auth.uid();
    end if;
  else
    new.dermatologist_id := old.dermatologist_id;
  end if;
  return new;
end;
$$;

create trigger medication_favourites_owner before insert or update on public.medication_favourites
  for each row execute function public.medication_favourites_owner();
