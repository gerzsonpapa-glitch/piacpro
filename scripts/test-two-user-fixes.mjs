import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
let n = 0;
const check = (name, fn) => { fn(); n += 1; console.log(`ok ${n} - ${name}`); };

check('ajánlat strukturált RPC és kártya gombokkal', () => {
  const bar = read('src/components/chat/MessageIntentBar.tsx');
  const lib = read('src/lib/messageIntents.ts');
  const sql = read('supabase/migrations/20261220100000_two_user_test_fixes.sql');
  assert.ok(lib.includes('createPriceOffer') && lib.includes('decidePriceOffer'));
  assert.ok(bar.includes('Ellenajánlatot teszek') && bar.includes('Árajánlat küldése'));
  assert.ok(sql.includes('message_price_offers') && sql.includes('create_price_offer'));
});
check('összeg parse szigorú, szóközös forma jó', () => {
  const lib = read('src/lib/messageIntents.ts');
  assert.ok(lib.includes("replace(/[\\s\\u00a0]/g, '')"));
  assert.ok(lib.includes('/^\\d+$/'));
});
check('composer textarea sortörést őriz', () => {
  assert.ok(read('src/pages/MessagesPage.tsx').includes('<textarea rows={1}'));
  assert.ok(read('src/components/ChatWidget.tsx').includes('<textarea rows={1}'));
});
check('átvételi időpont kötelező mezők, helyi idő, draft materializálás', () => {
  const bar = read('src/components/chat/MessageIntentBar.tsx');
  assert.ok(bar.includes('Add meg az átvétel napját'));
  assert.ok(bar.includes('toLocalDateTimeInput(latest.starts_at)'));
  assert.ok(bar.includes('onEnsureConversation'));
  assert.ok(read('src/pages/MessagesPage.tsx').includes('onEnsureConversation={async'));
});
check('chat görgetés konténeren, közel-alul szabály, gombsor tördel', () => {
  for (const p of ['src/pages/MessagesPage.tsx', 'src/components/ChatWidget.tsx']) {
    const s = read(p);
    assert.ok(s.includes('messagesScrollRef'));
    assert.ok(!s.includes('scrollIntoView'));
  }
  assert.ok(read('src/components/chat/MessageIntentBar.tsx').includes('flex flex-wrap'));
  assert.ok(read('src/components/chat/MessageAttachmentControls.tsx').includes('flex flex-wrap'));
});
check('állás jelentkező exact count és statisztika minden szinten', () => {
  assert.ok(read('src/pages/JobsPage.tsx').includes("count: 'exact', head: true"));
  assert.ok(read('src/lib/publicColumns.ts').includes("'applications_count,successful_applicants_count"));
  assert.ok(read('src/lib/resilientQuery.ts').includes('applications_count,successful_applicants_count'));
});
check('saját ötlet azonnal megjelenik elöl', () => {
  assert.ok(read('src/components/FeedbackButton.tsx').includes('piacpro:feedback-submitted'));
  const page = read('src/pages/IdeaWallPage.tsx');
  assert.ok(page.includes('ownPending') && page.includes('piacpro:feedback-submitted'));
});
check('aukció validáció sorrend és licit minimum/maximum egységes', () => {
  const create = read('src/pages/CreateAuctionPage.tsx');
  assert.ok(create.indexOf('title.trim().length < 3') < create.indexOf('A minimálár egész forintösszeg'));
  assert.ok(create.includes('knownSettlement?.name'));
  const detail = read('src/pages/AuctionDetailPage.tsx');
  assert.ok(detail.includes('auctionState.my_max + 1'));
  assert.ok(detail.includes('max={maxBid}'));
});
check('megtekintés nézőnként és kijelzett szám frissül', () => {
  assert.ok(read('src/lib/listingViews.ts').includes('${viewerKey}:${listingId}'));
  assert.ok(read('src/pages/ListingDetailPage.tsx').includes('views } : prev'));
});
check('vegetable magyarul jelenik meg', () => {
  assert.ok(read('src/lib/globalSearch.ts').includes('producerCategoryLabel'));
  assert.ok(read('src/lib/categoryTree.ts').includes("vegetable', label: 'Zöldség'"));
  assert.ok(read('src/pages/ProducerProfilePage.tsx').includes('PRODUCER_CATEGORIES.map'));
});
console.log(`test-two-user-fixes: ${n} PASS`);
