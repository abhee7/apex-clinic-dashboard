// Bootstrap, reports on an empty database, audit of PHI tables, merge,
// scheduled jobs, staff guards, seed idempotency.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDb, seedTeam, makePatient, makeAppointment, expectError, nextWeekday, todayIst, addDays, SEED_FILE, MIGRATIONS_DIR } from './harness.mjs';

let db;

before(async () => {
  db = await createDb();
});
after(async () => db.close());

test('seed is configuration only and idempotent', async () => {
  await db.asSystem();
  await db.pg.exec(readFileSync(SEED_FILE, 'utf8'));
  const counts = await db.one(`select
      (select count(*)::int from public.services) services,
      (select count(*)::int from public.message_templates) templates,
      (select count(*)::int from public.clinic_settings) settings,
      (select count(*)::int from public.patients) patients,
      (select count(*)::int from public.leads) leads,
      (select count(*)::int from public.appointments) appointments,
      (select count(*)::int from public.invoices) invoices,
      (select count(*)::int from public.payments) payments,
      (select count(*)::int from public.inventory_items) inventory,
      (select count(*)::int from public.prescriptions) prescriptions,
      (select count(*)::int from public.staff) staff`);
  assert.deepEqual(counts, { services: 15, templates: 7, settings: 1, patients: 0, leads: 0, appointments: 0, invoices: 0, payments: 0, inventory: 0, prescriptions: 0, staff: 0 });
  const s = await db.one(`select weekly_hours, default_consultation_fee, timezone from public.clinic_settings`);
  assert.deepEqual(s.weekly_hours.sat, [['11:00', '21:00']]);
  assert.deepEqual(s.weekly_hours.sun, []);
  assert.deepEqual(s.weekly_hours.mon, [['12:00', '21:00']]);
  assert.equal(Number(s.default_consultation_fee), 500);
  assert.equal(s.timezone, 'Asia/Kolkata');
  const keys = (await db.q(`select key from public.message_templates order by key`)).map((r) => r.key);
  assert.deepEqual(keys, ['appointment_cancelled', 'appointment_confirmed', 'appointment_reminder', 'appointment_rescheduled', 'payment_receipt', 'prescription_ready', 'request_received']);
  await expectError(() => db.q(`update public.clinic_settings set weekly_hours = '{"mon":[["21:00","12:00"]]}'`), { code: '23514' });
});

test('bootstrap_owner works exactly once and only for an existing auth user', async () => {
  await db.asSystem();
  await expectError(() => db.q(`select public.bootstrap_owner('nobody@test.invalid')`), { hint: 'user_not_found' });
  await db.q(`insert into auth.users (id, email) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Owner@Clinic.test')`);
  const id = (await db.one(`select public.bootstrap_owner('owner@clinic.test', 'Dr Owner') as id`)).id;
  assert.equal(id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  const s = await db.one(`select role, is_active, email, full_name from public.staff where id = $1`, [id]);
  assert.deepEqual(s, { role: 'owner', is_active: true, email: 'owner@clinic.test', full_name: 'Dr Owner' });
  await db.q(`insert into auth.users (id, email) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'second@clinic.test')`);
  await expectError(() => db.q(`select public.bootstrap_owner('second@clinic.test')`), { hint: 'owner_exists' });
  db.users.bootOwner = id;
});

test('reports on an empty database return zeros and nulls, never invented numbers', async () => {
  await db.asUser(db.users.bootOwner);
  const from = addDays(todayIst(), -29);
  const to = todayIst();
  const ov = await db.one(`select public.report_overview($1, $2) as r`, [from, to]);
  for (const k of ['total_patients', 'new_patients', 'new_enquiries', 'pending_requests', 'todays_appointments', 'appointments',
    'upcoming_appointments', 'completed_consultations', 'revenue_collected', 'outstanding_balance']) {
    assert.equal(Number(ov.r[k].value), 0, `${k} value`);
    assert.equal(ov.r[k].previous, null, `${k} previous`);
    assert.equal(ov.r[k].change_pct, null, `${k} change`);
  }
  assert.deepEqual(ov.r.lead_conversion_rate, { value: null, previous: null, change_pct: null });
  for (const k of ['cancelled_appointments', 'todays_revenue']) {
    assert.equal(Number(ov.r[k].value), 0, `${k} value`);
    assert.equal(ov.r[k].previous, null, `${k} previous`);
    assert.equal(ov.r[k].change_pct, null, `${k} change`);
  }
  for (const s of ['revenue', 'completed', 'new_patients']) {
    assert.equal(ov.r.series[s].length, 30, `${s} has one point per day`);
    assert.equal(ov.r.series[s][0].date, from);
    assert.equal(ov.r.series[s][29].date, to);
    assert.ok(ov.r.series[s].every((p) => Number(p.value) === 0), `${s} all zero`);
  }

  const rev = await db.q(`select * from public.report_revenue($1, $2, 'day')`, [from, to]);
  assert.equal(rev.length, 30);
  assert.ok(rev.every((r) => Number(r.invoiced) === 0 && Number(r.collected) === 0 && Number(r.net) === 0));
  assert.equal((await db.q(`select * from public.report_revenue($1, $2, 'service')`, [from, to])).length, 0);
  assert.equal((await db.q(`select * from public.report_revenue($1, $2, 'dermatologist')`, [from, to])).length, 0);
  const pm = await db.q(`select * from public.report_revenue($1, $2, 'payment_method')`, [from, to]);
  assert.ok(pm.every((r) => Number(r.collected) === 0 && r.invoiced === null));
  await expectError(() => db.q(`select * from public.report_revenue($1, $2, 'drop table')`, [from, to]), { hint: 'invalid_group_by' });
  await expectError(() => db.q(`select * from public.report_revenue($1, $2)`, [to, from]), { hint: 'invalid_range' });

  const ap = (await db.one(`select public.report_appointments($1, $2) as r`, [from, to])).r;
  assert.equal(ap.total, 0);
  assert.equal(ap.no_show_rate, null);
  assert.equal(ap.cancellation_rate, null);
  const ld = (await db.one(`select public.report_leads($1, $2) as r`, [from, to])).r;
  assert.equal(ld.total, 0);
  assert.equal(ld.conversion_rate, null);
  assert.deepEqual(ld.by_source, []);
  const pk = (await db.one(`select public.report_packages($1, $2) as r`, [from, to])).r;
  assert.equal(pk.sold_count, 0);
  assert.equal(pk.utilisation_pct, null);
  const inv = (await db.one(`select public.report_inventory($1, $2) as r`, [from, to])).r;
  assert.equal(Number(inv.valuation), 0);
  assert.deepEqual(inv.low_stock, []);
  assert.equal((await db.q(`select * from public.report_outstanding()`)).length, 0);
  const col = (await db.one(`select public.report_collections($1) as r`, [to])).r;
  assert.equal(Number(col.collected), 0);
  assert.equal(col.by_method.length, 4);
});

test('reports reflect real rows and RLS', async () => {
  const u = await seedTeam(db);
  const pid = await makePatient(db, 'Report Patient', '9500000001');
  const a = await makeAppointment(db, { patientId: pid, date: nextWeekday(2), start: '12:00', end: '12:30' });
  await db.asUser(u.recep);
  const inv = (await db.one(`insert into public.invoices (patient_id, appointment_id) values ($1, $2) returning id`, [pid, a.id])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, description, unit_price) values ($1, 'other', 'Consultation', 500)`, [inv]);
  await db.q(`select public.issue_invoice($1)`, [inv]);
  await db.q(`select public.record_payment($1, 300, 'upi')`, [inv]);
  const ov = (await db.one(`select public.report_overview($1, $2) as r`, [todayIst(), todayIst()])).r;
  assert.equal(Number(ov.revenue_collected.value), 300);
  assert.equal(ov.revenue_collected.previous, null, 'no prior-period payments');
  assert.equal(Number(ov.outstanding_balance.value), 200);
  assert.equal(Number(ov.new_patients.value), 1);
  assert.equal(Number(ov.todays_revenue.value), 300);
  assert.equal(ov.todays_revenue.previous, null);
  assert.deepEqual(ov.series.revenue, [{ date: todayIst(), value: 300 }]);
  assert.deepEqual(ov.series.new_patients, [{ date: todayIst(), value: 1 }]);
  assert.deepEqual(ov.series.completed, [{ date: todayIst(), value: 0 }]);
  const out = await db.q(`select * from public.report_outstanding()`);
  assert.equal(out.length, 1);
  assert.equal(Number(out[0].balance), 200);
  assert.equal(out[0].bucket, '0-30');
  const byDerm = await db.q(`select * from public.report_revenue($1, $1, 'dermatologist')`, [todayIst()]);
  assert.equal(byDerm[0].label, 'Test derm');
  // staff activity is admin-only (audit log RLS)
  const act = await db.q(`select * from public.report_staff_activity($1, $1)`, [todayIst()]);
  assert.equal(act.length, 0, 'receptionist sees no audit-derived activity');
  await db.asUser(u.admin);
  assert.ok((await db.q(`select * from public.report_staff_activity($1, $1)`, [todayIst()])).length > 0);
});

test('audit rows on PHI tables carry actor, role and changed columns', async () => {
  const u = db.users;
  await db.asUser(u.recep);
  const pid = (await db.one(`select id from public.patients where full_name = 'Report Patient'`)).id;
  await db.q(`update public.patients set address_city = 'Pune', email = 'r@example.com' where id = $1`, [pid]);
  await db.asUser(u.owner);
  const r = await db.one(`select actor_id, actor_role, changed_columns, changed from public.audit_log
                          where table_name = 'patients' and action = 'UPDATE' and row_id = $1 order by id desc limit 1`, [pid]);
  assert.equal(r.actor_id, u.recep);
  assert.equal(r.actor_role, 'receptionist');
  assert.deepEqual([...r.changed_columns].sort(), ['address_city', 'email']);
  assert.deepEqual(r.changed.address_city, { old: null, new: 'Pune' });
  const tables = (await db.q(`select distinct table_name from public.audit_log`)).map((x) => x.table_name);
  for (const t of ['patients', 'appointments', 'invoices', 'invoice_items', 'payments', 'staff']) assert.ok(tables.includes(t), `audited: ${t}`);
});

test('staff guards: owner role protected, no self-demotion, last owner kept', async () => {
  const u = db.users;
  await db.asUser(u.admin);
  await expectError(() => db.q(`update public.staff set role = 'owner' where id = $1`, [u.recep]), { hint: 'owner_only' });
  await expectError(() => db.q(`update public.staff set role = 'admin' where id = $1`, [u.owner]), { hint: 'owner_only' });
  await expectError(() => db.q(`update public.staff set is_active = false where id = $1`, [u.owner]), { hint: 'owner_only' });
  // L15: admin-role changes are owner-only (including an admin demoting themselves)
  await expectError(() => db.q(`update public.staff set role = 'staff' where id = $1`, [u.admin]), { hint: 'owner_only' });
  await expectError(() => db.q(`update public.staff set role = 'admin' where id = $1`, [u.recep]), { hint: 'owner_only' });
  const admin2 = await db.createStaff('admin2', 'admin');
  await db.asUser(u.admin);
  await expectError(() => db.q(`update public.staff set is_active = false where id = $1`, [admin2]), { hint: 'owner_only' });
  await expectError(() => db.q(`update public.staff set role = 'receptionist' where id = $1`, [admin2]), { hint: 'owner_only' });
  await db.asSystem();
  await db.q(`insert into auth.users (id, email) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'new-admin@test.invalid')`);
  await db.asUser(u.admin);
  await expectError(() => db.q(`insert into public.staff (id, full_name, role, email) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'New Admin', 'admin', 'new-admin@test.invalid')`), { hint: 'owner_only' });
  await db.asUser(u.owner);
  await db.q(`update public.staff set is_active = false where id = $1`, [admin2]);
  await expectError(() => db.q(`update public.staff set role = 'admin' where id = $1`, [u.owner]), { hint: 'self_change' });
  await db.asUser(u.admin);
  await db.q(`update public.staff set role = 'staff' where id = $1`, [u.recep]);
  await db.q(`update public.staff set role = 'receptionist' where id = $1`, [u.recep]);
  await db.asUser(u.owner);
  await db.q(`update public.staff set is_active = false where id = $1`, [db.users.bootOwner]);
  await db.asSystem();
  await expectError(() => db.q(`update public.staff set role = 'admin' where id = $1`, [u.owner]), { hint: 'last_owner' });
  // a receptionist cannot touch staff at all
  await db.asUser(u.recep);
  assert.equal((await db.q(`update public.staff set full_name = 'x' returning id`)).length, 0);
});

test('merge_patients re-points records (incl. finalised ones) and freezes the merged record', async () => {
  const u = db.users;
  const keep = await makePatient(db, 'Sunita More', '9400000001');
  const dup = await makePatient(db, 'Sunita  More', '9400000002');
  const a = await makeAppointment(db, { patientId: dup, date: nextWeekday(3), start: '12:00', end: '12:30' });
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [a.id]);
  await db.asUser(u.derm);
  const c = (await db.one(`insert into public.consultations (appointment_id, chief_complaint) values ($1, 'Hair fall') returning id`, [a.id])).id;
  await db.q(`select public.finalise_consultation($1)`, [c]);
  await db.asUser(u.recep);
  const inv = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [dup])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, unit_price) values ($1, 'other', 500)`, [inv]);
  await db.q(`select public.issue_invoice($1)`, [inv]);

  await expectError(() => db.q(`select public.merge_patients($1, $2)`, [keep, dup]), { hint: 'admin_only' });
  await expectError(() => db.q(`update public.patients set status = 'merged', merged_into = $1 where id = $2`, [keep, dup]), { hint: 'use_merge_patients' });
  await db.asUser(u.admin);
  await db.q(`select public.merge_patients($1, $2)`, [keep, dup]);
  const m = await db.one(`select status, merged_into from public.patients where id = $1`, [dup]);
  assert.deepEqual(m, { status: 'merged', merged_into: keep });
  assert.equal((await db.one(`select (public.open_consultation($1) -> 'consultation' ->> 'patient_id') as patient_id`, [c])).patient_id, keep);
  assert.equal((await db.one(`select patient_id from public.appointments where id = $1`, [a.id])).patient_id, keep);
  assert.equal((await db.one(`select patient_id from public.invoices where id = $1`, [inv])).patient_id, keep);
  assert.equal((await db.one(`select alt_phone from public.patients where id = $1`, [keep])).alt_phone, '+919400000002');
  assert.ok(await db.one(`select 1 from public.audit_log where action = 'MERGE' and row_id = $1`, [dup]));
  await db.asSystem();
  assert.equal((await db.one(`select count(*)::int n from public.system_context`)).n, 0, 'system context closed');
  await db.asUser(u.recep);
  await expectError(() => db.q(`update public.patients set full_name = 'x' where id = $1`, [dup]), { hint: 'patient_merged' });
  // the finalised consultation content is still locked
  await db.asSystem();
  await expectError(() => db.q(`update public.consultations set diagnosis = 'x' where id = $1`, [c]), { hint: 'consultation_final' });
});

test('reminder job queues one reminder per confirmed appointment tomorrow', async () => {
  const u = db.users;
  const tomorrow = addDays(todayIst(), 1);
  const dow = ((new Date(`${tomorrow}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
  const pid = await makePatient(db, 'Reminder Patient', '9300000001');
  if (dow !== 7) {
    await makeAppointment(db, { patientId: pid, date: tomorrow, start: '18:00', end: '18:30' });
  }
  await db.asUser(u.owner);
  await expectError(() => db.q(`select public.queue_appointment_reminders()`), { code: '42501' });
  await db.asSystem();
  const n1 = (await db.one(`select public.queue_appointment_reminders() as n`)).n;
  const n2 = (await db.one(`select public.queue_appointment_reminders() as n`)).n;
  assert.equal(n1, dow === 7 ? 0 : 1);
  assert.equal(n2, 0, 'idempotent');
  if (dow !== 7) {
    const r = await db.one(`select status, rendered_body from public.notifications where template_key = 'appointment_reminder'`);
    assert.equal(r.status, 'awaiting_configuration');
    assert.match(r.rendered_body, /Reminder Patient/);
  }
});

test('retention purge deletes only stale unconverted website enquiries (and their audit copies)', async () => {
  const u = db.users;
  await db.asServiceRole();
  const payload = (name, phone) => JSON.stringify({ full_name: name, phone, service: 'General Skin Consultation', preferred_date: nextWeekday(3), preferred_time: 'Any time', consent: true });
  const oldRef = (await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as r`, [payload('Old Enquiry', '9200000001'), '1'.repeat(64), '2'.repeat(64)])).r;
  const keptRef = (await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as r`, [payload('Old But Converted', '9200000002'), '3'.repeat(64), '4'.repeat(64)])).r;
  const newRef = (await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as r`, [payload('Recent', '9200000003'), '5'.repeat(64), '6'.repeat(64)])).r;
  await db.asUser(u.recep);
  const keptId = (await db.one(`select id from public.leads where enquiry_ref = $1`, [keptRef])).id;
  await db.q(`select public.convert_lead($1)`, [keptId]);
  await db.asSystem();
  // created_at is immutable through normal updates; back-date it for the test only
  await db.q(`alter table public.leads disable trigger leads_before_write`);
  await db.q(`update public.leads set created_at = now() - interval '200 days' where enquiry_ref in ($1, $2)`, [oldRef, keptRef]);
  await db.q(`alter table public.leads enable trigger leads_before_write`);
  await db.q(`update public.enquiry_rate_limits set created_at = now() - interval '25 hours' where key_hash = $1`, ['1'.repeat(64)]);
  const oldId = (await db.one(`select id from public.leads where enquiry_ref = $1`, [oldRef])).id;
  assert.ok((await db.one(`select count(*)::int n from public.audit_log where table_name = 'leads' and row_id = $1`, [oldId])).n > 0);

  const res = (await db.one(`select public.run_daily_maintenance() as r`)).r;
  assert.equal(res.enquiries_purged, 1);
  assert.equal(res.rate_limit_rows_deleted, 1);
  const refs = (await db.q(`select enquiry_ref from public.leads where source = 'website'`)).map((r) => r.enquiry_ref).sort();
  assert.deepEqual(refs, [keptRef, newRef].sort());
  assert.equal((await db.one(`select count(*)::int n from public.audit_log where table_name = 'leads' and row_id = $1`, [oldId])).n, 0);
  assert.equal((await db.one(`select count(*)::int n from public.notifications where lead_id = $1`, [oldId])).n, 0);
  const purge = await db.one(`select changed from public.audit_log where action = 'PURGE' order by id desc limit 1`);
  assert.equal(purge.changed.purged_count, 1);
});

test('update_my_profile edits only own name/phone; staff_auth_status is admin-only', async () => {
  const u = db.users;
  await db.asUser(u.recep);
  assert.equal((await db.q(`update public.staff set full_name = 'x' where id = $1 returning id`, [u.recep])).length, 0, 'RLS still blocks direct edits');
  const r = await db.one(`select * from public.update_my_profile('  Priya Reception ', '98765 00099')`);
  assert.equal(r.id, u.recep);
  assert.equal(r.full_name, 'Priya Reception');
  assert.equal(r.phone, '+919876500099');
  assert.equal(r.role, 'receptionist');
  await expectError(() => db.q(`select public.update_my_profile('', null)`), { hint: 'invalid_name' });
  await expectError(() => db.q(`select public.update_my_profile('Ok', '123')`), { hint: 'invalid_phone' });
  assert.equal((await db.one(`select * from public.update_my_profile('Priya R', null)`)).phone, null);
  await expectError(() => db.q(`select * from public.staff_auth_status()`), { hint: 'admin_only' });

  await db.asUser(u.owner);
  const a = await db.one(`select changed_columns, actor_id from public.audit_log where table_name = 'staff' and row_id = $1 and action = 'UPDATE' order by id desc limit 1`, [u.recep]);
  assert.equal(a.actor_id, u.recep);
  assert.ok(a.changed_columns.includes('phone'));

  await db.asSystem();
  await db.q(`update auth.users set invited_at = now() - interval '1 day', email_confirmed_at = now() where id = $1`, [u.recep]);
  await db.asUser(u.admin);
  const st = await db.q(`select * from public.staff_auth_status()`);
  assert.deepEqual(Object.keys(st[0]).sort(), ['email_confirmed_at', 'invited_at', 'last_sign_in_at', 'staff_id']);
  const rec = st.find((x) => x.staff_id === u.recep);
  assert.ok(rec.invited_at && rec.email_confirmed_at);
  assert.equal(rec.last_sign_in_at, null);

  // deactivated staff cannot edit their profile
  const leaver = await db.createStaff('leaver2', 'staff', { is_active: false });
  await db.asUser(leaver);
  await expectError(() => db.q(`select public.update_my_profile('X', null)`), { hint: 'forbidden' });
});

test('realtime migration no-ops without the publication and is idempotent with it', async () => {
  await db.asSystem();
  const sql = readFileSync(join(MIGRATIONS_DIR, '20261217001350_realtime.sql'), 'utf8');
  await db.pg.exec(sql); // no publication in the test database: notice only
  await db.q(`create publication supabase_realtime`);
  await db.q(`alter publication supabase_realtime add table public.leads`); // already a member
  await db.pg.exec(sql);
  await db.pg.exec(sql);
  const t = (await db.q(`select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`)).map((r) => r.tablename);
  assert.deepEqual(t, ['appointments', 'invoices', 'lead_activities', 'leads', 'notifications', 'payments']);
});

test('functions run with search_path pinned (no hijack via a caller-owned schema)', async () => {
  await db.asSystem();
  const rows = await db.q(`select p.proname, p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'public' and p.prosecdef
                             and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c = 'search_path=""')`);
  assert.deepEqual(rows, [], 'every SECURITY DEFINER function uses search_path = \'\'');
});
