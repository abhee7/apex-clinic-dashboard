// Unit tests for functions/_shared/net.ts (client IP, Turnstile hostname check,
// constant-time compare, streaming byte cap).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clientIpFrom, parseHostnames, hostnamesOfOrigins, turnstileAccepted, timingSafeEqual, readStreamCapped,
} from '../../functions/_shared/net.ts';

const h = (obj) => ({ get: (k) => obj[k.toLowerCase()] ?? null });

test('client IP: cf-connecting-ip first, else the LAST x-forwarded-for hop', () => {
  assert.equal(clientIpFrom(h({ 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1, 2.2.2.2' })), '203.0.113.9');
  // a client-supplied first hop cannot pick its own rate-limit bucket
  assert.equal(clientIpFrom(h({ 'x-forwarded-for': '6.6.6.6, 198.51.100.4' })), '198.51.100.4');
  assert.equal(clientIpFrom(h({ 'x-forwarded-for': ' 198.51.100.4 ' })), '198.51.100.4');
  assert.equal(clientIpFrom(h({ 'x-forwarded-for': ' , ' , 'x-real-ip': '192.0.2.1' })), '192.0.2.1');
  assert.equal(clientIpFrom(h({})), 'unknown');
});

test('Turnstile: success AND an allowed hostname are both required', () => {
  const hosts = parseHostnames(' abhee7.github.io , LOCALHOST, bad host ');
  assert.deepEqual(hosts, ['abhee7.github.io', 'localhost']);
  assert.deepEqual(hostnamesOfOrigins(['https://abhee7.github.io', 'http://localhost:8080', 'nope']), ['abhee7.github.io', 'localhost']);
  assert.equal(turnstileAccepted({ success: true, hostname: 'abhee7.github.io' }, hosts), true);
  assert.equal(turnstileAccepted({ success: true, hostname: 'ABHEE7.github.io' }, hosts), true);
  assert.equal(turnstileAccepted({ success: true, hostname: 'evil.example' }, hosts), false, 'token farmed on another site');
  assert.equal(turnstileAccepted({ success: true }, hosts), false);
  assert.equal(turnstileAccepted({ success: false, hostname: 'abhee7.github.io' }, hosts), false);
  assert.equal(turnstileAccepted({ success: true, hostname: 'abhee7.github.io' }, []), false, 'no allow-list = reject');
});

test('timingSafeEqual', () => {
  assert.equal(timingSafeEqual('s3cret-value', 's3cret-value'), true);
  assert.equal(timingSafeEqual('s3cret-value', 's3cret-valuX'), false);
  assert.equal(timingSafeEqual('s3cret', 's3cret-value'), false);
  assert.equal(timingSafeEqual('', ''), true);
  assert.equal(timingSafeEqual('é', 'e'), false);
});

test('readStreamCapped stops at the byte limit without trusting Content-Length', async () => {
  const stream = (parts) => new ReadableStream({ start(c) { for (const p of parts) c.enqueue(new TextEncoder().encode(p)); c.close(); } });
  assert.equal(await readStreamCapped(stream(['{"a":', '1}']), 100), '{"a":1}');
  assert.equal(await readStreamCapped(stream(['x'.repeat(60), 'y'.repeat(60)]), 100), null);
  assert.equal(await readStreamCapped(stream(['₹'.repeat(40)]), 100), null, 'counts bytes, not characters');
  assert.equal(await readStreamCapped(null, 10), '');
});
