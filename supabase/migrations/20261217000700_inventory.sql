-- =============================================================================
-- APEX: 0700 inventory: suppliers, items, batches, stock movements
--   * stock lives in batches; on-hand = sum(movements) per batch;
--   * a movement that would make a batch negative is rejected (row-locked);
--   * movements are append-only (corrections are adjustments).
-- =============================================================================

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  phone text check (phone is null or length(phone) <= 20),
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  notes text check (notes is null or length(notes) <= 1000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger suppliers_updated_at before update on public.suppliers
  for each row execute function public.set_updated_at();

create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  sku text not null check (sku ~ '^[A-Za-z0-9._/-]{1,40}$'),
  name text not null check (length(trim(name)) between 1 and 160),
  category public.inventory_category not null,
  unit text not null default 'unit' check (length(unit) between 1 and 20),
  reorder_level numeric(12, 2) not null default 0 check (reorder_level >= 0),
  sale_price numeric(12, 2) check (sale_price is null or sale_price >= 0),
  gst_rate numeric(5, 2) not null default 0 check (gst_rate in (0, 5, 12, 18, 28)),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index inventory_items_sku_key on public.inventory_items (upper(sku));
create trigger inventory_items_updated_at before update on public.inventory_items
  for each row execute function public.set_updated_at();

alter table public.invoice_items
  add constraint invoice_items_inventory_item_id_fkey foreign key (inventory_item_id) references public.inventory_items (id);

create table public.stock_batches (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id),
  batch_no text not null check (length(trim(batch_no)) between 1 and 60),
  expiry_date date,
  supplier_id uuid references public.suppliers (id),
  unit_cost numeric(12, 2) not null default 0 check (unit_cost >= 0),
  received_on date not null default public.clinic_today(),
  created_at timestamptz not null default now(),
  unique (item_id, batch_no)
);
create index stock_batches_item_idx on public.stock_batches (item_id, expiry_date);

create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id),
  batch_id uuid not null references public.stock_batches (id),
  qty numeric(12, 2) not null check (qty <> 0),   -- + in / - out
  reason public.stock_reason not null,
  invoice_item_id uuid references public.invoice_items (id) on delete set null,
  appointment_id uuid references public.appointments (id),
  note text check (note is null or length(note) <= 500),
  moved_by uuid references public.staff (id),
  moved_at timestamptz not null default now(),
  constraint stock_movements_sign check (
    (reason = 'purchase' and qty > 0)
    or (reason in ('sale', 'consumption', 'expired') and qty < 0)
    or reason in ('adjustment', 'return')
  )
);
create index stock_movements_batch_idx on public.stock_movements (batch_id);
create index stock_movements_item_idx on public.stock_movements (item_id, moved_at desc);

create or replace function public.stock_movements_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item uuid;
  v_on_hand numeric(12, 2);
begin
  if not public.is_privileged_context() and not public.is_staff() then
    raise exception 'Not allowed' using errcode = '42501', hint = 'forbidden';
  end if;
  -- lock the batch so concurrent stock-outs are serialised
  select b.item_id into v_item from public.stock_batches b where b.id = new.batch_id for update;
  if not found then
    raise exception 'Batch not found' using errcode = '23503';
  end if;
  if new.item_id is not null and new.item_id <> v_item then
    raise exception 'The batch belongs to a different item' using errcode = '23514';
  end if;
  new.item_id := v_item;
  select coalesce(sum(m.qty), 0) into v_on_hand from public.stock_movements m where m.batch_id = new.batch_id;
  if v_on_hand + new.qty < 0 then
    raise exception 'Insufficient stock in batch (on hand %, requested %)', v_on_hand, -new.qty
      using errcode = '23514', hint = 'stock_negative';
  end if;
  if auth.uid() is not null then
    new.moved_by := auth.uid();
  end if;
  new.moved_at := now();
  return new;
end;
$$;

create trigger stock_movements_before_insert before insert on public.stock_movements
  for each row execute function public.stock_movements_before_insert();
create trigger stock_movements_append_only before update or delete on public.stock_movements
  for each row execute function public.reject_modification('Stock movement');
create trigger stock_movements_audit after insert on public.stock_movements
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- Invoice <-> stock, in the same transaction as the invoice change:
--   * issuing an invoice (draft -> issued/paid) deducts every product line
--     first-expiry-first-out from unexpired batches (reason 'sale',
--     invoice_item_id set, moved_by = caller); a shortage raises hint
--     'insufficient_stock' and the whole issue rolls back (number included);
--     lines that already have sale movements are skipped (idempotent);
--   * voiding an issued invoice returns the net sold quantity to the same
--     batches (reason 'return'). Refunds alone do not move stock.
-- ---------------------------------------------------------------------------
create or replace function public.invoices_stock_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  li record;
  b record;
  v_need numeric;
  v_take numeric;
  v_on numeric;
begin
  if old.status = 'draft' and new.status not in ('draft', 'void') then
    for li in
      select ii.id, ii.inventory_item_id, ii.qty, it.name
      from public.invoice_items ii
      join public.inventory_items it on it.id = ii.inventory_item_id
      where ii.invoice_id = new.id
        and ii.kind = 'product'
        and not exists (
          select 1 from public.stock_movements m where m.invoice_item_id = ii.id and m.reason = 'sale'
        )
      order by ii.created_at, ii.id
    loop
      v_need := li.qty;
      for b in
        select sb.id
        from public.stock_batches sb
        where sb.item_id = li.inventory_item_id
          and (sb.expiry_date is null or sb.expiry_date >= public.clinic_today())
        order by sb.expiry_date nulls last, sb.batch_no
        for update
      loop
        exit when v_need <= 0;
        select coalesce(sum(m.qty), 0) into v_on from public.stock_movements m where m.batch_id = b.id;
        continue when v_on <= 0;
        v_take := least(v_need, v_on);
        insert into public.stock_movements (item_id, batch_id, qty, reason, invoice_item_id, note)
        values (li.inventory_item_id, b.id, -v_take, 'sale', li.id, 'Invoice ' || coalesce(new.invoice_no, ''));
        v_need := v_need - v_take;
      end loop;
      if v_need > 0 then
        raise exception 'Insufficient stock for % (short by % %)', li.name, v_need,
          (select i.unit from public.inventory_items i where i.id = li.inventory_item_id)
          using errcode = '23514', hint = 'insufficient_stock';
      end if;
    end loop;

  elsif new.status = 'void' and old.status <> 'void' then
    insert into public.stock_movements (item_id, batch_id, qty, reason, invoice_item_id, note)
    select m.item_id, m.batch_id, -sum(m.qty), 'return', m.invoice_item_id,
           'Void of invoice ' || coalesce(new.invoice_no, '')
    from public.stock_movements m
    join public.invoice_items ii on ii.id = m.invoice_item_id
    where ii.invoice_id = new.id and m.reason in ('sale', 'return')
    group by m.item_id, m.batch_id, m.invoice_item_id
    having sum(m.qty) < 0;
  end if;
  return null;
end;
$$;

create trigger invoices_stock_sync after update of status on public.invoices
  for each row execute function public.invoices_stock_sync();

-- On-hand quantity per batch (RLS of the caller applies).
create view public.stock_on_hand with (security_invoker = true) as
  select
    i.id as item_id,
    i.sku,
    i.name as item_name,
    i.category,
    i.unit,
    b.id as batch_id,
    b.batch_no,
    b.expiry_date,
    b.unit_cost,
    coalesce(sum(m.qty), 0)::numeric(12, 2) as qty_on_hand
  from public.stock_batches b
  join public.inventory_items i on i.id = b.item_id
  left join public.stock_movements m on m.batch_id = b.id
  group by i.id, b.id;

-- Active items whose total on-hand quantity is at or below the reorder level.
create view public.inventory_low_stock with (security_invoker = true) as
  select
    i.id as item_id,
    i.sku,
    i.name,
    i.category,
    i.unit,
    coalesce(sum(m.qty), 0)::numeric(12, 2) as on_hand,
    i.reorder_level
  from public.inventory_items i
  left join public.stock_movements m on m.item_id = i.id
  where i.is_active
  group by i.id
  having coalesce(sum(m.qty), 0) <= i.reorder_level;
