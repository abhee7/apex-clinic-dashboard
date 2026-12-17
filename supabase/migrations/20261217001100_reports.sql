-- =============================================================================
-- APEX: 1100 reports and overview
-- Every figure is computed from real rows with the CALLER's rights
-- (SECURITY INVOKER), so RLS applies. Dates are clinic dates (Asia/Kolkata),
-- ranges are inclusive. Rates are NULL when the denominator is 0, and changes
-- against the prior period are NULL when the prior period has no data:
-- nothing is ever fabricated.
-- =============================================================================

create or replace function public.pct_change(p_current numeric, p_previous numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_previous is null or p_previous = 0 or p_current is null then null
              else round((p_current - p_previous) / abs(p_previous) * 100, 1) end;
$$;

create or replace function public.safe_ratio_pct(p_num numeric, p_den numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_den is null or p_den = 0 then null else round(p_num / p_den * 100, 1) end;
$$;

-- {"value": v, "previous": p, "change_pct": c}
create or replace function public.kpi_json(p_value numeric, p_previous numeric)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('value', p_value, 'previous', p_previous, 'change_pct', public.pct_change(p_value, p_previous));
$$;

create or replace function public.assert_report_range(p_from date, p_to date)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Invalid date range' using errcode = '22023', hint = 'invalid_range';
  end if;
  if p_to - p_from > 3660 then
    raise exception 'Date range too large (max 10 years)' using errcode = '22023', hint = 'invalid_range';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Overview: 10 KPIs for [p_from, p_to] compared with the immediately preceding
-- period of equal length. Snapshot KPIs (pending, upcoming, outstanding) have
-- previous = null.
-- ---------------------------------------------------------------------------
create or replace function public.report_overview(p_from date, p_to date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  tz constant text := 'Asia/Kolkata';
  n int;
  pf date;
  pt date;
  v_total_now numeric; v_total_prev numeric;
  v_new_pat numeric; v_new_pat_prev numeric;
  v_enq numeric; v_enq_prev numeric;
  v_appts numeric; v_appts_prev numeric;
  v_done numeric; v_done_prev numeric;
  v_rev numeric; v_rev_prev numeric;
  v_leads numeric; v_leads_conv numeric; v_leads_prev numeric; v_leads_conv_prev numeric;
  v_pending numeric; v_upcoming numeric; v_outstanding numeric; v_today numeric;
  v_paid_cnt numeric; v_paid_cnt_prev numeric;
  v_cancel numeric; v_cancel_prev numeric;
  v_today_rev numeric; v_yday_rev numeric; v_yday_cnt numeric;
  v_series jsonb;
  v_clinic_today date := public.clinic_today();
begin
  perform public.assert_report_range(p_from, p_to);
  n := p_to - p_from + 1;
  pf := p_from - n;
  pt := p_from - 1;

  select count(*) filter (where (p.created_at at time zone tz)::date <= p_to),
         count(*) filter (where (p.created_at at time zone tz)::date <= pt),
         count(*) filter (where (p.created_at at time zone tz)::date between p_from and p_to),
         count(*) filter (where (p.created_at at time zone tz)::date between pf and pt)
    into v_total_now, v_total_prev, v_new_pat, v_new_pat_prev
  from public.patients p where p.status <> 'merged';

  select count(*) filter (where (l.created_at at time zone tz)::date between p_from and p_to),
         count(*) filter (where (l.created_at at time zone tz)::date between pf and pt),
         count(*) filter (where (l.created_at at time zone tz)::date between p_from and p_to
                          and (l.patient_id is not null or l.status in ('converted', 'appointment_scheduled'))),
         count(*) filter (where (l.created_at at time zone tz)::date between pf and pt
                          and (l.patient_id is not null or l.status in ('converted', 'appointment_scheduled'))),
         count(*) filter (where l.status = 'appointment_requested' and l.archived_at is null)
    into v_enq, v_enq_prev, v_leads_conv, v_leads_conv_prev, v_pending
  from public.leads l;
  v_leads := v_enq;
  v_leads_prev := v_enq_prev;

  select count(*) filter (where (a.starts_at at time zone tz)::date between p_from and p_to
                          and a.status not in ('cancelled', 'rejected', 'requested')),
         count(*) filter (where (a.starts_at at time zone tz)::date between pf and pt
                          and a.status not in ('cancelled', 'rejected', 'requested')),
         count(*) filter (where (a.starts_at at time zone tz)::date between p_from and p_to and a.status = 'completed'),
         count(*) filter (where (a.starts_at at time zone tz)::date between pf and pt and a.status = 'completed'),
         count(*) filter (where a.status = 'confirmed' and a.starts_at >= now() and a.starts_at < now() + interval '7 days'),
         count(*) filter (where (a.starts_at at time zone tz)::date = public.clinic_today()
                          and a.status in ('confirmed', 'checked_in', 'in_consultation', 'completed'))
    into v_appts, v_appts_prev, v_done, v_done_prev, v_upcoming, v_today
  from public.appointments a;

  select coalesce(sum(p.amount) filter (where (p.received_at at time zone tz)::date between p_from and p_to), 0),
         coalesce(sum(p.amount) filter (where (p.received_at at time zone tz)::date between pf and pt), 0),
         count(*) filter (where (p.received_at at time zone tz)::date between p_from and p_to),
         count(*) filter (where (p.received_at at time zone tz)::date between pf and pt)
    into v_rev, v_rev_prev, v_paid_cnt, v_paid_cnt_prev
  from public.payments p;
  v_rev := v_rev - coalesce((select sum(r.amount) from public.refunds r
                             where (r.created_at at time zone tz)::date between p_from and p_to), 0);
  v_rev_prev := v_rev_prev - coalesce((select sum(r.amount) from public.refunds r
                                       where (r.created_at at time zone tz)::date between pf and pt), 0);
  if v_paid_cnt_prev = 0 then
    v_rev_prev := null;  -- no prior-period payments: no comparison
  end if;

  select coalesce(sum(i.total - (i.amount_paid - i.amount_refunded)), 0) into v_outstanding
  from public.invoices i where i.status in ('issued', 'partially_paid');

  select count(*) filter (where (a.starts_at at time zone tz)::date between p_from and p_to and a.status = 'cancelled'),
         count(*) filter (where (a.starts_at at time zone tz)::date between pf and pt and a.status = 'cancelled')
    into v_cancel, v_cancel_prev
  from public.appointments a;

  -- today's net collections vs yesterday (clinic dates); NULL previous when nothing was collected yesterday
  select coalesce(sum(p.amount) filter (where (p.received_at at time zone tz)::date = v_clinic_today), 0),
         coalesce(sum(p.amount) filter (where (p.received_at at time zone tz)::date = v_clinic_today - 1), 0),
         count(*) filter (where (p.received_at at time zone tz)::date = v_clinic_today - 1)
    into v_today_rev, v_yday_rev, v_yday_cnt
  from public.payments p;
  v_today_rev := v_today_rev - coalesce((select sum(r.amount) from public.refunds r
                                         where (r.created_at at time zone tz)::date = v_clinic_today), 0);
  v_yday_rev := v_yday_rev - coalesce((select sum(r.amount) from public.refunds r
                                       where (r.created_at at time zone tz)::date = v_clinic_today - 1), 0);
  if v_yday_cnt = 0 then
    v_yday_rev := null;
  end if;

  -- per-day series for sparklines (every day of the range; zeros are real zeros)
  with days as (select d::date as d from generate_series(p_from, p_to, interval '1 day') d),
  rev as (
    select x.d, sum(x.amt) as amt from (
      select (p.received_at at time zone tz)::date as d, p.amount as amt from public.payments p
      where (p.received_at at time zone tz)::date between p_from and p_to
      union all
      select (r.created_at at time zone tz)::date, -r.amount from public.refunds r
      where (r.created_at at time zone tz)::date between p_from and p_to
    ) x group by x.d
  ),
  done as (
    select (a.starts_at at time zone tz)::date as d, count(*) as c from public.appointments a
    where a.status = 'completed' and (a.starts_at at time zone tz)::date between p_from and p_to group by 1
  ),
  newp as (
    select (p.created_at at time zone tz)::date as d, count(*) as c from public.patients p
    where p.status <> 'merged' and (p.created_at at time zone tz)::date between p_from and p_to group by 1
  )
  select jsonb_build_object(
    'revenue', jsonb_agg(jsonb_build_object('date', days.d, 'value', coalesce(rev.amt, 0)) order by days.d),
    'completed', jsonb_agg(jsonb_build_object('date', days.d, 'value', coalesce(done.c, 0)) order by days.d),
    'new_patients', jsonb_agg(jsonb_build_object('date', days.d, 'value', coalesce(newp.c, 0)) order by days.d)
  ) into v_series
  from days
  left join rev on rev.d = days.d
  left join done on done.d = days.d
  left join newp on newp.d = days.d;

  return jsonb_build_object(
    'cancelled_appointments', public.kpi_json(v_cancel, nullif(v_cancel_prev, 0)),
    'todays_revenue', public.kpi_json(v_today_rev, v_yday_rev),
    'series', v_series,
    'from', p_from, 'to', p_to, 'previous_from', pf, 'previous_to', pt,
    'total_patients', public.kpi_json(v_total_now, nullif(v_total_prev, 0)),
    'new_patients', public.kpi_json(v_new_pat, nullif(v_new_pat_prev, 0)),
    'new_enquiries', public.kpi_json(v_enq, nullif(v_enq_prev, 0)),
    'pending_requests', public.kpi_json(v_pending, null),
    'todays_appointments', public.kpi_json(v_today, null),
    'appointments', public.kpi_json(v_appts, nullif(v_appts_prev, 0)),
    'upcoming_appointments', public.kpi_json(v_upcoming, null),
    'completed_consultations', public.kpi_json(v_done, nullif(v_done_prev, 0)),
    'revenue_collected', public.kpi_json(v_rev, v_rev_prev),
    'outstanding_balance', public.kpi_json(v_outstanding, null),
    'lead_conversion_rate', public.kpi_json(
      public.safe_ratio_pct(v_leads_conv, v_leads),
      public.safe_ratio_pct(v_leads_conv_prev, v_leads_prev)
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Revenue grouped by day | month | service | dermatologist | payment_method.
--   day/month: invoiced (issued, non-void invoices by issue date), collected
--              (payments by received date), refunded (by refund date); every
--              bucket in the range is returned (zeros are real zeros).
--   service/dermatologist: invoiced only (collected/refunded are NULL because
--              payments are not attributable to lines).
--   payment_method: collected/refunded per method (invoiced NULL).
-- ---------------------------------------------------------------------------
create or replace function public.report_revenue(p_from date, p_to date, p_group_by text default 'day')
returns table (
  bucket text,
  label text,
  invoiced numeric,
  collected numeric,
  refunded numeric,
  net numeric,
  txn_count bigint
)
language plpgsql
stable
set search_path = ''
as $$
declare
  tz constant text := 'Asia/Kolkata';
begin
  perform public.assert_report_range(p_from, p_to);

  if p_group_by = 'day' then
    return query
      with days as (select d::date as d from generate_series(p_from, p_to, interval '1 day') d),
      inv as (select i.issue_date as d, sum(i.total) as amt from public.invoices i
              where i.issue_date between p_from and p_to and i.status not in ('draft', 'void') group by 1),
      pay as (select (p.received_at at time zone tz)::date as d, sum(p.amount) as amt, count(*) as c
              from public.payments p where (p.received_at at time zone tz)::date between p_from and p_to group by 1),
      ref as (select (r.created_at at time zone tz)::date as d, sum(r.amount) as amt
              from public.refunds r where (r.created_at at time zone tz)::date between p_from and p_to group by 1)
      select to_char(days.d, 'YYYY-MM-DD'), to_char(days.d, 'DD Mon'),
             coalesce(inv.amt, 0), coalesce(pay.amt, 0), coalesce(ref.amt, 0),
             coalesce(pay.amt, 0) - coalesce(ref.amt, 0), coalesce(pay.c, 0)
      from days left join inv on inv.d = days.d left join pay on pay.d = days.d left join ref on ref.d = days.d
      order by days.d;

  elsif p_group_by = 'month' then
    return query
      with months as (select m::date as m from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m),
      inv as (select date_trunc('month', i.issue_date)::date as m, sum(i.total) as amt from public.invoices i
              where i.issue_date between p_from and p_to and i.status not in ('draft', 'void') group by 1),
      pay as (select date_trunc('month', (p.received_at at time zone tz)::date)::date as m, sum(p.amount) as amt, count(*) as c
              from public.payments p where (p.received_at at time zone tz)::date between p_from and p_to group by 1),
      ref as (select date_trunc('month', (r.created_at at time zone tz)::date)::date as m, sum(r.amount) as amt
              from public.refunds r where (r.created_at at time zone tz)::date between p_from and p_to group by 1)
      select to_char(months.m, 'YYYY-MM'), to_char(months.m, 'Mon YYYY'),
             coalesce(inv.amt, 0), coalesce(pay.amt, 0), coalesce(ref.amt, 0),
             coalesce(pay.amt, 0) - coalesce(ref.amt, 0), coalesce(pay.c, 0)
      from months left join inv on inv.m = months.m left join pay on pay.m = months.m left join ref on ref.m = months.m
      order by months.m;

  elsif p_group_by = 'service' then
    return query
      select coalesce(ii.service_id::text, ii.package_id::text, ii.inventory_item_id::text, 'other'),
             coalesce(s.name, pk.name, it.name, nullif(ii.description, ''), 'Other'),
             sum(ii.line_total + ii.tax_amount), null::numeric, null::numeric, null::numeric, count(*)
      from public.invoice_items ii
      join public.invoices i on i.id = ii.invoice_id
      left join public.services s on s.id = ii.service_id
      left join public.packages pk on pk.id = ii.package_id
      left join public.inventory_items it on it.id = ii.inventory_item_id
      where i.issue_date between p_from and p_to and i.status not in ('draft', 'void')
      group by 1, 2
      order by 3 desc;

  elsif p_group_by = 'dermatologist' then
    return query
      select coalesce(a.dermatologist_id::text, 'unassigned'),
             coalesce(sd.full_name, 'Not linked to an appointment'),
             sum(i.total), null::numeric, null::numeric, null::numeric, count(*)
      from public.invoices i
      left join public.appointments a on a.id = i.appointment_id
      left join public.staff_directory sd on sd.id = a.dermatologist_id
      where i.issue_date between p_from and p_to and i.status not in ('draft', 'void')
      group by 1, 2
      order by 3 desc;

  elsif p_group_by = 'payment_method' then
    return query
      with methods as (select unnest(enum_range(null::public.payment_method)) as m),
      pay as (select p.method as m, sum(p.amount) as amt, count(*) as c from public.payments p
              where (p.received_at at time zone tz)::date between p_from and p_to group by 1),
      ref as (select r.method as m, sum(r.amount) as amt from public.refunds r
              where (r.created_at at time zone tz)::date between p_from and p_to group by 1)
      select methods.m::text,
             case methods.m when 'upi' then 'UPI' when 'cash' then 'Cash' when 'card' then 'Card' else 'Net banking' end,
             null::numeric, coalesce(pay.amt, 0), coalesce(ref.amt, 0), coalesce(pay.amt, 0) - coalesce(ref.amt, 0), coalesce(pay.c, 0)
      from methods left join pay on pay.m = methods.m left join ref on ref.m = methods.m
      order by 4 desc, 1;

  else
    raise exception 'group_by must be day, month, service, dermatologist or payment_method'
      using errcode = '22023', hint = 'invalid_group_by';
  end if;
end;
$$;

-- Day-end collection summary for one clinic date.
create or replace function public.report_collections(p_date date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with pay as (
    select p.method, sum(p.amount) as amt, count(*) as c from public.payments p
    where (p.received_at at time zone 'Asia/Kolkata')::date = p_date group by 1
  ),
  ref as (
    select r.method, sum(r.amount) as amt, count(*) as c from public.refunds r
    where (r.created_at at time zone 'Asia/Kolkata')::date = p_date group by 1
  ),
  methods as (select unnest(enum_range(null::public.payment_method)) as m)
  select jsonb_build_object(
    'date', p_date,
    'collected', coalesce((select sum(amt) from pay), 0),
    'refunded', coalesce((select sum(amt) from ref), 0),
    'net', coalesce((select sum(amt) from pay), 0) - coalesce((select sum(amt) from ref), 0),
    'payments_count', coalesce((select sum(c) from pay), 0),
    'refunds_count', coalesce((select sum(c) from ref), 0),
    'by_method', (
      select jsonb_agg(jsonb_build_object(
        'method', m.m,
        'collected', coalesce(pay.amt, 0),
        'refunded', coalesce(ref.amt, 0),
        'count', coalesce(pay.c, 0)) order by m.m)
      from methods m left join pay on pay.method = m.m left join ref on ref.method = m.m
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- Appointment outcomes.
-- no_show_rate / cancellation_rate = share of booked appointments (all except
-- requested and rejected) in the range; NULL when there are none.
-- ---------------------------------------------------------------------------
create or replace function public.report_appointments(p_from date, p_to date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  tz constant text := 'Asia/Kolkata';
  v jsonb;
begin
  perform public.assert_report_range(p_from, p_to);
  with a as (
    select ap.*, (ap.starts_at at time zone tz)::date as d
    from public.appointments ap
    where (ap.starts_at at time zone tz)::date between p_from and p_to
  ),
  booked as (select * from a where status not in ('requested', 'rejected')),
  firsts as (
    select ap.patient_id, min(ap.starts_at) as first_at
    from public.appointments ap where ap.status = 'completed' group by ap.patient_id
  ),
  seen as (
    select distinct a.patient_id, (f.first_at at time zone tz)::date between p_from and p_to as is_new
    from a join firsts f on f.patient_id = a.patient_id
    where a.status = 'completed'
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'total', (select count(*) from a),
    'booked', (select count(*) from booked),
    'completed', (select count(*) from a where status = 'completed'),
    'cancelled', (select count(*) from a where status = 'cancelled'),
    'no_show', (select count(*) from a where status = 'no_show'),
    'no_show_rate', public.safe_ratio_pct((select count(*) from booked where status = 'no_show'), (select count(*) from booked)),
    'cancellation_rate', public.safe_ratio_pct((select count(*) from booked where status = 'cancelled'), (select count(*) from booked)),
    'by_status', coalesce((select jsonb_object_agg(s.status, s.c) from (select status, count(*) c from a group by status) s), '{}'::jsonb),
    'by_type', coalesce((select jsonb_object_agg(t.type, t.c) from (select type, count(*) c from booked group by type) t), '{}'::jsonb),
    'by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', x.category, 'count', x.c) order by x.c desc)
      from (select coalesce(sv.category::text, 'unspecified') as category, count(*) c
            from booked b left join public.services sv on sv.id = b.service_id group by 1) x), '[]'::jsonb),
    'by_dermatologist', coalesce((
      select jsonb_agg(jsonb_build_object('dermatologist_id', x.dermatologist_id, 'name', x.full_name,
                                          'booked', x.c, 'completed', x.done, 'no_show', x.ns) order by x.c desc)
      from (select b.dermatologist_id, sd.full_name, count(*) c,
                   count(*) filter (where b.status = 'completed') done,
                   count(*) filter (where b.status = 'no_show') ns
            from booked b left join public.staff_directory sd on sd.id = b.dermatologist_id
            group by 1, 2) x), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('date', g.d, 'booked', coalesce(x.c, 0), 'completed', coalesce(x.done, 0),
                                          'cancelled', coalesce(x.canc, 0), 'no_show', coalesce(x.ns, 0)) order by g.d)
      from (select gs::date d from generate_series(p_from, p_to, interval '1 day') gs) g
      left join (select d, count(*) c,
                        count(*) filter (where status = 'completed') done,
                        count(*) filter (where status = 'cancelled') canc,
                        count(*) filter (where status = 'no_show') ns
                 from booked group by d) x on x.d = g.d), '[]'::jsonb),
    'new_patients_seen', (select count(*) from seen where is_new),
    'returning_patients_seen', (select count(*) from seen where not is_new)
  ) into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lead sources and conversion (leads created in the range).
-- converted = linked to a patient (converted or appointment scheduled).
-- ---------------------------------------------------------------------------
create or replace function public.report_leads(p_from date, p_to date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  tz constant text := 'Asia/Kolkata';
  v jsonb;
begin
  perform public.assert_report_range(p_from, p_to);
  with l as (
    select le.*, (le.patient_id is not null or le.status in ('converted', 'appointment_scheduled')) as is_conv
    from public.leads le
    where (le.created_at at time zone tz)::date between p_from and p_to
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'total', (select count(*) from l),
    'converted', (select count(*) from l where is_conv),
    'lost', (select count(*) from l where status = 'lost'),
    'conversion_rate', public.safe_ratio_pct((select count(*) from l where is_conv), (select count(*) from l)),
    'by_source', coalesce((
      select jsonb_agg(jsonb_build_object('source', x.source, 'total', x.c, 'converted', x.conv,
                                          'conversion_rate', public.safe_ratio_pct(x.conv, x.c)) order by x.c desc)
      from (select source, count(*) c, count(*) filter (where is_conv) conv from l group by source) x), '[]'::jsonb),
    'by_status', coalesce((select jsonb_object_agg(s.status, s.c) from (select status, count(*) c from l group by status) s), '{}'::jsonb),
    'lost_reasons', coalesce((
      select jsonb_agg(jsonb_build_object('reason', x.lost_reason, 'count', x.c) order by x.c desc)
      from (select lost_reason, count(*) c from l where status = 'lost' group by lost_reason order by count(*) desc limit 10) x), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('date', g.d, 'total', coalesce(x.c, 0), 'converted', coalesce(x.conv, 0)) order by g.d)
      from (select gs::date d from generate_series(p_from, p_to, interval '1 day') gs) g
      left join (select (created_at at time zone tz)::date d, count(*) c, count(*) filter (where is_conv) conv
                 from l group by 1) x on x.d = g.d), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Package utilisation.
-- ---------------------------------------------------------------------------
create or replace function public.report_packages(p_from date, p_to date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v jsonb;
  v_today date := public.clinic_today();
begin
  perform public.assert_report_range(p_from, p_to);
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'sold_count', (select count(*) from public.patient_packages pp where pp.purchased_on between p_from and p_to),
    'sold_value', coalesce((
      select sum(ii.line_total + ii.tax_amount) from public.invoice_items ii join public.invoices i on i.id = ii.invoice_id
      where ii.kind = 'package' and i.status not in ('draft', 'void') and i.issue_date between p_from and p_to), 0),
    'sessions_used_in_range', (select count(*) from public.package_sessions s where s.used_on between p_from and p_to),
    'active_count', (select count(*) from public.patient_packages pp where pp.status = 'active'),
    'active_sessions_total', coalesce((select sum(pp.sessions_total) from public.patient_packages pp where pp.status = 'active'), 0),
    'active_sessions_used', coalesce((select sum(pp.sessions_used) from public.patient_packages pp where pp.status = 'active'), 0),
    'utilisation_pct', public.safe_ratio_pct(
      (select sum(pp.sessions_used) from public.patient_packages pp where pp.status in ('active', 'completed', 'expired')),
      (select sum(pp.sessions_total) from public.patient_packages pp where pp.status in ('active', 'completed', 'expired'))),
    'expiring_soon', coalesce((
      select jsonb_agg(jsonb_build_object('patient_package_id', pp.id, 'patient_id', pp.patient_id, 'patient_name', p.full_name,
                                          'package_name', pk.name, 'expires_on', pp.expires_on,
                                          'sessions_remaining', pp.sessions_total - pp.sessions_used) order by pp.expires_on)
      from public.patient_packages pp join public.patients p on p.id = pp.patient_id join public.packages pk on pk.id = pp.package_id
      where pp.status = 'active' and pp.expires_on between v_today and v_today + 30), '[]'::jsonb),
    'unused', coalesce((
      select jsonb_agg(jsonb_build_object('patient_package_id', pp.id, 'patient_id', pp.patient_id, 'patient_name', p.full_name,
                                          'package_name', pk.name, 'purchased_on', pp.purchased_on) order by pp.purchased_on)
      from public.patient_packages pp join public.patients p on p.id = pp.patient_id join public.packages pk on pk.id = pp.package_id
      where pp.status = 'active' and pp.sessions_used = 0 and pp.purchased_on <= v_today - 30), '[]'::jsonb),
    'by_package', coalesce((
      select jsonb_agg(jsonb_build_object('package_id', x.id, 'name', x.name, 'sold', x.sold,
                                          'sessions_total', x.st, 'sessions_used', x.su) order by x.sold desc)
      from (select pk.id, pk.name, count(pp.id) sold, coalesce(sum(pp.sessions_total), 0) st, coalesce(sum(pp.sessions_used), 0) su
            from public.packages pk join public.patient_packages pp on pp.package_id = pk.id
            where pp.purchased_on between p_from and p_to
            group by pk.id, pk.name) x), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Inventory valuation, expiry and consumption.
-- ---------------------------------------------------------------------------
create or replace function public.report_inventory(p_from date, p_to date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v jsonb;
  v_today date := public.clinic_today();
begin
  perform public.assert_report_range(p_from, p_to);
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'valuation', coalesce((select sum(s.qty_on_hand * s.unit_cost) from public.stock_on_hand s where s.qty_on_hand > 0), 0),
    'items_in_stock', (select count(distinct s.item_id) from public.stock_on_hand s where s.qty_on_hand > 0),
    'expired_value', coalesce((select sum(s.qty_on_hand * s.unit_cost) from public.stock_on_hand s
                               where s.qty_on_hand > 0 and s.expiry_date < v_today), 0),
    'low_stock', coalesce((
      select jsonb_agg(jsonb_build_object('item_id', l.item_id, 'name', l.name, 'on_hand', l.on_hand, 'reorder_level', l.reorder_level) order by l.name)
      from public.inventory_low_stock l), '[]'::jsonb),
    'near_expiry', coalesce((
      select jsonb_agg(jsonb_build_object('item_id', s.item_id, 'name', s.item_name, 'batch_id', s.batch_id, 'batch_no', s.batch_no,
                                          'expiry_date', s.expiry_date, 'qty_on_hand', s.qty_on_hand,
                                          'expired', s.expiry_date < v_today) order by s.expiry_date)
      from public.stock_on_hand s where s.qty_on_hand > 0 and s.expiry_date <= v_today + 60), '[]'::jsonb),
    'movements', coalesce((
      select jsonb_agg(jsonb_build_object('item_id', x.item_id, 'name', x.name, 'purchased', x.purchased, 'sold', x.sold,
                                          'consumed', x.consumed, 'written_off', x.written_off, 'adjusted', x.adjusted) order by x.name)
      from (select m.item_id, i.name,
                   coalesce(sum(m.qty) filter (where m.reason = 'purchase'), 0) purchased,
                   coalesce(-sum(m.qty) filter (where m.reason = 'sale'), 0) sold,
                   coalesce(-sum(m.qty) filter (where m.reason = 'consumption'), 0) consumed,
                   coalesce(-sum(m.qty) filter (where m.reason = 'expired'), 0) written_off,
                   coalesce(sum(m.qty) filter (where m.reason in ('adjustment', 'return')), 0) adjusted
            from public.stock_movements m join public.inventory_items i on i.id = m.item_id
            where (m.moved_at at time zone 'Asia/Kolkata')::date between p_from and p_to
            group by m.item_id, i.name) x), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Outstanding invoices with ageing buckets (0-30, 31-60, 61-90, 90+ days).
-- ---------------------------------------------------------------------------
create or replace function public.report_outstanding(p_as_of date default null)
returns table (
  invoice_id uuid,
  invoice_no text,
  patient_id uuid,
  patient_no text,
  patient_name text,
  issue_date date,
  total numeric,
  paid numeric,
  balance numeric,
  age_days integer,
  bucket text
)
language sql
stable
set search_path = ''
as $$
  select i.id, i.invoice_no, i.patient_id, p.patient_no, p.full_name, i.issue_date, i.total,
         i.amount_paid - i.amount_refunded,
         i.total - (i.amount_paid - i.amount_refunded),
         (coalesce(p_as_of, public.clinic_today()) - i.issue_date)::int,
         case
           when coalesce(p_as_of, public.clinic_today()) - i.issue_date <= 30 then '0-30'
           when coalesce(p_as_of, public.clinic_today()) - i.issue_date <= 60 then '31-60'
           when coalesce(p_as_of, public.clinic_today()) - i.issue_date <= 90 then '61-90'
           else '90+'
         end
  from public.invoices i
  join public.patients p on p.id = i.patient_id
  where i.status in ('issued', 'partially_paid')
    and i.issue_date <= coalesce(p_as_of, public.clinic_today())
    and i.total - (i.amount_paid - i.amount_refunded) > 0
  order by i.issue_date;
$$;

-- ---------------------------------------------------------------------------
-- Staff activity from the audit log (owner/admin only through RLS on audit_log).
-- ---------------------------------------------------------------------------
create or replace function public.report_staff_activity(p_from date, p_to date)
returns table (
  actor_id uuid,
  actor_name text,
  actor_role text,
  action_count bigint,
  records_viewed bigint,
  last_action_at timestamptz
)
language plpgsql
stable
set search_path = ''
as $$
begin
  perform public.assert_report_range(p_from, p_to);
  return query
    select al.actor_id, sd.full_name, max(al.actor_role), count(*),
           count(*) filter (where al.action = 'ACCESS'), max(al.at)
    from public.audit_log al
    left join public.staff_directory sd on sd.id = al.actor_id
    where al.actor_id is not null
      and (al.at at time zone 'Asia/Kolkata')::date between p_from and p_to
    group by al.actor_id, sd.full_name
    order by count(*) desc;
end;
$$;
