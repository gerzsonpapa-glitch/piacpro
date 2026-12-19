import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(
  new URL('../supabase/migrations/20261219300000_permissions_matrix.sql', import.meta.url),
  'utf8',
);
const matrix = readFileSync(new URL('../docs/permissions-matrix.md', import.meta.url), 'utf8');
const rollback = readFileSync(
  new URL('../supabase/tests/permissions_rollback.sql', import.meta.url),
  'utf8',
);

for (const role of ['Tulajdonos', 'Admin', 'Moderátor', 'Felhasználó', 'Termelő', 'Vállalkozás']) {
  assert.match(matrix, new RegExp(role), `missing role ${role}`);
}
assert.match(migration, /drop policy if exists piacpro_moderator_all/);
assert.doesNotMatch(migration, /create policy piacpro_moderator_all/);
assert.match(migration, /create policy piacpro_admin_all/);
assert.match(migration, /grant insert, update, delete on public\.%I to authenticated/);
assert.match(migration, /function public\.admin_set_banned/);
assert.match(migration, /function public\.admin_stats/);
assert.match(migration, /function public\.admin_moderate_job/);
assert.match(migration, /is_moderator\(\)/);
assert.match(migration, /A PiacPro Tulajdonos nem tiltható/);
assert.match(migration, /bucket_id in \('avatars'/);
assert.doesNotMatch(migration, /'message-cvs'[^)]*is_admin/);
assert.match(rollback, /rollback;/);
assert.match(rollback, /FAIL moderator deleted job/);
console.log('permissions matrix regression checks passed');
