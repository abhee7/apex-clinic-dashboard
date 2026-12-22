// Consultations and prescriptions: ownership, finalisation, immutability.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, seedTeam, makePatient, makeAppointment, expectError, nextWeekday } from './harness.mjs';

let db;
let u;
let patientId;
let apptId;
let consultationId;
const TUE = nextWeekday(2);

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
  patientId = await makePatient(db, 'Clinical Patient', '9800000001');
  apptId = (await makeAppointment(db, { patientId, date: TUE, start: '12:00', end: '12:30' })).id;
});
after(async () => db.close());

test('a consultation can only be opened for a checked-in appointment, by a dermatologist', async () => {
  await db.asUser(u.derm);
  await expectError(() => db.q(`insert into public.consultations (appointment_id) values ($1)`, [apptId]), { hint: 'appointment_not_checked_in' });
  await db.asUser(u.recep);
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [apptId]);
  await db.asUser(u.derm);
  const c = await db.one(
    `insert into public.consultations (appointment_id, patient_id, dermatologist_id, chief_complaint)
     values ($1, gen_random_uuid(), $2, 'Itchy rash') returning *`, [apptId, u.derm2]);
  assert.equal(c.patient_id, patientId, 'patient derived from the appointment');
  assert.equal(c.dermatologist_id, u.derm, 'author is the signed-in dermatologist');
  assert.equal(c.status, 'draft');
  consultationId = c.id;
  await expectError(() => db.q(`insert into public.consultations (appointment_id) values ($1)`, [apptId]), { code: '23505' });
});

test('drafts are editable by the author only; finalise locks the record', async () => {
  await db.asUser(u.derm);
  await db.q(`update public.consultations set diagnosis = 'Contact dermatitis', chief_complaint = null where id = $1`, [consultationId]);
  await expectError(() => db.q(`select public.finalise_consultation($1)`, [consultationId]), { hint: 'chief_complaint_required' });
  await db.q(`update public.consultations set chief_complaint = 'Itchy rash on forearms' where id = $1`, [consultationId]);

  await db.asUser(u.derm2);
  await expectError(() => db.q(`select public.finalise_consultation($1)`, [consultationId]), { hint: 'not_found' });

  await db.asUser(u.derm);
  const f = await db.one(`select * from public.finalise_consultation($1)`, [consultationId]);
  assert.equal(f.status, 'final');
  assert.equal(f.finalised_by, u.derm);
  assert.ok(f.finalised_at);

  await expectError(() => db.q(`update public.consultations set diagnosis = 'Changed' where id = $1`, [consultationId]), { hint: 'consultation_final' });
  await expectError(() => db.q(`update public.consultations set status = 'draft' where id = $1`, [consultationId]), { hint: 'consultation_final' });
  assert.equal((await db.q(`delete from public.consultations where id = $1 returning id`, [consultationId])).length, 0, 'RLS: only drafts deletable');
  await db.asSystem();
  await expectError(() => db.q(`delete from public.consultations where id = $1`, [consultationId]), { hint: 'consultation_final' });
  // even the migration owner cannot edit a finalised consultation's content
  await db.asSystem();
  await expectError(() => db.q(`update public.consultations set diagnosis = 'Changed' where id = $1`, [consultationId]), { hint: 'consultation_final' });
});

test('addenda only on finalised consultations, append-only', async () => {
  await db.asUser(u.derm2);
  const a = await db.one(`insert into public.consultation_addenda (consultation_id, body) values ($1, 'Patch test result: positive to nickel') returning *`, [consultationId]);
  assert.equal(a.created_by, u.derm2);
  await expectError(() => db.q(`update public.consultation_addenda set body = 'x' where id = $1`, [a.id]), { code: '42501' });
  await db.asUser(u.recep);
  await expectError(() => db.q(`insert into public.consultation_addenda (consultation_id, body) values ($1, 'x')`, [consultationId]), { code: '42501' });
});

test('prescriptions: draft edits, finalise assigns RX number, then immutable; void and reissue', async () => {
  await db.asUser(u.derm);
  const rx = await db.one(`insert into public.prescriptions (patient_id, consultation_id, diagnosis, rx_no, status)
                           values (gen_random_uuid(), $1, 'Contact dermatitis', 'RX-HACK', 'draft') returning *`, [consultationId]);
  assert.equal(rx.patient_id, patientId);
  assert.equal(rx.rx_no, null);
  await expectError(() => db.q(`select public.finalise_prescription($1)`, [rx.id]), { hint: 'prescription_empty' });
  await db.q(`insert into public.prescription_items (prescription_id, position, medication_name, strength, frequency, duration, route)
              values ($1, 1, 'Mometasone cream', '0.1%', 'Once daily', '7 days', 'topical'),
                     ($1, 2, 'Levocetirizine', '5 mg', 'At night', '10 days', 'oral')`, [rx.id]);
  await db.q(`update public.prescription_items set duration = '14 days' where prescription_id = $1 and position = 2`, [rx.id]);

  // receptionist cannot see the draft
  await db.asUser(u.recep);
  assert.equal((await db.q(`select id from public.prescriptions where id = $1`, [rx.id])).length, 0);

  await db.asUser(u.derm);
  const fin = await db.one(`select * from public.finalise_prescription($1)`, [rx.id]);
  assert.equal(fin.status, 'final');
  assert.match(fin.rx_no, /^RX-\d{6}$/);
  await expectError(() => db.q(`update public.prescriptions set general_instructions = 'x' where id = $1`, [rx.id]), { hint: 'prescription_final' });
  await expectError(() => db.q(`update public.prescription_items set dosage = 'x' where prescription_id = $1`, [rx.id]), { hint: 'prescription_final' });
  await expectError(() => db.q(`insert into public.prescription_items (prescription_id, medication_name) values ($1, 'x')`, [rx.id]), { hint: 'prescription_final' });
  await expectError(() => db.q(`delete from public.prescription_items where prescription_id = $1`, [rx.id]), { hint: 'prescription_final' });
  assert.equal((await db.q(`delete from public.prescriptions where id = $1 returning id`, [rx.id])).length, 0, 'RLS: only drafts deletable');

  // receptionist can now read it (to print / hand over) but not change it
  await db.asUser(u.recep);
  assert.equal((await db.q(`select id from public.prescriptions where id = $1`, [rx.id])).length, 1);
  assert.equal((await db.q(`select id from public.prescription_items where prescription_id = $1`, [rx.id])).length, 2);
  assert.equal((await db.q(`update public.prescriptions set diagnosis = 'x' where id = $1 returning id`, [rx.id])).length, 0);

  // another dermatologist cannot void it
  await db.asUser(u.derm2);
  await expectError(() => db.q(`select public.void_prescription($1, 'wrong drug')`, [rx.id]), { hint: 'not_found' });

  await db.asUser(u.derm);
  await expectError(() => db.q(`select public.void_prescription($1, '')`, [rx.id]), { code: '23514' });
  const newId = (await db.one(`select public.void_prescription($1, 'Dose correction', true) as id`, [rx.id])).id;
  const old = await db.one(`select status, voided_reason, voided_by, rx_no from public.prescriptions where id = $1`, [rx.id]);
  assert.equal(old.status, 'void');
  assert.equal(old.voided_by, u.derm);
  assert.equal(old.rx_no, fin.rx_no, 'number kept');
  const repl = await db.one(`select status, replaces_id, rx_no from public.prescriptions where id = $1`, [newId]);
  assert.deepEqual(repl, { status: 'draft', replaces_id: rx.id, rx_no: null });
  assert.equal((await db.one(`select count(*)::int n from public.prescription_items where prescription_id = $1`, [newId])).n, 2);
  await expectError(() => db.q(`update public.prescriptions set status = 'final' where id = $1`, [rx.id]), { hint: 'prescription_void' });
  // the receptionist no longer sees the voided one
  await db.asUser(u.recep);
  assert.equal((await db.q(`select id from public.prescriptions where id = $1`, [rx.id])).length, 0);

  // finalise the replacement: next RX number
  await db.asUser(u.derm);
  const fin2 = await db.one(`select * from public.finalise_prescription($1)`, [newId]);
  assert.notEqual(fin2.rx_no, fin.rx_no);
});

test('draft prescriptions can be deleted by their author', async () => {
  await db.asUser(u.derm);
  const rx = await db.one(`insert into public.prescriptions (patient_id) values ($1) returning id`, [patientId]);
  await db.q(`insert into public.prescription_items (prescription_id, medication_name) values ($1, 'x')`, [rx.id]);
  assert.equal((await db.q(`delete from public.prescriptions where id = $1 returning id`, [rx.id])).length, 1);
});

test('medication favourites are private to each dermatologist', async () => {
  await db.asUser(u.derm);
  const f = await db.one(`insert into public.medication_favourites (dermatologist_id, medication_name, strength) values ($1, 'Adapalene gel', '0.1%') returning *`, [u.derm2]);
  assert.equal(f.dermatologist_id, u.derm);
  await db.asUser(u.derm2);
  assert.equal((await db.q(`select id from public.medication_favourites`)).length, 0);
  await db.asUser(u.admin);
  assert.equal((await db.q(`select id from public.medication_favourites`)).length, 0);
});

test('log_access writes ACCESS rows only for records the caller can read (L2)', async () => {
  await db.asUser(u.derm2);
  await db.q(`select public.log_access('consultations', $1, 'Continuity of care')`, [consultationId]);
  await expectError(() => db.q(`select public.log_access('staff', $1)`, [consultationId]), { code: '22023' });
  await expectError(() => db.q(`select public.log_access('consultations', gen_random_uuid())`), { hint: 'not_found' });
  // owner/admin no longer read consultations directly, so they cannot log them either
  await db.asUser(u.admin);
  await expectError(() => db.q(`select public.log_access('consultations', $1)`, [consultationId]), { hint: 'not_found' });
  // receptionist cannot log (or probe the existence of) a consultation
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.log_access('consultations', $1)`, [consultationId]), { hint: 'not_found' });
  await db.q(`select public.log_access('patients', $1, 'Front desk lookup')`, [patientId]);
  await db.asUser(u.admin);
  const r = await db.one(`select actor_id, actor_role, action, changed from public.audit_log where action = 'ACCESS' and row_id = $1`, [consultationId]);
  assert.equal(r.actor_id, u.derm2);
  assert.equal(r.actor_role, 'dermatologist');
  assert.equal(r.changed.purpose, 'Continuity of care');
});

test('owner/admin read clinical records only through open_* RPCs, which log first (M2b)', async () => {
  await db.asUser(u.admin);
  assert.equal((await db.q(`select id from public.consultations`)).length, 0, 'no direct SELECT');
  assert.equal((await db.q(`select id from public.prescriptions`)).length, 0);
  assert.equal((await db.q(`select id from public.consultation_addenda`)).length, 0);
  const before = (await db.one(`select count(*)::int n from public.audit_log where action = 'ACCESS' and table_name = 'consultations' and actor_id = $1`, [u.admin])).n;
  const oc = (await db.one(`select public.open_consultation($1, 'Quality review') as r`, [consultationId])).r;
  assert.equal(oc.consultation.id, consultationId);
  assert.equal(oc.consultation.status, 'final');
  assert.ok(oc.addenda.length >= 1);
  const after = (await db.one(`select count(*)::int n from public.audit_log where action = 'ACCESS' and table_name = 'consultations' and actor_id = $1`, [u.admin])).n;
  assert.equal(after, before + 1);
  await expectError(() => db.q(`select public.open_consultation(gen_random_uuid())`), { hint: 'not_found' });

  const rx = (await db.one(`select id from public.prescriptions where status = 'final' limit 1`).catch(() => null));
  assert.equal(rx, undefined, 'admin cannot list prescriptions directly');
  await db.asUser(u.derm);
  const rxId = (await db.one(`select id from public.prescriptions where status = 'final' limit 1`)).id;
  await db.asUser(u.admin);
  const op = (await db.one(`select public.open_prescription($1) as r`, [rxId])).r;
  assert.equal(op.prescription.id, rxId);
  assert.ok(op.items.length >= 1);
  assert.ok(await db.one(`select 1 from public.audit_log where action = 'ACCESS' and table_name = 'prescriptions' and row_id = $1 and actor_id = $2`, [rxId, u.admin]));

  // MFA: an admin session without aal2 is refused
  await db.asUser(u.admin, { aal: 'aal1' });
  await expectError(() => db.q(`select public.open_consultation($1)`, [consultationId]), { hint: 'mfa_required' });
  // receptionist/staff cannot open consultations
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.open_consultation($1)`, [consultationId]), { hint: 'forbidden' });
  assert.equal((await db.one(`select public.open_prescription($1) as r`, [rxId])).r.prescription.status, 'final');
  await db.asUser(u.staff);
  await expectError(() => db.q(`select public.open_prescription($1)`, [rxId]), { hint: 'forbidden' });
});

test('consultation / prescription indexes: metadata only, owner/admin/dermatologist', async () => {
  const CLINICAL = ['chief_complaint', 'diagnosis', 'clinical_notes', 'examination', 'treatment_plan', 'medical_history',
    'allergies', 'general_instructions', 'medication_name', 'follow_up_advice'];
  for (const key of ['owner', 'admin', 'derm']) {
    await db.asUser(u[key]);
    const ci = await db.q(`select * from public.list_consultation_index()`);
    assert.ok(ci.length >= 1, `${key}: consultation index rows`);
    assert.deepEqual(Object.keys(ci[0]).sort(), ['appointment_id', 'consulted_at', 'dermatologist_id', 'finalised_at', 'has_addenda',
      'id', 'patient_id', 'patient_name', 'patient_no', 'status', 'total_count']);
    assert.equal(Number(ci[0].total_count), ci.length);
    const pi = await db.q(`select * from public.list_prescription_index()`);
    assert.ok(pi.length >= 1, `${key}: prescription index rows`);
    assert.deepEqual(Object.keys(pi[0]).sort(), ['consultation_id', 'created_at', 'dermatologist_id', 'finalised_at', 'id', 'item_count',
      'patient_id', 'patient_name', 'patient_no', 'rx_no', 'status', 'total_count']);
    for (const row of [...ci, ...pi]) for (const f of CLINICAL) assert.equal(f in row, false, `${f} not exposed`);
  }
  await db.asUser(u.owner);
  const c = (await db.q(`select * from public.list_consultation_index($1, 'final')`, [patientId]));
  assert.ok(c.some((r) => r.id === consultationId && r.has_addenda === true && r.patient_name === 'Clinical Patient'));
  assert.equal((await db.q(`select * from public.list_consultation_index(p_status => 'draft', p_patient_id => $1)`, [patientId]))
    .some((r) => r.id === consultationId), false);
  const voided = await db.q(`select * from public.list_prescription_index(p_status => 'void')`);
  assert.ok(voided.length >= 1 && voided.every((r) => r.status === 'void' && Number(r.item_count) >= 1));
  // paging and total count
  const page = await db.q(`select * from public.list_prescription_index(p_limit => 1)`);
  assert.equal(page.length, 1);
  assert.ok(Number(page[0].total_count) >= 2);
  assert.equal((await db.q(`select * from public.list_consultation_index(p_from => current_date + 365)`)).length, 0);
  await expectError(() => db.q(`select * from public.list_prescription_index(p_status => 'nope')`), { code: '22023' });
  // listing logs nothing (no clinical content returned)
  // refused for receptionist / staff, and without MFA
  await db.asUser(u.recep);
  await expectError(() => db.q(`select * from public.list_consultation_index()`), { hint: 'forbidden' });
  await expectError(() => db.q(`select * from public.list_prescription_index()`), { hint: 'forbidden' });
  await db.asUser(u.staff);
  await expectError(() => db.q(`select * from public.list_consultation_index()`), { hint: 'forbidden' });
  await db.asUser(u.owner, { aal: 'aal1' });
  await expectError(() => db.q(`select * from public.list_prescription_index()`), { hint: 'mfa_required' });
});

test('L1: only the booked dermatologist can open the consultation', async () => {
  const p = await makePatient(db, 'L1 Patient', '9800000077');
  const a = await makeAppointment(db, { patientId: p, date: TUE, start: '17:00', end: '17:30' });
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [a.id]);
  await db.asUser(u.derm2);
  await expectError(() => db.q(`insert into public.consultations (appointment_id) values ($1)`, [a.id]), { hint: 'not_your_appointment' });
  await db.asUser(u.derm);
  await db.q(`insert into public.consultations (appointment_id, chief_complaint) values ($1, 'Rash')`, [a.id]);
});
