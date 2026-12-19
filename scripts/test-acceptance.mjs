// Regresszió: Google-regisztráció elfogadás-mentése (2026-12-19 PGRST202 eset).
// Ellenőrzi, hogy a frontend naplózza a pontos backend hibakódot, és az
// önjavító migráció tartalmazza az RPC-t, profil-pótlást és triggert.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const page = readFileSync(join(root, 'src/pages/OnboardingPage.tsx'), 'utf8');
const sql = readFileSync(
  join(root, 'supabase/migrations/20261219320000_acceptance_selfheal.sql'),
  'utf8',
);

const checks = [
  [page.includes("supabase.rpc('record_registration_acceptance'"), 'RPC hívás megvan'],
  [page.includes('reportClientError'), 'hibakód naplózva admin oldalhibákba'],
  [page.includes('rpcError.code'), 'pontos backend hibakód a felületen'],
  [sql.includes('create or replace function public.record_registration_acceptance'), 'RPC a migrációban'],
  [sql.includes('create or replace function public.get_registration_state'), 'állapot RPC a migrációban'],
  [sql.includes('terms_accepted_at'), 'elfogadás oszlopok'],
  [sql.includes('insert into public.profiles'), 'hiányzó profil pótlása'],
  [sql.includes('unique_violation'), 'username-ütközés kezelése'],
  [sql.includes('on_auth_user_created'), 'profil trigger'],
  [sql.includes('acceptance_selfheal = 8'), 'ellenőrző érték dokumentálva'],
];

let failed = 0;
for (const [ok, label] of checks) {
  if (!ok) {
    console.error('FAIL:', label);
    failed += 1;
  }
}
if (failed) process.exit(1);
console.log('test-acceptance PASS (' + checks.length + ' ellenőrzés)');
