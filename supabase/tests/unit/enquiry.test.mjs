// Unit tests for the public enquiry validation and shared Edge Function helpers
// (pure modules, run in Node with TypeScript type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEnquiry, normalizeIndianMobile, istDate, toDbPayload, fakeEnquiryRef, mapDbError, SERVICE_NAMES, TIME_WINDOWS,
} from '../../functions/_shared/enquiry.ts';
import { parseAllowedOrigins, corsHeaders, isAllowedRedirect } from '../../functions/_shared/cors.ts';
import { buildTemplateMessage, nextStatus, verifyHubSignature, saltedHash, extractStatuses } from '../../functions/_shared/whatsapp.ts';
import { createHmac } from 'node:crypto';

// Fixed clock: Thursday 17 Dec 2026, 10:00 IST
const NOW = new Date('2026-12-17T04:30:00Z');
const RENDERED = NOW.getTime() - 60_000;

function valid(over = {}) {
  return {
    full_name: 'Neha Joshi',
    phone: '98900 12345',
    email: 'neha@example.com',
    age: 29,
    gender: 'female',
    concern: 'Acne on cheeks',
    service: 'Acne and Pimple Treatment',
    preferred_date: '2026-12-21', // Monday
    preferred_time: '4 PM – 7 PM',
    message: 'Evening preferred',
    consent: true,
    heard_via: 'Google',
    page: '/apex-clinic/',
    website: '',
    rendered_at: RENDERED,
    ...over,
  };
}

test('accepts a valid enquiry and normalises the phone', () => {
  const r = validateEnquiry(valid(), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.spam, false);
  assert.equal(r.data.phone, '9890012345');
  assert.equal(r.data.full_name, 'Neha Joshi');
  assert.equal('website' in r.data, false);
  assert.equal('rendered_at' in r.data, false);
  const p = toDbPayload(r.data);
  assert.equal(p.consent, true);
  assert.equal(p.preferred_time, '4 PM – 7 PM');
});

test('phone formats', () => {
  for (const f of ['9890012345', '+919890012345', '+91 98900 12345', '919890012345', '09890012345', '98900-12345']) {
    assert.equal(normalizeIndianMobile(f), '9890012345', f);
  }
  for (const f of ['5890012345', '989001234', '98900123456', '+1 9890012345', 'abcdefghij', '']) {
    assert.equal(normalizeIndianMobile(f), null, f);
  }
  const r = validateEnquiry(valid({ phone: '12345' }), NOW);
  assert.equal(r.ok, false);
  assert.ok(r.fields.phone);
});

test('required fields and lengths', () => {
  const r = validateEnquiry(valid({ full_name: 'A', concern: '', preferred_time: '9 AM', consent: false }), NOW);
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.fields).sort(), ['concern', 'consent', 'full_name', 'preferred_time']);
  assert.equal(validateEnquiry(valid({ full_name: 'x'.repeat(81) }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ message: 'x'.repeat(501) }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ message: 'x'.repeat(500) }), NOW).ok, true);
  assert.equal(validateEnquiry(valid({ heard_via: 'x'.repeat(61) }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ page: 'x'.repeat(81) }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ consent: 'true' }), NOW).ok, false, 'consent must be boolean true');
  assert.equal(validateEnquiry(null, NOW).ok, false);
  assert.equal(validateEnquiry([], NOW).ok, false);
});

test('optional email, age, date of birth and gender', () => {
  assert.equal(validateEnquiry(valid({ email: '' }), NOW).ok, true);
  assert.equal(validateEnquiry(valid({ email: undefined, age: undefined, gender: undefined }), NOW).ok, true);
  assert.equal(validateEnquiry(valid({ email: 'not-an-email' }), NOW).fields.email !== undefined, true);
  assert.equal(validateEnquiry(valid({ age: 0 }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ age: 111 }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ age: 110 }), NOW).ok, true);
  assert.equal(validateEnquiry(valid({ age: 25.5 }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ age: undefined, date_of_birth: '1990-02-28' }), NOW).ok, true);
  assert.equal(validateEnquiry(valid({ date_of_birth: '2027-01-01' }), NOW).ok, false, 'future');
  assert.equal(validateEnquiry(valid({ date_of_birth: '1990-02-30' }), NOW).ok, false, 'impossible date');
  assert.equal(validateEnquiry(valid({ gender: 'prefer_not_to_say' }), NOW).ok, true);
  assert.equal(validateEnquiry(valid({ gender: 'unknown' }), NOW).ok, false);
});

test('service must be one of the 15 names; defaults to General Skin Consultation', () => {
  assert.equal(SERVICE_NAMES.length, 15);
  for (const s of SERVICE_NAMES) assert.equal(validateEnquiry(valid({ service: s }), NOW).ok, true, s);
  assert.equal(validateEnquiry(valid({ service: 'Botox' }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ service: 'chemical peels' }), NOW).ok, false, 'exact match');
  const d = validateEnquiry(valid({ service: undefined }), NOW);
  assert.equal(d.data.service, 'General Skin Consultation');
});

test('preferred date: not past, not Sunday, within 90 days (Asia/Kolkata)', () => {
  assert.equal(validateEnquiry(valid({ preferred_date: '2026-12-17' }), NOW).ok, true, 'today');
  assert.equal(validateEnquiry(valid({ preferred_date: '2026-12-16' }), NOW).ok, false, 'past');
  assert.equal(validateEnquiry(valid({ preferred_date: '2026-12-20' }), NOW).ok, false, 'Sunday');
  assert.equal(validateEnquiry(valid({ preferred_date: '2027-03-17' }), NOW).ok, true, '+90 days');
  assert.equal(validateEnquiry(valid({ preferred_date: '2027-03-18' }), NOW).ok, false, '+91 days');
  assert.equal(validateEnquiry(valid({ preferred_date: '17/12/2026' }), NOW).ok, false);
  // 23:00 UTC on the 16th is already the 17th in India
  const lateUtc = new Date('2026-12-16T19:00:00Z');
  assert.equal(istDate(lateUtc), '2026-12-17');
  assert.equal(validateEnquiry(valid({ preferred_date: '2026-12-16', rendered_at: lateUtc.getTime() - 60000 }), lateUtc).ok, false);
});

test('time windows use en dashes exactly', () => {
  for (const t of TIME_WINDOWS) assert.equal(validateEnquiry(valid({ preferred_time: t }), NOW).ok, true, t);
  assert.equal(validateEnquiry(valid({ preferred_time: '4 PM - 7 PM' }), NOW).ok, false, 'hyphen is not accepted');
});

test('honeypot and fill-time checks', () => {
  assert.deepEqual(validateEnquiry(valid({ website: 'http://spam.example' }), NOW), { ok: true, spam: true });
  // honeypot wins even when the rest is invalid
  assert.deepEqual(validateEnquiry({ website: 'x' }, NOW), { ok: true, spam: true });
  const quick = validateEnquiry(valid({ rendered_at: NOW.getTime() - 1500 }), NOW);
  assert.equal(quick.ok, false);
  const old = validateEnquiry(valid({ rendered_at: NOW.getTime() - 3 * 3600 * 1000 }), NOW);
  assert.equal(old.ok, false);
  assert.match(old.error, /expired/);
  assert.equal(validateEnquiry(valid({ rendered_at: undefined }), NOW).ok, false);
  assert.equal(validateEnquiry(valid({ rendered_at: 'yesterday' }), NOW).ok, false);
  assert.match(fakeEnquiryRef(new Uint8Array([0, 1, 2, 3, 4, 31])), /^APX-[A-Z2-9]{6}$/);
});

test('database errors map to HTTP responses', () => {
  assert.equal(mapDbError({ code: 'AP429', hint: 'rate_limited' }).status, 429);
  const r = mapDbError({ code: '22023', hint: 'preferred_date', message: 'closed' });
  assert.equal(r.status, 400);
  assert.deepEqual(r.body.fields, { preferred_date: 'closed' });
  assert.equal(mapDbError({ code: '22023', hint: 'invalid_phone', message: 'x' }).body.fields.phone, 'x');
  assert.deepEqual(mapDbError({ code: '22023', hint: 'message', message: 'm' }), { status: 400, body: { error: 'Please correct the highlighted fields', fields: { message: 'm' } } });
  assert.deepEqual(mapDbError({ code: '22023', hint: 'kind', message: 'k' }).body.fields, { kind: 'k' });
  assert.equal(mapDbError({ code: 'XX000', message: 'boom' }).status, 500);
});

// ---------------------------------------------------------------- kind = question
function question(over = {}) {
  return {
    kind: 'question',
    full_name: 'Ravi Kulkarni',
    phone: '+91 98220 11223',
    email: 'ravi@example.com',
    message: 'Do you treat hair fall in men? What are your timings on Saturday?',
    consent: true,
    page: 'apex-speciality-clinic /contact',
    website: '',
    rendered_at: RENDERED,
    ...over,
  };
}

test('kind defaults to appointment; appointment payload carries kind', () => {
  const r = validateEnquiry(valid(), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.data.kind, 'appointment');
  assert.equal(toDbPayload(r.data).kind, 'appointment');
  const explicit = validateEnquiry(valid({ kind: 'appointment' }), NOW);
  assert.equal(explicit.ok, true);
  assert.equal(explicit.data.kind, 'appointment');
  // without kind the appointment rules still apply
  const missing = validateEnquiry(valid({ preferred_date: undefined }), NOW);
  assert.equal(missing.ok, false);
  assert.ok(missing.fields.preferred_date);
});

test('question: valid submission and DB payload', () => {
  const r = validateEnquiry(question({ concern: '  Hair fall  ' }), NOW);
  assert.equal(r.ok, true);
  assert.equal(r.spam, false);
  assert.equal(r.data.kind, 'question');
  assert.equal(r.data.phone, '9822011223');
  assert.equal(r.data.concern, 'Hair fall');
  assert.equal('website' in r.data, false);
  assert.equal('rendered_at' in r.data, false);
  const p = toDbPayload(r.data);
  assert.deepEqual(p, {
    kind: 'question',
    full_name: 'Ravi Kulkarni',
    phone: '9822011223',
    email: 'ravi@example.com',
    concern: 'Hair fall',
    message: 'Do you treat hair fall in men? What are your timings on Saturday?',
    heard_via: null,
    page: 'apex-speciality-clinic /contact',
    consent: true,
  });
  // concern is optional
  const noConcern = validateEnquiry(question(), NOW);
  assert.equal(noConcern.ok, true);
  assert.equal(toDbPayload(noConcern.data).concern, null);
  assert.equal(validateEnquiry(question({ concern: 'x'.repeat(201) }), NOW).ok, false);
});

test('question: message is required (trimmed 1-500)', () => {
  for (const message of [undefined, '', '   ']) {
    const r = validateEnquiry(question({ message }), NOW);
    assert.equal(r.ok, false, JSON.stringify(message));
    assert.deepEqual(Object.keys(r.fields), ['message']);
  }
  assert.equal(validateEnquiry(question({ message: 'x'.repeat(501) }), NOW).ok, false);
  assert.equal(validateEnquiry(question({ message: 'x'.repeat(500) }), NOW).ok, true);
  assert.equal(validateEnquiry(question({ message: ` ${'x'.repeat(500)} ` }), NOW).ok, true, 'trimmed before the length check');
});

test('question: shared rules still apply (name, phone, email, consent, honeypot, fill time)', () => {
  const r = validateEnquiry(question({ full_name: 'A', phone: '12345', email: 'nope', consent: false }), NOW);
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.fields).sort(), ['consent', 'email', 'full_name', 'phone']);
  assert.deepEqual(validateEnquiry(question({ website: 'spam' }), NOW), { ok: true, spam: true });
  assert.equal(validateEnquiry(question({ rendered_at: NOW.getTime() - 1000 }), NOW).ok, false);
  assert.match(validateEnquiry(question({ rendered_at: NOW.getTime() - 3 * 3600 * 1000 }), NOW).error, /expired/);
  assert.equal(validateEnquiry(question({ rendered_at: undefined }), NOW).ok, false);
  assert.equal(validateEnquiry(question({ turnstile_token: 'x'.repeat(4097) }), NOW).ok, false);
});

test('question: appointment fields are ignored (no service / date / time stored)', () => {
  const r = validateEnquiry(
    question({ service: 'Botox', preferred_date: '2026-12-20', preferred_time: '9 AM', age: 999, gender: 'unknown', date_of_birth: 'x' }),
    NOW,
  );
  assert.equal(r.ok, true, 'invalid appointment-only fields do not matter for a question');
  for (const k of ['service', 'preferred_date', 'preferred_time', 'age', 'gender', 'date_of_birth']) {
    assert.equal(k in r.data, false, k);
    assert.equal(k in toDbPayload(r.data), false, k);
  }
});

test('invalid kind is a field error on kind', () => {
  for (const kind of ['callback', '', 'Question', null, 1]) {
    const r = validateEnquiry(question({ kind }), NOW);
    assert.equal(r.ok, false, JSON.stringify(kind));
    assert.ok(r.fields.kind, JSON.stringify(kind));
  }
});

test('CORS allow-list is exact and preflight headers are complete', () => {
  const allowed = parseAllowedOrigins(' https://abhee7.github.io/ , http://localhost:8080, not a url ,');
  assert.deepEqual(allowed, ['https://abhee7.github.io', 'http://localhost:8080']);
  const h = corsHeaders('https://abhee7.github.io', allowed, { methods: 'POST, OPTIONS', headers: 'content-type' });
  assert.equal(h['Access-Control-Allow-Origin'], 'https://abhee7.github.io');
  assert.equal(h['Access-Control-Allow-Methods'], 'POST, OPTIONS');
  assert.equal(h['Access-Control-Allow-Headers'], 'content-type');
  assert.equal(h['Access-Control-Max-Age'], '86400');
  assert.equal(corsHeaders('https://evil.example', allowed, { methods: 'POST', headers: 'content-type' })['Access-Control-Allow-Origin'], undefined);
  assert.equal(corsHeaders('https://abhee7.github.io.evil.example', allowed, { methods: 'POST', headers: 'x' })['Access-Control-Allow-Origin'], undefined);
  assert.equal(corsHeaders(null, allowed, { methods: 'POST', headers: 'x' })['Access-Control-Allow-Origin'], undefined);
  assert.equal(isAllowedRedirect('https://abhee7.github.io/apex-clinic-dashboard/apex-clinic/admin/', allowed), true);
  assert.equal(isAllowedRedirect('https://evil.example/apex', allowed), false);
  assert.equal(isAllowedRedirect('javascript:alert(1)', allowed), false);
});

test('WhatsApp helpers: template payload, status ordering, signature, hashing', async () => {
  const body = buildTemplateMessage('+919876543210', { wa_template_name: 'appt_confirmed', wa_variables: ['patient_name', 'appointment_date'], language: 'en' }, { patient_name: 'Asha', appointment_date: 'Mon, 21 Dec 2026' });
  assert.equal(body.to, '919876543210');
  assert.equal(body.template.name, 'appt_confirmed');
  assert.deepEqual(body.template.components[0].parameters.map((p) => p.text), ['Asha', 'Mon, 21 Dec 2026']);
  assert.throws(() => buildTemplateMessage('+919876543210', { wa_template_name: null, wa_variables: [], language: 'en' }, {}), /template_not_linked/);

  assert.equal(nextStatus('sent', 'delivered'), 'delivered');
  assert.equal(nextStatus('read', 'delivered'), null);
  assert.equal(nextStatus('delivered', 'sent'), null);
  assert.equal(nextStatus('sent', 'failed'), 'failed');
  assert.equal(nextStatus('read', 'failed'), null);
  assert.equal(nextStatus('sent', 'deleted'), null);

  const raw = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.1', status: 'delivered' }] } }] }] });
  const sig = 'sha256=' + createHmac('sha256', 'app-secret').update(raw).digest('hex');
  assert.equal(await verifyHubSignature(raw, sig, 'app-secret'), true);
  assert.equal(await verifyHubSignature(raw + ' ', sig, 'app-secret'), false);
  assert.equal(await verifyHubSignature(raw, sig, 'other'), false);
  assert.equal(await verifyHubSignature(raw, null, 'app-secret'), false);
  assert.deepEqual(extractStatuses(JSON.parse(raw)).map((s) => s.id), ['wamid.1']);
  assert.deepEqual(extractStatuses({}), []);

  const h1 = await saltedHash('salt-a', '203.0.113.7');
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.notEqual(h1, await saltedHash('salt-b', '203.0.113.7'));
  assert.ok(!h1.includes('203'));
});
