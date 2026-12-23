// Enquiry kinds (migration 1500): appointment requests vs general questions from
// the public enquiry endpoint. Own database so the clinic-wide hourly cap is not
// shared with leads.test.mjs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createDb, seedTeam, expectError, nextWeekday, ist } from './harness.mjs';

let db;
let u;

function enquiry(over = {}) {
  return {
    full_name: 'Neha Joshi',
    phone: '9890012345',
    email: 'neha@example.com',
    concern: 'Acne on cheeks',
    service: 'Acne and Pimple Treatment',
    preferred_date: nextWeekday(3),
    preferred_time: '4 PM – 7 PM',
    message: 'Evening preferred',
    consent: true,
    page: '/apex-clinic/',
    ...over,
  };
}

function question(over = {}) {
  return {
    kind: 'question',
    full_name: 'Ravi Kulkarni',
    phone: '9822011223',
    email: 'ravi@example.com',
    concern: 'Hair fall',
    message: '  Do you treat hair fall in men?  ',
    consent: true,
    page: 'apex-speciality-clinic /contact',
    ...over,
  };
}

async function submit(payload, ip) {
  await db.asServiceRole();
  const phoneHash = createHash('sha256').update(`test-salt:${payload.phone}`).digest('hex');
  return (await db.one(`select public.create_website_enquiry($1::jsonb, $2, $3) as ref`, [JSON.stringify(payload), ip, phoneHash])).ref;
}

before(async () => {
  db = await createDb();
  u = await seedTeam(db);
});
after(async () => db.close());

test('enquiry_kind: manual leads default to appointment; only known kinds allowed', async () => {
  await db.asUser(u.recep);
  const l = await db.one(`insert into public.leads (full_name, phone_e164, source) values ('Kind Default', '9811100001', 'phone') returning enquiry_kind`);
  assert.equal(l.enquiry_kind, 'appointment');
  await expectError(
    () => db.q(`insert into public.leads (full_name, phone_e164, source, enquiry_kind) values ('Kind Bad', '9811100002', 'phone', 'callback')`),
    { code: '23514' },
  );
  await expectError(
    () => db.q(`insert into public.leads (full_name, phone_e164, source, enquiry_kind) values ('Kind Null', '9811100003', 'phone', null)`),
    { code: '23502' },
  );
});

test('website enquiry without kind still creates an appointment request', async () => {
  const ref = await submit(enquiry({ full_name: 'No Kind', phone: '9811100010' }), '1a'.repeat(32));
  await db.asSystem();
  const l = await db.one(`select status, enquiry_kind, service_id, preferred_date, preferred_time_window from public.leads where enquiry_ref = $1`, [ref]);
  assert.equal(l.status, 'appointment_requested');
  assert.equal(l.enquiry_kind, 'appointment');
  assert.ok(l.service_id);
  assert.ok(l.preferred_date);
  assert.equal(l.preferred_time_window, '4 PM – 7 PM');
  // explicit kind behaves the same
  const ref2 = await submit(enquiry({ kind: 'appointment', full_name: 'Explicit Kind', phone: '9811100011' }), '1b'.repeat(32));
  await db.asSystem();
  assert.deepEqual(await db.one(`select status, enquiry_kind from public.leads where enquiry_ref = $1`, [ref2]), {
    status: 'appointment_requested',
    enquiry_kind: 'appointment',
  });
  // appointment rules are unchanged (date and service still required/validated)
  await expectError(() => submit(enquiry({ preferred_date: null, phone: '9811100012' }), '1c'.repeat(32)), { code: '22023', hint: 'preferred_date' });
  await expectError(() => submit(enquiry({ kind: 'appointment', service: 'Botox', phone: '9811100013' }), '1c'.repeat(32)), { code: '22023', hint: 'service' });
});

test('website question: stored as a new lead with no service, date or time', async () => {
  const ref = await submit(question({ service: 'Acne Scar Treatment', preferred_date: nextWeekday(3), preferred_time: '1 PM – 4 PM' }), '2a'.repeat(32));
  assert.match(ref, /^APX-[A-Z0-9]{6}$/);
  await db.asSystem();
  const l = await db.one(`select * from public.leads where enquiry_ref = $1`, [ref]);
  assert.equal(l.source, 'website');
  assert.equal(l.status, 'new');
  assert.equal(l.enquiry_kind, 'question');
  assert.equal(l.service_id, null);
  assert.equal(l.preferred_date, null);
  assert.equal(l.preferred_time_window, null);
  assert.equal(l.message, 'Do you treat hair fall in men?');
  assert.equal(l.concern, 'Hair fall');
  assert.equal(l.phone_e164, '+919822011223');
  assert.equal(l.source_page, 'apex-speciality-clinic /contact');
  assert.equal(l.created_by, null);
  assert.ok(l.consent_at);
  const acts = await db.q(`select kind, body from public.lead_activities where lead_id = $1`, [l.id]);
  assert.deepEqual(acts.map((a) => [a.kind, a.body]), [['system', 'Enquiry received (website)']]);
  // concern (subject) is optional
  const ref2 = await submit(question({ concern: undefined, full_name: 'No Subject', phone: '9822011224' }), '2b'.repeat(32));
  await db.asSystem();
  assert.equal((await db.one(`select concern from public.leads where enquiry_ref = $1`, [ref2])).concern, null);

  // front desk handles it like any other lead: log a call, move it on, convert
  await db.asUser(u.recep);
  await db.q(`insert into public.lead_activities (lead_id, kind, body) values ($1, 'call', 'Explained the hair-fall consultation')`, [l.id]);
  await db.q(`update public.leads set status = 'contacted' where id = $1`, [l.id]);
  // a question never enters the appointment-request queue
  await expectError(() => db.q(`update public.leads set status = 'appointment_requested' where id = $1`, [l.id]), { code: '23514' });
  const pid = (await db.one(`select public.convert_lead($1) as id`, [l.id])).id;
  assert.deepEqual(await db.one(`select status, patient_id, enquiry_kind from public.leads where id = $1`, [l.id]), {
    status: 'converted',
    patient_id: pid,
    enquiry_kind: 'question',
  });
  // the request queue (status appointment_requested) holds appointment requests only
  await db.asSystem();
  assert.equal((await db.one(`select count(*)::int n from public.leads where status = 'appointment_requested' and enquiry_kind = 'question'`)).n, 0);
});

test('website question can be booked directly by the front desk', async () => {
  const ref = await submit(question({ full_name: 'Book Me', phone: '9822011230' }), '2c'.repeat(32));
  await db.asUser(u.recep);
  const lead = await db.one(`select id from public.leads where enquiry_ref = $1`, [ref]);
  // proposing a time is part of the request review, not for questions
  await expectError(
    () => db.q(`select public.propose_appointment_time($1, $2, $3)`, [lead.id, ist(nextWeekday(2), '12:00'), u.derm]),
    { code: '23514' },
  );
  const apptId = (await db.one(`select public.confirm_appointment_request($1, $2, $3) as id`, [lead.id, u.derm, ist(nextWeekday(2), '12:00')])).id;
  const a = await db.one(`select status, lead_id, service_id from public.appointments where id = $1`, [apptId]);
  assert.deepEqual(a, { status: 'confirmed', lead_id: lead.id, service_id: null });
  assert.equal((await db.one(`select status from public.leads where id = $1`, [lead.id])).status, 'appointment_scheduled');
});

test('website question: server-side validation (message, kind, consent, phone)', async () => {
  const messages = [undefined, '', '   ', 'x'.repeat(501)];
  for (let i = 0; i < messages.length; i++) {
    await expectError(() => submit(question({ message: messages[i], phone: `98221000${10 + i}` }), '3a'.repeat(32)), { code: '22023', hint: 'message' });
  }
  await submit(question({ message: 'x'.repeat(500), phone: '9822100020' }), '3b'.repeat(32));
  await expectError(() => submit(question({ kind: 'callback', phone: '9822100021' }), '3c'.repeat(32)), { code: '22023', hint: 'kind' });
  await expectError(() => submit(question({ kind: '', phone: '9822100022' }), '3c'.repeat(32)), { code: '22023', hint: 'kind' });
  await expectError(() => submit(question({ consent: false, phone: '9822100023' }), '3c'.repeat(32)), { hint: 'consent' });
  await expectError(() => submit(question({ phone: '1234567890' }), '3c'.repeat(32)), { hint: 'invalid_phone' });
  // rejected submissions do not use up the rate-limit budget
  await db.asSystem();
  assert.equal((await db.one(`select count(*)::int n from public.enquiry_rate_limits where key_hash = $1`, ['3c'.repeat(32)])).n, 0);
});

test('website question: per-IP and per-phone limits apply, shared with appointment requests', async () => {
  const ip = '4a'.repeat(32);
  for (let i = 0; i < 3; i++) await submit(question({ phone: `93000000${10 + i}` }), ip);
  for (let i = 0; i < 2; i++) await submit(enquiry({ phone: `93000000${20 + i}` }), ip);
  await expectError(() => submit(question({ phone: '9300000099' }), ip), { code: 'AP429', hint: 'rate_limited' });

  for (let i = 0; i < 2; i++) await submit(question({ phone: '9300000100' }), `5${i}`.repeat(32));
  await submit(enquiry({ phone: '9300000100' }), '5c'.repeat(32));
  await expectError(() => submit(question({ phone: '9300000100' }), '5d'.repeat(32)), { code: 'AP429', hint: 'rate_limited' });
});

test('website question: counts toward the clinic-wide hourly cap', async () => {
  await db.asSystem();
  const recent = (await db.one(`select count(*)::int n from public.leads where source = 'website' and created_at > now() - interval '1 hour'`)).n;
  await db.q(`update public.clinic_settings set enquiry_hourly_cap = $1`, [recent + 1]);
  await submit(question({ phone: '9300000200' }), '6a'.repeat(32));
  await expectError(() => submit(question({ phone: '9300000201' }), '6b'.repeat(32)), { code: 'AP429', hint: 'rate_limited' });
  await expectError(() => submit(enquiry({ phone: '9300000202' }), '6c'.repeat(32)), { code: 'AP429', hint: 'rate_limited' });
  await db.asSystem();
  await db.q(`update public.clinic_settings set enquiry_hourly_cap = 30`);
});

test('create_website_enquiry keeps its privileges (service role only)', async () => {
  await db.asSystem();
  const r = await db.one(`
    select has_function_privilege('anon', 'public.create_website_enquiry(jsonb, text, text)', 'execute') as anon,
           has_function_privilege('authenticated', 'public.create_website_enquiry(jsonb, text, text)', 'execute') as authed,
           has_function_privilege('service_role', 'public.create_website_enquiry(jsonb, text, text)', 'execute') as svc,
           p.prosecdef as definer, p.proconfig as config
      from pg_proc p where p.oid = 'public.create_website_enquiry(jsonb, text, text)'::regprocedure`);
  assert.deepEqual(r, { anon: false, authed: false, svc: true, definer: true, config: ['search_path=""'] });
  await db.asUser(u.recep);
  await expectError(() => db.q(`select public.create_website_enquiry($1::jsonb, $2, $3)`, [JSON.stringify(question()), '7a'.repeat(32), '7b'.repeat(32)]), { code: '42501' });
});
