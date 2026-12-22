// Leads, website enquiries, conversion and the request approval workflow.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createDb, seedTeam, makePatient, expectError, nextWeekday, ist, todayIst, addDays } from './harness.mjs';

let db;
let u;
const TUE = nextWeekday(2);

function enquiry(over = {}) {
  return {
    full_name: 'Neha Joshi',
    phone: '9890012345',
    email: 'neha@example.com',
    age: 29,
    gender: 'female',
    concern: 'Acne on cheeks',
    service: 'Acne and Pimple Treatment',
    preferred_date: nextWeekday(3),
    preferred_time: '4 PM – 7 PM',
    message: 'Evening preferred',
    consent: true,
    heard_via: 'Google',
    page: '/apex-clinic/',
    ...over,
  };
}
const IP = 'a'.repeat(64);

async function submit(payload, ip = IP, phoneHash = null) {
  await db.asServiceRole();
  const r = await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as ref`,
    [JSON.stringify(payload), ip, phoneHash ?? createHash('sha256').update(`test-salt:${payload.phone}`).digest('hex')]);
  return r.ref;
}

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
});
after(async () => db.close());

test('phone numbers are normalised to +91XXXXXXXXXX and invalid ones rejected', async () => {
  await db.asUser(u.recep);
  const formats = ['98765 43210', '+91 98765-43210', '09876543210', '919876543210'];
  for (const f of formats) {
    const r = await db.one(`insert into public.leads (full_name, phone_e164, source) values ('P', $1, 'phone') returning phone_e164`, [f]);
    assert.equal(r.phone_e164, '+919876543210');
  }
  for (const bad of ['12345', '5876543210', '98765432101', 'abc']) {
    await expectError(() => db.q(`insert into public.leads (full_name, phone_e164) values ('P', $1)`, [bad]), { hint: 'invalid_phone' });
  }
  const p = await db.one(`insert into public.patients (full_name, phone_e164, alt_phone) values ('Q', '8888888888', '07777777777') returning phone_e164, alt_phone, patient_no`);
  assert.equal(p.phone_e164, '+918888888888');
  assert.equal(p.alt_phone, '+917777777777');
  assert.match(p.patient_no, /^PT-\d{6}$/);
});

test('lead numbers, enquiry refs and status-change activity are system-managed', async () => {
  await db.asUser(u.recep);
  const l = await db.one(`insert into public.leads (full_name, phone_e164, source, lead_no, enquiry_ref) values ('R', '9876543210', 'walk_in', 'HACK', 'HACK') returning *`);
  assert.match(l.lead_no, /^LD-\d{6}$/);
  assert.match(l.enquiry_ref, /^APX-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(l.created_by, u.recep);
  await db.q(`update public.leads set status = 'contacted', lead_no = 'X' where id = $1`, [l.id]);
  const after1 = await db.one(`select lead_no, status from public.leads where id = $1`, [l.id]);
  assert.equal(after1.lead_no, l.lead_no);
  await expectError(() => db.q(`update public.leads set status = 'lost' where id = $1`, [l.id]), { code: '23514' });
  await db.q(`update public.leads set status = 'lost', lost_reason = 'Price' where id = $1`, [l.id]);
  const acts = await db.q(`select kind, body from public.lead_activities where lead_id = $1 order by created_at, kind`, [l.id]);
  assert.ok(acts.some((a) => a.kind === 'status_change' && /contacted/.test(a.body)));
  assert.ok(acts.some((a) => a.kind === 'status_change' && /lost: Price/.test(a.body)));
  // staff cannot create website leads directly
  await expectError(() => db.q(`insert into public.leads (full_name, phone_e164, source, consent_at) values ('W', '9876543210', 'website', now())`), { code: '42501' });
});

test('website enquiry: stores a lead (appointment_requested) and queues an acknowledgement', async () => {
  const ref = await submit(enquiry());
  assert.match(ref, /^APX-[A-Z0-9]{6}$/);
  await db.asSystem();
  const l = await db.one(`select l.*, s.name as service_name from public.leads l join public.services s on s.id = l.service_id where enquiry_ref = $1`, [ref]);
  assert.equal(l.source, 'website');
  assert.equal(l.status, 'appointment_requested');
  assert.equal(l.phone_e164, '+919890012345');
  assert.equal(l.service_name, 'Acne and Pimple Treatment');
  assert.equal(l.preferred_time_window, '4 PM – 7 PM');
  assert.equal(l.heard_via, 'Google');
  assert.equal(l.source_page, '/apex-clinic/');
  assert.equal(l.created_by, null);
  assert.ok(l.consent_at);
  // H2d: no automatic message to an unverified number; staff send it after review
  assert.equal((await db.q(`select id from public.notifications where lead_id = $1`, [l.id])).length, 0);
  await db.asUser(u.recep);
  const nid = (await db.one(`select public.queue_notification('request_received', null, $1) as id`, [l.id])).id;
  const n = await db.one(`select template_key, status, rendered_body, to_phone, origin from public.notifications where id = $1`, [nid]);
  assert.equal(n.template_key, 'request_received');
  assert.equal(n.status, 'awaiting_configuration');
  assert.equal(n.to_phone, '+919890012345');
  assert.equal(n.origin, 'manual');
  assert.match(n.rendered_body, new RegExp(ref));
  assert.match(n.rendered_body, /4 PM – 7 PM/);
  await db.asSystem();
  // the rate-limit table stores hashes only
  const rl = await db.q(`select bucket, key_hash from public.enquiry_rate_limits`);
  assert.ok(rl.every((r) => !r.key_hash.includes('9890012345')));
});

test('website enquiry: server-side validation', async () => {
  await expectError(() => submit(enquiry({ consent: false, phone: '9890000001' })), { hint: 'consent' });
  await expectError(() => submit(enquiry({ service: 'Botox', phone: '9890000002' })), { hint: 'service' });
  await expectError(() => submit(enquiry({ preferred_date: nextWeekday(7), phone: '9890000003' })), { hint: 'preferred_date' });
  await expectError(() => submit(enquiry({ preferred_date: addDays(todayIst(), -1), phone: '9890000004' })), { hint: 'preferred_date' });
  await expectError(() => submit(enquiry({ preferred_date: addDays(todayIst(), 120), phone: '9890000005' })), { hint: 'preferred_date' });
  await expectError(() => submit(enquiry({ phone: '1234567890' })), { hint: 'invalid_phone' });
  // service defaults to General Skin Consultation
  const ref = await submit(enquiry({ service: undefined, phone: '9890000006' }), 'b'.repeat(64));
  await db.asSystem();
  const s = await db.one(`select s.name from public.leads l join public.services s on s.id = l.service_id where l.enquiry_ref = $1`, [ref]);
  assert.equal(s.name, 'General Skin Consultation');
});

test('website enquiry: rate limits per IP (5/hour) and per phone (3/day)', async () => {
  const ip = 'c'.repeat(64);
  for (let i = 0; i < 5; i++) await submit(enquiry({ phone: `97000000${10 + i}` }), ip);
  await expectError(() => submit(enquiry({ phone: '9700000099' }), ip), { code: 'AP429', hint: 'rate_limited' });
  for (let i = 0; i < 3; i++) await submit(enquiry({ phone: '9600000000' }), `${i}`.repeat(64));
  await expectError(() => submit(enquiry({ phone: '9600000000' }), 'f'.repeat(64)), { code: 'AP429' });
});

test('convert_lead creates a patient, links on same phone+name, refuses silent family merges', async () => {
  await db.asUser(u.recep);
  const l1 = (await db.one(`insert into public.leads (full_name, phone_e164, source, email) values ('Kiran Patil', '9555000001', 'phone', 'k@example.com') returning id`)).id;
  const pid = (await db.one(`select public.convert_lead($1) as id`, [l1])).id;
  const p = await db.one(`select full_name, phone_e164, email, source from public.patients where id = $1`, [pid]);
  assert.deepEqual(p, { full_name: 'Kiran Patil', phone_e164: '+919555000001', email: 'k@example.com', source: 'phone' });
  assert.equal((await db.one(`select status, patient_id from public.leads where id = $1`, [l1])).status, 'converted');
  // idempotent
  assert.equal((await db.one(`select public.convert_lead($1) as id`, [l1])).id, pid);

  // same phone + same name (different spacing/case) -> links, no duplicate
  const l2 = (await db.one(`insert into public.leads (full_name, phone_e164, source) values (' kiran  PATIL ', '+91 95550 00001', 'whatsapp') returning id`)).id;
  assert.equal((await db.one(`select public.convert_lead($1) as id`, [l2])).id, pid);
  assert.equal((await db.one(`select count(*)::int n from public.patients where phone_e164 = '+919555000001'`)).n, 1);

  // same phone, different name (family member) -> explicit choice required
  const l3 = (await db.one(`insert into public.leads (full_name, phone_e164, source) values ('Meera Patil', '9555000001', 'phone') returning id`)).id;
  await expectError(() => db.q(`select public.convert_lead($1)`, [l3]), { code: 'AP409', hint: 'duplicate_phone' });
  const meera = (await db.one(`select public.convert_lead($1, null, true) as id`, [l3])).id;
  assert.notEqual(meera, pid);
  // or link explicitly to an existing patient
  const l4 = (await db.one(`insert into public.leads (full_name, phone_e164, source) values ('K. Patil', '9555000001', 'phone') returning id`)).id;
  assert.equal((await db.one(`select public.convert_lead($1, $2) as id`, [l4, pid])).id, pid);

  // only front desk / admin
  await db.asUser(u.derm);
  await expectError(() => db.q(`select public.convert_lead($1)`, [l4]), { hint: 'forbidden' });
});

test('confirm_appointment_request: patient + confirmed appointment + lead status in one transaction', async () => {
  const ref = await submit(enquiry({ full_name: 'Sanjay Rao', phone: '9444000001' }), 'd'.repeat(64));
  await db.asUser(u.recep);
  const lead = await db.one(`select id, service_id from public.leads where enquiry_ref = $1`, [ref]);

  // failure inside the transaction (outside hours) leaves nothing behind
  await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead.id, u.derm, ist(TUE, '10:00')]), { hint: 'outside_clinic_hours' });
  assert.equal((await db.one(`select count(*)::int n from public.patients where phone_e164 = '+919444000001'`)).n, 0);
  assert.equal((await db.one(`select status from public.leads where id = $1`, [lead.id])).status, 'appointment_requested');

  const apptId = (await db.one(`select public.confirm_appointment_request($1, $2, $3) as id`, [lead.id, u.derm, ist(TUE, '12:00')])).id;
  const a = await db.one(`select * from public.appointments where id = $1`, [apptId]);
  assert.equal(a.status, 'confirmed');
  assert.equal(a.lead_id, lead.id);
  assert.equal(a.service_id, lead.service_id);
  assert.equal(new Date(a.ends_at) - new Date(a.starts_at), 30 * 60 * 1000, 'service duration');
  const l = await db.one(`select status, patient_id from public.leads where id = $1`, [lead.id]);
  assert.equal(l.status, 'appointment_scheduled');
  assert.equal(l.patient_id, a.patient_id);
  const n = await db.q(`select template_key from public.notifications where appointment_id = $1`, [apptId]);
  assert.deepEqual(n.map((x) => x.template_key), ['appointment_confirmed']);
  // cannot confirm twice
  await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead.id, u.derm, ist(TUE, '15:00')]), { hint: 'lead_not_pending' });

  // a second request into the same slot fails on the exclusion constraint and rolls back the patient
  const ref2 = await submit(enquiry({ full_name: 'Tara Shah', phone: '9444000002' }), 'e'.repeat(64));
  await db.asUser(u.recep);
  const lead2 = await db.one(`select id from public.leads where enquiry_ref = $1`, [ref2]);
  await expectError(() => db.q(`select public.confirm_appointment_request($1, $2, $3)`, [lead2.id, u.derm, ist(TUE, '12:15')]), { code: '23P01' });
  assert.equal((await db.one(`select count(*)::int n from public.patients where phone_e164 = '+919444000002'`)).n, 0);
});

test('propose_appointment_time and reject_appointment_request', async () => {
  await db.asUser(u.recep);
  const l = (await db.one(`insert into public.leads (full_name, phone_e164, source, status) values ('Om', '9333000001', 'phone', 'appointment_requested') returning id`)).id;
  await expectError(() => db.q(`select public.propose_appointment_time($1, $2, $3)`, [l, ist(nextWeekday(7), '12:00'), u.derm]), { hint: 'outside_clinic_hours' });
  await db.q(`select public.propose_appointment_time($1, $2, $3, 'Evening is full')`, [l, ist(TUE, '18:00'), u.derm]);
  const row = await db.one(`select status, proposed_starts_at from public.leads where id = $1`, [l]);
  assert.equal(row.status, 'appointment_requested');
  assert.ok(row.proposed_starts_at);
  const act = await db.q(`select kind, body from public.lead_activities where lead_id = $1 and kind = 'system'`, [l]);
  assert.ok(act.some((a) => /Proposed alternative time/.test(a.body)));

  await expectError(() => db.q(`select public.reject_appointment_request($1, '  ')`, [l]), { hint: 'reason_required' });
  await db.q(`select public.reject_appointment_request($1, 'Not a dermatology concern')`, [l]);
  const rej = await db.one(`select status, lost_reason from public.leads where id = $1`, [l]);
  assert.equal(rej.status, 'lost');
  assert.match(rej.lost_reason, /Not a dermatology concern/);
});

test('website enquiry: clinic-wide hourly cap (clinic_settings.enquiry_hourly_cap)', async () => {
  await db.asSystem();
  const recent = (await db.one(`select count(*)::int n from public.leads where source = 'website' and created_at > now() - interval '1 hour'`)).n;
  await db.q(`update public.clinic_settings set enquiry_hourly_cap = $1`, [recent + 1]);
  await submit(enquiry({ phone: '9555500001' }), '7'.repeat(64));
  await expectError(() => submit(enquiry({ phone: '9555500002' }), '8'.repeat(64)), { code: 'AP429', hint: 'rate_limited' });
  await db.asSystem();
  await db.q(`update public.clinic_settings set enquiry_hourly_cap = 30`);
});

test('consent travels from the enquiry to the patient (M4)', async () => {
  await db.asServiceRole();
  const ref = (await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as r`, [
    JSON.stringify(enquiry({ full_name: 'Consent Person', phone: '9555500010', consent_version: 'privacy-2026-12' })), '9'.repeat(64), 'a1'.repeat(32)])).r;
  await db.asUser(u.recep);
  const lead = await db.one(`select id, consent_at, consent_version from public.leads where enquiry_ref = $1`, [ref]);
  assert.equal(lead.consent_version, 'privacy-2026-12');
  const pid = (await db.one(`select public.convert_lead($1) as id`, [lead.id])).id;
  const p = await db.one(`select consent_at, consent_version, consent_channel from public.patients where id = $1`, [pid]);
  assert.equal(new Date(p.consent_at).toISOString(), new Date(lead.consent_at).toISOString());
  assert.equal(p.consent_version, 'privacy-2026-12');
  assert.equal(p.consent_channel, 'website');
  // linking a second enquiry to an existing patient keeps the first consent
  const p2 = await makePatient(db, 'Walk In', '9555500011');
  await db.asServiceRole();
  const ref2 = (await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as r`, [
    JSON.stringify(enquiry({ full_name: 'Walk In', phone: '9555500011' })), 'b2'.repeat(32), 'c3'.repeat(32)])).r;
  await db.asUser(u.recep);
  const l2 = (await db.one(`select id from public.leads where enquiry_ref = $1`, [ref2])).id;
  assert.equal((await db.one(`select public.convert_lead($1) as id`, [l2])).id, p2);
  assert.equal((await db.one(`select consent_channel from public.patients where id = $1`, [p2])).consent_channel, 'website');
});

test('erase_lead removes the enquiry and every audit copy; leaves one ERASE row (M4)', async () => {
  await db.asUser(u.recep);
  const l = (await db.one(`insert into public.leads (full_name, phone_e164, source) values ('Erase Me', '9444400001', 'phone') returning id`)).id;
  await db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'call', 'Asked about peels')`, [l]);
  const nid = (await db.one(`select public.queue_notification('request_received', null, $1) as id`, [l])).id;
  await db.q(`update public.leads set status = 'contacted' where id = $1`, [l]);
  await expectError(() => db.q(`select public.erase_lead($1)`, [l]), { hint: 'admin_only' });
  await db.asUser(u.admin, { aal: 'aal1' });
  await expectError(() => db.q(`select public.erase_lead($1)`, [l]), { hint: 'mfa_required' });
  await db.asUser(u.admin);
  const acts = (await db.q(`select id from public.lead_activities where lead_id = $1`, [l])).map((r) => r.id);
  assert.ok(acts.length >= 2);
  await db.q(`select public.erase_lead($1)`, [l]);
  await db.asSystem();
  assert.equal((await db.q(`select id from public.leads where id = $1`, [l])).length, 0);
  assert.equal((await db.q(`select id from public.notifications where id = $1`, [nid])).length, 0);
  const left = await db.q(`select action, changed from public.audit_log
                           where (table_name = 'leads' and row_id = $1) or row_id = any ($2) or (table_name = 'notifications' and row_id = $3)`,
  [l, acts, nid]);
  assert.deepEqual(left.map((r) => [r.action, r.changed]), [['ERASE', null]]);
  const all = await db.q(`select changed::text c from public.audit_log`);
  assert.ok(all.every((r) => !(r.c ?? '').includes('Erase Me') && !(r.c ?? '').includes('9444400001')), 'no copy of the data anywhere in the audit log');
});

test('makePatient helper sanity', async () => {
  const id = await makePatient(db, 'Helper', '9222000001');
  assert.ok(id);
});
