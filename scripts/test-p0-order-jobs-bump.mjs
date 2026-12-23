#!/usr/bin/env node
/**
 * P0 csomag tesztjei: termelői rendelés atomosság/idempotencia,
 * rendelésenkénti állapot, koordináta-kerekítés, állás moderáció +
 * jelentkezés-állapotmegőrzés, bump/kiemelés védelem.
 * A tiszta TS logikát transzpilálva futtatjuk, a SQL-t tartalmi
 * ellenőrzéssel (SQL futtatása külön jóváhagyással történik).
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'piacpro-p0-test-'));
const ts = (await import('typescript')).default;
const read = (f) => readFileSync(join(root, f), 'utf8');

const prepared = new Map();
function prepareTs(rel) {
  if (prepared.has(rel)) return prepared.get(rel);
  let code = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  code = code.replace(/from\s+['"](\.[^'"]+)['"]/g, (match, spec) => {
    const depRel = join(dirname(rel), `${spec}.ts`).replaceAll('\\', '/');
    return `from ${JSON.stringify(pathToFileURL(prepareTs(depRel)).href)}`;
  });
  const file = join(tmp, rel.replace(/[/.]/g, '_') + '.mjs');
  writeFileSync(file, code);
  prepared.set(rel, file);
  return file;
}
const loadTs = (rel) => import(pathToFileURL(prepareTs(rel)).href);

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// ── Koordináta-kerekítés ─────────────────────────────────────────────
const coords = await loadTs('src/lib/coordinates.ts');
check('roundCoordinate 3 tizedesre kerekít, -0 nincs', () => {
  assert.equal(coords.roundCoordinate(47.71234567), 47.712);
  assert.equal(coords.roundCoordinate(18.79698765), 18.797);
  assert.equal(coords.roundCoordinate(-0.00001), 0);
  assert.equal(coords.roundCoordinate(null), null);
  assert.equal(coords.roundCoordinate(Number.NaN), null);
});
check('roundedPoint érvénytelen/(0,0) pontot eldob', () => {
  assert.deepEqual(coords.roundedPoint('47.712345', '18.796987'), { lat: 47.712, lng: 18.797 });
  assert.equal(coords.roundedPoint(0, 0), null);
  assert.equal(coords.roundedPoint(91, 18), null);
  assert.equal(coords.roundedPoint(null, 18), null);
  assert.equal(coords.roundedPoint('', ''), null);
});

// ── Rendelésenkénti állapot párosítása ───────────────────────────────
const producerOrders = await loadTs('src/lib/producerOrders.ts');
const msg = (id, day) => ({
  id, created_at: `2026-12-${day}T10:00:00Z`,
  content: 'Szia! Szeretnék rendelni:\n\n• Méz: 1 üveg',
});
const order = (id, day, status, message_id = null) => ({
  id, conversation_id: 'c1', message_id, producer_id: 'p1', buyer_id: 'b1',
  producer_user_id: 'u1', items: [], total: null, note: null, status,
  created_at: `2026-12-${day}T10:00:01Z`, updated_at: `2026-12-${day}T10:00:01Z`,
});
check('message_id pontosan köt, több rendelés állapota külön', () => {
  const map = producerOrders.pairOrdersWithMessages(
    [msg('m1', '01'), msg('m2', '02')],
    [order('o1', '01', 'delivered', 'm1'), order('o2', '02', 'sent', 'm2')],
  );
  assert.equal(map.get('m1').status, 'delivered');
  assert.equal(map.get('m2').status, 'sent');
});
check('régi rendelések időrendben párosulnak, nem a legutóbbi nyer', () => {
  const map = producerOrders.pairOrdersWithMessages(
    [msg('m1', '01'), msg('m2', '02'), { id: 'mx', created_at: '2026-12-03T10:00:00Z', content: 'Szia!' }],
    [order('o2', '02', 'rejected'), order('o1', '01', 'accepted')],
  );
  assert.equal(map.get('m1').id, 'o1');
  assert.equal(map.get('m2').id, 'o2');
  assert.equal(map.has('mx'), false);
});

// ── Jelentkezés állapotátmenetek ─────────────────────────────────────
const jobApps = await loadTs('src/lib/jobApplications.ts');
check('munkaadó nem minősíthet vissza, elfogadott zárolt', () => {
  assert.equal(jobApps.canEmployerTransition('applied', 'accepted'), true);
  assert.equal(jobApps.canEmployerTransition('viewed', 'applied'), false);
  assert.equal(jobApps.canEmployerTransition('replied', 'viewed'), false);
  assert.equal(jobApps.canEmployerTransition('accepted', 'rejected'), false);
  assert.equal(jobApps.canEmployerTransition('withdrawn', 'accepted'), false);
  assert.equal(jobApps.canEmployerTransition('rejected', 'accepted'), true);
});
check('jelentkező újraküldéssel nem törölheti a döntést', () => {
  assert.equal(jobApps.canApplicantTransition('rejected', 'applied'), false);
  assert.equal(jobApps.canApplicantTransition('viewed', 'applied'), false);
  assert.equal(jobApps.canApplicantTransition('accepted', 'withdrawn'), false);
  assert.equal(jobApps.canApplicantTransition('withdrawn', 'applied'), true);
  assert.equal(jobApps.canApplicantTransition('applied', 'withdrawn'), true);
});

// ── SQL tartalom ─────────────────────────────────────────────────────
const sql = read('supabase/migrations/20261219430000_p0_order_coords_jobs_bump.sql');
check('SQL: atomi rendelés idempotencia-kulccsal és üzenetkötéssel', () => {
  assert.match(sql, /place_producer_order/);
  assert.match(sql, /client_request_id/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /producer_orders_buyer_request_uidx/);
  assert.match(sql, /insert into public\.messages/);
  assert.match(sql, /already_exists/);
});
check('SQL: tétel aktív/készlet ellenőrzés, nincs greatest(0) túlrendelés', () => {
  assert.match(sql, /validate_producer_order_items/);
  assert.match(sql, /is_available/);
  assert.match(sql, /stock_quantity < v_item\.quantity/);
  assert.match(sql, /for update/);
  assert.doesNotMatch(sql, /greatest\(0, ?stock_quantity/);
  assert.match(sql, /Csak a rendelésben szereplő termékek/);
});
check('SQL: rendelésenkénti megerősítés és accepted kerülőút zárva', () => {
  assert.match(sql, /producer_order_confirmations_order_uidx/);
  assert.match(sql, /already_accepted/);
  assert.match(sql, /Elfogadni a rendelés kártyáján lehet/);
});
check('SQL: koordináta-kerekítés trigger + visszamenőleges kerekítés', () => {
  assert.match(sql, /round_public_coordinates/);
  assert.match(sql, /round\(v_lat::numeric, 3\)/);
  assert.match(sql, /aaa_round_public_coordinates_trg/);
  for (const t of ['listings', 'producers', 'local_businesses']) assert.ok(sql.includes(t), t);
});
check('SQL: állás moderáció guard és jelentkezés-állapotmegőrzés', () => {
  assert.match(sql, /protect_job_moderation/);
  assert.match(sql, /v_content_changed/);
  assert.match(sql, /Moderátor csak moderálási állapotot/);
  assert.match(sql, /apply_to_job/);
  assert.match(sql, /already_applied/);
  assert.match(sql, /moderation_status, 'pending'\) = 'active'/);
  assert.match(sql, /job_application_applicant_transition/);
  assert.match(sql, /job_application_accepted_locked/);
});
check('SQL: bump 24 órás korlát, kiemelés csak admin lejárattal', () => {
  assert.match(sql, /bump_listing/);
  assert.match(sql, /interval '24 hours'/);
  assert.match(sql, /guard_listing_bump_featured/);
  assert.match(sql, /admin_set_listing_featured/);
  assert.match(sql, /featured_until/);
  assert.match(sql, /effective_at/);
  assert.match(sql, /new\.created_at := old\.created_at/);
});

// ── Frontend tartalom ────────────────────────────────────────────────
check('frontend: atomi rendelés, nincs külön üzenet+rendelés főút', () => {
  const page = read('src/pages/ProducerProfilePage.tsx');
  assert.match(page, /place_producer_order/);
  assert.match(page, /p_client_request_id/);
  assert.match(page, /roundCoordinate\(parseFloat\(hit\.lat\)\)/);
});
check('frontend: üzenetek rendelésenkénti állapottal', () => {
  const page = read('src/pages/MessagesPage.tsx');
  assert.match(page, /pairOrdersWithMessages/);
  assert.match(page, /producerOrders/);
  assert.doesNotMatch(page, /confirmedOrderConversationIds/);
});
check('frontend: jelentkezés állapotmegőrző RPC-vel', () => {
  const page = read('src/pages/JobsPage.tsx');
  assert.match(page, /apply_to_job/);
  assert.match(page, /already_applied/);
  assert.doesNotMatch(page, /from\('job_applications'\)\.upsert\(\s*\{ job_id: job\.id, applicant_id: user\.id, employer_id: job\.poster_id, message: message\.trim\(\), status: 'applied' \},\s*\{ onConflict: 'job_id,applicant_id' \},\s*\)\);\s*\n\s*\}\s*\n\s*if \(applicationError\)/);
});
check('frontend: bump RPC, created_at nem íródik felül', () => {
  const page = read('src/pages/ListingDetailPage.tsx');
  assert.match(page, /rpc\('bump_listing'/);
  assert.doesNotMatch(page, /update\(\{ bumped_at: now\.toISOString\(\), created_at:/);
  const search = read('src/pages/SearchPage.tsx');
  // „Legújabb” feladás szerinti időrend: kiemelés/bump nem rendez előre.
  assert.match(search, /order\('created_at', \{ ascending: false \}\)/);
  assert.doesNotMatch(search, /order\('featured_until'/);
  assert.doesNotMatch(search, /order\('effective_at'/);
});

console.log(`test-p0-order-jobs-bump: ${passed} PASS`);
