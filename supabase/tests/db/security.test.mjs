// Security-review hardening: MFA gate (M5), messaging limits (M1), exports (M3),
// document soft delete (M8), audit coverage and integrity (L5, L6, L7),
// payment back-dating (L8), package sale path (L9).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, seedTeam, makePatient, makeAppointment, expectError, nextWeekday, todayIst, addDays } from './harness.mjs';

let db;
let u;
let patientId;
let apptId;
let consultationId;
const TUE = nextWeekday(2);

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
  patientId = await makePatient(db, 'Security Patient', '9300000001');
  await db.asUser(u.recep);
  await db.q(`update public.patients set alt_phone = '9300000002' where id = $1`, [patientId]);
  apptId = (await makeAppointment(db, { patientId, date: TUE, start: '12:00', end: '12:30' })).id;
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [apptId]);
  await db.asUser(u.derm);
  consultationId = (await db.one(`insert into public.consultations (appointment_id, chief_complaint) values ($1, 'Acne') returning id`, [apptId])).id;
});
after(async () => db.close());

const PHI_TABLES = [
  'patients', 'leads', 'lead_activities', 'appointments', 'appointment_status_history', 'consultations',
  'consultation_addenda', 'prescriptions', 'prescription_items', 'patient_documents', 'invoices', 'invoice_items',
  'payments', 'refunds', 'patient_packages', 'package_sessions', 'notifications', 'audit_log',
];

test('M5: every PHI table has a RESTRICTIVE MFA policy', async () => {
  await db.asSystem();
  const rows = await db.q(`select tablename from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' and policyname like '%_require_mfa'`);
  assert.deepEqual(rows.map((r) => r.tablename).sort(), [...PHI_TABLES].sort());
  const st = await db.q(`select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects' and permissive = 'RESTRICTIVE'`);
  assert.deepEqual(st.map((r) => r.policyname), ['apex_patient_documents_require_mfa']);
});

test('M5: owner/admin/dermatologist need aal2; front desk does not; config stays readable', async () => {
  for (const key of ['owner', 'admin', 'derm']) {
    await db.asUser(u[key], { aal: 'aal1' });
    assert.equal((await db.q(`select id from public.patients`)).length, 0, `${key} aal1: no patients`);
    assert.equal((await db.q(`select id from public.appointments`)).length, 0, `${key} aal1: no appointments`);
    assert.equal((await db.q(`select id from public.audit_log`)).length, 0, `${key} aal1: no audit log`);
    await expectError(() => db.q(`insert into public.leads (full_name, phone_e164, source) values ('X', '9300000099', 'phone')`), { code: '42501' });
    // still readable at aal1 so the app can route to MFA enrolment
    assert.equal((await db.q(`select id from public.staff where id = $1`, [u[key]])).length, 1);
    assert.equal((await db.q(`select id from public.clinic_settings`)).length, 1);
    assert.ok((await db.q(`select id from public.staff_directory`)).length >= 6);
    await db.asUser(u[key]); // aal2
    assert.ok((await db.q(`select id from public.patients`)).length >= 1, `${key} aal2: patients`);
  }
  await db.asUser(u.derm, { aal: 'aal1' });
  assert.equal((await db.q(`select id from public.consultations`)).length, 0);
  await expectError(() => db.q(`update public.consultations set diagnosis = 'x' where id = $1`, [consultationId]).then((r) => { if (r.length === 0) throw Object.assign(new Error('no rows'), { code: '42501' }); }), { code: '42501' });
  // receptionist and staff are not gated
  await db.asUser(u.recep, { aal: 'aal1' });
  assert.ok((await db.q(`select id from public.patients`)).length >= 1);
  await db.asUser(u.staff, { aal: 'aal1' });
  assert.ok((await db.q(`select id from public.leads`)).length >= 0);
  // the clinic can switch the requirement off
  await db.asUser(u.owner);
  await db.q(`update public.clinic_settings set require_mfa = false`);
  await db.asUser(u.owner, { aal: 'aal1' });
  assert.ok((await db.q(`select id from public.patients`)).length >= 1);
  await db.asUser(u.owner);
  await db.q(`update public.clinic_settings set require_mfa = true`);
  // SECURITY DEFINER paths are gated too
  await db.asUser(u.admin, { aal: 'aal1' });
  await expectError(() => db.q(`select public.merge_patients($1, $2)`, [patientId, patientId]), { hint: 'mfa_required' });
  await expectError(() => db.q(`select public.queue_notification('appointment_confirmed', null, null, $1)`, [apptId]), { hint: 'mfa_required' });
});

test('M1: queue_notification recipient, variables and per-user rate limit', async () => {
  await db.asUser(u.recep);
  // patient phone and alt phone are allowed
  await db.q(`select public.queue_notification('prescription_ready', $1, null, null, '{"rx_no":"RX-000001"}')`, [patientId]);
  await db.q(`select public.queue_notification('prescription_ready', $1, null, null, '{}', '9300000002')`, [patientId]);
  // any other number is refused for non-admins
  await expectError(() => db.q(`select public.queue_notification('prescription_ready', $1, null, null, '{}', '9999999999')`, [patientId]), { hint: 'recipient_not_allowed' });
  await expectError(() => db.q(`select public.queue_notification('prescription_ready', null, null, null, '{}', '9999999999')`), { hint: 'recipient_not_allowed' });
  // ...but allowed for owner/admin
  await db.asUser(u.admin);
  await db.q(`select public.queue_notification('prescription_ready', $1, null, null, '{}', '9999999999')`, [patientId]);

  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.queue_notification('prescription_ready', $1, null, null, '{"Bad-Key":"x"}')`, [patientId]), { hint: 'invalid_variables' });
  await expectError(() => db.q(`select public.queue_notification('prescription_ready', $1, null, null, '["x"]')`, [patientId]), { hint: 'invalid_variables' });
  // system variables win; extra values are capped at 200 characters
  const id = (await db.one(`select public.queue_notification('prescription_ready', $1, null, null, $2::jsonb) as id`,
    [patientId, JSON.stringify({ patient_name: 'Someone Else', rx_no: 'R'.repeat(500) })])).id;
  const n = await db.one(`select variables, rendered_body, origin from public.notifications where id = $1`, [id]);
  assert.equal(n.variables.patient_name, 'Security Patient');
  assert.equal(n.variables.rx_no.length, 200);
  assert.match(n.rendered_body, /Security Patient/);
  assert.doesNotMatch(n.rendered_body, /Someone Else/);
  assert.equal(n.origin, 'manual');

  // 60 manual messages per user per hour
  const sent = (await db.one(`select count(*)::int n from public.notifications where created_by = $1 and origin = 'manual'`, [u.recep])).n;
  for (let i = sent; i < 60; i++) {
    await db.q(`select public.queue_notification('prescription_ready', $1)`, [patientId]);
  }
  await expectError(() => db.q(`select public.queue_notification('prescription_ready', $1)`, [patientId]), { code: 'AP429', hint: 'rate_limited' });
  // automatic (system) messages are not counted against the user
  const a = await makeAppointment(db, { patientId, date: TUE, start: '13:00', end: '13:30' });
  const auto = await db.one(`select origin from public.notifications where appointment_id = $1`, [a.id]);
  assert.equal(auto.origin, 'system');
});

test('M3: log_export stores kind, row count and filter keys only', async () => {
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.log_export('patients', 10, '{}')`), { hint: 'admin_only' });
  await db.asUser(u.admin);
  await expectError(() => db.q(`select public.log_export('Patients; drop', 10, '{}')`), { code: '22023' });
  await db.q(`select public.log_export('patients', 42, '{"search":"Security Patient","phone":"9300000001","from":"2026-01-01"}')`);
  const r = await db.one(`select actor_id, action, table_name, changed from public.audit_log where action = 'EXPORT' order by id desc limit 1`);
  assert.equal(r.actor_id, u.admin);
  assert.equal(r.table_name, 'patients');
  assert.deepEqual(r.changed, { rows: 42, filter_keys: ['from', 'phone', 'search'] });
  assert.ok(!JSON.stringify(r.changed).includes('9300000001'));
});

test('M8: documents are soft-deleted; hidden from non-admins; hard delete owner-only', async () => {
  const doc = '66666666-6666-4666-8666-666666666666';
  await db.asUser(u.recep);
  const id = (await db.one(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
                            values ($1, 'consent', $2, 'consent.pdf', 'application/pdf', 100) returning id`,
  [patientId, `patients/${patientId}/consent/${doc}-consent.pdf`])).id;
  const lab = (await (async () => {
    await db.asUser(u.derm);
    return db.one(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
                   values ($1, 'lab_report', $2, 'lab.pdf', 'application/pdf', 100) returning id`,
    [patientId, `patients/${patientId}/lab_report/${doc}-lab.pdf`]);
  })()).id;
  // direct soft-delete is refused; staff role cannot use the RPC
  await db.asUser(u.recep);
  await expectError(() => db.q(`update public.patient_documents set deleted_at = now(), deleted_by = $2 where id = $1`, [id, u.recep]), { hint: 'forbidden' });
  await expectError(() => db.q(`select public.delete_patient_document($1)`, [lab]), { hint: 'not_found' });
  await db.asUser(u.staff);
  await expectError(() => db.q(`select public.delete_patient_document($1)`, [id]), { hint: 'forbidden' });

  await db.asUser(u.recep);
  await db.q(`select public.delete_patient_document($1)`, [id]);
  assert.equal((await db.q(`select id from public.patient_documents where id = $1`, [id])).length, 0, 'hidden from front desk');
  await db.asUser(u.derm);
  assert.equal((await db.q(`select id from public.patient_documents where id = $1`, [id])).length, 0, 'hidden from dermatologist');
  await db.asUser(u.admin);
  const d = await db.one(`select deleted_at, deleted_by from public.patient_documents where id = $1`, [id]);
  assert.ok(d.deleted_at);
  assert.equal(d.deleted_by, u.recep);
  assert.equal((await db.q(`delete from public.patient_documents where id = $1 returning id`, [id])).length, 0, 'admin cannot hard-delete');
  // the soft-deleted document can no longer be logged as read by the front desk
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.log_access('patient_documents', $1)`, [id]), { hint: 'not_found' });
  await db.asUser(u.admin);
  await db.q(`select public.log_access('patient_documents', $1, 'Admin review')`, [lab]);
  await db.asUser(u.owner);
  assert.equal((await db.q(`delete from public.patient_documents where id = $1 returning id`, [id])).length, 1, 'owner can hard-delete');
  const audit = await db.q(`select action from public.audit_log where table_name = 'patient_documents' and row_id = $1 order by id`, [id]);
  assert.deepEqual(audit.map((r) => r.action), ['INSERT', 'UPDATE', 'DELETE']);
});

test('L5/L6/L7: audit log integrity and coverage', async () => {
  await db.asSystem();
  // L6: RLS on every public table and on storage.objects
  const noRls = await db.q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                            where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`);
  assert.deepEqual(noRls, []);
  // L5: nobody can truncate or rewrite the audit log
  for (const role of ['service_role', 'authenticated', 'anon']) {
    const p = await db.one(`select has_table_privilege($1, 'public.audit_log', 'truncate') t, has_table_privilege($1, 'public.audit_log', 'delete') d,
                                   has_table_privilege($1, 'public.audit_log', 'update') u`, [role]);
    assert.deepEqual(p, { t: false, d: false, u: false }, role);
  }
  await expectError(() => db.q(`truncate public.audit_log`), { hint: 'append_only' });
  // L7: audit triggers on configuration and messaging tables
  const audited = (await db.q(`select distinct event_object_table t from information_schema.triggers
                               where trigger_schema = 'public' and action_statement like '%audit_row%'`)).map((r) => r.t);
  for (const t of ['lead_activities', 'message_templates', 'notifications', 'services', 'packages', 'staff_availability', 'clinic_holidays',
    'patients', 'leads', 'appointments', 'consultations', 'prescriptions', 'invoices', 'payments', 'refunds', 'patient_documents', 'staff']) {
    assert.ok(audited.includes(t), `audited: ${t}`);
  }
  await db.asUser(u.admin);
  await db.q(`update public.message_templates set name = 'Prescription ready (edited)' where key = 'prescription_ready'`);
  await db.q(`insert into public.clinic_holidays (holiday_date, reason) values ($1, 'Test holiday')`, [addDays(TUE, 60)]);
  const rows = await db.q(`select table_name, row_id, actor_id from public.audit_log where table_name in ('message_templates', 'clinic_holidays') and actor_id = $1`, [u.admin]);
  assert.ok(rows.some((r) => r.table_name === 'message_templates' && r.row_id === 'prescription_ready'));
  assert.ok(rows.some((r) => r.table_name === 'clinic_holidays' && r.row_id === addDays(TUE, 60)));
});

test('L8: only owner/admin may record a payment for an earlier day', async () => {
  await db.asUser(u.recep);
  const inv = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
  await db.q(`insert into public.invoice_items (invoice_id, kind, description, unit_price) values ($1, 'other', 'Consultation', 500)`, [inv]);
  await db.q(`select public.issue_invoice($1)`, [inv]);
  const yesterday = `${addDays(todayIst(), -1)}T12:00:00+05:30`;
  await expectError(() => db.q(`select public.record_payment($1, 100, 'cash', null, $2)`, [inv, yesterday]), { hint: 'payment_date_not_today' });
  await db.q(`select public.record_payment($1, 100, 'cash')`, [inv]);
  await db.asUser(u.admin);
  await db.q(`select public.record_payment($1, 100, 'cash', 'late entry', $2)`, [inv, yesterday]);
});

test('L9: patient packages are created through sell_package() (front desk)', async () => {
  await db.asUser(u.admin);
  const pkg = (await db.one(`insert into public.packages (name, sessions_count, price, validity_days) values ('Peel x3', 3, 3000, 90) returning id`)).id;
  await db.asUser(u.recep);
  await expectError(() => db.q(`insert into public.patient_packages (patient_id, package_id) values ($1, $2)`, [patientId, pkg]), { code: '42501' });
  const sold = await db.one(`select * from public.sell_package($1, $2)`, [patientId, pkg]);
  const pp = await db.one(`select created_by, invoice_id from public.patient_packages where id = $1`, [sold.patient_package_id]);
  assert.equal(pp.created_by, u.recep);
  assert.equal(pp.invoice_id, sold.invoice_id);
  assert.equal((await db.one(`select created_by from public.invoices where id = $1`, [sold.invoice_id])).created_by, u.recep);
  await expectError(() => db.q(`select * from public.sell_package(gen_random_uuid(), $1)`, [pkg]), { hint: 'patient_not_found' });
});
