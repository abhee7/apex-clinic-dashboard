// End-to-end clinic workflows, run as the real roles through the same RPCs and
// tables the admin app uses:
//   a. website enquiry -> request review -> confirmation (and its variants)
//   b. day of the visit: check-in -> consultation -> prescription -> completion
//   c. billing: mixed invoice -> issue (FEFO stock) -> payments -> refund -> void
//   d. scheduling edge cases and illegal transitions
//   e. role boundaries and deactivated staff
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createDb, seedTeam, makePatient, makeAppointment, expectError, nextWeekday, ist, todayIst, addDays } from './harness.mjs';

let db;
let u;
const TUE = nextWeekday(2);
const WED = nextWeekday(3);
const THU = nextWeekday(4);
const FRI = nextWeekday(5);
const SUN = nextWeekday(7);

let serviceId;     // Chemical Peels, priced
let packageId;     // 6-session laser package
let itemId;        // retail product with two batches
let batchSoon;
let batchLate;

// shared between the workflow steps
const flow = {};

function fy(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

function enquiry(over = {}) {
  return {
    full_name: 'Priya Nair',
    phone: '9811100001',
    email: 'priya@example.com',
    age: 31,
    gender: 'female',
    concern: 'Pigmentation on forehead',
    service: 'Pigmentation Treatment',
    preferred_date: TUE,
    preferred_time: '4 PM – 7 PM',
    message: 'Prefer evening',
    consent: true,
    heard_via: 'Instagram',
    page: '/apex-clinic/',
    ...over,
  };
}

let ipCounter = 0;
async function submit(payload) {
  ipCounter += 1;
  await db.asServiceRole();
  const ip = createHash('sha256').update(`ip-${ipCounter}`).digest('hex');
  const phoneHash = createHash('sha256').update(`salt:${payload.phone}:${ipCounter}`).digest('hex');
  const r = await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as ref`, [JSON.stringify(payload), ip, phoneHash]);
  return r.ref;
}

async function leadByRef(ref) {
  return db.one(`select * from public.leads where enquiry_ref = $1`, [ref]);
}

const num = (v) => (v === null || v === undefined ? v : Number(v));

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
  await db.createStaff('recep2', 'receptionist');

  await db.asUser(u.admin);
  serviceId = (await db.one(`select id from public.services where name = 'Chemical Peels'`)).id;
  await db.q(`update public.services set default_price = 2500 where id = $1`, [serviceId]);
  const laser = (await db.one(`select id from public.services where name = 'Laser Hair Reduction'`)).id;
  packageId = (await db.one(
    `insert into public.packages (name, service_id, sessions_count, price, validity_days, gst_rate)
     values ('Laser Hair Reduction - 6 sessions', $1, 6, 6000, 365, 18) returning id`, [laser])).id;
  itemId = (await db.one(
    `insert into public.inventory_items (sku, name, category, unit, reorder_level, sale_price, gst_rate)
     values ('SUN-50', 'Sunscreen SPF 50', 'retail_product', 'tube', 1, 650, 18) returning id`)).id;
  batchLate = (await db.one(`select public.receive_stock($1, 'B-LATE', 5, 300, current_date + 400) as id`, [itemId])).id;
  batchSoon = (await db.one(`select public.receive_stock($1, 'B-SOON', 2, 300, current_date + 60) as id`, [itemId])).id;
});
after(async () => db.close());

async function onHand(batch) {
  await db.asUser(u.admin);
  return Number((await db.one(`select qty_on_hand from public.stock_on_hand where batch_id = $1`, [batch])).qty_on_hand);
}

// ---------------------------------------------------------------------------
// a. Website enquiry -> confirmation
// ---------------------------------------------------------------------------
test('a. website enquiry is reviewed and confirmed into a free slot (new patient)', async () => {
  const ref = await submit(enquiry());
  await db.asUser(u.recep);
  const lead = await leadByRef(ref);
  assert.equal(lead.source, 'website');
  assert.equal(lead.status, 'appointment_requested');
  assert.equal(lead.patient_id, null);
  // the queue the receptionist sees
  const queue = await db.q(`select id from public.leads where status = 'appointment_requested' and archived_at is null`);
  assert.ok(queue.some((r) => r.id === lead.id));

  // review: free slots for the dermatologist on the preferred day
  const slots = await db.q(`select starts_at, ends_at from public.available_slots($1, $2, 30)`, [lead.preferred_date, u.derm]);
  assert.ok(slots.length > 0, 'slots offered');
  const pick = slots.find((s) => new Date(s.starts_at).toISOString() === new Date(ist(TUE, '16:00')).toISOString());
  assert.ok(pick, '16:00 IST is offered');
  assert.equal(new Date(pick.ends_at) - new Date(pick.starts_at), 30 * 60 * 1000);

  const apptId = (await db.one(`select public.confirm_appointment_request($1, $2, $3) as id`,
    [lead.id, u.derm, new Date(pick.starts_at).toISOString()])).id;
  const a = await db.one(`select * from public.appointments where id = $1`, [apptId]);
  assert.equal(a.status, 'confirmed');
  assert.equal(a.dermatologist_id, u.derm);
  assert.equal(a.confirmed_by, u.recep);
  assert.ok(a.confirmed_at);
  assert.equal(a.lead_id, lead.id);
  assert.equal(a.service_id, lead.service_id);
  assert.equal(num(a.fee), 500, 'service has no price -> default consultation fee');
  assert.match(a.appt_no, /^AP-\d{6}$/);

  const l = await db.one(`select status, patient_id, proposed_starts_at from public.leads where id = $1`, [lead.id]);
  assert.equal(l.status, 'appointment_scheduled');
  assert.equal(l.patient_id, a.patient_id);
  const p = await db.one(`select full_name, phone_e164, email, source, status, patient_no from public.patients where id = $1`, [a.patient_id]);
  assert.deepEqual({ ...p, patient_no: undefined }, {
    full_name: 'Priya Nair', phone_e164: '+919811100001', email: 'priya@example.com', source: 'website', status: 'active', patient_no: undefined,
  });

  const n = await db.q(`select template_key, status, to_phone, rendered_body from public.notifications where appointment_id = $1`, [apptId]);
  assert.equal(n.length, 1);
  assert.equal(n[0].template_key, 'appointment_confirmed');
  assert.equal(n[0].status, 'awaiting_configuration', 'WhatsApp not configured: nothing pretends to be sent');
  assert.equal(n[0].to_phone, '+919811100001');
  assert.match(n[0].rendered_body, /Priya Nair/);
  assert.doesNotMatch(n[0].rendered_body, /\{\{/);

  // the slot is gone from the picker
  const after = await db.q(`select starts_at from public.available_slots($1, $2, 30)`, [TUE, u.derm]);
  assert.ok(!after.some((s) => new Date(s.starts_at).toISOString() === new Date(ist(TUE, '16:00')).toISOString()));
  assert.ok(!after.some((s) => new Date(s.starts_at).toISOString() === new Date(ist(TUE, '15:45')).toISOString()), '15:45+30 overlaps');

  // audit trail of the confirmation
  await db.asUser(u.admin);
  const audit = await db.q(
    `select table_name, action, actor_id, actor_role from public.audit_log
     where (table_name = 'appointments' and row_id = $1) or (table_name = 'leads' and row_id = $2) or (table_name = 'patients' and row_id = $3)
     order by id`, [apptId, lead.id, a.patient_id]);
  const keys = audit.map((r) => `${r.table_name}:${r.action}:${r.actor_role}`);
  assert.ok(keys.includes('leads:INSERT:service_role'), 'website insert audited as service_role');
  assert.ok(keys.includes('patients:INSERT:receptionist'));
  assert.ok(keys.includes('appointments:INSERT:receptionist'));
  assert.ok(keys.includes('leads:UPDATE:receptionist'));
  assert.ok(audit.filter((r) => r.actor_role === 'receptionist').every((r) => r.actor_id === u.recep));
  const hist = await db.q(`select from_status, to_status, changed_by from public.appointment_status_history where appointment_id = $1`, [apptId]);
  assert.deepEqual(hist.map((h) => [h.from_status, h.to_status, h.changed_by]), [[null, 'confirmed', u.recep]]);

  flow.patientId = a.patient_id;
  flow.apptId = apptId;
});

test('a. duplicate phone with a different name asks for a decision; both resolutions work', async () => {
  const existing = await makePatient(db, 'Rahul Mehta', '9811100002');

  // 1) link to the existing patient
  const ref1 = await submit(enquiry({ full_name: 'Sneha Mehta', phone: '98111 00002' }));
  await db.asUser(u.recep);
  const lead1 = await leadByRef(ref1);
  const err = await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead1.id, u.derm, ist(WED, '12:00')]),
    { code: 'AP409', hint: 'duplicate_phone' });
  assert.match(err.message, /already uses this phone/);
  // nothing was created by the failed attempt
  assert.equal((await db.one(`select count(*)::int n from public.appointments where lead_id = $1`, [lead1.id])).n, 0);
  assert.equal((await db.one(`select status from public.leads where id = $1`, [lead1.id])).status, 'appointment_requested');

  const a1 = (await db.one(
    `select public.confirm_appointment_request(p_lead_id => $1, p_dermatologist_id => $2, p_starts_at => $3, p_patient_id => $4) as id`,
    [lead1.id, u.derm, ist(WED, '12:00'), existing])).id;
  assert.equal((await db.one(`select patient_id from public.appointments where id = $1`, [a1])).patient_id, existing);
  assert.equal((await db.one(`select patient_id from public.leads where id = $1`, [lead1.id])).patient_id, existing);

  // 2) create a new patient (family member sharing the number)
  const ref2 = await submit(enquiry({ full_name: 'Anil Mehta', phone: '+91 9811100002' }));
  await db.asUser(u.recep);
  const lead2 = await leadByRef(ref2);
  await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead2.id, u.derm, ist(WED, '13:00')]), { hint: 'duplicate_phone' });
  const a2 = (await db.one(
    `select public.confirm_appointment_request(p_lead_id => $1, p_dermatologist_id => $2, p_starts_at => $3, p_create_new_patient => true) as id`,
    [lead2.id, u.derm, ist(WED, '13:00')])).id;
  const p2 = (await db.one(`select patient_id from public.appointments where id = $1`, [a2])).patient_id;
  assert.notEqual(p2, existing);
  assert.equal((await db.one(`select count(*)::int n from public.patients where phone_e164 = '+919811100002'`)).n, 2);
  // the pair now shows up in duplicate review
  const dups = await db.q(`select * from public.patient_duplicate_candidates()`);
  assert.ok(dups.some((d) => d.phone_e164 === '+919811100002' && Number(d.patient_count) === 2));

  // linking to an inactive patient is refused
  const ref3 = await submit(enquiry({ full_name: 'Gita Mehta', phone: '9811100002' }));
  await db.asUser(u.recep);
  await db.q(`update public.patients set status = 'inactive' where id = $1`, [p2]);
  const lead3 = await leadByRef(ref3);
  await expectError(() => db.q(`select public.confirm_appointment_request(p_lead_id => $1, p_dermatologist_id => $2, p_starts_at => $3, p_patient_id => $4)`,
    [lead3.id, u.derm, ist(WED, '14:00'), p2]), { hint: 'patient_not_found' });
});

test('a. propose another time, then reject with a reason', async () => {
  const ref = await submit(enquiry({ full_name: 'Farah Khan', phone: '9811100003', preferred_date: THU }));
  await db.asUser(u.recep);
  const lead = await leadByRef(ref);

  await expectError(() => db.q(`select public.propose_appointment_time($1, $2, $3)`, [lead.id, ist(SUN, '12:00'), u.derm]), { hint: 'outside_clinic_hours' });
  await expectError(() => db.q(`select public.propose_appointment_time($1, $2, $3)`, [lead.id, ist(addDays(todayIst(), -1), '12:00'), u.derm]), { hint: 'in_past' });
  await db.q(`select public.propose_appointment_time($1, $2, $3, $4)`, [lead.id, ist(THU, '19:00'), u.derm, 'Afternoon is full']);
  let l = await db.one(`select status, proposed_starts_at from public.leads where id = $1`, [lead.id]);
  assert.equal(l.status, 'appointment_requested');
  assert.equal(new Date(l.proposed_starts_at).toISOString(), new Date(ist(THU, '19:00')).toISOString());
  const acts = await db.q(`select kind, body, created_by from public.lead_activities where lead_id = $1 and kind = 'system' order by created_at`, [lead.id]);
  assert.ok(acts.some((a) => /Proposed alternative time: .* 07:00 PM - Afternoon is full/.test(a.body) && a.created_by === u.recep));

  // the proposed slot is not held: another booking can still take it
  const other = await makePatient(db, 'Slot Taker', '9811100099');
  await makeAppointment(db, { patientId: other, date: THU, start: '19:00', end: '19:30' });

  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.reject_appointment_request($1, '')`, [lead.id]), { hint: 'reason_required' });
  await db.q(`select public.reject_appointment_request($1, $2)`, [lead.id, 'Patient chose another clinic']);
  l = await db.one(`select status, lost_reason from public.leads where id = $1`, [lead.id]);
  assert.equal(l.status, 'lost');
  assert.equal(l.lost_reason, 'Request declined: Patient chose another clinic');
  // terminal: cannot confirm, propose or reject again
  await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead.id, u.derm, ist(THU, '15:00')]), { hint: 'lead_not_pending' });
  await expectError(() => db.q(`select public.propose_appointment_time($1, $2, $3)`, [lead.id, ist(THU, '15:00'), u.derm]), { hint: 'lead_not_pending' });
  await expectError(() => db.q(`select public.reject_appointment_request($1, 'again')`, [lead.id]), { hint: 'lead_not_pending' });
  // no patient, no appointment, no confirmation message
  assert.equal((await db.one(`select count(*)::int n from public.patients where phone_e164 = '+919811100003'`)).n, 0);
  assert.equal((await db.one(`select count(*)::int n from public.notifications where lead_id = $1 and template_key <> 'request_received'`, [lead.id])).n, 0);
});

// ---------------------------------------------------------------------------
// b. Day of the visit
// ---------------------------------------------------------------------------
test('b. check-in -> consultation -> prescription -> completion (package session consumed)', async () => {
  const { patientId, apptId } = flow;
  // a package bought earlier, linked to today's appointment by the front desk
  await db.asUser(u.recep);
  const sold = await db.one(`select * from public.sell_package($1, $2)`, [patientId, packageId]);
  flow.visitPackage = sold.patient_package_id;
  flow.visitPackageInvoice = sold.invoice_id;
  await db.q(`update public.appointments set patient_package_id = $2 where id = $1`, [apptId, sold.patient_package_id]);

  // a consultation cannot be opened before check-in
  await db.asUser(u.derm);
  await expectError(() => db.q(`insert into public.consultations (appointment_id, patient_id, dermatologist_id) values ($1, $2, $3)`,
    [apptId, patientId, u.derm]), { hint: 'appointment_not_checked_in' });

  await db.asUser(u.recep);
  const ci = await db.one(`select * from public.set_appointment_status($1, 'checked_in')`, [apptId]);
  assert.equal(ci.status, 'checked_in');
  assert.ok(ci.checked_in_at);

  // another dermatologist cannot move someone else's appointment
  await db.asUser(u.derm2);
  await expectError(() => db.q(`select public.set_appointment_status($1, 'in_consultation')`, [apptId]), { hint: 'not_found' });
  await db.asUser(u.derm);
  await db.q(`select public.set_appointment_status($1, 'in_consultation')`, [apptId]);

  // consultation draft (patient and author are taken from the appointment / caller)
  const c = await db.one(
    `insert into public.consultations (appointment_id, patient_id, dermatologist_id, concern_area)
     values ($1, gen_random_uuid(), $2, 'skin') returning *`, [apptId, u.derm2]);
  assert.equal(c.patient_id, patientId);
  assert.equal(c.dermatologist_id, u.derm);
  assert.equal(c.status, 'draft');
  // autosave edits
  await db.q(`update public.consultations set chief_complaint = 'Melasma, 6 months', diagnosis = 'Epidermal melasma',
              treatment_plan = 'Topical triple combination; sun protection' where id = $1`, [c.id]);
  // the other dermatologist can read but not edit or finalise it
  await db.asUser(u.derm2);
  assert.equal((await db.q(`select id from public.consultations where id = $1`, [c.id])).length, 1);
  assert.equal((await db.q(`update public.consultations set diagnosis = 'x' where id = $1 returning id`, [c.id])).length, 0);
  await expectError(() => db.q(`select public.finalise_consultation($1)`, [c.id]), { hint: 'not_found' });
  await db.asUser(u.derm);
  const fin = await db.one(`select * from public.finalise_consultation($1)`, [c.id]);
  assert.equal(fin.status, 'final');
  assert.equal(fin.finalised_by, u.derm);
  assert.equal(fin.diagnosis, 'Epidermal melasma');
  await expectError(() => db.q(`update public.consultations set diagnosis = 'changed' where id = $1`, [c.id]), { hint: 'consultation_final' });

  // prescription draft with two medicines
  const rx = await db.one(`insert into public.prescriptions (patient_id, consultation_id, dermatologist_id, diagnosis)
                           values (gen_random_uuid(), $1, $2, 'Epidermal melasma') returning *`, [c.id, u.derm2]);
  assert.equal(rx.patient_id, patientId);
  assert.equal(rx.dermatologist_id, u.derm);
  assert.equal(rx.rx_no, null);
  await db.q(`insert into public.prescription_items (prescription_id, position, medication_name, strength, dosage, frequency, duration, route)
              values ($1, 1, 'Hydroquinone cream', '2%', 'Thin layer', 'Once at night', '8 weeks', 'topical'),
                     ($1, 2, 'Sunscreen SPF 50', null, 'Liberal', 'Every 3 hours', 'Ongoing', 'topical')`, [rx.id]);

  // the receptionist cannot see the draft yet
  await db.asUser(u.recep);
  assert.equal((await db.q(`select id from public.prescriptions where id = $1`, [rx.id])).length, 0);
  assert.equal((await db.q(`select id from public.prescription_items where prescription_id = $1`, [rx.id])).length, 0);

  await db.asUser(u.derm);
  const frx = await db.one(`select * from public.finalise_prescription($1)`, [rx.id]);
  assert.equal(frx.status, 'final');
  assert.match(frx.rx_no, /^RX-\d{6}$/);
  assert.ok(frx.finalised_at);
  await expectError(() => db.q(`insert into public.prescription_items (prescription_id, medication_name) values ($1, 'Extra')`, [rx.id]), { hint: 'prescription_final' });

  // front desk: finalised prescription (with both items) visible; consultation is not
  await db.asUser(u.recep);
  const seen = await db.one(`select rx_no, status from public.prescriptions where id = $1`, [rx.id]);
  assert.equal(seen.rx_no, frx.rx_no);
  const items = await db.q(`select medication_name from public.prescription_items where prescription_id = $1 order by position`, [rx.id]);
  assert.deepEqual(items.map((i) => i.medication_name), ['Hydroquinone cream', 'Sunscreen SPF 50']);
  assert.equal((await db.q(`select id from public.consultations where id = $1`, [c.id])).length, 0);
  assert.equal((await db.q(`select id from public.consultation_addenda`)).length, 0);
  assert.equal((await db.q(`update public.prescriptions set diagnosis = 'x' where id = $1 returning id`, [rx.id])).length, 0);

  // the dermatologist completes the visit; the linked package session is consumed
  await db.asUser(u.derm);
  const done = await db.one(`select * from public.set_appointment_status($1, 'completed')`, [apptId]);
  assert.equal(done.status, 'completed');
  assert.ok(done.completed_at);
  await db.asUser(u.recep);
  const pp = await db.one(`select sessions_used, sessions_total, status from public.patient_packages where id = $1`, [flow.visitPackage]);
  assert.deepEqual(pp, { sessions_used: 1, sessions_total: 6, status: 'active' });
  const ps = await db.one(`select appointment_id, used_on, recorded_by from public.package_sessions where patient_package_id = $1`, [flow.visitPackage]);
  assert.equal(ps.appointment_id, apptId);
  assert.equal(ps.recorded_by, u.derm);
  // completing is terminal
  await expectError(() => db.q(`select public.set_appointment_status($1, 'confirmed')`, [apptId]), { hint: 'invalid_status_transition' });

  const hist = await db.q(`select from_status, to_status from public.appointment_status_history where appointment_id = $1 order by id`, [apptId]);
  assert.deepEqual(hist.map((h) => `${h.from_status ?? '-'}>${h.to_status}`),
    ['->confirmed', 'confirmed>checked_in', 'checked_in>in_consultation', 'in_consultation>completed']);
  flow.rxId = rx.id;
  flow.consultationId = c.id;
});

// ---------------------------------------------------------------------------
// c. Billing
// ---------------------------------------------------------------------------
test('c. mixed invoice: service + product + package -> issue (FEFO) -> part/full payment -> refund -> void', async () => {
  const { patientId, apptId } = flow;
  await db.asUser(u.recep);
  const inv = (await db.one(`insert into public.invoices (patient_id, appointment_id) values ($1, $2) returning id`, [patientId, apptId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, service_id, qty, gst_rate) values ($1, 'service', $2, 1, 18)`, [inv, serviceId]);
  await db.q(`insert into public.invoice_items (invoice_id, kind, inventory_item_id, qty, gst_rate) values ($1, 'product', $2, 3, 18)`, [inv, itemId]);
  const sold = await db.one(`select * from public.sell_package($1, $2, $3)`, [patientId, packageId, inv]);
  assert.equal(sold.invoice_id, inv, 'package line added to the same draft');
  flow.billPackage = sold.patient_package_id;

  let i = await db.one(`select status, subtotal, discount, tax_total, total, invoice_no from public.invoices where id = $1`, [inv]);
  // 2500 + 3 x 650 + 6000 = 10450; GST 18% = 1881; total 12331
  assert.deepEqual([i.status, num(i.subtotal), num(i.discount), num(i.tax_total), num(i.total), i.invoice_no],
    ['draft', 10450, 0, 1881, 12331, null]);
  const lines = await db.q(`select kind, description, unit_price from public.invoice_items where invoice_id = $1 order by created_at`, [inv]);
  assert.deepEqual(lines.map((l) => [l.kind, l.description, num(l.unit_price)]), [
    ['service', 'Chemical Peels', 2500],
    ['product', 'Sunscreen SPF 50', 650],
    ['package', 'Laser Hair Reduction - 6 sessions (6 sessions)', 6000],
  ]);
  // a package invoice for another patient is refused
  const stranger = await makePatient(db, 'Stranger', '9811100098');
  await db.asUser(u.recep);
  await expectError(() => db.q(`select * from public.sell_package($1, $2, $3)`, [stranger, packageId, inv]), { code: '23514' });

  // issue: number assigned, stock deducted first-expiry-first-out
  const issued = await db.one(`select * from public.issue_invoice($1)`, [inv]);
  assert.equal(issued.status, 'issued');
  assert.equal(issued.invoice_no, `APX/${fy(todayIst())}/0001`);
  assert.equal(issued.issue_date instanceof Date ? issued.issue_date.toISOString().slice(0, 10) : String(issued.issue_date).slice(0, 10), todayIst());
  assert.equal(await onHand(batchSoon), 0);
  assert.equal(await onHand(batchLate), 4);
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.issue_invoice($1)`, [inv]), { hint: 'not_found' });

  // payments
  await expectError(() => db.q(`select public.record_payment($1, 0, 'cash')`, [inv]), { code: '23514' });
  await expectError(() => db.q(`select public.record_payment($1, 12331.01, 'cash')`, [inv]), { hint: 'overpayment' });
  await db.q(`select public.record_payment($1, 5000, 'upi', 'UPI-7781')`, [inv]);
  i = await db.one(`select status, amount_paid from public.invoices where id = $1`, [inv]);
  assert.deepEqual([i.status, num(i.amount_paid)], ['partially_paid', 5000]);
  await db.q(`select public.record_payment($1, 7331, 'card', 'CARD-1')`, [inv]);
  i = await db.one(`select status, amount_paid from public.invoices where id = $1`, [inv]);
  assert.deepEqual([i.status, num(i.amount_paid)], ['paid', 12331]);

  // receptionist cannot refund or void
  const upi = (await db.one(`select id from public.payments where invoice_id = $1 and method = 'upi'`, [inv])).id;
  const card = (await db.one(`select id from public.payments where invoice_id = $1 and method = 'card'`, [inv])).id;
  await expectError(() => db.q(`select public.refund_payment($1, 100, 'x')`, [upi]), { hint: 'admin_only' });
  await expectError(() => db.q(`select public.void_invoice($1, 'x')`, [inv]), { hint: 'admin_only' });

  // admin: void is blocked while money is held
  await db.asUser(u.admin);
  await expectError(() => db.q(`select public.void_invoice($1, 'Billed in error')`, [inv]), { hint: 'invoice_has_payments' });
  await db.q(`select public.refund_payment($1, 1000, 'Product returned', 'cash')`, [card]);
  i = await db.one(`select status, amount_paid, amount_refunded from public.invoices where id = $1`, [inv]);
  assert.deepEqual([i.status, num(i.amount_paid), num(i.amount_refunded)], ['partially_paid', 12331, 1000]);
  await expectError(() => db.q(`select public.void_invoice($1, 'Billed in error')`, [inv]), { hint: 'invoice_has_payments' });
  await expectError(() => db.q(`select public.refund_payment($1, 6332, 'too much')`, [card]), { hint: 'refund_exceeds_payment' });
  await db.q(`select public.refund_payment($1, 6331, 'Treatment cancelled')`, [card]);
  await db.q(`select public.refund_payment($1, 5000, 'Treatment cancelled')`, [upi]);
  i = await db.one(`select status, amount_refunded from public.invoices where id = $1`, [inv]);
  assert.deepEqual([i.status, num(i.amount_refunded)], ['refunded', 12331]);
  assert.equal(await onHand(batchLate), 4, 'refunds alone do not move stock');

  // an upcoming visit booked against the package sold on this invoice
  const upcoming = await makeAppointment(db, { patientId, dermKey: 'derm2', date: THU, start: '13:00', end: '13:30' });
  await db.asUser(u.recep);
  await db.q(`update public.appointments set patient_package_id = $2 where id = $1`, [upcoming.id, flow.billPackage]);

  // after a full refund the invoice can be voided; stock comes back; the package sold on it is cancelled
  await db.asUser(u.admin);
  const v = await db.one(`select * from public.void_invoice($1, 'Billed in error')`, [inv]);
  assert.equal(v.status, 'void');
  assert.equal(v.invoice_no, issued.invoice_no, 'number kept (gapless sequence)');
  assert.equal(await onHand(batchSoon), 2);
  assert.equal(await onHand(batchLate), 5);
  await db.asUser(u.recep);
  const pp = await db.one(`select status from public.patient_packages where id = $1`, [flow.billPackage]);
  assert.equal(pp.status, 'cancelled', 'a package whose sale was voided cannot still be used');
  await expectError(() => db.q(`insert into public.package_sessions (patient_package_id) values ($1)`, [flow.billPackage]), { hint: 'package_not_active' });
  // the upcoming visit was unlinked, so it can still be completed normally
  assert.equal((await db.one(`select patient_package_id from public.appointments where id = $1`, [upcoming.id])).patient_package_id, null);
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [upcoming.id]);
  await db.asUser(u.derm2);
  assert.equal((await db.one(`select status from public.set_appointment_status($1, 'completed')`, [upcoming.id])).status, 'completed');
  await db.asUser(u.recep);
  // no further payments on a void invoice
  await expectError(() => db.q(`select public.record_payment($1, 1, 'cash')`, [inv]), { hint: 'invoice_not_payable' });

  // the next issued invoice continues the sequence
  const inv2 = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, description, unit_price) values ($1, 'other', 'Consultation', 500)`, [inv2]);
  assert.equal((await db.one(`select * from public.issue_invoice($1)`, [inv2])).invoice_no, `APX/${fy(todayIst())}/0002`);
});

test('c. draft invoices that sold a package can be deleted (unused package released) unless a session was used', async () => {
  const { patientId } = flow;
  await db.asUser(u.recep);
  // the package sold in (b) has a used session: deleting its draft invoice is refused
  await expectError(() => db.q(`delete from public.invoices where id = $1`, [flow.visitPackageInvoice]), { hint: 'package_in_use' });
  assert.equal((await db.q(`select id from public.invoices where id = $1`, [flow.visitPackageInvoice])).length, 1);

  // an unused package on a draft is released together with the draft
  const sold = await db.one(`select * from public.sell_package($1, $2)`, [patientId, packageId]);
  const deleted = await db.q(`delete from public.invoices where id = $1 returning id`, [sold.invoice_id]);
  assert.equal(deleted.length, 1);
  assert.equal((await db.q(`select id from public.patient_packages where id = $1`, [sold.patient_package_id])).length, 0);

  // removing only the package line releases the package as well
  const sold2 = await db.one(`select * from public.sell_package($1, $2)`, [patientId, packageId]);
  await db.q(`insert into public.invoice_items (invoice_id, kind, description, unit_price) values ($1, 'other', 'Consultation', 500)`, [sold2.invoice_id]);
  await db.q(`delete from public.invoice_items where invoice_id = $1 and kind = 'package'`, [sold2.invoice_id]);
  assert.equal((await db.q(`select id from public.patient_packages where id = $1`, [sold2.patient_package_id])).length, 0);
  assert.equal(num((await db.one(`select total from public.invoices where id = $1`, [sold2.invoice_id])).total), 500);
});

test('c. a package cannot be linked to (or rescheduled into) a visit after its expiry, so completion never fails on it', async () => {
  await db.asUser(u.admin);
  const shortPkg = (await db.one(`insert into public.packages (name, sessions_count, price, validity_days) values ('Peel trial - 2 sessions', 2, 1000, 10) returning id`)).id;
  const p = await makePatient(db, 'Expiry Patient', '9811100040');
  await db.asUser(u.recep);
  const sold = await db.one(`select * from public.sell_package($1, $2)`, [p, shortPkg]);
  const expires = (await db.one(`select to_char(expires_on, 'YYYY-MM-DD') d from public.patient_packages where id = $1`, [sold.patient_package_id])).d;
  const inside = await makeAppointment(db, { patientId: p, date: nextWeekday(2, 2), start: '12:00', end: '12:30' });
  const outside = await makeAppointment(db, { patientId: p, date: nextWeekday(2, 12), start: '12:00', end: '12:30' });
  assert.ok(addDays(expires, 1) <= nextWeekday(2, 12));
  await db.asUser(u.recep);
  await expectError(() => db.q(`update public.appointments set patient_package_id = $2 where id = $1`, [outside.id, sold.patient_package_id]), { hint: 'package_expired' });
  await db.q(`update public.appointments set patient_package_id = $2 where id = $1`, [inside.id, sold.patient_package_id]);
  await expectError(() => db.q(`select public.reschedule_appointment($1, $2)`, [inside.id, ist(nextWeekday(2, 12), '13:00')]), { hint: 'package_expired' });
  // the linked visit completes and consumes a session
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [inside.id]);
  await db.asUser(u.derm);
  await db.q(`select public.set_appointment_status($1, 'completed')`, [inside.id]);
  await db.asUser(u.recep);
  assert.equal((await db.one(`select sessions_used from public.patient_packages where id = $1`, [sold.patient_package_id])).sessions_used, 1);
});

// ---------------------------------------------------------------------------
// d. Scheduling edge cases
// ---------------------------------------------------------------------------
test('d. overlapping bookings, closed days, leave, hours, reschedule conflicts, slot reuse, illegal transitions', async () => {
  const pa = await makePatient(db, 'Edge A', '9811100010');
  const pb = await makePatient(db, 'Edge B', '9811100011');

  // two overlapping bookings for the same dermatologist: the second is rejected by the constraint
  const first = await makeAppointment(db, { patientId: pa, date: FRI, start: '15:00', end: '15:30' });
  await expectError(() => makeAppointment(db, { patientId: pb, date: FRI, start: '15:15', end: '15:45' }), { code: '23P01' });
  // requested (unconfirmed) bookings also hold the slot
  await db.asUser(u.recep);
  await expectError(() => db.q(`insert into public.appointments (patient_id, dermatologist_id, starts_at, ends_at, status) values ($1, $2, $3, $4, 'requested')`,
    [pb, u.derm, ist(FRI, '15:00'), ist(FRI, '15:30')]), { code: '23P01' });

  // holiday
  await db.asUser(u.admin);
  const HOL = addDays(FRI, 7);
  await db.q(`insert into public.clinic_holidays (holiday_date, reason) values ($1, 'Clinic closed')`, [HOL]);
  await expectError(() => makeAppointment(db, { patientId: pa, date: HOL, start: '13:00', end: '13:30' }), { hint: 'clinic_holiday' });
  await db.asUser(u.recep);
  assert.equal((await db.q(`select * from public.available_slots($1, $2)`, [HOL, u.derm])).length, 0);

  // leave
  await db.asUser(u.admin);
  const LEAVE = addDays(WED, 7);
  await db.q(`insert into public.staff_leave (staff_id, period, reason) values ($1, daterange($2::date, $3::date, '[]'), 'Conference')`, [u.derm, LEAVE, addDays(LEAVE, 1)]);
  await expectError(() => makeAppointment(db, { patientId: pa, date: LEAVE, start: '13:00', end: '13:30' }), { hint: 'dermatologist_on_leave' });
  await expectError(() => makeAppointment(db, { patientId: pa, date: addDays(LEAVE, 1), start: '13:00', end: '13:30' }), { hint: 'dermatologist_on_leave' });
  await makeAppointment(db, { patientId: pa, dermKey: 'derm2', date: LEAVE, start: '13:00', end: '13:30' });

  // outside hours (before opening, across closing) and Sunday
  await expectError(() => makeAppointment(db, { patientId: pa, date: FRI, start: '10:00', end: '10:30' }), { hint: 'outside_clinic_hours' });
  await expectError(() => makeAppointment(db, { patientId: pa, date: FRI, start: '20:50', end: '21:20' }), { hint: 'outside_clinic_hours' });
  await expectError(() => makeAppointment(db, { patientId: pa, date: SUN, start: '12:00', end: '12:30' }), { hint: 'outside_clinic_hours' });
  // confirming a website request into a Sunday is refused the same way
  const ref = await submit(enquiry({ full_name: 'Sunday Seeker', phone: '9811100012' }));
  await db.asUser(u.recep);
  const lead = await leadByRef(ref);
  await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead.id, u.derm, ist(SUN, '12:00')]), { hint: 'outside_clinic_hours' });
  await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead.id, u.derm, ist(HOL, '12:00')]), { hint: 'clinic_holiday' });

  // reschedule into a conflict is rejected; into a free slot works and keeps the duration
  const second = await makeAppointment(db, { patientId: pb, date: FRI, start: '16:00', end: '16:30' });
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.reschedule_appointment($1, $2)`, [second.id, ist(FRI, '15:10')]), { code: '23P01' });
  await expectError(() => db.q(`select public.reschedule_appointment($1, $2)`, [second.id, ist(HOL, '15:10')]), { hint: 'clinic_holiday' });
  const moved = await db.one(`select * from public.reschedule_appointment($1, $2, null, null, 'Patient request')`, [second.id, ist(FRI, '17:00')]);
  assert.equal(new Date(moved.ends_at).toISOString(), new Date(ist(FRI, '17:30')).toISOString());

  // a cancelled slot can be booked again
  await expectError(() => db.q(`select public.set_appointment_status($1, 'cancelled')`, [first.id]), { hint: 'reason_required' });
  await db.q(`select public.set_appointment_status($1, 'cancelled', 'Patient unwell')`, [first.id]);
  const reuse = await makeAppointment(db, { patientId: pb, date: FRI, start: '15:00', end: '15:30' });
  assert.equal(reuse.status, 'confirmed');
  const cancelMsg = await db.q(`select template_key from public.notifications where appointment_id = $1 order by created_at`, [first.id]);
  assert.deepEqual(cancelMsg.map((n) => n.template_key), ['appointment_confirmed', 'appointment_cancelled']);

  // illegal transitions
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.set_appointment_status($1, 'confirmed')`, [first.id]), { hint: 'invalid_status_transition' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'in_consultation')`, [reuse.id]), { hint: 'invalid_status_transition' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'completed')`, [reuse.id]), { hint: 'invalid_status_transition' });
  await db.q(`select public.set_appointment_status($1, 'no_show')`, [reuse.id]);
  await expectError(() => db.q(`select public.set_appointment_status($1, 'checked_in')`, [reuse.id]), { hint: 'invalid_status_transition' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'confirmed')`, [flow.apptId]), { hint: 'invalid_status_transition' });
  // a completed appointment cannot be rescheduled
  await expectError(() => db.q(`select public.reschedule_appointment($1, $2)`, [flow.apptId, ist(FRI, '18:00')]), { hint: 'not_reschedulable' });
  // no-show frees the slot too
  await makeAppointment(db, { patientId: pa, date: FRI, start: '15:00', end: '15:30' });
});

// ---------------------------------------------------------------------------
// e. Roles
// ---------------------------------------------------------------------------
test('e. staff role: reads leads, may add notes only', async () => {
  await db.asUser(u.recep);
  const lead = (await db.one(`insert into public.leads (full_name, phone_e164, source) values ('Role Lead', '9811100020', 'phone') returning id`)).id;
  await db.asUser(u.staff);
  assert.equal((await db.q(`select id from public.leads where id = $1`, [lead])).length, 1);
  await expectError(() => db.q(`insert into public.leads (full_name, phone_e164, source) values ('X', '9811100021', 'phone')`), { code: '42501' });
  assert.equal((await db.q(`update public.leads set status = 'contacted' where id = $1 returning id`, [lead])).length, 0);
  assert.equal((await db.q(`delete from public.leads where id = $1 returning id`, [lead])).length, 0);
  await db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'note', 'Called back, no answer')`, [lead]);
  await expectError(() => db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'call', 'x')`, [lead]), { code: '42501' });
  await expectError(() => db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'status_change', 'x')`, [lead]), { code: '42501' });
  await expectError(() => db.q(`select public.convert_lead($1)`, [lead]), { hint: 'forbidden' });
  await expectError(() => db.q(`select public.log_lead_event($1, 'x')`, [lead]), { hint: 'forbidden' });
  await expectError(() => db.q(`select public.reject_appointment_request($1, 'x')`, [lead]), { hint: 'forbidden' });
  // own note cannot be edited or deleted afterwards (front desk only)
  assert.equal((await db.q(`update public.lead_activities set body = 'edited' where lead_id = $1 returning id`, [lead])).length, 0);
  // the dermatologist reads leads but cannot write them
  await db.asUser(u.derm);
  assert.equal((await db.q(`select id from public.leads where id = $1`, [lead])).length, 1);
  assert.equal((await db.q(`update public.leads set status = 'contacted' where id = $1 returning id`, [lead])).length, 0);
  await expectError(() => db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'note', 'x')`, [lead]), { code: '42501' });
});

test('e. dermatologists cannot edit each other\'s clinical records; front desk cannot write clinical data', async () => {
  // derm2 attempts on derm's finalised + draft records
  await db.asUser(u.derm);
  const appt = await makeAppointment(db, { patientId: flow.patientId, date: addDays(FRI, 14), start: '12:00', end: '12:30' });
  await db.asUser(u.recep);
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [appt.id]);
  await db.asUser(u.derm);
  const draft = (await db.one(`insert into public.consultations (appointment_id, patient_id, dermatologist_id, chief_complaint) values ($1, $2, $3, 'Hair fall') returning id`,
    [appt.id, flow.patientId, u.derm])).id;
  await db.asUser(u.derm2);
  assert.equal((await db.q(`update public.consultations set chief_complaint = 'hijack' where id = $1 returning id`, [draft])).length, 0);
  assert.equal((await db.q(`delete from public.consultations where id = $1 returning id`, [draft])).length, 0);
  assert.equal((await db.q(`update public.prescriptions set diagnosis = 'hijack' where id = $1 returning id`, [flow.rxId])).length, 0);
  await expectError(() => db.q(`select public.void_prescription($1, 'not mine')`, [flow.rxId]), { hint: 'not_found' });
  await expectError(() => db.q(`insert into public.prescription_items (prescription_id, medication_name) values ($1, 'x')`, [flow.rxId]), { code: '42501' });
  // derm2 can add an addendum to a finalised consultation (continuity of care) but not edit it
  await db.q(`insert into public.consultation_addenda (consultation_id, body) values ($1, 'Reviewed by second dermatologist')`, [flow.consultationId]);
  await db.asUser(u.derm);
  assert.equal((await db.one(`select chief_complaint from public.consultations where id = $1`, [draft])).chief_complaint, 'Hair fall');

  // front desk: no clinical writes
  await db.asUser(u.recep);
  await expectError(() => db.q(`insert into public.consultation_addenda (consultation_id, body) values ($1, 'x')`, [flow.consultationId]), { code: '42501' });
  await expectError(() => db.q(`insert into public.prescriptions (patient_id, dermatologist_id) values ($1, $2)`, [flow.patientId, u.derm]), { code: '42501' });
});

test('e. receptionist cannot refund or void; staff cannot take payments', async () => {
  await db.asUser(u.recep);
  const inv = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [flow.patientId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, description, unit_price) values ($1, 'other', 'Follow-up', 300)`, [inv]);
  await db.q(`select public.issue_invoice($1)`, [inv]);
  const pay = await db.one(`select * from public.record_payment($1, 300, 'cash')`, [inv]);
  await expectError(() => db.q(`select public.refund_payment($1, 300, 'x')`, [pay.id]), { hint: 'admin_only' });
  await expectError(() => db.q(`insert into public.refunds (invoice_id, payment_id, amount, method, reason) values ($1, $2, 300, 'cash', 'x')`, [inv, pay.id]), { code: '42501' });
  await expectError(() => db.q(`select public.void_invoice($1, 'x')`, [inv]), { hint: 'admin_only' });
  await expectError(() => db.q(`update public.invoices set status = 'void', void_reason = 'x' where id = $1`, [inv]), { hint: 'admin_only' });
  await db.asUser(u.staff);
  assert.equal((await db.q(`select id from public.invoices where id = $1`, [inv])).length, 1, 'staff can read invoices');
  await expectError(() => db.q(`select public.record_payment($1, 1, 'cash')`, [inv]), { code: '42501' });
  await db.asUser(u.derm);
  await expectError(() => db.q(`insert into public.invoices (patient_id) values ($1)`, [flow.patientId]), { code: '42501' });
});

test('e. deactivated staff are blocked from everything', async () => {
  // recep2 works normally while active
  await db.asUser(u.recep2);
  assert.ok((await db.q(`select id from public.patients`)).length > 0);
  await db.asUser(u.admin);
  await db.q(`update public.staff set is_active = false where id = $1`, [u.recep2]);

  await db.asUser(u.recep2);
  for (const t of ['patients', 'leads', 'appointments', 'invoices', 'payments', 'prescriptions', 'services', 'clinic_settings',
    'notifications', 'patient_packages', 'inventory_items', 'stock_on_hand', 'staff_directory', 'lead_activities']) {
    assert.equal((await db.q(`select 1 from public.${t}`)).length, 0, `${t} hidden`);
  }
  assert.equal((await db.q(`select * from public.available_slots($1, $2)`, [addDays(TUE, 7), u.derm])).length, 0);
  await expectError(() => db.q(`insert into public.patients (full_name, phone_e164) values ('X', '9811100030')`), { code: '42501' });
  await expectError(() => db.q(`insert into public.leads (full_name, phone_e164, source) values ('X', '9811100030', 'phone')`), { code: '42501' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'cancelled', 'x')`, [flow.apptId]), { hint: 'not_found' });
  await expectError(() => db.q(`select public.confirm_appointment_request(gen_random_uuid(), $1, $2)`, [u.derm, ist(addDays(TUE, 7), '12:00')]), { hint: 'forbidden' });
  await expectError(() => db.q(`select public.queue_notification('appointment_confirmed', $1)`, [flow.patientId]), { hint: 'forbidden' });
  await expectError(() => db.q(`select public.log_access('patients', $1)`, [flow.patientId]), { code: '42501' });
  await expectError(() => db.q(`select public.update_my_profile('New Name')`), { hint: 'forbidden' });
  await expectError(() => db.q(`select * from public.sell_package($1, $2)`, [flow.patientId, packageId]), { hint: 'forbidden' });
  // own staff row is still readable (so the app can say "account deactivated"), nothing else
  const me = await db.q(`select is_active from public.staff where id = $1`, [u.recep2]);
  assert.deepEqual(me.map((r) => r.is_active), [false]);
  assert.equal((await db.q(`select id from public.staff where id <> $1`, [u.recep2])).length, 0);
});
