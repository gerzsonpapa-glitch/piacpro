#!/usr/bin/env node
/**
 * PiacPro folyamat-audit regressziós teszt (2026-12-19, C szekció +
 * mobil session/üres chat). Futtatás: node scripts/test-audit-proc.mjs
 * Függőség nélkül: a tiszta logikát importálja, a többit forrásellenőrzéssel
 * őrzi, hogy a bizonyított hibák ne térjenek vissza.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8');
let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// 2) Műszak értékek = DB check (egy/ketto/harom), régi érték normalizálva.
const jobs = await import(join(root, 'src/lib/jobApplications.ts'));
check('műszak opciók DB-értékek', () => {
  assert.deepEqual(
    jobs.JOB_SHIFT_OPTIONS.map((o) => o.value),
    ['', 'egy', 'ketto', 'harom', 'ejszakai', 'hetvegi', 'rugalmas'],
  );
  assert.equal(jobs.normalizeJobShift('egy_muszak'), 'egy');
  assert.equal(jobs.normalizeJobShift('ket_muszak'), 'ketto');
  assert.equal(jobs.normalizeJobShift('harom_muszak'), 'harom');
  assert.equal(jobs.normalizeJobShift('ketto'), 'ketto');
  assert.equal(jobs.normalizeJobShift('ismeretlen'), '');
  assert.equal(jobs.jobShiftLabel('egy_muszak'), 'Egy műszak');
  assert.equal(jobs.jobShiftLabel('harom'), 'Három műszak');
});
check('állásértékelés viewed/replied UI oldalon engedett', () => {
  assert.equal(jobs.canReviewJob('viewed', false), true);
  assert.equal(jobs.canReviewJob('replied', false), true);
  assert.equal(jobs.canReviewJob('withdrawn', false), false);
});

// 1) FavoritesPage: nincs beágyazott useEffect, egy similar-effect van.
check('FavoritesPage nincs beágyazott useEffect', () => {
  const src = read('src/pages/FavoritesPage.tsx');
  assert.ok(!/useEffect\(\(\) => \{\s*\n\s*useEffect\(/.test(src), 'beágyazott useEffect maradt');
  assert.equal((src.match(/setSimilar\(scored\)/g) || []).length, 1, 'dupla similar-effect');
});

// 2) Állás fallback: csak nevesített oszlop esik ki, moderation_status marad.
check('állás/álláskereső fallback mezőmegőrző', () => {
  const src = read('src/pages/JobsPage.tsx');
  assert.ok(src.includes('insertJobRow') && src.includes('updateJobRow'));
  assert.ok(src.includes('badColumnFromError(error)'));
  assert.ok(!src.includes("insert(baseJob)"), 'régi meződobó fallback maradt');
  assert.ok(!src.includes("insert(baseSeeker)"), 'régi meződobó fallback maradt');
  assert.ok(!src.includes('update(jobEditBase)'), 'régi meződobó fallback maradt');
  assert.ok(!src.includes('update(seekerEditBase)'), 'régi meződobó fallback maradt');
  assert.ok(src.includes('normalizeJobShift(d.shift) || null'));
  assert.ok(src.includes('normalizeJobShift(editingJob.shift)'));
  assert.ok(src.includes('normalizeJobShift(editingSeekerAd.shift)'));
});

// 3) Jelentkezés + termelői rendelés: hiba nem nyelődik el, nincs hamis siker.
check('jelentkezés upsert hiba őszinte, üzenet nem megy el', () => {
  const src = read('src/pages/JobsPage.tsx');
  assert.ok(src.includes('applicationError'));
  assert.ok(src.includes('A jelentkezés nem mentődött el'));
  assert.ok(!src.includes('migráció hiányában az üzenet akkor is elmegy'));
});
check('termelői rendelés RPC hiba őszinte, nincs siker-toast', () => {
  const src = read('src/pages/ProducerProfilePage.tsx');
  assert.ok(src.includes('orderError'));
  assert.ok(src.includes('Az üzenet elment, a rendelés nem rögzült'));
  assert.ok(!src.includes('rendelésállapot SQL nélkül is működik az üzenet'));
});

// 4) Mentett keresés visszakapcsolás frequency/paused DB-ben is.
check('mentett keresés toggle frequency-t és paused-t is ír', () => {
  const src = read('src/lib/savedSearch.ts');
  assert.ok(src.includes('paused: search.paused, frequency: search.frequency'));
  assert.ok(!src.includes('.update({ notify })'));
});

// 5) Üres beszélgetés: draft megnyitás, sor csak első üzenetnél, üres rejtve.
check('beszélgetés draft útvonal és materializálás', () => {
  const conv = read('src/lib/conversations.ts');
  assert.ok(conv.includes('resolveConversationOpenUrl'));
  assert.ok(conv.includes('draftConversationUrl'));
  assert.ok(conv.includes('parseDraftConversation'));
  for (const page of ['ListingDetailPage', 'AuctionDetailPage', 'ProducerProfilePage', 'ProfilePage']) {
    const src = read(`src/pages/${page}.tsx`);
    assert.ok(src.includes('resolveConversationOpenUrl'), `${page} nem draftot nyit`);
    assert.ok(!src.includes('findOrCreateConversation'), `${page} megnyitásra sort hoz létre`);
  }
  const messages = read('src/pages/MessagesPage.tsx');
  assert.ok(messages.includes('isDraftConversationId(activeConversation.id)'));
  assert.ok(messages.includes('visibleConversations'));
  assert.ok(messages.includes('message_count'));
  const widget = read('src/components/ChatWidget.tsx');
  assert.ok(widget.includes('(c.message_count ?? 1) > 0'));
});

// 6) Session lejárat: jelzés, újra-belépés, helyi törlés reload-konzisztenciához.
check('session lejárat kezelve és jelezve', () => {
  const src = read('src/contexts/AuthContext.tsx');
  assert.ok(src.includes('isSessionExpired'));
  assert.ok(src.includes('sessionExpired'));
  assert.ok(src.includes('A munkameneted lejárt'));
  assert.ok(src.includes('Bejelentkezés újra'));
  assert.ok(src.includes("signOut({ scope: 'local' })"));
  assert.ok(src.includes('refreshSession'));
});

// 7) Vállalkozói ajánlat fallback csak biztosan nem futott RPC-nél.
check('vállalkozói ajánlat fallback nem duplikál', () => {
  const src = read('src/lib/businessQuotes.ts');
  assert.ok(src.includes('isRpcFallbackError(error)'));
});

// 7) Fórum view_count atomi RPC, hiba naplózva.
check('fórum view_count RPC', () => {
  const src = read('src/pages/ForumPage.tsx');
  assert.ok(src.includes("rpc('increment_forum_thread_views'"));
  assert.ok(src.includes('logFailedOperation'));
  assert.ok(!src.includes('view_count: (thread.view_count || 0) + 1'));
});

// 7) GDPR export valós táblák.
check('GDPR export nem kérdez nem létező táblát', () => {
  const src = read('src/pages/ProfilePage.tsx');
  for (const table of ['seller_follows', 'listing_comments', 'group_messages']) {
    assert.ok(!src.includes(`from('${table}')`), `${table} maradt az exportban`);
  }
  assert.ok(src.includes("from('profile_follows')"));
  assert.ok(src.includes("from('forum_threads')"));
  assert.ok(src.includes("from('forum_replies')"));
});

// 8) Admin semleges üzenet sima usernek.
check('admin oldal nem mutat belső Supabase/is_admin szöveget', () => {
  const src = read('src/pages/AdminPage.tsx');
  assert.ok(!src.includes('Supabase profiles táblában ellenőrizni kell az is_admin'));
  assert.ok(src.includes('Ehhez az oldalhoz nincs hozzáférésed'));
});

// SQL migráció: policy, jóváhagyási értesítés, aukció, fórum RPC, ellenőrző érték.
check('migráció 20261219340000 tartalma és ellenőrző értéke', () => {
  const sql = read('supabase/migrations/20261219340000_process_fixes.sql');
  assert.ok(sql.includes("'applied','viewed','replied','accepted','rejected'"));
  assert.ok(sql.includes('notify_listing_moderation_decision'));
  assert.ok(sql.includes('enqueue_notification_both'));
  assert.ok(sql.includes('update of status, price, moderation_status'));
  assert.ok(sql.includes('v_prev_leader is distinct from v_user_id'));
  assert.ok(sql.includes('sum(action_count)'));
  assert.ok(sql.includes('increment_forum_thread_views'));
  assert.ok(sql.includes('process_fixes_20261219340000 = 5'));
});

console.log(`\n${passed} ellenőrzés rendben (test-audit-proc).`);
