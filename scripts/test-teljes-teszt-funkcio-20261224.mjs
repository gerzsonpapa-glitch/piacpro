#!/usr/bin/env node
/**
 * Teljes teszt funkcionális javítások (2026-12-24):
 * üres galériakép fallback, egységes árformázás, szóközhibák jogi/profil,
 * Csalásfigyelő timeout/hiba, lejárt aukció státusz, adategyezés,
 * regisztrációs felhasználónév UX, oldalhiba-duplikáció összevonás,
 * AI mód fókusz/görgetés, tesztadat rejtés törlés nélkül.
 * Hálózat nélkül fut: node scripts/test-teljes-teszt-funkcio-20261224.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'piacpro-funkcio-'));
const ts = (await import('typescript')).default;
const read = (p) => readFileSync(join(root, p), 'utf8');

async function loadTs(rel, name) {
  let src = read(rel);
  // Importok levágása: a vizsgált modulok tiszta függvényei futnak,
  // Supabase/hálózat nem kell hozzájuk.
  src = src.replace(/^import[\s\S]*?;\s*$/gm, '');
  src = src.replace(/^export\s*\{[^}]*\}\s*from\s*'[^']+';?\s*$/gm, '');
  const out = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const file = join(tmp, name);
  writeFileSync(file, out);
  return import(pathToFileURL(file).href);
}

let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed += 1; console.log(`PASS ${msg}`); };

// 1) Üres galériakép fallback + 2) árformázás (utils)
const utils = await loadTs('src/lib/utils.ts', 'utils.mjs');
assert.deepEqual(utils.normalizeGalleryImages(['', '  ', null, 'a.jpg', 'a.jpg', ' b.jpg ']), ['a.jpg', 'b.jpg']);
ok(true, 'galéria: üres/duplikált kép kiesik');
assert.deepEqual(utils.normalizeGalleryImages('["x.jpg",""]'), ['x.jpg']);
assert.deepEqual(utils.normalizeGalleryImages(null), []);
assert.deepEqual(utils.normalizeGalleryImages(''), []);
ok(utils.firstGalleryImage(['', 'y.jpg']) === 'y.jpg' && utils.firstGalleryImage([]) === null,
  'galéria: első használható kép / üresnél null (fallback)');
ok(read('src/pages/ListingDetailPage.tsx').includes('normalizeGalleryImages(listing.images)')
  && read('src/pages/ListingDetailPage.tsx').includes('<PageArtwork variant="marketplace"'),
  'galéria: adatlap üres képlistánál fallback artwork');
ok(read('src/pages/AuctionDetailPage.tsx').includes('brokenImages.has(src)')
  && read('src/pages/AuctionDetailPage.tsx').includes('Ez a kép nem tölthető be'),
  'galéria: aukció törött kép fallback');

ok(utils.formatPrice(12500) === '12\u00a0500 Ft' || utils.formatPrice(12500) === '12 500 Ft', 'ár: ezres tagolás + Ft');
ok(utils.formatPrice('12500') === utils.formatPrice(12500), 'ár: szöveges numeric ugyanúgy');
ok(utils.formatPrice(999.6) === utils.formatPrice(1000), 'ár: egész forintra kerekít');
ok(utils.formatPrice(null) === '— Ft' && utils.formatPrice(Number.NaN) === '— Ft', 'ár: érvénytelen nem NaN Ft');
for (const f of ['src/lib/globalSearch.ts', 'src/lib/messageIntents.ts', 'src/pages/DonationsPage.tsx',
  'src/pages/DonationDetailPage.tsx', 'src/pages/ProducerProfilePage.tsx', 'src/pages/CreateAuctionPage.tsx']) {
  ok(!/toLocaleString\('hu-HU'\)\} Ft|NumberFormat\('hu-HU'\)\.format\([^)]*\)\} Ft/.test(read(f)),
    `ár: nincs kézi formázás (${f})`);
}

// 3) Szóközhibák jogi/profil
const display = await loadTs('src/lib/displayText.ts', 'displayText.mjs');
ok(display.normalizeDisplayText('Kettő  szóköz , és  pont .') === 'Kettő szóköz, és pont.', 'szóköz: dupla + írásjel előtti javul');
ok(display.normalizeDisplayText('Első mondat.Második mondat') === 'Első mondat. Második mondat', 'szóköz: hiányzó mondatközi pótolva');
ok(display.normalizeDisplayText('ertesites@piacpro.hu') === 'ertesites@piacpro.hu', 'szóköz: e-mail nem sérül');
ok(read('src/pages/RulesPage.tsx').includes('normalizeDisplayText(item)'), 'szóköz: jogi oldal normalizál');
ok(read('src/pages/ProfilePage.tsx').includes('normalizeDisplayText(bioIsLong'), 'szóköz: profil bemutatkozás normalizál');

// 4) Csalásfigyelő timeout/hiba
const risk = await loadTs('src/lib/listingRisk.ts', 'listingRisk.mjs');
ok(risk.RISK_RECENT_TIMEOUT_MS === 8000, 'csalásfigyelő: időkorlát konstans');
const safeOk = risk.assessListingRiskSafe({ title: 'Használt bicikli', description: 'Jó állapotú városi bicikli, személyesen átvehető.', price: 45000, imageCount: 2 });
ok(safeOk.degraded === false && safeOk.risk.level === 'ok', 'csalásfigyelő: normál értékelés');
const safeBad = risk.assessListingRiskSafe(null);
ok(safeBad.degraded === true && safeBad.risk.level === 'watch' && safeBad.risk.holdForReview === false,
  'csalásfigyelő: hiba esetén óvatos tartalék, nem beragadás');
for (const f of ['src/pages/CreateListingPage.tsx', 'src/pages/EditListingPage.tsx']) {
  const src = read(f);
  ok(src.includes('withTimeout(') && src.includes('RISK_RECENT_TIMEOUT_MS') && src.includes('assessListingRiskSafe'),
    `csalásfigyelő: timeout+hiba kezelve (${f})`);
}

// 5) Lejárt aukció státusz
const closed = await loadTs('src/lib/closedVisibility.ts', 'closedVisibility.mjs');
const past = new Date(Date.now() - 3600_000).toISOString();
ok(closed.isAuctionClosed({ status: 'active', timer_started: true, ends_at: past }) === true, 'aukció: lejárt időzítő = lezárt');
ok(closed.isAuctionClosed({ status: 'active', timer_started: false, ends_at: past }) === false, 'aukció: el nem indult óra nem lejárt');
ok(read('src/pages/AuctionDetailPage.tsx').includes("timerExpired && auction.status === 'active' ? 'ended'"),
  'aukció: részletező lejárt státuszjelvény');
ok(read('src/pages/AuctionsPage.tsx').includes('closedLabel') && read('src/pages/AuctionsPage.tsx').includes("auction?.status === 'cancelled'"),
  'aukció: kártya Lezárult/Elkelt/Visszavont felirat');

// 6) Adategyezés + 10) tesztadat rejtés
const testData = await loadTs('src/lib/testData.ts', 'testData.mjs');
ok(testData.isTestDataText('TESZT-E2E bicikli') && testData.isTestDataText('[teszt] állás'), 'tesztadat: jelölés felismerve');
ok(!testData.isTestDataText('Tesztelt laptop, garanciával'), 'tesztadat: valódi tartalom nem rejtett');
const rows = [
  { id: '1', title: 'Valódi hirdetés', seller_id: 'a' },
  { id: '2', title: 'TESZT-E2E hirdetés', seller_id: 'b' },
  { id: '3', title: 'TESZT-E2E saját', seller_id: 'me' },
];
assert.deepEqual(testData.hideTestData(rows).map((r) => r.id), ['1']);
assert.deepEqual(testData.hideTestData(rows, 'me').map((r) => r.id), ['1', '3']);
ok(true, 'tesztadat: nyilvános lista rejt, tulajdonos látja, adat megmarad');
ok(read('src/pages/ProfilePage.tsx').includes('listingsComplete ? activeListings.length'),
  'adategyezés: profilszámláló a megjelenített listából');
ok(read('src/pages/SearchPage.tsx').includes('hideTestData(matchedRows') && read('src/pages/SearchPage.tsx').includes('hiddenTestCount'),
  'adategyezés: keresési találatszám a megjelenítettel egyezik');
ok(read('src/lib/publicCounts.ts').includes("not('listing.title', 'ilike', TEST_DATA_TITLE_EXCLUDE)"),
  'adategyezés: nyilvános aukciószámláló tesztadat nélkül');
ok(!read('src/lib/testData.ts').includes('.delete('), 'tesztadat: nincs törlés, csak megjelenítési szűrés');

// 7) Regisztrációs felhasználónév UX
const reg = await loadTs('src/lib/registration.ts', 'registration.mjs');
ok(reg.normalizeUsernameInput('  @janos123 ') === 'janos123', 'felhasználónév: @ és szóköz normalizálva');
ok(reg.usernameProblem('@janos123') === null, 'felhasználónév: @ előtag nem hiba');
ok(reg.usernameProblem('admin')?.code === 'reserved', 'felhasználónév: foglalt név jelzése');
ok(reg.usernameProblem('.janos')?.code === 'edge_punctuation', 'felhasználónév: szélső írásjel jelzése');
ok(reg.usernameProblem('janos..123')?.code === 'edge_punctuation', 'felhasználónév: dupla írásjel jelzése');
ok(reg.usernameProblem('Kovács János')?.code === 'space', 'felhasználónév: szóköz pontos hiba');
const registerSrc = read('src/pages/RegisterPage.tsx');
ok(registerSrc.includes('autoCapitalize="none"') && registerSrc.includes('aria-describedby="register-username-hint"')
  && registerSrc.includes('600') && registerSrc.includes('withTimeout('),
  'felhasználónév: mobil UX + gépelés közbeni ellenőrzés időkorláttal');

// 8) Oldalhibák duplikáció összevonás
const siteErr = await loadTs('src/lib/siteErrorLog.ts', 'siteErrorLog.mjs');
const errRows = [
  { id: '1', created_at: '2026-12-24T10:00:00Z', source: 'window', reason: 'network', error_code: null, message: 'Failed to fetch 123', path: '/search', operation: null, status: 'open' },
  { id: '2', created_at: '2026-12-24T11:00:00Z', source: 'window', reason: 'network', error_code: null, message: 'Failed to fetch 456', path: '/auctions', operation: null, status: 'open' },
  { id: '3', created_at: '2026-12-24T12:00:00Z', source: 'window', reason: 'permission', error_code: '42501', message: 'permission denied', path: '/admin', operation: null, status: 'open' },
];
const groups = siteErr.groupSiteErrors(errRows);
ok(groups.length === 2 && groups.some((g) => g.count === 2 && g.paths.length === 2),
  'oldalhiba: azonos hiba egy csoport, darabszámmal és útvonalakkal');
ok(read('src/pages/AdminPage.tsx').includes('visibleSiteErrorGroups.map')
  && read('src/pages/AdminPage.tsx').includes('group.items.map((item) => item.id)'),
  'oldalhiba: admin lista összevontan, csoport egyben zárható');

// 9) AI mód fókusz/görgetés
const createSrc = read('src/pages/CreateListingPage.tsx');
ok(createSrc.includes('aiTextareaRef.current.focus({ preventScroll: true })')
  && createSrc.includes('aiPanelRef.current?.scrollIntoView'),
  'AI mód: megnyitáskor görgetés + fókusz a mezőre');
ok(createSrc.includes('titleInputRef.current?.scrollIntoView')
  && createSrc.includes('titleInputRef.current?.focus({ preventScroll: true })'),
  'AI mód: kész eredmény után címhez görgetés + fókusz');

console.log(`\nteljes-teszt-funkcio PASS (${passed} ellenőrzés)`);
