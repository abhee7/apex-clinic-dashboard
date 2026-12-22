// The single-paste setup file (dist/setup-all.sql) must apply cleanly to an empty project, in one
// transaction, and leave the same schema + configuration seed as running the migrations one by one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { SUPABASE_STUBS, migrationFiles } from './harness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('dist/setup-all.sql applies in one transaction and seeds configuration only', async () => {
  execFileSync(process.execPath, [join(root, 'scripts', 'build-setup-sql.mjs')], { stdio: 'pipe' });
  const sql = readFileSync(join(root, 'dist', 'setup-all.sql'), 'utf8');
  assert.match(sql, /^-- APEX clinic/);
  assert.match(sql, /\nbegin;\n/);
  assert.match(sql, /\ncommit;\n$/);
  for (const f of migrationFiles()) assert.ok(sql.includes(`-- ===================================================== ${f}`), `missing ${f}`);

  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  try {
    await db.exec(SUPABASE_STUBS);
    await db.exec(sql);
    const one = async (q) => (await db.query(q)).rows[0];
    assert.equal(Number((await one(`select count(*)::int as n from public.services`)).n), 15);
    assert.equal(Number((await one(`select count(*)::int as n from public.clinic_settings`)).n), 1);
    assert.ok(Number((await one(`select count(*)::int as n from public.message_templates`)).n) >= 7);
    // configuration only: no clinical or money records are created
    for (const t of ['patients', 'leads', 'appointments', 'invoices', 'payments', 'staff']) {
      assert.equal(Number((await one(`select count(*)::int as n from public.${t}`)).n), 0, `${t} should be empty`);
    }
    const noRls = await db.query(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    assert.deepEqual(noRls.rows, [], 'every public table has RLS enabled');
  } finally {
    await db.close();
  }
});
