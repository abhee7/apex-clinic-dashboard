// Invoices: derived totals and status, FY numbering, immutability,
// payments, refunds, void.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, seedTeam, makePatient, expectError, todayIst } from './harness.mjs';

let db;
let u;
let patientId;
let serviceId;
let invoiceId;

function fy(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
  patientId = await makePatient(db, 'Billing Patient', '9700000001');
  await db.asUser(u.admin);
  serviceId = (await db.one(`select id from public.services where name = 'Chemical Peels'`)).id;
  await db.q(`update public.services set default_price = 2500 where id = $1`, [serviceId]);
});
after(async () => db.close());

test('draft totals are derived from lines (GST-exclusive prices, per-line discounts)', async () => {
  await db.asUser(u.recep);
  invoiceId = (await db.one(`insert into public.invoices (patient_id, total, amount_paid, status) values ($1, 999, 999, 'draft') returning id`, [patientId])).id;
  let inv = await db.one(`select * from public.invoices where id = $1`, [invoiceId]);
  assert.equal(Number(inv.total), 0, 'client totals ignored');
  assert.equal(inv.invoice_no, null);

  // service line: price defaults from the catalogue; 18% GST; 500 discount
  await db.q(`insert into public.invoice_items (invoice_id, kind, service_id, qty, discount, gst_rate) values ($1, 'service', $2, 1, 500, 18)`, [invoiceId, serviceId]);
  // consultation line without GST
  await db.q(`insert into public.invoice_items (invoice_id, kind, description, qty, unit_price) values ($1, 'other', 'Consultation', 1, 500)`, [invoiceId]);
  inv = await db.one(`select subtotal, discount, tax_total, total from public.invoices where id = $1`, [invoiceId]);
  // subtotal 2500 + 500 = 3000; discount 500; tax 18% of 2000 = 360; total 2860
  assert.deepEqual(Object.fromEntries(Object.entries(inv).map(([k, v]) => [k, Number(v)])),
    { subtotal: 3000, discount: 500, tax_total: 360, total: 2860 });
  const line = await db.one(`select description, unit_price, line_total, tax_amount from public.invoice_items where invoice_id = $1 and kind = 'service'`, [invoiceId]);
  assert.equal(line.description, 'Chemical Peels');
  assert.equal(Number(line.line_total), 2000);
  assert.equal(Number(line.tax_amount), 360);

  // invalid lines
  await expectError(() => db.q(`insert into public.invoice_items (invoice_id, kind, qty, unit_price, discount) values ($1, 'other', 1, 100, 200)`, [invoiceId]), { code: '23514' });
  await expectError(() => db.q(`insert into public.invoice_items (invoice_id, kind, qty, unit_price, gst_rate) values ($1, 'other', 1, 100, 7)`, [invoiceId]), { code: '23514' });
  await expectError(() => db.q(`insert into public.invoice_items (invoice_id, kind, qty, unit_price) values ($1, 'service', 1, 100)`, [invoiceId]), { code: '23514' });
  await expectError(() => db.q(`insert into public.invoice_items (invoice_id, kind, qty) values ($1, 'other', 1)`, [invoiceId]), { hint: 'price_required' });
  // payments are not allowed on drafts
  await expectError(() => db.q(`select public.record_payment($1, 100, 'cash')`, [invoiceId]), { hint: 'invoice_not_payable' });
});

test('issue assigns a gapless per-FY number and freezes the invoice', async () => {
  await db.asUser(u.recep);
  const empty = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await expectError(() => db.q(`select public.issue_invoice($1)`, [empty]), { hint: 'invoice_empty' });

  const inv = await db.one(`select * from public.issue_invoice($1)`, [invoiceId]);
  assert.equal(inv.status, 'issued');
  assert.equal(inv.invoice_no, `APX/${fy(todayIst())}/0001`);
  assert.equal(inv.issued_by, u.recep);

  await expectError(() => db.q(`update public.invoices set notes = 'x' where id = $1`, [invoiceId]), { hint: 'invoice_issued' });
  await db.q(`update public.invoices set total = 1, amount_paid = 2860 where id = $1`, [invoiceId]);
  const after = await db.one(`select total, amount_paid from public.invoices where id = $1`, [invoiceId]);
  assert.deepEqual([Number(after.total), Number(after.amount_paid)], [2860, 0], 'derived columns cannot be forged');
  await expectError(() => db.q(`update public.invoices set appointment_id = null, patient_id = gen_random_uuid() where id = $1`, [invoiceId]), { hint: 'invoice_issued' });
  await expectError(() => db.q(`update public.invoice_items set unit_price = 1 where invoice_id = $1`, [invoiceId]), { hint: 'invoice_issued' });
  await expectError(() => db.q(`insert into public.invoice_items (invoice_id, kind, unit_price) values ($1, 'other', 5)`, [invoiceId]), { hint: 'invoice_issued' });
  await expectError(() => db.q(`delete from public.invoice_items where invoice_id = $1`, [invoiceId]), { hint: 'invoice_issued' });
  assert.equal((await db.q(`delete from public.invoices where id = $1 returning id`, [invoiceId])).length, 0);
  // setting a derived status directly is ignored (recomputed)
  await db.q(`update public.invoices set status = 'paid' where id = $1`, [invoiceId]);
  assert.equal((await db.one(`select status from public.invoices where id = $1`, [invoiceId])).status, 'issued');

  // second invoice gets 0002
  await db.q(`insert into public.invoice_items (invoice_id, kind, description, unit_price) values ($1, 'other', 'Follow-up', 300)`, [empty]);
  const inv2 = await db.one(`select * from public.issue_invoice($1)`, [empty]);
  assert.equal(inv2.invoice_no, `APX/${fy(todayIst())}/0002`);
  // financial year boundary logic
  await db.asSystem();
  const fys = await db.q(`select public.financial_year('2027-03-31') a, public.financial_year('2027-04-01') b, public.financial_year('2026-12-17') c`);
  assert.deepEqual(fys[0], { a: '2026-27', b: '2027-28', c: '2026-27' });
});

test('payments derive amount_paid and status; overpayment rejected; payments append-only', async () => {
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.record_payment($1, 3000, 'upi')`, [invoiceId]), { hint: 'overpayment' });
  const p1 = await db.one(`select * from public.record_payment($1, 1000, 'upi', 'UPI-REF-1')`, [invoiceId]);
  assert.equal(p1.received_by, u.recep);
  let inv = await db.one(`select status, amount_paid from public.invoices where id = $1`, [invoiceId]);
  assert.equal(inv.status, 'partially_paid');
  assert.equal(Number(inv.amount_paid), 1000);
  await db.q(`select public.record_payment($1, 1860, 'cash')`, [invoiceId]);
  inv = await db.one(`select status, amount_paid from public.invoices where id = $1`, [invoiceId]);
  assert.equal(inv.status, 'paid');
  await expectError(() => db.q(`select public.record_payment($1, 1, 'cash')`, [invoiceId]), { hint: 'invoice_not_payable' });
  await expectError(() => db.q(`update public.payments set amount = 1 where id = $1`, [p1.id]), { code: '42501' });
  await expectError(() => db.q(`delete from public.payments where id = $1`, [p1.id]), { code: '42501' });
  await db.asUser(u.admin);
  await expectError(() => db.q(`delete from public.payments where id = $1`, [p1.id]), { code: '42501' });
  // staff role cannot record payments
  await db.asUser(u.staff);
  await expectError(() => db.q(`select public.record_payment($1, 1, 'cash')`, [invoiceId]), { code: '42501' });
});

test('refunds are admin-only, bounded by the payment, and derive status', async () => {
  await db.asUser(u.recep);
  const pay = await db.one(`select id from public.payments where invoice_id = $1 and method = 'upi'`, [invoiceId]);
  await expectError(() => db.q(`select public.refund_payment($1, 100, 'Goodwill')`, [pay.id]), { code: '42501' });
  await db.asUser(u.admin);
  await expectError(() => db.q(`select public.refund_payment($1, 1500, 'Too much')`, [pay.id]), { hint: 'refund_exceeds_payment' });
  const r = await db.one(`select * from public.refund_payment($1, 400, 'Session not performed')`, [pay.id]);
  assert.equal(r.approved_by, u.admin);
  assert.equal(r.method, 'upi');
  let inv = await db.one(`select status, amount_paid, amount_refunded from public.invoices where id = $1`, [invoiceId]);
  assert.equal(inv.status, 'partially_paid');
  assert.equal(Number(inv.amount_refunded), 400);
  // balance can be paid again
  await db.asUser(u.recep);
  await db.q(`select public.record_payment($1, 400, 'card')`, [invoiceId]);
  assert.equal((await db.one(`select status from public.invoices where id = $1`, [invoiceId])).status, 'paid');

  // refund everything -> refunded
  await db.asUser(u.admin);
  const pays = await db.q(`select p.id, p.amount - coalesce((select sum(amount) from public.refunds r where r.payment_id = p.id), 0) as left
                           from public.payments p where p.invoice_id = $1`, [invoiceId]);
  for (const p of pays) if (Number(p.left) > 0) await db.q(`select public.refund_payment($1, $2, 'Treatment cancelled')`, [p.id, p.left]);
  inv = await db.one(`select status, amount_paid, amount_refunded from public.invoices where id = $1`, [invoiceId]);
  assert.equal(inv.status, 'refunded');
  assert.equal(Number(inv.amount_paid), Number(inv.amount_refunded));
  await expectError(() => db.q(`update public.refunds set amount = 1`), { code: '42501' });
});

test('void: admin only, requires reason and no net payments', async () => {
  await db.asUser(u.recep);
  const id = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, unit_price) values ($1, 'other', 1000)`, [id]);
  await db.q(`select public.issue_invoice($1)`, [id]);
  await db.q(`select public.record_payment($1, 200, 'cash')`, [id]);
  await expectError(() => db.q(`select public.void_invoice($1, 'Wrong patient')`, [id]), { hint: 'admin_only' });
  await db.asUser(u.admin);
  await expectError(() => db.q(`select public.void_invoice($1, 'Wrong patient')`, [id]), { hint: 'invoice_has_payments' });
  const pay = await db.one(`select id from public.payments where invoice_id = $1`, [id]);
  await db.q(`select public.refund_payment($1, 200, 'Wrong patient')`, [pay.id]);
  await expectError(() => db.q(`select public.void_invoice($1, ' ')`, [id]), { hint: 'reason_required' });
  const v = await db.one(`select * from public.void_invoice($1, 'Wrong patient')`, [id]);
  assert.equal(v.status, 'void');
  assert.equal(v.voided_by, u.admin);
  await expectError(() => db.q(`update public.invoices set notes = 'x' where id = $1`, [id]), { hint: 'invoice_void' });
  // draft invoices can be deleted by the front desk
  await db.asUser(u.recep);
  const d = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, unit_price) values ($1, 'other', 10)`, [d]);
  assert.equal((await db.q(`delete from public.invoices where id = $1 returning id`, [d])).length, 1);
});

test('audit rows are written for money tables', async () => {
  await db.asUser(u.admin);
  const rows = await db.q(`select table_name, action, count(*)::int n from public.audit_log
                           where table_name in ('invoices','invoice_items','payments','refunds') group by 1, 2 order by 1, 2`);
  const m = Object.fromEntries(rows.map((r) => [`${r.table_name}:${r.action}`, r.n]));
  assert.ok(m['invoices:INSERT'] >= 3);
  assert.ok(m['invoices:UPDATE'] >= 3);
  assert.ok(m['payments:INSERT'] >= 3);
  assert.ok(m['refunds:INSERT'] >= 2);
  const issue = await db.one(`select actor_id, actor_role, changed_columns, changed from public.audit_log
                              where table_name = 'invoices' and action = 'UPDATE' and 'invoice_no' = any (changed_columns) limit 1`);
  assert.equal(issue.actor_id, u.recep);
  assert.equal(issue.actor_role, 'receptionist');
  assert.equal(issue.changed.status.old, 'draft');
  assert.equal(issue.changed.status.new, 'issued');
  // audit log is append-only even for the migration owner
  await db.asSystem();
  await expectError(() => db.q(`delete from public.audit_log`), { hint: 'append_only' });
  await expectError(() => db.q(`update public.audit_log set action = 'x'`), { hint: 'append_only' });
});
