#!/usr/bin/env node
/** Admin 5 hibás csomag regresszió: hamis betöltés, napló frissítés,
 * maszkolás szöveg, felhasználósor túlcsordulás, lebegő gomb admin takarás. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let passed = 0;
function check(name, fn) {
  try { fn(); passed += 1; console.log(`ok - ${name}`); }
  catch (e) { console.error(`FAIL - ${name}\n  ${e.message}`); process.exitCode = 1; }
}
const admin = read('src/pages/AdminPage.tsx');
const layout = read('src/components/Layout.tsx');
const auth = read('src/contexts/AuthContext.tsx');
const sql = read('supabase/migrations/20261219360000_admin_audit_log_extra.sql');

check('betöltés alatt nincs hamis 0 / minden rendben', () => {
  assert.ok(admin.includes("initialLoading ? '…' : stats.users"));
  assert.ok(admin.includes('Admin adatok betöltése…'));
  assert.ok(admin.includes('!initialLoading && pendingReportCount === 0'));
});
check('fülbelépéskor napló/lista frissül, nem marad üres', () => {
  assert.ok(!admin.includes('loadedTabsRef.current.has(tab)) return'));
  assert.ok(admin.includes('setTabLoading(true)'));
  assert.ok(admin.includes('Moderátor napló betöltése…'));
});
check('maszkolás szöveg néző szerint', () => {
  assert.ok(admin.includes('régi bejegyzés, teljes cím nem tárolódott'));
  assert.ok(admin.includes('isAdmin ?'));
});
check('felhasználósor nem csordul túl, művelet 44px', () => {
  assert.ok(admin.includes('min-w-0 basis-full sm:basis-auto'));
  assert.ok(admin.includes('break-all text-[11px]'));
  assert.ok((admin.match(/min-h-\[44px\] min-w-\[44px\]/g) || []).length >= 3);
});
check('adminon nincs lebegő gomb, fül ragadós', () => {
  assert.ok(layout.includes("path === '/admin'"));
  assert.ok(layout.includes('hideFloating'));
  assert.ok(admin.includes('sticky top-[var(--piac-sticky-header-h,4.5rem)]'));
});
check('napló SQL hibajelentés/feedback döntésre', () => {
  assert.ok(sql.includes('log_admin_decision_extra'));
  assert.ok(sql.includes('admin_audit_log_extra = 4'));
  assert.ok(read('src/lib/adminOverview.ts').includes('feedback_deleted'));
});
check('feedback állapot RPC visszatérési típus cseréje biztonságos', () => {
  const migration = read('supabase/migrations/20261219290000_admin_feedback_delete_perf.sql');
  const drop = migration.indexOf('drop function if exists public.admin_set_feedback_status(uuid, text);');
  const create = migration.indexOf('create function public.admin_set_feedback_status(');
  assert.ok(drop >= 0 && create > drop, 'DROP FUNCTION megelőzi a CREATE FUNCTION utasítást');
  assert.ok(!/drop function if exists public\.admin_set_feedback_status\(uuid, text\) cascade/i.test(migration),
    'nincs CASCADE, függőségnél nem töröl mást');
  assert.ok(migration.includes('revoke all on function public.admin_set_feedback_status(uuid, text) from public, anon;'));
  assert.ok(migration.includes('grant execute on function public.admin_set_feedback_status(uuid, text) to authenticated;'));
});

check('admin menü csoportos, minden funkció látható görgetés nélkül', () => {
  assert.ok(admin.includes('Mit szeretnél megnézni?'));
  assert.ok(admin.includes('nem kell vízszintesen görgetni'));
  for (const g of ['1 · Teendő', '2 · Áttekintés', '3 · Emberek és tartalom', '4 · Visszajelzés']) assert.ok(admin.includes(`group: '${g}'`), g);
  assert.ok(!admin.includes('scrollable pill row'));
  assert.ok(!admin.includes('min-w-max'));
  assert.ok(admin.includes('id="admin-menu"'));
  assert.ok(admin.includes('Összes funkció ↑'));
  assert.ok(admin.includes('Jelvény összesen {adminBadgeTotal} = {todayRegistrations} mai regisztráció + {totalPending} nyitott teendő'));
  assert.ok(admin.includes("aria-current={tab === t.id ? 'page' : undefined}"));
});

check('webadmin nem villog tokenfrissítésre/fókuszra', () => {
  // Betöltés stabil kulcshoz kötött, nem user/profile objektumidentitáshoz.
  assert.ok(admin.includes('const adminIdentityKey'));
  assert.ok(admin.includes('if (loadedForKey === adminIdentityKey) return;'));
  assert.ok(!admin.includes('[authLoading, user, ownProfile, isAdmin, isModerator]'));
  assert.ok(!admin.includes('[tab, isAdmin, authLoading, user, ownProfile]'));
  // Csontváz csak első betöltéskor, frissítéskor marad a tartalom.
  assert.ok(admin.includes('const initialLoading = loading && loadedForKey !== adminIdentityKey;'));
  assert.ok(admin.includes('{initialLoading ? ('));
  assert.ok(!admin.includes('      {loading ? ('));
  // Azonos fióknál a user objektum nem cserélődik, SIGNED_IN-nél sem.
  assert.ok(auth.includes('const keepSameUser'));
  assert.ok(auth.includes('if (nextUserId && nextUserId === currentUserId)'));
  assert.ok(!auth.includes("event !== 'SIGNED_IN'"));
});
console.log(`${passed} PASS`);
