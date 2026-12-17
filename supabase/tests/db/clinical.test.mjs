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

test('log_access writes ACCESS audit rows for clinical reads', async () => {
  await db.asUser(u.admin);
  await db.q(`select public.log_access('consultations', $1, 'Quality review')`, [consultationId]);
  await expectError(() => db.q(`select public.log_access('staff', $1)`, [consultationId]), { code: '22023' });
  const r = await db.one(`select actor_id, actor_role, action, changed from public.audit_log where action = 'ACCESS' and row_id = $1`, [consultationId]);
  assert.equal(r.actor_id, u.admin);
  assert.equal(r.actor_role, 'admin');
  assert.equal(r.changed.purpose, 'Quality review');
});
