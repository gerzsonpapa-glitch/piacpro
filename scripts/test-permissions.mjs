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

// 42P13 regresszió: élő DB-ben RPC visszatérési típusa eltérhet, ezért
// create előtt DROP kell (CASCADE nélkül), grant visszaállítással.
for (const [sig, create] of [
  ['public.set_user_role(uuid, text)', 'create function public.set_user_role('],
  ['public.admin_set_banned(uuid, boolean)', 'create function public.admin_set_banned('],
  ['public.admin_list_profiles()', 'create function public.admin_list_profiles()'],
  ['public.admin_stats()', 'create function public.admin_stats()'],
  ['public.admin_moderate_job(uuid, text)', 'create function public.admin_moderate_job('],
  ['public.admin_moderate_seeker_ad(uuid, text)', 'create function public.admin_moderate_seeker_ad('],
]) {
  const drop = migration.indexOf(`drop function if exists ${sig};`);
  assert.ok(drop >= 0 && drop < migration.indexOf(create), `missing drop before ${create}`);
}
assert.doesNotMatch(migration, /drop function[^;]*cascade/i);
assert.match(migration, /grant execute on function public\.set_user_role\(uuid,text\) to authenticated;/);

console.log('permissions matrix regression checks passed');
