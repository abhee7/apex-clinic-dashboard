-- =============================================================================
-- APEX: 0500 invoices, invoice items, payments, refunds
-- Money rules:
--   * prices are GST-exclusive; line tax = round(line net * gst_rate / 100, 2);
--   * totals, amount_paid, amount_refunded and status are always DERIVED in the
--     BEFORE trigger from items/payments/refunds; client-supplied values are ignored;
--   * invoice numbers are assigned on issue, gapless per Indian financial year
--     (e.g. APX/2026-27/0001);
--   * issued invoices are immutable apart from payments, refunds and (admin) void;
--   * payments and refunds are append-only.
-- =============================================================================

create table public.invoice_counters (
  financial_year text primary key check (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
  last_no integer not null default 0
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text unique,
  patient_id uuid not null references public.patients (id),
  appointment_id uuid references public.appointments (id),
  status public.invoice_status not null default 'draft',
  issue_date date,
  subtotal numeric(12, 2) not null default 0,
  discount numeric(12, 2) not null default 0,
  tax_total numeric(12, 2) not null default 0,
  total numeric(12, 2) not null default 0,
  amount_paid numeric(12, 2) not null default 0,
  amount_refunded numeric(12, 2) not null default 0,
  notes text check (notes is null or length(notes) <= 1000),
  created_by uuid references public.staff (id),
  issued_at timestamptz,
  issued_by uuid references public.staff (id),
  voided_at timestamptz,
  voided_by uuid references public.staff (id),
  void_reason text check (void_reason is null or length(void_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invoices_issued_numbered check (status in ('draft', 'void') or (invoice_no is not null and issue_date is not null)),
  constraint invoices_void_reason check (status <> 'void' or nullif(trim(void_reason), '') is not null),
  constraint invoices_amounts_non_negative check (subtotal >= 0 and discount >= 0 and tax_total >= 0 and total >= 0 and amount_paid >= 0 and amount_refunded >= 0)
);
create index invoices_patient_idx on public.invoices (patient_id, created_at desc);
create index invoices_status_idx on public.invoices (status, issue_date);
create index invoices_appointment_idx on public.invoices (appointment_id);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete cascade,
  kind public.invoice_item_kind not null default 'service',
  service_id uuid references public.services (id),
  package_id uuid,                -- FK added in 0600 (packages)
  inventory_item_id uuid,         -- FK added in 0700 (inventory)
  description text not null default '' check (length(description) <= 300),
  qty numeric(10, 2) not null default 1 check (qty > 0),
  -- omitted -> filled from the service/package/product catalogue by trigger
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  discount numeric(12, 2) not null default 0 check (discount >= 0),
  gst_rate numeric(5, 2) not null default 0 check (gst_rate in (0, 5, 12, 18, 28)),
  line_total numeric(12, 2) not null default 0,   -- qty * unit_price - discount (pre-tax)
  tax_amount numeric(12, 2) not null default 0,
  created_at timestamptz not null default now(),
  constraint invoice_items_discount_le_amount check (discount <= qty * unit_price),
  constraint invoice_items_kind_ref check (
    (kind <> 'service' or service_id is not null)
    and (kind <> 'package' or package_id is not null)
    and (kind <> 'product' or inventory_item_id is not null)
  )
);
create index invoice_items_invoice_idx on public.invoice_items (invoice_id);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  amount numeric(12, 2) not null check (amount > 0),
  method public.payment_method not null,
  reference text check (reference is null or length(reference) <= 120),
  received_at timestamptz not null default now(),
  received_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_received_idx on public.payments (received_at);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id),
  payment_id uuid not null references public.payments (id),
  amount numeric(12, 2) not null check (amount > 0),
  method public.payment_method not null,
  reason text not null check (length(trim(reason)) between 1 and 500),
  approved_by uuid references public.staff (id),
  created_at timestamptz not null default now()
);
create index refunds_invoice_idx on public.refunds (invoice_id);
create index refunds_created_idx on public.refunds (created_at);

-- Next gapless invoice number for the financial year of p_date (row-locked).
create or replace function public.next_invoice_no(p_date date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  fy text := public.financial_year(p_date);
  n integer;
  prefix text;
begin
  insert into public.invoice_counters as c (financial_year, last_no)
  values (fy, 1)
  on conflict (financial_year) do update set last_no = c.last_no + 1
  returning c.last_no into n;
  select cs.invoice_prefix into prefix from public.clinic_settings cs where cs.id;
  return coalesce(prefix, 'APX') || '/' || fy || '/' || lpad(n::text, 4, '0');
end;
$$;

-- Derives every computed invoice column and enforces lifecycle rules.
create or replace function public.invoices_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_paid numeric(12, 2);
  v_refunded numeric(12, 2);
  v_net numeric(12, 2);
  v_items integer;
  v_derived constant text[] := array['status', 'subtotal', 'discount', 'tax_total', 'total', 'amount_paid', 'amount_refunded',
                                     'updated_at', 'void_reason', 'voided_at', 'voided_by'];
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Only draft invoices can be deleted' using errcode = '42501', hint = 'invoice_issued';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'Invoices are created as drafts; use issue_invoice()' using errcode = '23514';
    end if;
    new.invoice_no := null;
    new.issue_date := null;
    new.issued_at := null;
    new.issued_by := null;
    new.voided_at := null;
    new.voided_by := null;
    new.void_reason := null;
    new.subtotal := 0; new.discount := 0; new.tax_total := 0; new.total := 0;
    new.amount_paid := 0; new.amount_refunded := 0;
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.created_at := now();
    return new;
  end if;

  -- UPDATE ------------------------------------------------------------------
  new.id := old.id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;

  if old.status = 'void' then
    if public.is_privileged_context()
       and (to_jsonb(new) - array['patient_id', 'updated_at']) = (to_jsonb(old) - array['patient_id', 'updated_at']) then
      return new;
    end if;
    raise exception 'This invoice is void and cannot be changed' using errcode = '42501', hint = 'invoice_void';
  end if;

  if old.status <> 'draft' then
    -- Issued: nothing but derived columns may change (plus patient_id in a merge,
    -- plus an explicit admin void).
    if (to_jsonb(new) - v_derived - case when public.is_privileged_context() then 'patient_id' else '' end)
       is distinct from
       (to_jsonb(old) - v_derived - case when public.is_privileged_context() then 'patient_id' else '' end) then
      raise exception 'Issued invoices cannot be edited; record a payment, refund or void it'
        using errcode = '42501', hint = 'invoice_issued';
    end if;
  else
    -- Draft: number/issue columns are system-managed.
    new.invoice_no := old.invoice_no;
    new.issue_date := old.issue_date;
    new.issued_at := old.issued_at;
    new.issued_by := old.issued_by;
  end if;

  -- totals always come from the items
  select count(*),
         coalesce(sum(i.qty * i.unit_price), 0),
         coalesce(sum(i.discount), 0),
         coalesce(sum(i.tax_amount), 0)
    into v_items, new.subtotal, new.discount, new.tax_total
  from public.invoice_items i where i.invoice_id = old.id;
  new.total := new.subtotal - new.discount + new.tax_total;

  select coalesce(sum(p.amount), 0) into v_paid from public.payments p where p.invoice_id = old.id;
  select coalesce(sum(r.amount), 0) into v_refunded from public.refunds r where r.invoice_id = old.id;
  new.amount_paid := v_paid;
  new.amount_refunded := v_refunded;
  v_net := v_paid - v_refunded;

  if new.status = 'void' and old.status <> 'void' then
    if not public.is_admin() and not public.is_privileged_context() then
      raise exception 'Only an owner or admin can void an invoice' using errcode = '42501', hint = 'admin_only';
    end if;
    if v_net > 0 then
      raise exception 'Refund the payments before voiding this invoice' using errcode = '23514', hint = 'invoice_has_payments';
    end if;
    if nullif(trim(new.void_reason), '') is null then
      raise exception 'A reason is required to void an invoice' using errcode = '23514', hint = 'reason_required';
    end if;
    new.voided_at := now();
    new.voided_by := auth.uid();
    return new;
  end if;
  new.void_reason := old.void_reason;
  new.voided_at := old.voided_at;
  new.voided_by := old.voided_by;

  if old.status = 'draft' then
    if new.status = 'draft' then
      return new;
    elsif new.status <> 'issued' then
      raise exception 'A draft invoice can only be issued or voided' using errcode = '23514', hint = 'invalid_status_transition';
    end if;
    -- issuing
    if v_items = 0 then
      raise exception 'Add at least one line before issuing' using errcode = '23514', hint = 'invoice_empty';
    end if;
    new.issue_date := public.clinic_today();
    new.invoice_no := public.next_invoice_no(new.issue_date);
    new.issued_at := now();
    new.issued_by := auth.uid();
  end if;

  new.status := case
    when v_refunded > 0 and v_net <= 0 then 'refunded'
    when v_net >= new.total then 'paid'
    when v_net > 0 then 'partially_paid'
    else 'issued'
  end;
  return new;
end;
$$;

create trigger invoices_before_write before insert or update or delete on public.invoices
  for each row execute function public.invoices_before_write();
create trigger invoices_updated_at before update on public.invoices
  for each row execute function public.set_updated_at();
create trigger invoices_audit after insert or update or delete on public.invoices
  for each row execute function public.audit_row();

-- Items: only on drafts; computes line_total/tax; fills price/description
-- from the catalogue when omitted.
create or replace function public.invoice_items_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.invoice_status;
  v_parent uuid := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
  v_name text;
begin
  select i.status into v_status from public.invoices i where i.id = v_parent for update;
  if tg_op = 'DELETE' then
    if v_status is null then
      return old;  -- cascading delete of a draft invoice
    end if;
    if v_status <> 'draft' then
      raise exception 'Lines of an issued invoice cannot be changed' using errcode = '42501', hint = 'invoice_issued';
    end if;
    return old;
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'Lines of an issued invoice cannot be changed' using errcode = '42501', hint = 'invoice_issued';
  end if;
  if tg_op = 'UPDATE' and new.invoice_id <> old.invoice_id then
    raise exception 'Lines cannot be moved between invoices' using errcode = '42501';
  end if;

  -- catalogue defaults (tables in later migrations are resolved at run time)
  if new.kind = 'service' and new.service_id is not null then
    select s.name, coalesce(new.unit_price, s.default_price) into v_name, new.unit_price
    from public.services s where s.id = new.service_id;
  elsif new.kind = 'package' and new.package_id is not null then
    select p.name, coalesce(new.unit_price, p.price) into v_name, new.unit_price
    from public.packages p where p.id = new.package_id;
  elsif new.kind = 'product' and new.inventory_item_id is not null then
    select i.name, coalesce(new.unit_price, i.sale_price) into v_name, new.unit_price
    from public.inventory_items i where i.id = new.inventory_item_id;
  end if;
  if new.unit_price is null then
    raise exception 'Enter a price for this line (no catalogue price is set)' using errcode = '23502', hint = 'price_required';
  end if;
  if nullif(trim(new.description), '') is null then
    new.description := coalesce(v_name, initcap(new.kind::text));
  end if;

  new.line_total := round(new.qty * new.unit_price - new.discount, 2);
  new.tax_amount := round(new.line_total * new.gst_rate / 100, 2);
  return new;
end;
$$;

create trigger invoice_items_before_write before insert or update or delete on public.invoice_items
  for each row execute function public.invoice_items_before_write();
create trigger invoice_items_audit after insert or update or delete on public.invoice_items
  for each row execute function public.audit_row();

-- Re-derives the parent invoice after any change to items/payments/refunds.
create or replace function public.touch_parent_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
begin
  update public.invoices set updated_at = now() where id = v_id;
  return null;
end;
$$;

create trigger invoice_items_touch after insert or update or delete on public.invoice_items
  for each row execute function public.touch_parent_invoice();

create or replace function public.payments_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv record;
  v_balance numeric(12, 2);
begin
  -- checked before the row lock below (RLS WITH CHECK runs after BEFORE triggers)
  if not public.is_privileged_context() and not public.has_role('owner', 'admin', 'receptionist') then
    raise exception 'You do not have permission to record payments' using errcode = '42501', hint = 'forbidden';
  end if;
  select i.status, i.total, i.amount_paid, i.amount_refunded into inv
  from public.invoices i where i.id = new.invoice_id for update;
  if not found then
    raise exception 'Invoice not found' using errcode = '23503';
  end if;
  if inv.status not in ('issued', 'partially_paid') then
    raise exception 'Payments can only be recorded against an issued, unpaid invoice (status: %)', inv.status
      using errcode = '23514', hint = 'invoice_not_payable';
  end if;
  v_balance := inv.total - (inv.amount_paid - inv.amount_refunded);
  if new.amount > v_balance then
    raise exception 'Payment of % exceeds the balance due of %', new.amount, v_balance
      using errcode = '23514', hint = 'overpayment';
  end if;
  if auth.uid() is not null then
    new.received_by := auth.uid();
  end if;
  new.received_at := coalesce(new.received_at, now());
  if new.received_at > now() + interval '5 minutes' then
    raise exception 'Payment time cannot be in the future' using errcode = '23514';
  end if;
  -- only owner/admin may back-date a payment to an earlier clinic day
  if not public.is_admin() and not public.is_privileged_context()
     and (new.received_at at time zone 'Asia/Kolkata')::date <> public.clinic_today() then
    raise exception 'Payments can only be recorded for today; ask an admin to record an earlier payment'
      using errcode = '23514', hint = 'payment_date_not_today';
  end if;
  new.created_at := now();
  return new;
end;
$$;

create trigger payments_before_insert before insert on public.payments
  for each row execute function public.payments_before_insert();
create trigger payments_append_only before update or delete on public.payments
  for each row execute function public.reject_modification('Payment');
create trigger payments_touch after insert on public.payments
  for each row execute function public.touch_parent_invoice();
create trigger payments_audit after insert on public.payments
  for each row execute function public.audit_row();

create or replace function public.refunds_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay record;
  v_already numeric(12, 2);
begin
  if not public.is_admin() and not public.is_privileged_context() then
    raise exception 'Only an owner or admin can record refunds' using errcode = '42501', hint = 'admin_only';
  end if;
  select p.invoice_id, p.amount into pay from public.payments p where p.id = new.payment_id;
  if not found then
    raise exception 'Payment not found' using errcode = '23503';
  end if;
  -- lock the invoice to serialise concurrent refunds
  perform 1 from public.invoices i where i.id = pay.invoice_id for update;
  new.invoice_id := pay.invoice_id;
  select coalesce(sum(r.amount), 0) into v_already from public.refunds r where r.payment_id = new.payment_id;
  if new.amount > pay.amount - v_already then
    raise exception 'Refund of % exceeds the refundable amount of %', new.amount, pay.amount - v_already
      using errcode = '23514', hint = 'refund_exceeds_payment';
  end if;
  if auth.uid() is not null then
    new.approved_by := auth.uid();
  end if;
  new.created_at := now();
  return new;
end;
$$;

create trigger refunds_before_insert before insert on public.refunds
  for each row execute function public.refunds_before_insert();
create trigger refunds_append_only before update or delete on public.refunds
  for each row execute function public.reject_modification('Refund');
create trigger refunds_touch after insert on public.refunds
  for each row execute function public.touch_parent_invoice();
create trigger refunds_audit after insert on public.refunds
  for each row execute function public.audit_row();
