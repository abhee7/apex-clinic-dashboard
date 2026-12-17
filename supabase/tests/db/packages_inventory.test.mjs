// Treatment packages (session consumption) and inventory (non-negative stock, FEFO).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, seedTeam, makePatient, makeAppointment, expectError, nextWeekday, addDays } from './harness.mjs';

let db;
let u;
let patientId;
let otherPatientId;
let packageId;
let ppId;
const TUE = nextWeekday(2);

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
  patientId = await makePatient(db, 'Package Patient', '9600000001');
  otherPatientId = await makePatient(db, 'Other Patient', '9600000002');
  await db.asUser(u.admin);
  const svc = (await db.one(`select id from public.services where name = 'Laser Hair Reduction'`)).id;
  packageId = (await db.one(`insert into public.packages (name, service_id, sessions_count, price, validity_days, gst_rate)
                             values ('Laser Hair Reduction - 3 sessions', $1, 3, 9000, 180, 18) returning id`, [svc])).id;
});
after(async () => db.close());

test('sell_package creates the patient package and a package line on a draft invoice', async () => {
  await db.asUser(u.recep);
  const r = await db.one(`select * from public.sell_package($1, $2)`, [patientId, packageId]);
  ppId = r.patient_package_id;
  const pp = await db.one(`select * from public.patient_packages where id = $1`, [ppId]);
  assert.equal(pp.sessions_total, 3);
  assert.equal(pp.sessions_used, 0);
  assert.equal(pp.status, 'active');
  assert.equal(pp.invoice_id, r.invoice_id);
  assert.ok(pp.expires_on);
  const inv = await db.one(`select status, total from public.invoices where id = $1`, [r.invoice_id]);
  assert.equal(inv.status, 'draft');
  assert.equal(Number(inv.total), 10620, '9000 + 18% GST');
  // only admins may extend/resize
  await expectError(() => db.q(`update public.patient_packages set expires_on = expires_on + 30 where id = $1`, [ppId]), { hint: 'admin_only' });
  await expectError(() => db.q(`update public.patient_packages set sessions_total = 10 where id = $1`, [ppId]), { hint: 'admin_only' });
  // sessions_used cannot be forged
  await db.q(`update public.patient_packages set sessions_used = 3 where id = $1`, [ppId]);
  assert.equal((await db.one(`select sessions_used from public.patient_packages where id = $1`, [ppId])).sessions_used, 0);
  await db.asUser(u.staff);
  await expectError(() => db.q(`select * from public.sell_package($1, $2)`, [patientId, packageId]), { hint: 'forbidden' });
});

test('completing a linked appointment consumes exactly one session', async () => {
  const a = await makeAppointment(db, { patientId, date: TUE, start: '12:00', end: '12:30' });
  await db.asUser(u.recep);
  // a package of another patient cannot be linked
  const otherPp = (await db.one(`select * from public.sell_package($1, $2)`, [otherPatientId, packageId])).patient_package_id;
  await expectError(() => db.q(`update public.appointments set patient_package_id = $2 where id = $1`, [a.id, otherPp]), { hint: 'package_patient_mismatch' });
  await db.q(`update public.appointments set patient_package_id = $2 where id = $1`, [a.id, ppId]);
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [a.id]);
  // the dermatologist completes it (has no rights on package_sessions itself)
  await db.asUser(u.derm);
  await db.q(`select public.set_appointment_status($1, 'completed')`, [a.id]);
  const pp = await db.one(`select sessions_used, status from public.patient_packages where id = $1`, [ppId]);
  assert.equal(pp.sessions_used, 1);
  assert.equal(pp.status, 'active');
  const s = await db.one(`select appointment_id, used_on from public.package_sessions where patient_package_id = $1`, [ppId]);
  assert.equal(s.appointment_id, a.id);
  // an unlinked completed appointment consumes nothing
  const b = await makeAppointment(db, { patientId, date: TUE, start: '13:00', end: '13:30' });
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [b.id]);
  await db.q(`select public.set_appointment_status($1, 'completed')`, [b.id]);
  assert.equal((await db.one(`select sessions_used from public.patient_packages where id = $1`, [ppId])).sessions_used, 1);
});

test('package completes when all sessions are used and cannot be over-consumed', async () => {
  await db.asUser(u.recep);
  await db.q(`insert into public.package_sessions (patient_package_id, notes) values ($1, 'Session 2')`, [ppId]);
  await db.q(`insert into public.package_sessions (patient_package_id, notes) values ($1, 'Session 3')`, [ppId]);
  const pp = await db.one(`select sessions_used, status from public.patient_packages where id = $1`, [ppId]);
  assert.deepEqual(pp, { sessions_used: 3, status: 'completed' });
  await expectError(() => db.q(`insert into public.package_sessions (patient_package_id) values ($1)`, [ppId]), { hint: 'package_not_active' });
  // linking a completed package to a new appointment is refused
  const c = await makeAppointment(db, { patientId, date: TUE, start: '14:00', end: '14:30' });
  await db.asUser(u.recep);
  await expectError(() => db.q(`update public.appointments set patient_package_id = $2 where id = $1`, [c.id, ppId]), { hint: 'package_not_active' });
  // admin can undo a session; status re-derives
  await db.asUser(u.admin);
  await db.q(`delete from public.package_sessions where id = (select id from public.package_sessions where patient_package_id = $1 and notes = 'Session 3')`, [ppId]);
  assert.deepEqual(await db.one(`select sessions_used, status from public.patient_packages where id = $1`, [ppId]), { sessions_used: 2, status: 'active' });
});

test('expired packages cannot be used; admin can extend', async () => {
  await db.asUser(u.admin);
  await db.q(`update public.patient_packages set expires_on = purchased_on where id = $1`, [ppId]);
  await db.asUser(u.recep);
  await expectError(() => db.q(`insert into public.package_sessions (patient_package_id, used_on) values ($1, current_date + 5)`, [ppId]), { hint: 'package_expired' });
  await db.asUser(u.admin);
  await db.q(`update public.patient_packages set expires_on = purchased_on + 365 where id = $1`, [ppId]);
  await db.asUser(u.recep);
  await db.q(`insert into public.package_sessions (patient_package_id, used_on) values ($1, current_date + 5)`, [ppId]);
});

test('stock cannot go negative; FEFO allocation across batches', async () => {
  await db.asUser(u.admin);
  const item = (await db.one(`insert into public.inventory_items (sku, name, category, unit, reorder_level, sale_price)
                              values ('GLY-30', 'Glycolic peel 30%', 'consumable', 'ml', 50, null) returning id`)).id;
  const late = (await db.one(`select public.receive_stock($1, 'LATE', 40, 10, current_date + 300) as id`, [item])).id;
  const early = (await db.one(`select public.receive_stock($1, 'EARLY', 30, 12, current_date + 30) as id`, [item])).id;
  await db.q(`select public.receive_stock($1, 'OLD', 5, 12, current_date - 1)`, [item]); // already expired

  // direct over-draw of a batch is rejected
  await db.asUser(u.derm);
  await expectError(() => db.q(`insert into public.stock_movements (batch_id, qty, reason) values ($1, -31, 'consumption')`, [early]), { hint: 'stock_negative' });
  // FEFO: 35 taken = 30 from EARLY + 5 from LATE (expired batch skipped)
  const moves = await db.q(`select batch_id, qty from public.record_stock_movement($1, -35, 'consumption')`, [item]);
  assert.deepEqual(moves.map((m) => [m.batch_id, Number(m.qty)]), [[early, -30], [late, -5]]);
  await expectError(() => db.q(`select * from public.record_stock_movement($1, -36, 'consumption')`, [item]), { hint: 'stock_negative' });
  const soh = await db.q(`select batch_no, qty_on_hand from public.stock_on_hand where item_id = $1 order by batch_no`, [item]);
  assert.deepEqual(soh.map((r) => [r.batch_no, Number(r.qty_on_hand)]), [['EARLY', 0], ['LATE', 35], ['OLD', 5]]);
  // movement sign rules and append-only
  await db.asUser(u.admin);
  await expectError(() => db.q(`insert into public.stock_movements (batch_id, qty, reason) values ($1, -1, 'purchase')`, [late]), { code: '23514' });
  await expectError(() => db.q(`update public.stock_movements set qty = 100 where item_id = $1`, [item]), { code: '42501' });
  await expectError(() => db.q(`delete from public.stock_movements where item_id = $1`, [item]), { code: '42501' });
  // write-off of the expired batch
  await db.q(`select * from public.record_stock_movement($1, -5, 'expired', (select id from public.stock_batches where batch_no = 'OLD'))`, [item]);
  // low stock view (40 on hand total <= 50)
  const low = await db.q(`select item_id, name, on_hand, reorder_level from public.inventory_low_stock`);
  assert.deepEqual(low.map((r) => [r.name, Number(r.on_hand)]), [['Glycolic peel 30%', 35]]);
  // product line on an invoice picks up no price when none is set
  await db.asUser(u.recep);
  const inv = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await expectError(() => db.q(`insert into public.invoice_items (invoice_id, kind, inventory_item_id) values ($1, 'product', $2)`, [inv, item]), { hint: 'price_required' });
  void addDays;
});

test('issuing an invoice deducts product stock FEFO; shortage rolls back; void returns stock', async () => {
  await db.asUser(u.admin);
  const item = (await db.one(`insert into public.inventory_items (sku, name, category, unit, sale_price, gst_rate)
                              values ('SPF-50', 'Sunscreen SPF 50 gel', 'retail_product', 'tube', 650, 18) returning id`)).id;
  const later = (await db.one(`select public.receive_stock($1, 'S-LATE', 5, 300, current_date + 400) as id`, [item])).id;
  const sooner = (await db.one(`select public.receive_stock($1, 'S-SOON', 2, 300, current_date + 60) as id`, [item])).id;
  await db.q(`select public.receive_stock($1, 'S-EXPIRED', 10, 300, current_date - 1)`, [item]);
  const onHand = async (batch) => Number((await db.one(`select qty_on_hand from public.stock_on_hand where batch_id = $1`, [batch])).qty_on_hand);

  // shortage: 8 requested, only 7 unexpired -> issue fails and nothing changes
  await db.asUser(u.recep);
  const short = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, inventory_item_id, qty) values ($1, 'product', $2, 8)`, [short, item]);
  const err = await expectError(() => db.q(`select public.issue_invoice($1)`, [short]), { hint: 'insufficient_stock' });
  assert.match(err.message, /Sunscreen SPF 50 gel/);
  const s = await db.one(`select status, invoice_no from public.invoices where id = $1`, [short]);
  assert.deepEqual(s, { status: 'draft', invoice_no: null });
  assert.equal(await onHand(sooner), 2);
  assert.equal(await onHand(later), 5);

  // issue 3: 2 from the sooner batch, 1 from the later one, linked to the line, by the caller
  const inv = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  const line = (await db.one(`insert into public.invoice_items (invoice_id, kind, inventory_item_id, qty) values ($1, 'product', $2, 3) returning id, unit_price`, [inv, item]));
  assert.equal(Number(line.unit_price), 650, 'price from item');
  const issued = await db.one(`select * from public.issue_invoice($1)`, [inv]);
  assert.equal(issued.status, 'issued');
  const moves = await db.q(`select batch_id, qty, reason, moved_by from public.stock_movements where invoice_item_id = $1 order by qty`, [line.id]);
  assert.deepEqual(moves.map((m) => [m.batch_id, Number(m.qty), m.reason, m.moved_by]), [[sooner, -2, 'sale', u.recep], [later, -1, 'sale', u.recep]]);
  assert.equal(await onHand(sooner), 0);
  assert.equal(await onHand(later), 4);

  // idempotent: a status re-derivation (payment) does not deduct again
  await db.q(`select public.record_payment($1, 100, 'cash')`, [inv]);
  assert.equal(await onHand(later), 4);

  // void (after refunding) returns the stock to the same batches
  await db.asUser(u.admin);
  const pay = (await db.one(`select id from public.payments where invoice_id = $1`, [inv])).id;
  await db.q(`select public.refund_payment($1, 100, 'Product returned')`, [pay]);
  assert.equal(await onHand(later), 4, 'refund alone does not move stock');
  await db.q(`select public.void_invoice($1, 'Product returned unopened')`, [inv]);
  assert.equal(await onHand(sooner), 2);
  assert.equal(await onHand(later), 5);
  const ret = await db.q(`select reason, sum(qty)::numeric q from public.stock_movements where invoice_item_id = $1 group by reason order by reason::text`, [line.id]);
  assert.deepEqual(ret.map((r) => [r.reason, Number(r.q)]), [['return', 3], ['sale', -3]]);

  // voiding a draft moves nothing
  await db.asUser(u.recep);
  const draft = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, inventory_item_id, qty) values ($1, 'product', $2, 1)`, [draft, item]);
  await db.asUser(u.admin);
  await db.q(`select public.void_invoice($1, 'Not needed')`, [draft]);
  assert.equal(await onHand(later), 5);
});
