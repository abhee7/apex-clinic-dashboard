// Test harness: boots an embedded Postgres (PGlite), recreates the parts of a
// Supabase project the migrations depend on, and applies every migration in
// supabase/migrations in order.
//
// What is emulated here ONLY (never in the migrations):
//   * roles anon / authenticated / service_role (service_role has BYPASSRLS);
//   * Supabase's default privileges (ALL on new public tables/functions/
//     sequences to anon, authenticated, service_role), so the migrations'
//     revokes are genuinely exercised;
//   * schema auth with auth.users, auth.uid(), auth.jwt(), auth.role() reading
//     request.jwt.claims (as PostgREST sets it);
//   * schema storage with buckets/objects and storage.foldername();
//   * pg_cron is not available in PGlite, so the scheduling block in
//     20261217001300_scheduled_jobs.sql takes its "not available" branch.
//     The job functions themselves are created and tested.
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(here, '..', '..', 'migrations');
export const SEED_FILE = join(here, '..', '..', 'seed-config.sql');

export const SUPABASE_STUBS = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
grant anon, authenticated, service_role to postgres;

grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  invited_at timestamptz,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  encrypted_password text,
  created_at timestamptz not null default now()
);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select auth.jwt() ->> 'role'
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  owner_id text,
  metadata jsonb,
  created_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
grant execute on all functions in schema storage to anon, authenticated, service_role;
`;

export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

export async function createDb({ seed = true } = {}) {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  await db.exec(SUPABASE_STUBS);
  for (const f of migrationFiles()) {
    const sql = readFileSync(join(MIGRATIONS_DIR, f), 'utf8');
    try {
      await db.exec(sql);
    } catch (e) {
      e.message = `migration ${f} failed: ${e.message}`;
      throw e;
    }
  }
  if (seed) {
    await db.exec(readFileSync(SEED_FILE, 'utf8'));
  }
  return new TestDb(db);
}

export class TestDb {
  constructor(pg) {
    this.pg = pg;
    this.users = {};
  }

  /** Run as the migration owner / SQL editor (superuser, no JWT). */
  async asSystem() {
    await this.pg.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  }

  /**
   * Run as a signed-in user through the API (role authenticated + JWT claims).
   * Sessions are MFA-verified (aal2) by default; pass { aal: 'aal1' } to
   * simulate a password-only session.
   */
  async asUser(userId, { aal = 'aal2' } = {}) {
    const claims = JSON.stringify({ sub: userId, role: 'authenticated', aal });
    await this.pg.exec(`reset role;`);
    await this.pg.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
    await this.pg.exec(`set role authenticated;`);
  }

  async asAnon() {
    await this.pg.exec(`reset role;`);
    await this.pg.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ role: 'anon' })]);
    await this.pg.exec(`set role anon;`);
  }

  async asServiceRole() {
    await this.pg.exec(`reset role;`);
    await this.pg.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ role: 'service_role' })]);
    await this.pg.exec(`set role service_role;`);
  }

  async q(sql, params = []) {
    const r = await this.pg.query(sql, params);
    return r.rows;
  }

  async one(sql, params = []) {
    const rows = await this.q(sql, params);
    return rows[0];
  }

  /** Creates an auth user + staff row (as system) and remembers it by key. */
  async createStaff(key, role, extra = {}) {
    const id = randomUUID();
    const email = `${key}@test.invalid`;
    await this.asSystem();
    await this.q(`insert into auth.users (id, email) values ($1, $2)`, [id, email]);
    await this.q(
      `insert into public.staff (id, full_name, role, email, is_active, registration_no) values ($1, $2, $3, $4, $5, $6)`,
      [id, extra.full_name ?? `Test ${key}`, role, email, extra.is_active ?? true, extra.registration_no ?? null],
    );
    this.users[key] = id;
    return id;
  }

  async close() {
    await this.pg.close();
  }
}

/** Standard team: one of each role (+ a second dermatologist). */
export async function seedTeam(db) {
  await db.createStaff('owner', 'owner');
  await db.createStaff('admin', 'admin');
  await db.createStaff('derm', 'dermatologist', { registration_no: 'MMC-TEST-1' });
  await db.createStaff('derm2', 'dermatologist', { registration_no: 'MMC-TEST-2' });
  await db.createStaff('recep', 'receptionist');
  await db.createStaff('staff', 'staff');
  return db.users;
}

/** Creates a patient as the receptionist; returns its id. */
export async function makePatient(db, name = 'Test Patient', phone = '9876543210') {
  await db.asUser(db.users.recep);
  const r = await db.one(
    `insert into public.patients (full_name, phone_e164) values ($1, $2) returning id`,
    [name, phone],
  );
  return r.id;
}

/** Creates a confirmed appointment as the receptionist; returns the row. */
export async function makeAppointment(db, { patientId, dermKey = 'derm', date, start = '12:00', end = '12:30', serviceId = null, as = 'recep' }) {
  await db.asUser(db.users[as]);
  return db.one(
    `insert into public.appointments (patient_id, dermatologist_id, starts_at, ends_at, status, service_id)
     values ($1, $2, $3, $4, 'confirmed', $5) returning *`,
    [patientId, db.users[dermKey], ist(date, start), ist(date, end), serviceId],
  );
}

/** Asserts that fn rejects; returns the error. Optional hint/code/message match. */
export async function expectError(fn, { hint, code, message } = {}) {
  let err;
  try {
    await fn();
  } catch (e) {
    err = e;
  }
  if (!err) throw new Error(`expected an error${hint ? ` (hint ${hint})` : ''}${message ? ` (${message})` : ''} but none was raised`);
  if (hint && err.hint !== hint) throw new Error(`expected hint ${hint}, got ${err.hint}: ${err.message}`);
  if (code && err.code !== code) throw new Error(`expected code ${code}, got ${err.code}: ${err.message}`);
  if (message && !(message instanceof RegExp ? message.test(err.message) : err.message.includes(message))) {
    throw new Error(`expected message matching ${message}, got: ${err.message}`);
  }
  return err;
}

/** Next clinic date (YYYY-MM-DD) on the given ISO weekday (1=Mon..7=Sun), at least minDaysAhead days ahead (IST). */
export function nextWeekday(isoDow, minDaysAhead = 2) {
  const nowIst = new Date(Date.now() + 5.5 * 3600 * 1000);
  const d = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + minDaysAhead);
  while (((d.getUTCDay() + 6) % 7) + 1 !== isoDow) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Timestamp string for a clinic-local date + HH:MM (Asia/Kolkata, UTC+05:30). */
export function ist(date, hhmm) {
  return `${date}T${hhmm}:00+05:30`;
}

export function todayIst() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
