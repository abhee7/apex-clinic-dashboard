// Scheduling rules: double booking, clinic hours, holidays, leave,
// availability, status transitions, history.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, seedTeam, makePatient, makeAppointment, expectError, nextWeekday, ist, addDays } from './harness.mjs';

let db;
let u;
let p1;
let p2;
const MON = nextWeekday(1);
const TUE = nextWeekday(2);
const WED = nextWeekday(3);
const THU = nextWeekday(4);
const SAT = nextWeekday(6);
const SUN = nextWeekday(7);

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
  p1 = await makePatient(db, 'Asha Kulkarni', '9876500001');
  p2 = await makePatient(db, 'Ravi Deshmukh', '9876500002');
});
after(async () => db.close());

test('double booking is rejected by the exclusion constraint (overlaps, not just equal starts)', async () => {
  await makeAppointment(db, { patientId: p1, date: MON, start: '14:00', end: '14:30' });
  await expectError(() => makeAppointment(db, { patientId: p2, date: MON, start: '14:00', end: '14:30' }), { code: '23P01' });
  await expectError(() => makeAppointment(db, { patientId: p2, date: MON, start: '14:15', end: '14:45' }), { code: '23P01' });
  await expectError(() => makeAppointment(db, { patientId: p2, date: MON, start: '13:45', end: '14:05' }), { code: '23P01' });
  await expectError(() => makeAppointment(db, { patientId: p2, date: MON, start: '13:00', end: '15:00' }), { code: '23P01' });
  // touching ranges are fine ([) half-open)
  await makeAppointment(db, { patientId: p2, date: MON, start: '14:30', end: '15:00' });
  await makeAppointment(db, { patientId: p2, date: MON, start: '13:30', end: '14:00' });
  // a different dermatologist may take the same slot
  await makeAppointment(db, { patientId: p2, dermKey: 'derm2', date: MON, start: '14:00', end: '14:30' });
});

test('cancelled, rejected and no-show appointments do not block the slot', async () => {
  const a = await makeAppointment(db, { patientId: p1, date: MON, start: '16:00', end: '16:30' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'cancelled')`, [a.id]), { hint: 'reason_required' });
  await db.q(`select public.set_appointment_status($1, 'cancelled', 'Patient travelling')`, [a.id]);
  await makeAppointment(db, { patientId: p2, date: MON, start: '16:00', end: '16:30' });
  // rescheduling into a taken slot is rejected
  const b = await makeAppointment(db, { patientId: p1, date: MON, start: '17:00', end: '17:30' });
  await expectError(() => db.q(`select public.reschedule_appointment($1, $2)`, [b.id, ist(MON, '16:15')]), { code: '23P01' });
  // reactivating a cancelled appointment is not a legal transition
  await expectError(() => db.q(`select public.set_appointment_status($1, 'confirmed')`, [a.id]), { hint: 'invalid_status_transition' });
});

test('concurrent-style race: second insert of the same slot fails even in separate statements', async () => {
  // PGlite is single-connection; the constraint (not application code) is what blocks the second booking.
  await db.asUser(u.recep);
  await db.q(`insert into public.appointments (patient_id, dermatologist_id, starts_at, ends_at)
              values ($1, $2, $3, $4)`, [p1, u.derm, ist(WED, '15:00'), ist(WED, '15:30')]);
  await expectError(() => db.q(`insert into public.appointments (patient_id, dermatologist_id, starts_at, ends_at)
              values ($1, $2, $3, $4)`, [p2, u.derm, ist(WED, '15:10'), ist(WED, '15:20')]), { code: '23P01' });
});

test('clinic hours (Asia/Kolkata), Sunday, Saturday hours', async () => {
  await expectError(() => makeAppointment(db, { patientId: p1, date: TUE, start: '11:00', end: '11:30' }), { hint: 'outside_clinic_hours' });
  await expectError(() => makeAppointment(db, { patientId: p1, date: TUE, start: '20:45', end: '21:15' }), { hint: 'outside_clinic_hours' });
  await expectError(() => makeAppointment(db, { patientId: p1, date: SUN, start: '12:00', end: '12:30' }), { hint: 'outside_clinic_hours' });
  await makeAppointment(db, { patientId: p1, date: TUE, start: '20:30', end: '21:00' });
  await makeAppointment(db, { patientId: p1, date: SAT, start: '11:00', end: '11:30' });
  // 06:30 UTC = 12:00 IST is inside hours; 05:30 UTC = 11:00 IST is not
  await db.asUser(u.recep);
  await db.q(`insert into public.appointments (patient_id, dermatologist_id, starts_at, ends_at) values ($1, $2, $3, $4)`,
    [p2, u.derm2, `${TUE}T06:30:00Z`, `${TUE}T07:00:00Z`]);
  await expectError(() => db.q(`insert into public.appointments (patient_id, dermatologist_id, starts_at, ends_at) values ($1, $2, $3, $4)`,
    [p2, u.derm2, `${TUE}T05:30:00Z`, `${TUE}T06:00:00Z`]), { hint: 'outside_clinic_hours' });
  // ends_at must be after starts_at
  await expectError(() => makeAppointment(db, { patientId: p1, date: TUE, start: '15:00', end: '15:00' }), { code: '23514' });
  // bookings in the past are refused
  await expectError(() => makeAppointment(db, { patientId: p1, date: addDays(MON, -14), start: '15:00', end: '15:30' }), { hint: 'in_past' });
});

test('holidays, leave and availability', async () => {
  await db.asUser(u.admin);
  await db.q(`insert into public.clinic_holidays (holiday_date, reason) values ($1, 'Diwali')`, [THU]);
  await expectError(() => makeAppointment(db, { patientId: p1, date: THU, start: '13:00', end: '13:30' }), { hint: 'clinic_holiday' });

  await db.asUser(u.admin);
  await db.q(`insert into public.staff_leave (staff_id, period, reason) values ($1, daterange($2::date, $2::date, '[]'), 'Conference')`, [u.derm2, WED]);
  await expectError(() => makeAppointment(db, { patientId: p1, dermKey: 'derm2', date: WED, start: '13:00', end: '13:30' }), { hint: 'dermatologist_on_leave' });

  // availability configured -> must fit inside it
  await db.asUser(u.admin);
  await db.q(`insert into public.staff_availability (staff_id, weekday, start_time, end_time) values ($1, 5, '16:00', '20:00')`, [u.derm2]);
  const FRI = nextWeekday(5);
  await expectError(() => makeAppointment(db, { patientId: p1, dermKey: 'derm2', date: FRI, start: '13:00', end: '13:30' }), { hint: 'dermatologist_unavailable' });
  await makeAppointment(db, { patientId: p1, dermKey: 'derm2', date: FRI, start: '16:00', end: '16:30' });
  // no availability row for Monday at all -> unavailable that weekday
  await expectError(() => makeAppointment(db, { patientId: p1, dermKey: 'derm2', date: addDays(MON, 7), start: '13:00', end: '13:30' }), { hint: 'dermatologist_unavailable' });

  // only dermatologists can be booked
  await expectError(() => db.q(`insert into public.appointments (patient_id, dermatologist_id, starts_at, ends_at) values ($1, $2, $3, $4)`,
    [p1, u.recep, ist(addDays(TUE, 7), '13:00'), ist(addDays(TUE, 7), '13:30')]), { hint: 'invalid_dermatologist' });
});

test('available_slots honours hours, bookings, leave and holidays', async () => {
  await db.asUser(u.recep);
  const slots = await db.q(`select * from public.available_slots($1, $2, 30)`, [MON, u.derm]);
  const starts = slots.map((s) => new Date(s.starts_at).toISOString());
  assert.ok(starts.length > 0);
  assert.ok(!starts.includes(new Date(ist(MON, '14:00')).toISOString()), '14:00 is booked');
  assert.ok(starts.includes(new Date(ist(MON, '12:00')).toISOString()));
  assert.ok(!starts.includes(new Date(ist(MON, '20:45')).toISOString()), '30 min from 20:45 runs past closing');
  assert.equal((await db.q(`select * from public.available_slots($1, $2)`, [SUN, u.derm])).length, 0);
  assert.equal((await db.q(`select * from public.available_slots($1, $2)`, [THU, u.derm])).length, 0, 'holiday');
  assert.equal((await db.q(`select * from public.available_slots($1, $2)`, [WED, u.derm2])).length, 0, 'leave');
});

test('legal status transitions and history', async () => {
  const a = await makeAppointment(db, { patientId: p1, date: addDays(MON, 7), start: '12:00', end: '12:30' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'completed')`, [a.id]), { hint: 'invalid_status_transition' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'in_consultation')`, [a.id]), { hint: 'invalid_status_transition' });
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [a.id]);
  // rescheduling after check-in is not allowed
  await expectError(() => db.q(`select public.reschedule_appointment($1, $2)`, [a.id, ist(addDays(MON, 7), '15:00')]), { hint: 'not_reschedulable' });

  // the dermatologist moves it through consultation to completion
  await db.asUser(u.derm);
  await db.q(`select public.set_appointment_status($1, 'in_consultation')`, [a.id]);
  await db.q(`select public.set_appointment_status($1, 'completed')`, [a.id]);
  await expectError(() => db.q(`select public.set_appointment_status($1, 'confirmed')`, [a.id]), { hint: 'invalid_status_transition' });
  await expectError(() => db.q(`select public.set_appointment_status($1, 'cancelled', 'x')`, [a.id]), { hint: 'invalid_status_transition' });

  const done = await db.one(`select status, checked_in_at, completed_at, confirmed_by from public.appointments where id = $1`, [a.id]);
  assert.equal(done.status, 'completed');
  assert.ok(done.checked_in_at && done.completed_at);
  assert.equal(done.confirmed_by, u.recep);

  const hist = await db.q(`select from_status, to_status from public.appointment_status_history where appointment_id = $1 order by id`, [a.id]);
  assert.deepEqual(hist.map((h) => `${h.from_status ?? '-'}>${h.to_status}`), [
    '->confirmed', 'confirmed>checked_in', 'checked_in>in_consultation', 'in_consultation>completed',
  ]);
  await expectError(() => db.q(`delete from public.appointment_status_history`), { code: '42501' });
});

test('dermatologist may only change status/notes of own appointments', async () => {
  const a = await makeAppointment(db, { patientId: p2, date: addDays(MON, 7), start: '13:00', end: '13:30' });
  await db.asUser(u.derm);
  await db.q(`update public.appointments set notes = 'Bring previous reports' where id = $1`, [a.id]);
  await expectError(() => db.q(`update public.appointments set starts_at = starts_at + interval '30 minutes' where id = $1`, [a.id]), { hint: 'column_not_allowed' });
  await expectError(() => db.q(`update public.appointments set fee = 0 where id = $1`, [a.id]), { hint: 'column_not_allowed' });
  await db.asUser(u.derm2);
  assert.equal((await db.q(`update public.appointments set notes = 'x' where id = $1 returning id`, [a.id])).length, 0);
});

test('reschedule records history and queues a rescheduled message; fee defaults to clinic fee', async () => {
  const a = await makeAppointment(db, { patientId: p2, date: addDays(MON, 7), start: '17:00', end: '17:30' });
  assert.equal(Number(a.fee), 500, 'default consultation fee');
  assert.match(a.appt_no, /^AP-\d{6}$/);
  await db.q(`select public.reschedule_appointment($1, $2, null, null, 'Patient asked')`, [a.id, ist(addDays(MON, 7), '18:00')]);
  const h = await db.q(`select reason from public.appointment_status_history where appointment_id = $1 order by id`, [a.id]);
  assert.match(h.at(-1).reason, /^Rescheduled from/);
  const n = await db.q(`select template_key, status from public.notifications where appointment_id = $1 order by created_at`, [a.id]);
  assert.deepEqual(n.map((x) => x.template_key), ['appointment_confirmed', 'appointment_rescheduled']);
  assert.ok(n.every((x) => x.status === 'awaiting_configuration'));
  const moved = await db.one(`select starts_at, ends_at from public.appointments where id = $1`, [a.id]);
  assert.equal(new Date(moved.ends_at) - new Date(moved.starts_at), 30 * 60 * 1000, 'duration kept');
});
