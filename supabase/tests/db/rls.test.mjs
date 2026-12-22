// Row level security and privileges per role (design Â§4).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, seedTeam, makePatient, makeAppointment, expectError, nextWeekday } from './harness.mjs';

let db;
let u;
let patientId;
let apptId;
let consultationId;
let rxDraftId;
let rxFinalId;
let leadId;
let invoiceId;

const ALL_TABLES = [
  'clinic_settings', 'clinic_holidays', 'staff', 'staff_availability', 'staff_leave', 'services', 'audit_log',
  'patients', 'patient_documents', 'leads', 'lead_activities', 'enquiry_rate_limits', 'appointments',
  'appointment_status_history', 'consultations', 'consultation_addenda', 'prescriptions', 'prescription_items',
  'medication_favourites', 'invoice_counters', 'invoices', 'invoice_items', 'payments', 'refunds', 'packages',
  'patient_packages', 'package_sessions', 'suppliers', 'inventory_items', 'stock_batches', 'stock_movements',
  'message_templates', 'notifications', 'system_context',
];
const VIEWS = ['staff_directory', 'stock_on_hand', 'inventory_low_stock'];

async function count(table, where = 'true') {
  const r = await db.one(`select count(*)::int as n from public.${table} where ${where}`);
  return r.n;
}

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
  const date = nextWeekday(2);
  patientId = await makePatient(db, 'Rls Patient', '9811111111');
  const appt = await makeAppointment(db, { patientId, date, start: '13:00', end: '13:30' });
  apptId = appt.id;
  await db.q(`select public.set_appointment_status($1, 'checked_in')`, [apptId]);

  await db.asUser(u.derm);
  consultationId = (await db.one(
    `insert into public.consultations (appointment_id, chief_complaint) values ($1, 'Acne') returning id`, [apptId])).id;
  rxFinalId = (await db.one(`insert into public.prescriptions (patient_id, consultation_id) values ($1, $2) returning id`,
    [patientId, consultationId])).id;
  await db.q(`insert into public.prescription_items (prescription_id, medication_name) values ($1, 'Adapalene 0.1% gel')`, [rxFinalId]);
  await db.q(`select public.finalise_prescription($1)`, [rxFinalId]);
  rxDraftId = (await db.one(`insert into public.prescriptions (patient_id) values ($1) returning id`, [patientId])).id;
  await db.q(`insert into public.prescription_items (prescription_id, medication_name) values ($1, 'Draft med')`, [rxDraftId]);

  await db.asUser(u.recep);
  leadId = (await db.one(`insert into public.leads (full_name, phone_e164, source) values ('Lead One', '9822222222', 'phone') returning id`)).id;
  invoiceId = (await db.one(`insert into public.invoices (patient_id) values ($1) returning id`, [patientId])).id;
});

after(async () => db.close());

test('RLS is enabled on every public table', async () => {
  await db.asSystem();
  const rows = await db.q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                           where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
  assert.deepEqual(rows, []);
  const tables = await db.q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                             where n.nspname = 'public' and c.relkind = 'r' order by 1`);
  assert.deepEqual(tables.map((r) => r.relname).sort(), [...ALL_TABLES].sort(), 'test list covers every table');
});

test('anon has no privileges on any table, view or function', async () => {
  await db.asSystem();
  for (const t of [...ALL_TABLES, ...VIEWS]) {
    const r = await db.one(
      `select has_table_privilege('anon', $1, 'select') s, has_table_privilege('anon', $1, 'insert') i,
              has_table_privilege('anon', $1, 'update') u, has_table_privilege('anon', $1, 'delete') d`,
      [`public.${t}`],
    );
    assert.deepEqual(r, { s: false, i: false, u: false, d: false }, `anon privileges on ${t}`);
  }
  const fns = await db.q(`select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                          where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`);
  assert.deepEqual(fns, [], 'anon can execute no public function');
  const seqs = await db.q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                           where n.nspname = 'public' and c.relkind = 'S' and (case when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'usage') else false end)`);
  assert.deepEqual(seqs, []);

  await db.asAnon();
  await expectError(() => db.q(`select * from public.patients`), { code: '42501' });
  await expectError(() => db.q(`select * from public.leads`), { code: '42501' });
  await expectError(() => db.q(`insert into public.leads (full_name, phone_e164) values ('x', '9876543210')`), { code: '42501' });
  await expectError(() => db.q(`select public.report_overview(current_date, current_date)`), { code: '42501' });
  await expectError(() => db.q(`select public.create_website_enquiry('{}', 'x', 'y')`), { code: '42501' });
});

test('authenticated users who are not staff see nothing', async () => {
  await db.asSystem();
  await db.q(`insert into auth.users (id, email) values ('11111111-1111-4111-8111-111111111111', 'stranger@test.invalid')`);
  await db.asUser('11111111-1111-4111-8111-111111111111');
  for (const t of ['patients', 'leads', 'appointments', 'invoices', 'services', 'clinic_settings', 'staff', 'staff_directory']) {
    assert.equal(await count(t), 0, `stranger sees no ${t}`);
  }
  await expectError(() => db.q(`insert into public.patients (full_name, phone_e164) values ('x', '9876543210')`), { code: '42501' });
});

test('inactive staff lose access immediately', async () => {
  const id = await db.createStaff('leaver', 'receptionist', { is_active: false });
  await db.asUser(id);
  assert.equal(await count('patients'), 0);
  assert.equal(await count('leads'), 0);
});

test('receptionist: no consultations, finalised prescriptions only, no audit log', async () => {
  await db.asUser(u.recep);
  assert.equal(await count('consultations'), 0);
  assert.equal(await count('consultation_addenda'), 0);
  assert.equal(await count('prescriptions'), 1, 'only the finalised prescription');
  assert.equal((await db.one(`select id from public.prescriptions`)).id, rxFinalId);
  assert.equal(await count('prescription_items'), 1);
  assert.equal(await count('audit_log'), 0);
  assert.equal(await count('medication_favourites'), 0);
  await expectError(() => db.q(`insert into public.consultations (appointment_id) values ($1)`, [apptId]), { code: '42501' });
  // full on leads / patients / appointments / invoices
  assert.ok((await count('leads')) >= 1);
  assert.ok((await count('patients')) >= 1);
  assert.ok((await count('appointments')) >= 1);
  await db.q(`update public.leads set follow_up_date = current_date + 1 where id = $1`, [leadId]);
  await db.q(`update public.patients set address_city = 'Pune' where id = $1`, [patientId]);
  // staff table: own row only, names through the directory
  assert.equal(await count('staff'), 1);
  assert.equal(await count('staff_directory'), 7);
  // cannot change settings or catalogue
  assert.equal((await db.q(`update public.clinic_settings set name = 'X' returning id`)).length, 0);
  await expectError(() => db.q(`insert into public.services (name, category) values ('X', 'skin')`), { code: '42501' });
});

test('dermatologist: reads all, writes own clinical data, cannot write leads/invoices', async () => {
  await db.asUser(u.derm);
  assert.equal(await count('consultations'), 1);
  assert.equal(await count('prescriptions'), 2);
  assert.ok((await count('leads')) >= 1);
  assert.ok((await count('invoices')) >= 1);
  assert.equal(await count('audit_log'), 0);
  assert.equal((await db.q(`update public.leads set follow_up_date = current_date where id = $1 returning id`, [leadId])).length, 0);
  await expectError(() => db.q(`insert into public.leads (full_name, phone_e164) values ('x', '9876543210')`), { code: '42501' });
  await expectError(() => db.q(`insert into public.invoices (patient_id) values ($1)`, [patientId]), { code: '42501' });
  await expectError(() => db.q(`insert into public.payments (invoice_id, amount, method) values ($1, 1, 'cash')`, [invoiceId]), { code: '42501' });
  // can update patient demographics
  assert.equal((await db.q(`update public.patients set gender = 'female' where id = $1 returning id`, [patientId])).length, 1);

  // a second dermatologist reads but cannot modify another doctor's drafts
  await db.asUser(u.derm2);
  assert.equal(await count('prescriptions'), 2);
  assert.equal((await db.q(`update public.prescriptions set diagnosis = 'x' where id = $1 returning id`, [rxDraftId])).length, 0);
  assert.equal((await db.q(`update public.consultations set diagnosis = 'x' where id = $1 returning id`, [consultationId])).length, 0);
  await expectError(() => db.q(`insert into public.prescription_items (prescription_id, medication_name) values ($1, 'x')`, [rxDraftId]), { code: '42501' });
});

test('owner/admin: no direct clinical reads or writes (open_* RPCs instead); read audit log', async () => {
  for (const key of ['owner', 'admin']) {
    await db.asUser(u[key]);
    assert.equal(await count('consultations'), 0, 'reads go through open_consultation()');
    assert.equal(await count('prescriptions'), 0, 'reads go through open_prescription()');
    assert.equal(await count('prescription_items'), 0);
    assert.ok((await count('audit_log')) > 0);
    assert.equal((await db.q(`update public.consultations set diagnosis = 'x' where id = $1 returning id`, [consultationId])).length, 0);
    await expectError(() => db.q(`insert into public.consultations (appointment_id) values ($1)`, [apptId]), { code: '42501' });
    assert.equal(await count('staff'), 7, 'admins see every staff row (6 team + 1 inactive)');
  }
});

test('staff role: read-only except lead notes and consumption', async () => {
  await db.asUser(u.staff);
  assert.ok((await count('leads')) >= 1);
  assert.ok((await count('appointments')) >= 1);
  assert.ok((await count('patients')) >= 1);
  assert.ok((await count('invoices')) >= 1);
  assert.equal(await count('consultations'), 0);
  assert.equal(await count('prescriptions'), 0);
  assert.equal(await count('patient_documents'), 0);
  assert.equal(await count('notifications'), 0);
  await db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'note', 'Called, no answer')`, [leadId]);
  await expectError(() => db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'call', 'x')`, [leadId]), { code: '42501' });
  await expectError(() => db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'status_change', 'x')`, [leadId]), { code: '42501' });
  assert.equal((await db.q(`update public.leads set status = 'contacted' where id = $1 returning id`, [leadId])).length, 0);
  assert.equal((await db.q(`update public.appointments set notes = 'x' where id = $1 returning id`, [apptId])).length, 0);
  await expectError(() => db.q(`insert into public.patients (full_name, phone_e164) values ('x', '9876543210')`), { code: '42501' });
});

test('patient documents: receptionist limited to non-clinical categories; staff none', async () => {
  const docUuid = '22222222-2222-4222-8222-222222222222';
  await db.asUser(u.recep);
  await db.q(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
              values ($1, 'id_proof', $2, 'aadhaar.pdf', 'application/pdf', 1000)`,
  [patientId, `patients/${patientId}/id_proof/${docUuid}-aadhaar.pdf`]);
  await expectError(() => db.q(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
              values ($1, 'lab_report', $2, 'cbc.pdf', 'application/pdf', 1000)`,
  [patientId, `patients/${patientId}/lab_report/${docUuid}-cbc.pdf`]), { code: '42501' });

  await db.asUser(u.derm);
  await db.q(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
              values ($1, 'lab_report', $2, 'cbc.pdf', 'application/pdf', 1000)`,
  [patientId, `patients/${patientId}/lab_report/${docUuid}-cbc.pdf`]);
  assert.equal(await count('patient_documents'), 2);

  await db.asUser(u.recep);
  assert.equal(await count('patient_documents'), 1, 'receptionist cannot see the lab report');
  assert.equal((await db.q(`delete from public.patient_documents returning id`)).length, 0, 'receptionist cannot delete');
  await db.asUser(u.staff);
  assert.equal(await count('patient_documents'), 0);

  // bad path / size / mime rejected by constraints
  await db.asUser(u.derm);
  await expectError(() => db.q(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
              values ($1, 'other', 'patients/../x', 'x.exe', 'application/x-msdownload', 1000)`, [patientId]), { code: '23514' });
  await expectError(() => db.q(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
              values ($1, 'other', $2, 'big.pdf', 'application/pdf', 20000000)`,
  [patientId, `patients/${patientId}/other/${docUuid}-big.pdf`]), { code: '23514' });
});

test('storage.objects policies follow document categories', async () => {
  const objUuid = '33333333-3333-4333-8333-333333333333';
  const idPath = `patients/${patientId}/id_proof/${objUuid}-pan.jpg`;
  const labPath = `patients/${patientId}/lab_report/${objUuid}-biopsy.pdf`;
  await db.asUser(u.recep);
  await db.q(`insert into storage.objects (bucket_id, name) values ('patient-documents', $1)`, [idPath]);
  await expectError(() => db.q(`insert into storage.objects (bucket_id, name) values ('patient-documents', $1)`, [labPath]), { code: '42501' });
  await expectError(() => db.q(`insert into storage.objects (bucket_id, name) values ('patient-documents', 'random/file.pdf')`), { code: '42501' });
  await expectError(() => db.q(`insert into storage.objects (bucket_id, name) values ('patient-documents', $1)`,
    [`patients/44444444-4444-4444-8444-444444444444/id_proof/${objUuid}-x.pdf`]), { code: '42501' });

  await db.asUser(u.derm);
  await db.q(`insert into storage.objects (bucket_id, name) values ('patient-documents', $1)`, [labPath]);
  // M2a: no direct object reads except for the clinic owner; downloads go through document-url
  assert.equal((await db.q(`select name from storage.objects`)).length, 0, 'derm: no direct read');
  assert.equal((await db.q(`delete from storage.objects where name = $1 returning id`, [labPath])).length, 0, 'derm cannot delete');

  await db.asUser(u.recep);
  assert.equal((await db.q(`select name from storage.objects`)).length, 0, 'receptionist: no direct read');
  await db.asUser(u.admin);
  assert.equal((await db.q(`select name from storage.objects`)).length, 0, 'admin: no direct read');
  assert.equal((await db.q(`delete from storage.objects where name = $1 returning id`, [labPath])).length, 0, 'admin cannot hard-delete');
  await db.asUser(u.owner);
  assert.equal((await db.q(`select name from storage.objects`)).length, 2, 'owner reads directly');
  await db.asUser(u.owner, { aal: 'aal1' });
  assert.equal((await db.q(`select name from storage.objects`)).length, 0, 'owner without MFA: nothing');
  await expectError(() => db.q(`insert into storage.objects (bucket_id, name) values ('patient-documents', $1)`, [idPath + 'x']), { code: '42501' });
  await db.asUser(u.staff);
  assert.equal((await db.q(`select name from storage.objects`)).length, 0);
  await db.asAnon();
  await expectError(() => db.q(`insert into storage.objects (bucket_id, name) values ('patient-documents', $1)`, [idPath + '2']), { code: '42501' });

  await db.asSystem();
  const bucket = await db.one(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'patient-documents'`);
  assert.equal(bucket.public, false);
  assert.equal(Number(bucket.file_size_limit), 10485760);
});

test('storage: uploader may delete own orphan object (<24h, unreferenced) only', async () => {
  const obj = '55555555-5555-4555-8555-555555555555';
  const orphan = `patients/${patientId}/consent/${obj}-orphan.pdf`;
  const referenced = `patients/${patientId}/consent/${obj}-kept.pdf`;
  const old = `patients/${patientId}/consent/${obj}-old.pdf`;
  await db.asUser(u.recep);
  for (const name of [orphan, referenced, old]) {
    await db.q(`insert into storage.objects (bucket_id, name, owner, owner_id) values ('patient-documents', $1, $2::uuid, $3)`, [name, u.recep, u.recep]);
  }
  await db.q(`insert into public.patient_documents (patient_id, category, storage_path, file_name, mime, size_bytes)
              values ($1, 'consent', $2, 'kept.pdf', 'application/pdf', 100)`, [patientId, referenced]);
  await db.asSystem();
  await db.q(`update storage.objects set created_at = now() - interval '25 hours' where name = $1`, [old]);

  // another user (even a dermatologist who can read it) cannot delete someone else's orphan
  await db.asUser(u.derm);
  assert.equal((await db.q(`delete from storage.objects where name = $1 returning id`, [orphan])).length, 0);
  await db.asUser(u.recep);
  assert.equal((await db.q(`delete from storage.objects where name = $1 returning id`, [referenced])).length, 0, 'referenced: kept');
  assert.equal((await db.q(`delete from storage.objects where name = $1 returning id`, [old])).length, 0, 'older than 24h: kept');
  assert.equal((await db.q(`delete from storage.objects where name = $1 returning id`, [orphan])).length, 1, 'own fresh orphan: deleted');
  await db.asSystem();
  assert.equal((await db.q(`select name from storage.objects where name in ($1, $2, $3)`, [orphan, referenced, old])).length, 2);
});

test('inventory: movement permissions per role', async () => {
  await db.asUser(u.admin);
  const item = await db.one(`insert into public.inventory_items (sku, name, category, reorder_level) values ('SUN-50', 'Sunscreen SPF 50', 'retail_product', 2) returning id`);
  const batch = await db.one(`select public.receive_stock($1, 'B1', 10, 250, current_date + 365) as id`, [item.id]);
  await db.asUser(u.recep);
  await db.q(`select * from public.record_stock_movement($1, -1, 'sale')`, [item.id]);
  await expectError(() => db.q(`select * from public.record_stock_movement($1, -1, 'consumption')`, [item.id]), { code: '42501' });
  await expectError(() => db.q(`select public.receive_stock($1, 'B2', 5)`, [item.id]), { hint: 'forbidden' });
  await db.asUser(u.derm);
  await db.q(`select * from public.record_stock_movement($1, -1, 'consumption')`, [item.id]);
  await expectError(() => db.q(`select * from public.record_stock_movement($1, -1, 'sale')`, [item.id]), { code: '42501' });
  await db.asUser(u.staff);
  await db.q(`select * from public.record_stock_movement($1, -1, 'consumption', $2)`, [item.id, batch.id]);
  await expectError(() => db.q(`insert into public.inventory_items (sku, name, category) values ('X1', 'x', 'medicine')`), { code: '42501' });
  const soh = await db.one(`select qty_on_hand from public.stock_on_hand where item_id = $1`, [item.id]);
  assert.equal(Number(soh.qty_on_hand), 7);
});

test('notifications: staff can only mark sent_manually; cannot insert directly', async () => {
  await db.asUser(u.recep);
  const nid = (await db.one(`select public.queue_notification('appointment_confirmed', null, null, $1) as id`, [apptId])).id;
  assert.ok(nid);
  const n = await db.one(`select status, rendered_body from public.notifications where id = $1`, [nid]);
  assert.equal(n.status, 'awaiting_configuration', 'WhatsApp not configured: never pretends to send');
  assert.match(n.rendered_body, /Rls Patient/);
  await expectError(() => db.q(`insert into public.notifications (to_phone, rendered_body) values ('+919876543210', 'x')`), { code: '42501' });
  await expectError(() => db.q(`update public.notifications set status = 'delivered' where id = $1`, [nid]), { hint: 'notification_locked' });
  await expectError(() => db.q(`update public.notifications set to_phone = '+919999999999' where id = $1`, [nid]), { hint: 'notification_locked' });
  await db.q(`update public.notifications set status = 'sent_manually' where id = $1`, [nid]);
  await db.asUser(u.staff);
  await expectError(() => db.q(`select public.queue_notification('appointment_confirmed', null, null, $1)`, [apptId]), { hint: 'forbidden' });
});

test('internal functions are not callable by staff', async () => {
  await db.asUser(u.owner);
  await expectError(() => db.q(`select public.bootstrap_owner('owner@test.invalid')`), { code: '42501' });
  await expectError(() => db.q(`select public.create_website_enquiry('{}', 'xxxxxxxxxxxxxxxx', 'yyyyyyyyyyyyyyyy')`), { code: '42501' });
  await expectError(() => db.q(`select public.enqueue_notification_internal('x', '+919876543210', '{}')`), { code: '42501' });
  await expectError(() => db.q(`select public.purge_stale_enquiries()`), { code: '42501' });
  await expectError(() => db.q(`select public.enter_system_context('merge_patients')`), { code: '42501' });
  await expectError(() => db.q(`select public.next_invoice_no(current_date)`), { code: '42501' });
  await expectError(() => db.q(`select * from public.invoice_counters`), { code: '42501' });
  await expectError(() => db.q(`select * from public.enquiry_rate_limits`), { code: '42501' });
  await expectError(() => db.q(`insert into public.system_context (txid, purpose) values (txid_current(), 'x')`), { code: '42501' });
});

test('read-only API requests work (PostgREST GETs run in read-only transactions)', async () => {
  await db.asUser(u.recep);
  await db.pg.exec('begin read only');
  try {
    const r = await db.one(`select public.is_privileged_context() as p, (select count(*)::int from public.patients) as n,
                                   (public.report_overview(current_date, current_date) ->> 'from') is not null as ok`);
    assert.equal(r.p, false);
    assert.ok(r.n >= 1);
    assert.equal(r.ok, true);
  } finally {
    await db.pg.exec('rollback');
  }
});

test('every SECURITY DEFINER function pins search_path', async () => {
  await db.asSystem();
  const rows = await db.q(`select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'public' and (p.proconfig is null or not exists (
                             select 1 from unnest(p.proconfig) c where c like 'search_path=%'))`);
  assert.deepEqual(rows, [], 'every public function sets search_path');
});
