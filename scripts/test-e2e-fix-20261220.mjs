import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let n = 0;
const check = (name, fn) => { fn(); n += 1; console.log(`ok ${n} - ${name}`); };

check('1 második rendelés: conversation unique törlés SQL, order unique marad', () => {
  const sql = read('supabase/migrations/20261220110000_e2e_fix_20261220.sql');
  assert.ok(sql.includes("a.attname = 'conversation_id'"));
  assert.ok(sql.includes('producer_order_confirmations_order_uidx'));
  assert.ok(sql.includes('conversation_unique'));
  assert.ok(read('src/pages/MessagesPage.tsx').includes('error.details'));
});
check('2/3 kártya hiba látható, focus refresh, strukturált minden nem-jobb kontextusban', () => {
  const bar = read('src/components/chat/MessageIntentBar.tsx');
  const lib = read('src/lib/messageIntents.ts');
  assert.ok(bar.includes('loadError') && bar.includes('Újrapróbálom'));
  assert.ok(bar.includes("window.addEventListener('focus'"));
  assert.ok(bar.includes("const structuredKind = kind !== 'job'"));
  assert.ok(bar.includes('[overflow-wrap:anywhere]'));
  assert.ok(lib.includes('error: true'));
  assert.ok(read('src/pages/MessagesPage.tsx').includes('messages[messages.length - 1]?.id'));
});
check('4 értékelés hiba toast, gomb csillag nélkül tiltott, számláló guard bypass SQL', () => {
  const page = read('src/pages/AuctionDetailPage.tsx');
  assert.ok(page.includes("showToast('error', 'Az értékelés nem mentődött el'"));
  assert.ok(page.includes('disabled={reviewBusy || reviewScore < 1}'));
  const sql = read('supabase/migrations/20261220110000_e2e_fix_20261220.sql');
  assert.ok(sql.includes('piacpro.system_counters'));
  assert.ok(sql.includes("- 'rank_level' - 'rank_title'"));
});
check('5 eladó név backfill, minimal join nélkül, strip keret fokozatonként', () => {
  assert.ok(read('src/pages/ListingDetailPage.tsx').includes('listingData.seller = seller'));
  const rq = read('src/lib/resilientQuery.ts');
  assert.ok(rq.includes('MINIMAL_LISTING_DETAIL_COLUMNS')); assert.ok(!rq.split('MINIMAL_LISTING_DETAIL_COLUMNS')[1].split(';')[0].includes('seller:profiles')); assert.ok(rq.includes('stripJoins(minimal)'));
  assert.ok((rq.match(/strips = 0;/g) || []).length >= 2);
});
check('6 Eladott számláló RPC termelői rendeléssel', () => {
  assert.ok(read('src/pages/ProfilePage.tsx').includes("rpc('get_profile_sold_count'"));
  const sql = read('supabase/migrations/20261220110000_e2e_fix_20261220.sql');
  assert.ok(sql.includes("producer_user_id = p_profile_id and status = 'delivered'"));
});
check('7 ötletfal szöveg Tervezve nyilvános, nincs jóváhagyás ígéret', () => {
  for (const p of ['src/pages/IdeaWallPage.tsx', 'src/components/FeedbackButton.tsx', 'src/lib/guideContent.ts']) {
    const s = read(p);
    assert.ok(s.includes('Tervezve'), p);
    assert.ok(!s.includes('jóváhagyás után jelennek meg'), p);
  }
  assert.ok(read('src/pages/AdminPage.tsx').includes('Nyilvános: Tervezve / Megvalósult'));
});
check('8 függő állás előnézet RLS fallback, admin Megnyitás, nem nyilvános sáv', () => {
  const jobs = read('src/pages/JobsPage.tsx');
  assert.ok(jobs.includes('Függő állás előnézete'));
  assert.ok(jobs.includes('még nem nyilvános'));
  assert.ok(jobs.includes('!isOwn && isPublicJob'));
  const admin = read('src/pages/AdminPage.tsx');
  assert.ok(admin.includes('navigate(`/jobs/${j.id}`)'));
  assert.ok(admin.includes('navigate(`/jobs/seeker/${s.id}`)'));
});
console.log(`test-e2e-fix-20261220: ${n} PASS`);
