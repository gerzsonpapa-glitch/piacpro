import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let n = 0;
const check = (name, fn) => { fn(); n += 1; console.log(`ok ${n} - ${name}`); };

check('1 árajánlat RPC: név/paraméter egyezik migrációval, hiba naplózva, SQL grant+reload+ellenőrzés', () => {
  const lib = read('src/lib/messageIntents.ts');
  assert.ok(lib.includes("rpc('create_price_offer', { p_conversation_id: conversationId, p_amount_ft: amountFt, p_note:"));
  assert.ok(lib.includes('[price-offer]') && lib.includes('error.details'));
  const sql = read('supabase/migrations/20261220120000_e2e_fix2_20261220.sql');
  assert.ok(sql.includes('grant execute on function public.create_price_offer(uuid, bigint, text) to authenticated'));
  assert.ok(sql.includes("notify pgrst, 'reload schema'"));
  assert.ok(sql.includes('price_offer_grants') && sql.includes('has_function_privilege'));
});

check('2 profil: soldCount hook korai return előtt, nincs hook-sorrend hiba', () => {
  const page = read('src/pages/ProfilePage.tsx');
  const hookAt = page.indexOf("rpc('get_profile_sold_count'");
  const earlyReturnAt = page.indexOf('if (!profile) return null;');
  assert.ok(hookAt > 0 && earlyReturnAt > 0 && hookAt < earlyReturnAt);
  assert.equal(page.split("rpc('get_profile_sold_count'").length - 1, 1);
});

check('3 aukció: saját függő látszik listában és számlálóban is', () => {
  const page = read('src/pages/AuctionsPage.tsx');
  assert.ok(page.includes('moderation_status.eq.active,seller_id.eq.${user.id}'));
  const sql = read('supabase/migrations/20261220120000_e2e_fix2_20261220.sql');
  assert.ok(sql.includes('piacpro_auctions_select') && sql.includes('auctions_seller_policy'));
});

check('4 közösségi/saját hirdetés részletező: listings seller policy újra-rögzítve', () => {
  const sql = read('supabase/migrations/20261220120000_e2e_fix2_20261220.sql');
  assert.ok(sql.includes('piacpro_listings_select') && sql.includes('listings_seller_policy'));
  assert.ok(sql.includes('seller_id = (select auth.uid())'));
});

check('5 termelői termék jelenthető', () => {
  const page = read('src/pages/ProducerProfilePage.tsx');
  assert.ok(page.includes('Termék jelentése') && page.includes('ReportModal'));
  assert.ok(page.includes('initialDescription'));
  assert.ok(read('src/components/ReportModal.tsx').includes('initialDescription'));
});

console.log(`test-e2e-fix2-20261220: ${n} PASS`);
