-- =============================================================================
-- APEX: 0600 treatment packages and session tracking
--   * patient_packages.sessions_used is derived from package_sessions (trigger);
--   * a session is consumed automatically when an appointment linked to the
--     package (appointments.patient_package_id) is completed;
--   * extending expiry / changing sessions / cancelling is admin-only.
-- =============================================================================

create table public.packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  service_id uuid references public.services (id),
  sessions_count integer not null check (sessions_count between 1 and 100),
  price numeric(12, 2) not null check (price >= 0),
  validity_days integer check (validity_days is null or validity_days between 1 and 3650),
  gst_rate numeric(5, 2) not null default 0 check (gst_rate in (0, 5, 12, 18, 28)),
  description text check (description is null or length(description) <= 1000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index packages_name_key on public.packages (lower(name));

create trigger packages_updated_at before update on public.packages
  for each row execute function public.set_updated_at();
create trigger packages_audit after insert or update or delete on public.packages
  for each row execute function public.audit_row();

alter table public.invoice_items
  add constraint invoice_items_package_id_fkey foreign key (package_id) references public.packages (id);

create table public.patient_packages (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.patients (id),
  package_id uuid not null references public.packages (id),
  invoice_id uuid references public.invoices (id),
  sessions_total integer not null check (sessions_total between 1 and 100),
  sessions_used integer not null default 0 check (sessions_used >= 0),
  purchased_on date not null default public.clinic_today(),
  expires_on date,
  status public.patient_package_status not null default 'active',
  notes text check (notes is null or length(notes) <= 1000),
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint patient_packages_used_le_total check (sessions_used <= sessions_total),
  constraint patient_packages_expiry_after_purchase check (expires_on is null or expires_on >= purchased_on)
);
create index patient_packages_patient_idx on public.patient_packages (patient_id, status);
create index patient_packages_expiry_idx on public.patient_packages (expires_on) where status = 'active';

create table public.package_sessions (
  id uuid primary key default gen_random_uuid(),
  patient_package_id uuid not null references public.patient_packages (id),
  appointment_id uuid unique references public.appointments (id),
  used_on date not null default public.clinic_today(),
  notes text check (notes is null or length(notes) <= 500),
  recorded_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);
create index package_sessions_pp_idx on public.package_sessions (patient_package_id);

alter table public.appointments
  add column patient_package_id uuid references public.patient_packages (id);
create index appointments_patient_package_idx on public.appointments (patient_package_id) where patient_package_id is not null;

create or replace function public.patient_packages_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pkg record;
  v_used integer;
begin
  if tg_op = 'INSERT' then
    select p.sessions_count, p.validity_days, p.is_active into pkg from public.packages p where p.id = new.package_id;
    if not found then
      raise exception 'Package not found' using errcode = '23503';
    end if;
    if not pkg.is_active then
      raise exception 'This package is no longer sold' using errcode = '23514', hint = 'package_inactive';
    end if;
    if new.sessions_total is null or not (public.is_admin() or public.is_privileged_context()) then
      new.sessions_total := pkg.sessions_count;
    end if;
    new.purchased_on := coalesce(new.purchased_on, public.clinic_today());
    if new.expires_on is null or not (public.is_admin() or public.is_privileged_context()) then
      new.expires_on := case when pkg.validity_days is null then null else new.purchased_on + pkg.validity_days end;
    end if;
    new.sessions_used := 0;
    new.status := 'active';
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
    return new;
  end if;

  new.id := old.id;
  new.package_id := old.package_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.purchased_on := old.purchased_on;
  if new.patient_id is distinct from old.patient_id and not public.is_privileged_context() then
    raise exception 'The patient of a package cannot be changed' using errcode = '42501';
  end if;
  if (new.sessions_total is distinct from old.sessions_total
      or new.expires_on is distinct from old.expires_on
      or (new.status = 'cancelled' and old.status <> 'cancelled')
      or (old.status = 'cancelled' and new.status <> 'cancelled'))
     and not (public.is_admin() or public.is_privileged_context()) then
    raise exception 'Only an owner or admin can extend, resize or cancel a package' using errcode = '42501', hint = 'admin_only';
  end if;
  if new.invoice_id is distinct from old.invoice_id and old.invoice_id is not null
     and not public.is_privileged_context() then
    raise exception 'The invoice of a package cannot be changed' using errcode = '42501';
  end if;

  select count(*) into v_used from public.package_sessions s where s.patient_package_id = old.id;
  new.sessions_used := v_used;
  if new.sessions_used > new.sessions_total then
    raise exception 'Sessions total cannot be below sessions already used' using errcode = '23514';
  end if;

  if new.status <> 'cancelled' then
    new.status := case
      when new.sessions_used >= new.sessions_total then 'completed'
      when new.expires_on is not null and new.expires_on < public.clinic_today() then 'expired'
      else 'active'
    end;
  end if;
  return new;
end;
$$;

create trigger patient_packages_before_write before insert or update on public.patient_packages
  for each row execute function public.patient_packages_before_write();
create trigger patient_packages_updated_at before update on public.patient_packages
  for each row execute function public.set_updated_at();
create trigger patient_packages_audit after insert or update or delete on public.patient_packages
  for each row execute function public.audit_row();

create or replace function public.package_sessions_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pp record;
  v_used integer;
  v_appt_patient uuid;
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.patient_package_id := old.patient_package_id;
    new.appointment_id := old.appointment_id;
    new.recorded_by := old.recorded_by;
    new.created_at := old.created_at;
    return new;
  end if;

  select p.patient_id, p.status, p.sessions_total, p.expires_on into pp
  from public.patient_packages p where p.id = new.patient_package_id for update;
  if not found then
    raise exception 'Package not found' using errcode = '23503';
  end if;
  if pp.status <> 'active' then
    raise exception 'This package is % and has no sessions available', pp.status
      using errcode = '23514', hint = 'package_not_active';
  end if;
  if pp.expires_on is not null and new.used_on > pp.expires_on then
    raise exception 'This package expired on %', to_char(pp.expires_on, 'DD Mon YYYY')
      using errcode = '23514', hint = 'package_expired';
  end if;
  select count(*) into v_used from public.package_sessions s where s.patient_package_id = new.patient_package_id;
  if v_used >= pp.sessions_total then
    raise exception 'All sessions of this package have been used' using errcode = '23514', hint = 'package_exhausted';
  end if;
  if new.appointment_id is not null then
    select a.patient_id into v_appt_patient from public.appointments a where a.id = new.appointment_id;
    if v_appt_patient is distinct from pp.patient_id then
      raise exception 'The appointment belongs to a different patient' using errcode = '23514';
    end if;
  end if;
  if auth.uid() is not null then
    new.recorded_by := auth.uid();
  end if;
  new.created_at := now();
  return new;
end;
$$;

create trigger package_sessions_before_write before insert or update on public.package_sessions
  for each row execute function public.package_sessions_before_write();
create trigger package_sessions_audit after insert or update or delete on public.package_sessions
  for each row execute function public.audit_row();

create or replace function public.touch_patient_package()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.patient_packages set updated_at = now()
  where id = case when tg_op = 'DELETE' then old.patient_package_id else new.patient_package_id end;
  return null;
end;
$$;

create trigger package_sessions_touch after insert or delete on public.package_sessions
  for each row execute function public.touch_patient_package();

-- Appointment <-> package link must be the same patient and an active package.
create or replace function public.appointments_check_package_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pp record;
  v_link_changed boolean;
begin
  if new.patient_package_id is null then
    return new;
  end if;
  v_link_changed := tg_op = 'INSERT' or new.patient_package_id is distinct from old.patient_package_id;
  -- re-validated on reschedule too: the visit must fall within the package validity
  if not v_link_changed and new.starts_at is not distinct from old.starts_at then
    return new;
  end if;
  if tg_op = 'UPDATE' and v_link_changed and old.status in ('completed', 'cancelled', 'rejected', 'no_show') then
    raise exception 'The package of a closed appointment cannot be changed' using errcode = '23514';
  end if;
  select p.patient_id, p.status, p.expires_on into pp from public.patient_packages p where p.id = new.patient_package_id;
  if v_link_changed and (not found or pp.patient_id is distinct from new.patient_id) then
    raise exception 'The package belongs to a different patient' using errcode = '23514', hint = 'package_patient_mismatch';
  end if;
  if v_link_changed and pp.status <> 'active' then
    raise exception 'This package is % and cannot be used', pp.status using errcode = '23514', hint = 'package_not_active';
  end if;
  -- otherwise completing the visit would fail later (package_sessions refuses
  -- sessions after expiry) and block the dermatologist
  if pp.expires_on is not null and (new.starts_at at time zone 'Asia/Kolkata')::date > pp.expires_on then
    raise exception 'This package expires on %, before this appointment', to_char(pp.expires_on, 'DD Mon YYYY')
      using errcode = '23514', hint = 'package_expired';
  end if;
  return new;
end;
$$;

create trigger appointments_check_package_link before insert or update on public.appointments
  for each row execute function public.appointments_check_package_link();

-- Consume one session when a linked appointment is completed.
create or replace function public.appointments_consume_package()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed' and old.status <> 'completed' and new.patient_package_id is not null then
    insert into public.package_sessions (patient_package_id, appointment_id, used_on, recorded_by)
    values (
      new.patient_package_id,
      new.id,
      (new.starts_at at time zone 'Asia/Kolkata')::date,
      auth.uid()
    )
    on conflict (appointment_id) do nothing;
  end if;
  return null;
end;
$$;

create trigger appointments_consume_package after update on public.appointments
  for each row execute function public.appointments_consume_package();

-- A package is sold through sell_package(): the patient package and its invoice
-- line are created together. Keep the two consistent afterwards:
--   * deleting a draft invoice, or only its package line, releases the unused
--     patient package (otherwise the FK blocks the delete, or the package stays
--     usable without being billed); once a session was used the delete is refused;
--   * voiding the invoice cancels the patient packages sold on it (the sale did
--     not happen, so its sessions must not stay usable).
create or replace function public.release_patient_packages(p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if cardinality(coalesce(p_ids, '{}')) = 0 then
    return;
  end if;
  if exists (select 1 from public.package_sessions s where s.patient_package_id = any (p_ids)) then
    raise exception 'A session of this package has already been used; issue the invoice instead of removing the package'
      using errcode = '23514', hint = 'package_in_use';
  end if;
  update public.appointments set patient_package_id = null where patient_package_id = any (p_ids);
  delete from public.patient_packages where id = any (p_ids);
end;
$$;

create or replace function public.invoices_release_packages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- invoices_before_write (fires first) already refuses deleting a non-draft
  perform public.release_patient_packages(array(
    select pp.id from public.patient_packages pp where pp.invoice_id = old.id
  ));
  return old;
end;
$$;

drop trigger if exists invoices_release_packages on public.invoices;
create trigger invoices_release_packages before delete on public.invoices
  for each row execute function public.invoices_release_packages();

create or replace function public.invoice_items_release_package()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_excess integer;
begin
  if old.kind <> 'package' or old.package_id is null then
    return null;
  end if;
  -- Lines and patient packages are not linked one-to-one (a package line may be
  -- added to a draft before it is sold), so release only the packages that no
  -- longer have a line: (sold, not cancelled) minus (remaining lines).
  select count(*) - (select count(*) from public.invoice_items i
                      where i.invoice_id = old.invoice_id and i.kind = 'package' and i.package_id = old.package_id)
    into v_excess
  from public.patient_packages pp
  where pp.invoice_id = old.invoice_id and pp.package_id = old.package_id and pp.status <> 'cancelled';
  if v_excess > 0 then
    -- unused packages first, newest first
    perform public.release_patient_packages(array(
      select pp.id from public.patient_packages pp
       where pp.invoice_id = old.invoice_id and pp.package_id = old.package_id and pp.status <> 'cancelled'
       order by (exists (select 1 from public.package_sessions s where s.patient_package_id = pp.id)), pp.created_at desc
       limit v_excess
    ));
  end if;
  return null;
end;
$$;

drop trigger if exists invoice_items_release_package on public.invoice_items;
create trigger invoice_items_release_package after delete on public.invoice_items
  for each row execute function public.invoice_items_release_package();

create or replace function public.invoices_cancel_packages()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'void' and old.status <> 'void' then
    update public.patient_packages
       set status = 'cancelled',
           notes = left(coalesce(notes || E'\n', '') || 'Cancelled: invoice ' || coalesce(new.invoice_no, '(draft)') || ' was voided', 1000)
     where invoice_id = new.id and status <> 'cancelled';
  end if;
  return null;
end;
$$;

drop trigger if exists invoices_cancel_packages on public.invoices;
create trigger invoices_cancel_packages after update of status on public.invoices
  for each row execute function public.invoices_cancel_packages();

-- A cancelled package is unlinked from upcoming / in-progress visits; otherwise
-- completing such a visit would fail (no session can be taken from a cancelled
-- package) and block the dermatologist.
create or replace function public.patient_packages_unlink_open_appointments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    update public.appointments set patient_package_id = null
     where patient_package_id = new.id
       and status in ('requested', 'confirmed', 'checked_in', 'in_consultation');
  end if;
  return null;
end;
$$;

drop trigger if exists patient_packages_unlink_open_appointments on public.patient_packages;
create trigger patient_packages_unlink_open_appointments after update of status on public.patient_packages
  for each row execute function public.patient_packages_unlink_open_appointments();
