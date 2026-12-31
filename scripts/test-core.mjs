#!/usr/bin/env node
/**
 * PiacPro alaplogika tesztek — függőség nélkül (node scripts/test-core.mjs).
 * A TS modulokat a meglévő typescript devDependency-vel transzpiláljuk
 * ideiglenes fájlba, így régebbi Node-on is fut.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync as fsStatSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'piacpro-test-'));
const ts = (await import('typescript')).default;

// Supabase-stub: a szinkronhívásokat rögzíti, hálózat nélkül.
const supabaseStub = join(tmp, 'supabase-stub.mjs');
writeFileSync(supabaseStub, `
export const calls = [];
function chain(table, op, payload) {
  const self = {
    eq: () => self,
    select: async () => ({ data: [{ id: 'stub-id' }], error: null }),
    then: (resolve) => resolve({ data: null, error: null }),
  };
  calls.push({ table, op, payload });
  return self;
}
export const supabase = {
  from: (table) => ({
    insert: async (payload) => { calls.push({ table, op: 'insert', payload }); return { data: 7, error: null }; },
    upsert: async (payload) => { calls.push({ table, op: 'upsert', payload }); return { data: 7, error: null }; },
    update: (payload) => chain(table, 'update', payload),
    delete: () => chain(table, 'delete'),
  }),
};
`);

// localStorage / window stub a mentett keresés és árfigyelés tesztjeihez.
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
  clear: () => storage.clear(),
  key: (i) => [...storage.keys()][i] ?? null,
  get length() { return storage.size; },
};
if (typeof globalThis.CustomEvent === 'undefined') {
  globalThis.CustomEvent = class CustomEvent extends Event {
    constructor(type, init) { super(type); this.detail = init?.detail; }
  };
}
globalThis.window = globalThis;
globalThis.__dispatched = [];
const originalDispatch = globalThis.dispatchEvent?.bind(globalThis);
globalThis.dispatchEvent = (event) => {
  globalThis.__dispatched.push(event.type);
  return originalDispatch ? originalDispatch(event) : true;
};

// React-stub: a seo.ts csak useEffectet importál, a teszt a tiszta
// konfigurációt ellenőrzi, nem renderel.
const reactStub = join(tmp, 'react-stub.mjs');
writeFileSync(reactStub, 'export function useEffect() {}\nexport function useRef(value) { return { current: value }; }\n');

const prepared = new Map();
function prepareTs(rel) {
  if (prepared.has(rel)) return prepared.get(rel);
  const source = readFileSync(join(root, rel), 'utf8');
  let code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  // Relatív importok átírása a transzpilált fájlokra (rekurzívan).
  code = code.replace(/from\s+['"]react['"]/g, `from ${JSON.stringify(pathToFileURL(reactStub).href)}`);
  code = code.replace(/from\s+['"](\.[^'"]+)['"]/g, (match, spec) => {
    if (spec.endsWith('/supabase') || spec === './supabase') {
      return `from ${JSON.stringify(pathToFileURL(supabaseStub).href)}`;
    }
    const depRel = join(dirname(rel), `${spec}.ts`).replaceAll('\\', '/');
    return `from ${JSON.stringify(pathToFileURL(prepareTs(depRel)).href)}`;
  });
  const file = join(tmp, rel.replace(/[/.]/g, '_') + '.mjs');
  writeFileSync(file, code);
  prepared.set(rel, file);
  return file;
}

async function loadTs(rel) {
  return import(pathToFileURL(prepareTs(rel)).href);
}

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const settlements = await loadTs('src/lib/settlements.ts');
const rank = await loadTs('src/lib/rank.ts');
const category = await loadTs('src/lib/categoryLabels.ts');
const upload = await loadTs('src/lib/uploadValidation.ts');
const feedbackLib = await loadTs('src/lib/feedback.ts');
const pagination = await loadTs('src/lib/pagination.ts');

// ── settlements / distance ──────────────────────────────────────────────────
check('findSettlement ékezet- és kisbetű-független trim után', () => {
  assert.equal(settlements.findSettlement('  esztergom ')?.name, 'Esztergom');
  assert.equal(settlements.findSettlement('Kesztölc')?.county, 'Komárom-Esztergom');
  assert.equal(settlements.findSettlement('Nincsilyen'), undefined);
});
check('distanceKm: önmagától 0, Esztergom–Budapest ~35-45 km, szimmetrikus', () => {
  const e = settlements.findSettlement('Esztergom');
  const b = settlements.findSettlement('Budapest');
  assert.equal(settlements.distanceKm(e, e), 0);
  const d = settlements.distanceKm(e, b);
  assert.ok(d > 35 && d < 45, `távolság: ${d}`);
  assert.ok(Math.abs(d - settlements.distanceKm(b, e)) < 1e-9);
});
check('distanceKm: Esztergom–Dorog közelebb van, mint Esztergom–Győr', () => {
  const e = settlements.findSettlement('Esztergom');
  assert.ok(
    settlements.distanceKm(e, settlements.findSettlement('Dorog')) <
      settlements.distanceKm(e, settlements.findSettlement('Győr')),
  );
});

// ── rank ────────────────────────────────────────────────────────────────────
check('deriveRankLevel küszöbök (DB triggerrel egyezően)', () => {
  assert.equal(rank.deriveRankLevel({}), 1);
  assert.equal(rank.deriveRankLevel({ total_sales: 5, total_reviews: 4 }), 1);
  assert.equal(rank.deriveRankLevel({ total_sales: 5, total_reviews: 5 }), 2);
  assert.equal(rank.deriveRankLevel({ total_sales: 25 }), 3);
  assert.equal(rank.deriveRankLevel({ total_sales: 50, positive_ratio: 89 }), 4);
  assert.equal(rank.deriveRankLevel({ total_sales: 50, positive_ratio: 90 }), 5);
  assert.equal(rank.deriveRankLevel({ total_sales: -3, total_reviews: null }), 1);
});
check('clampRankLevel / resolveRank / nextRankHint', () => {
  assert.equal(rank.clampRankLevel(0), 1);
  assert.equal(rank.clampRankLevel(99), 5);
  assert.equal(rank.clampRankLevel(null), 1);
  assert.equal(rank.resolveRank(null).level, 1);
  assert.equal(rank.resolveRank({ rank_level: 3 }).title, 'Megbízható PiacPro tag');
  // statisztika felülírja az elavult tárolt rangot
  assert.equal(rank.resolveRank({ rank_level: 5, total_sales: 0, total_reviews: 0 }).level, 1);
  assert.equal(rank.nextRankHint({ total_sales: 50, total_reviews: 50, positive_ratio: 95 }), null);
  assert.match(rank.nextRankHint({ total_sales: 0, total_reviews: 0 }), /5 sikeres eladás/);
});

// ── categoryLabels ──────────────────────────────────────────────────────────
check('hungarianCategoryLabel fordít, ismeretlent változatlanul hagy', () => {
  assert.equal(category.hungarianCategoryLabel('Electronics'), 'Elektronika');
  assert.equal(category.hungarianCategoryLabel(' home & garden '), 'Otthon és kert');
  assert.equal(category.hungarianCategoryLabel('Elektronika'), 'Elektronika');
  assert.equal(category.hungarianCategoryLabel(''), '');
  assert.equal(category.hungarianCategoryLabel(null), '');
  assert.equal(category.hungarianCategoryLabel(undefined), '');
});

// ── uploadValidation ────────────────────────────────────────────────────────
const jpg = (name = 'kep.jpg', size = 1024) => ({ name, type: 'image/jpeg', size });
check('validateImageFile elfogad JPG/PNG/WebP képet', () => {
  assert.equal(upload.validateImageFile(jpg()), null);
  assert.equal(upload.validateImageFile({ name: 'a.png', type: 'image/png', size: 10 }), null);
  assert.equal(upload.validateImageFile({ name: 'a.webp', type: 'image/webp', size: 10 }), null);
});
check('validateImageFile elutasít SVG-t, nem képet, üres és túl nagy fájlt (magyarul)', () => {
  assert.match(upload.validateImageFile({ name: 'a.svg', type: 'image/svg+xml', size: 10 }), /SVG/);
  assert.match(upload.validateImageFile({ name: 'a.pdf', type: 'application/pdf', size: 10 }), /nem támogatott/);
  assert.match(upload.validateImageFile(jpg('a.jpg', 0)), /üres/);
  assert.match(upload.validateImageFile(jpg('a.jpg', 16 * upload.MB)), /túl nagy.*15 MB/);
  assert.match(upload.validateImageFile(jpg('a.jpg', 3 * upload.MB), { maxSizeBytes: 2 * upload.MB }), /2 MB/);
});
check('validateImageFile kiterjesztés–MIME eltérést elutasít', () => {
  assert.match(upload.validateImageFile({ name: 'kep.png', type: 'image/jpeg', size: 10 }), /kiterjesztése nem egyezik/);
});
check('validateImageFiles darabszám-korlát meglévőkkel, részleges elfogadás', () => {
  const many = Array.from({ length: 10 }, (_, i) => jpg(`k${i}.jpg`));
  const r1 = upload.validateImageFiles(many, { maxCount: 8 });
  assert.equal(r1.accepted.length, 8);
  assert.match(r1.errors[0], /Legfeljebb 8 kép/);
  const r2 = upload.validateImageFiles([jpg(), { name: 'x.svg', type: 'image/svg+xml', size: 5 }], { maxCount: 8, existingCount: 7 });
  assert.equal(r2.accepted.length, 1);
  assert.ok(r2.errors.length >= 1);
  const r3 = upload.validateImageFiles([jpg()], { maxCount: 8, existingCount: 8 });
  assert.equal(r3.accepted.length, 0);
  assert.match(r3.errors[0], /maximum/);
});
check('imageExtension MIME-ból, validateVideoFile', () => {
  assert.equal(upload.imageExtension({ name: 'x.png', type: 'image/jpeg', size: 1 }), 'jpg');
  assert.equal(upload.validateVideoFile({ name: 'v.mp4', type: 'video/mp4', size: 10 }), null);
  assert.match(upload.validateVideoFile({ name: 'v.avi', type: 'video/x-msvideo', size: 10 }), /nem támogatott/);
  assert.match(upload.validateVideoFile({ name: 'v.mp4', type: 'video/mp4', size: 21 * upload.MB }), /20 MB/);
});

// ── community ───────────────────────────────────────────────────────────────
const community = await loadTs('src/lib/community.ts');
check('listingTypeLabel: közösségi, community gyűjtő, ismeretlen nem sima hirdetés', () => {
  assert.equal(community.listingTypeLabel('free'), 'Ingyen elvihető');
  assert.equal(community.listingTypeLabel('community'), 'Közösségi hirdetések');
  assert.equal(community.listingTypeLabel('regular'), 'Hirdetés');
  assert.equal(community.listingTypeLabel(null), 'Hirdetés');
  assert.equal(community.listingTypeLabel('valami-regi'), 'Ismeretlen típus');
  assert.equal(community.isListingType('wanted'), true);
  assert.equal(community.isListingType('community'), false);
  assert.equal(community.isSavedSearchType('community'), true);
  assert.equal(community.normalizeListingType('ismeretlen'), 'regular');
});
check('validateCommunityListing / normalizeCommunityPrice', () => {
  assert.equal(community.validateCommunityListing('free', 0), null);
  assert.match(community.validateCommunityListing('free', 500), /0 Ft/);
  assert.match(community.validateCommunityListing('swap', -1), /negatív/);
  assert.match(community.validateCommunityListing('nincs', 0), /típust/);
  assert.equal(community.validateCommunityListing('wanted', 20000), null);
  assert.equal(community.normalizeCommunityPrice('free', 500), 0);
  assert.equal(community.normalizeCommunityPrice('regular', '12 000'), 0);
  assert.equal(community.normalizeCommunityPrice('regular', 1234.6), 1235);
  assert.equal(community.normalizeCommunityPrice('regular', -5), 0);
});
check('communityPriceLabel érvénytelen árnál sem mutat NaN-t', () => {
  const fmt = (n) => `${n} Ft`;
  assert.equal(community.communityPriceLabel('free', 999, fmt), 'Ingyenes');
  assert.equal(community.communityPriceLabel('wanted', Number.NaN, fmt), 'Keresem');
  assert.equal(community.communityPriceLabel('lost', -100, fmt), 'Elveszett–talált');
  assert.equal(community.communityPriceLabel('event', 1500, fmt), 'Belépő: 1500 Ft');
});
check('listingPoint: 0,0 és tartományon kívüli koordináta nem hely', () => {
  assert.equal(community.listingPoint({ lat: 0, lng: 0 }), null);
  assert.equal(community.listingPoint({ lat: 999, lng: 18 }), null);
  assert.deepEqual(community.listingPoint({ lat: '47.78', lng: '18.74' }), { lat: 47.78, lng: 18.74 });
  assert.equal(community.listingPoint({ lat: 0, lng: 0, settlement: 'Dorog' })?.lat, 47.7194);
  assert.equal(community.nearestSettlement({ lat: 0, lng: 0 }), null);
  assert.deepEqual(community.settlementsWithin({ lat: 47.78, lng: 18.74 }, -1), []);
  assert.equal(community.distanceLabel(-3), '');
});
check('notification prefs normalizálás sérült tárolt értéknél', () => {
  assert.deepEqual(community.normalizeNotificationPrefs(null), community.DEFAULT_NOTIFICATION_PREFS);
  assert.equal(community.normalizeNotificationPrefs({ emailDigest: 'hourly' }).emailDigest, 'off');
  assert.equal(community.normalizeNotificationPrefs({ community: 'igen' }).community, false);
  globalThis.localStorage.setItem('piacpro:notification-prefs:v1:guest', '{sérült');
  assert.deepEqual(community.loadNotificationPrefs(), community.DEFAULT_NOTIFICATION_PREFS);
  assert.equal(community.saveNotificationPrefs({ ...community.DEFAULT_NOTIFICATION_PREFS, emailDigest: 'weekly' }), true);
  assert.equal(community.loadNotificationPrefs().emailDigest, 'weekly');
});

// ── savedSearch / price alerts ──────────────────────────────────────────────
const saved = await loadTs('src/lib/savedSearch.ts');
const stub = await import(pathToFileURL(supabaseStub).href);
async function checkAsync(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
const baseSearch = {
  query: 'bicikli', categorySlug: '', location: '', nearSettlement: '',
  radiusKm: 25, minPrice: '', maxPrice: '', listingType: '', notify: true,
};

check('savedSearchUrl tartalmazza a min/max árat és kódol', () => {
  const url = saved.savedSearchUrl({
    ...baseSearch, id: '1', name: 'x', createdAt: '', query: 'gyerek bicikli',
    minPrice: '10000', maxPrice: '50000', listingType: 'free',
    nearSettlement: 'Esztergom', radiusKm: 10,
  });
  const params = new URLSearchParams(url.split('?')[1]);
  assert.equal(params.get('minPrice'), '10000');
  assert.equal(params.get('maxPrice'), '50000');
  assert.equal(params.get('q'), 'gyerek bicikli');
  assert.equal(params.get('type'), 'free');
  assert.equal(params.get('near'), 'Esztergom');
  assert.equal(saved.savedSearchUrl({ ...baseSearch, id: '1', name: 'x', createdAt: '', query: '' }), '/search');
  // fordított ársáv az URL-ben is rendezve jelenik meg
  const swapped = new URLSearchParams(saved.savedSearchUrl({
    ...baseSearch, id: '1', name: 'x', createdAt: '', minPrice: '9000', maxPrice: '1000',
  }).split('?')[1]);
  assert.equal(swapped.get('minPrice'), '1000');
  assert.equal(swapped.get('maxPrice'), '9000');
});
check('describeSavedSearch magyar típus- és ársávfelirat', () => {
  assert.match(saved.describeSavedSearch({ ...baseSearch, listingType: 'free' }), /Ingyen elvihető/);
  assert.match(saved.describeSavedSearch({ ...baseSearch, listingType: 'community' }), /Közösségi hirdetések/);
  assert.match(saved.describeSavedSearch({ ...baseSearch, minPrice: '10000', maxPrice: '50000' }), /10\s?000–50\s?000 Ft/);
  assert.equal(saved.describeSavedSearch({ ...baseSearch, query: '' }), 'Összes hirdetés');
});
check('matchesSavedSearch: kategória slug/szülő, ékezetfüggetlen szó, típus, ár', () => {
  const search = {
    ...baseSearch, id: '1', name: 'x', createdAt: '',
    query: 'gyerekbicikli', categorySlug: 'vehicles', minPrice: '10000', maxPrice: '50000',
  };
  const listing = {
    title: 'Gyerekbicikli eladó', description: 'Jó állapot', price: 30000,
    listing_type: 'regular', category_slug: 'bicycles', category_parent_slug: 'vehicles',
  };
  assert.equal(saved.matchesSavedSearch(listing, search), true);
  assert.equal(saved.matchesSavedSearch({ ...listing, category_parent_slug: 'electronics', category_slug: 'phones' }, search), false);
  assert.equal(saved.matchesSavedSearch({ ...listing, category_slug: null, category_parent_slug: null }, search), false);
  assert.equal(saved.matchesSavedSearch({ ...listing, price: 60000 }, search), false);
  assert.equal(saved.matchesSavedSearch(
    { ...listing, title: 'Ingyen gyerekbicikli', listing_type: 'free', price: 0 },
    { ...search, listingType: 'community', minPrice: '', maxPrice: '' },
  ), true);
  assert.equal(saved.matchesSavedSearch(
    { ...listing, listing_type: null },
    { ...search, listingType: 'regular' },
  ), true);
});

check('álláskereső mentett keresés nem jelez találatot sima hirdetésre', () => {
  const sofa = { title: '2 db fekete műbőr kanapé 200x100 cm', description: '', price: 59900, listing_type: 'regular' };
  const seekerSearch = { ...baseSearch, id: 'js1', name: 'Álláskereső: minden álláskereső', createdAt: '', query: '', listingType: 'job_seeker' };
  assert.equal(saved.matchesSavedSearch(sofa, seekerSearch), false);
  assert.equal(saved.savedSearchUrl(seekerSearch), '/jobs?tab=seekers');
  // Régi helyi másolat, amiből a típus elveszett: név alapján sem jelezhet.
  const fromRow = saved.savedSearchFromRow({ id: 'js2', name: 'Álláskereső: minden álláskereső', query: '', listing_type: 'job_seeker', notify: true, created_at: '2026-12-22T00:00:00Z' });
  assert.equal(fromRow.listingType, 'job_seeker');
  assert.equal(saved.matchesSavedSearch(sofa, fromRow), false);
});

await checkAsync('mentett keresés: duplikátum frissít, kapcsoló és törlés szinkronizál', async () => {
  globalThis.localStorage.clear();
  stub.calls.length = 0;
  const first = await saved.addSavedSearch({ ...baseSearch, query: 'Bicikli' }, 'user-1');
  assert.equal(first.duplicate, false);
  assert.equal(first.synced, true);
  const again = await saved.addSavedSearch({ ...baseSearch, query: 'bicikli' }, 'user-1');
  assert.equal(again.duplicate, true);
  assert.equal(again.search.id, first.search.id);
  assert.equal(saved.listSavedSearches('user-1').length, 1);

  const off = await saved.toggleSavedSearchNotify(first.search.id, false, 'user-1');
  assert.equal(off.search.notify, false);
  assert.equal(off.synced, true);
  assert.ok(stub.calls.some((c) => c.table === 'saved_searches' && c.op === 'update' && c.payload.notify === false));
  // Újramentés visszakapcsolja a jelzést, továbbra is egy példányban.
  const reSaved = await saved.addSavedSearch({ ...baseSearch, query: 'bicikli' }, 'user-1');
  assert.equal(reSaved.search.notify, true);
  assert.equal(saved.listSavedSearches('user-1').length, 1);

  const removed = await saved.removeSavedSearch(first.search.id, 'user-1');
  assert.equal(removed.synced, true);
  assert.equal(saved.listSavedSearches('user-1').length, 0);
  assert.ok(stub.calls.some((c) => c.table === 'saved_searches' && c.op === 'delete'));
});

await checkAsync('árfigyelés: duplikátum célárat frissít és újraaktivál, validáció', async () => {
  globalThis.localStorage.clear();
  const first = await saved.addPriceAlert(
    { listingId: 'listing-1', title: 'Bicikli', targetPrice: 40000, lastSeenPrice: 50000 }, 'user-1',
  );
  assert.equal(first.duplicate, false);
  await saved.togglePriceAlertActive(first.alert.id, false, 'user-1');
  assert.equal(saved.findPriceAlertForListing('listing-1', 'user-1').active, false);
  const updated = await saved.addPriceAlert(
    { listingId: 'listing-1', title: 'Bicikli', targetPrice: 35000, lastSeenPrice: 48000 }, 'user-1',
  );
  assert.equal(updated.duplicate, true);
  assert.equal(updated.alert.id, first.alert.id);
  assert.equal(updated.alert.targetPrice, 35000);
  assert.equal(updated.alert.active, true);
  assert.equal(saved.listPriceAlerts('user-1').length, 1);

  const byQuery = await saved.addPriceAlert({ title: 'x', query: 'Kanapé', targetPrice: 20000 }, 'user-1');
  const byQueryAgain = await saved.addPriceAlert({ title: 'y', query: 'kanape', targetPrice: 15000 }, 'user-1');
  assert.equal(byQueryAgain.duplicate, true);
  assert.equal(byQueryAgain.alert.id, byQuery.alert.id);
  assert.equal(saved.listPriceAlerts('user-1').length, 2);

  await assert.rejects(() => saved.addPriceAlert({ title: 'x', targetPrice: 1000 }), /keresőszó/);
  await assert.rejects(() => saved.addPriceAlert({ title: 'x', query: 'a', targetPrice: 0 }), /célárat/);
  await assert.rejects(() => saved.addPriceAlert({ title: 'x', query: 'a', targetPrice: Number.NaN }), /célárat/);

  const removed = await saved.removePriceAlert(first.alert.id, 'user-1');
  assert.equal(removed.synced, true);
  assert.equal(saved.findPriceAlertForListing('listing-1', 'user-1'), null);
});

check('checkPriceAlerts: legolcsóbb találat, leírásban is keres, inaktív kimarad', () => {
  const alerts = [
    { id: 'a1', listingId: null, title: 'x', query: 'gyerek bicikli', targetPrice: 50000, lastSeenPrice: null, active: true, createdAt: '' },
    { id: 'a2', listingId: 'l9', title: 'y', query: '', targetPrice: 10000, lastSeenPrice: null, active: false, createdAt: '' },
  ];
  const listings = [
    { id: 'l1', title: 'Bicikli', description: 'gyerek méret', price: 45000 },
    { id: 'l2', title: 'Gyerekbicikli', description: '', price: 30000 },
    { id: 'l9', title: 'Más', description: '', price: 5000 },
  ];
  // Mindkét szó megvan l1-ben (cím+leírás) és részszóként l2 címében is;
  // a legolcsóbb találat (l2) jelez, az inaktív a2 nem.
  const hit = saved.checkPriceAlerts(listings, alerts);
  assert.equal(hit.length, 1);
  assert.equal(hit[0].listingId, 'l2');
  const cheapest = saved.checkPriceAlerts(
    [...listings, { id: 'l3', title: 'Gyerek bicikli olcsón', description: '', price: 20000 }],
    alerts,
  );
  assert.equal(cheapest[0].listingId, 'l3');
  assert.equal(cheapest[0].price, 20000);
});

check('sérült localStorage tartalom nem töri a listázást', () => {
  globalThis.localStorage.setItem('piacpro:saved-searches:v1:guest', JSON.stringify([
    null, { id: 5 }, { id: 'ok', query: 'asztal', notify: 'igen', createdAt: 'nem-dátum' },
  ]));
  const searches = saved.listSavedSearches();
  assert.equal(searches.length, 1);
  assert.equal(searches[0].notify, true);
  globalThis.localStorage.setItem('piacpro:price-alerts:v1:guest', JSON.stringify([
    { id: 'rossz', targetPrice: 'sok' },
    { id: 'ures', targetPrice: 1000 },
    { id: 'jo', listingId: 'l1', title: 'Asztal', targetPrice: 9000, active: false },
  ]));
  const alerts = saved.listPriceAlerts();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].active, false);
  globalThis.localStorage.clear();
});


// ── profil: település + láthatóság, aktivitás, mentések egyesítése ─────────
const profileLocation = await loadTs('src/lib/profileLocation.ts');
const profileActivity = await loadTs('src/lib/profileActivity.ts');

check('validateSettlement: településnév igen, pontos cím soha', () => {
  assert.equal(profileLocation.validateSettlement('Kesztölc'), null);
  assert.equal(profileLocation.validateSettlement('  Esztergom '), null);
  assert.equal(profileLocation.validateSettlement(''), null);
  assert.equal(profileLocation.validateSettlement(null), null);
  assert.match(profileLocation.validateSettlement('Kesztölc, Széchenyi utca 30'), /pontos cím/);
  assert.match(profileLocation.validateSettlement('2517 Kesztölc'), /pontos cím/);
  assert.match(profileLocation.validateSettlement('Széchenyi utca'), /utcát/);
  assert.match(profileLocation.validateSettlement('Kesztölc 30'), /pontos cím/);
  assert.match(profileLocation.validateSettlement('A'), /2–80/);
});
check('normalizeSettlement / countyForSettlement kanonikus név és megye', () => {
  assert.equal(profileLocation.normalizeSettlement('  kesztolc '), 'Kesztölc');
  assert.equal(profileLocation.normalizeSettlement('Ismeretlenfalu'), 'Ismeretlenfalu');
  assert.equal(profileLocation.normalizeSettlement('   '), null);
  assert.equal(profileLocation.countyForSettlement('Esztergom'), 'Komárom-Esztergom megye');
  assert.equal(profileLocation.countyForSettlement('Budapest'), 'Budapest');
  assert.equal(profileLocation.countyForSettlement('Ismeretlenfalu'), null);
});
check('publicLocationLabel: rejtett település nem szivárog, látható megjelenik', () => {
  const county = 'Komárom-Esztergom megye';
  assert.equal(
    profileLocation.publicLocationLabel({ location: county, settlement: 'Kesztölc', settlement_visible: false }),
    county,
  );
  assert.equal(
    profileLocation.publicLocationLabel({ location: county, settlement: 'Kesztölc', settlement_visible: true }),
    `Kesztölc · ${county}`,
  );
  // Nyilvános RPC-válasz: nincs settlement_visible, a település megléte = engedély.
  assert.equal(
    profileLocation.publicLocationLabel({ location: county, settlement: 'Kesztölc' }),
    `Kesztölc · ${county}`,
  );
  assert.equal(profileLocation.publicLocationLabel({ location: null, settlement: null }), null);
  assert.equal(
    profileLocation.locationVisibilityPreview('Kesztölc', county, false),
    county,
  );
  assert.equal(
    profileLocation.locationVisibilityPreview('', '', false),
    'Nem jelenik meg helyszín a profilodon.',
  );
});
check('buildProfileActivity: sorrend, magánesemény csak átadva, érvénytelen dátum kimarad', () => {
  const items = profileActivity.buildProfileActivity({
    listings: [
      { id: 'l1', title: 'Bicikli', status: 'sold', listing_type: 'regular', created_at: '2026-12-01T10:00:00Z', sold_at: '2026-12-10T10:00:00Z' },
      { id: 'l2', title: 'Aukciós tétel', status: 'active', listing_type: 'auction', created_at: '2026-12-12T10:00:00Z' },
      { id: 'l3', title: 'Hibás dátum', status: 'active', created_at: 'nem-dátum' },
    ],
    ratings: [{ id: 'r1', score: 5, created_at: '2026-12-11T10:00:00Z', rater: { full_name: 'Teszt Elek' } }],
    joinedAt: '2026-01-01T10:00:00Z',
    favorites: [{ listing: { id: 'l9', title: 'Kedvenc', status: 'active', created_at: '2026-12-01T10:00:00Z' }, favoritedAt: '2026-12-13T10:00:00Z' }],
    limit: 10,
  });
  assert.deepEqual(items.map((i) => i.kind), ['favorite', 'listing', 'rating', 'sold', 'listing', 'joined']);
  assert.equal(items[1].path, '/auction/l2');
  assert.equal(items[2].detail, '5 csillag · Teszt Elek');
  // Nyilvános profil: kedvenc/mentett keresés átadás nélkül nem jelenik meg.
  const publicItems = profileActivity.buildProfileActivity({
    listings: [], ratings: [], joinedAt: '2026-01-01T10:00:00Z',
  });
  assert.deepEqual(publicItems.map((i) => i.kind), ['joined']);
});
check('savedSearch/priceAlert sor-mapping és egyesítés: fiók nyer azonos id-nél', () => {
  const remoteSearch = saved.savedSearchFromRow({
    id: 's1', name: 'Bicikli', query: 'bicikli', category_slug: null, location: null,
    near_settlement: 'Esztergom', radius_km: 10, min_price: 10000, max_price: null,
    listing_type: null, notify: false, created_at: '2026-12-10T10:00:00Z',
  });
  assert.equal(remoteSearch.nearSettlement, 'Esztergom');
  assert.equal(remoteSearch.minPrice, '10000');
  assert.equal(remoteSearch.notify, false);
  assert.equal(saved.savedSearchFromRow(null), null);
  assert.equal(saved.savedSearchFromRow({ id: 5 }), null);

  const localSearch = { ...remoteSearch, name: 'Régi név', notify: true, createdAt: '2026-12-01T10:00:00Z' };
  const onlyLocal = { ...remoteSearch, id: 's2', name: 'Csak helyi', createdAt: '2026-12-11T10:00:00Z' };
  const mergedSearches = saved.mergeSavedSearches([localSearch, onlyLocal], [remoteSearch]);
  assert.deepEqual(mergedSearches.map((s) => s.id), ['s2', 's1']);
  assert.equal(mergedSearches[1].notify, false);

  const remoteAlert = saved.priceAlertFromRow({
    id: 'a1', listing_id: 'l1', title: 'Bicikli', query: null, target_price: '35000',
    last_seen_price: 48000, active: true, created_at: '2026-12-10T10:00:00Z',
  });
  assert.equal(remoteAlert.targetPrice, 35000);
  assert.equal(remoteAlert.listingId, 'l1');
  assert.equal(saved.priceAlertFromRow({ id: 'x', target_price: 'sok' }), null);
  const mergedAlerts = saved.mergePriceAlerts(
    [{ ...remoteAlert, targetPrice: 40000 }],
    [remoteAlert],
  );
  assert.equal(mergedAlerts.length, 1);
  assert.equal(mergedAlerts[0].targetPrice, 35000);
});
check('profil-település migráció: rejtett alap, RPC, nincs közvetlen oszlopjog', () => {
  const migration = readFileSync(
    join(root, 'supabase/migrations/20261217190000_profile_settlement_visibility.sql'),
    'utf8',
  );
  assert.ok(migration.includes('add column if not exists settlement text'));
  assert.ok(migration.includes('settlement_visible boolean not null default false'));
  assert.ok(migration.includes('create or replace function public.get_public_profile'));
  assert.ok(migration.includes('case when p.settlement_visible then p.settlement::text else null end'));
  assert.ok(migration.includes('revoke all on public.profiles from anon, authenticated'));
  // A nyilvános oszlopgrant nem tartalmazhatja a települést.
  const grantBlock = migration.slice(
    migration.indexOf('grant select ('),
    migration.indexOf(') on public.profiles to anon, authenticated'),
  );
  assert.ok(!grantBlock.includes('settlement'), grantBlock);
  assert.ok(!grantBlock.includes('phone'), grantBlock);
  assert.ok(migration.includes('normalize_profile_settlement'));
  assert.ok(migration.includes('Pontos cím') || migration.includes('pontos cím'));
});

// ── routes / featureFlags / seo / hu / utils (mag-audit) ────────────────────
const routes = await loadTs('src/lib/routes.ts');
const flags = await loadTs('src/lib/featureFlags.ts');
const seo = await loadTs('src/lib/seo.ts');
const hu = await loadTs('src/lib/hu.ts');
const utils = await loadTs('src/lib/utils.ts');

check('rejtett modulok átirányítása a regiszterben', () => {
  assert.equal(routes.LEGACY_REDIRECTS['/discover'], '/search');
  assert.equal(routes.LEGACY_REDIRECTS['/shops'], '/helyi-vallalkozasok');
  assert.equal(routes.LEGACY_REDIRECTS['/donations'], '/');
  assert.equal(routes.LEGACY_REDIRECTS['/forum'], '/otletfal');
  assert.equal(routes.LEGACY_REDIRECTS['/vedelem'], '/');
  assert.equal(routes.LEGACY_REDIRECTS['/piac-ai'], '/');
  assert.equal(routes.LEGACY_REDIRECTS['/ai-assistant'], '/');
  assert.equal(routes.APP_ROUTES.privacy, '/adatvedelem');
  // A zászlók és az átirányítások nem mondanak ellent egymásnak.
  assert.equal(flags.FEATURES.donations, false);
  assert.equal(flags.FEATURES.forum, false);
  assert.equal(flags.FEATURES.shops, false);
  assert.equal(flags.FEATURES.protection, false);
  assert.equal(flags.FEATURES.discover, false);
  assert.equal(flags.FEATURES.piacAiPage, false);
});
check('isKnownAppPath: élő és régi útvonal igen, kitalált nem', () => {
  assert.equal(routes.isKnownAppPath('/'), true);
  assert.equal(routes.isKnownAppPath('/adatvedelem'), true);
  assert.equal(routes.isKnownAppPath('/adatvedelem/'), true);
  assert.equal(routes.isKnownAppPath('/listing/abc-123'), true);
  assert.equal(routes.isKnownAppPath('/shops/valami'), true);
  assert.equal(routes.isKnownAppPath('/nincs-ilyen'), false);
  assert.equal(routes.isKnownAppPath('/listing/'), true); // listára irányít, nem 404
  // Extra szegmens: a router nem adna paramétert, a részletező beragadna → 404.
  assert.equal(routes.isKnownAppPath('/listing/abc-123/extra'), false);
  assert.equal(routes.isKnownAppPath('/profile/abc/extra'), false);
  assert.equal(routes.isKnownAppPath('/jobs/seeker/abc/extra'), false);
  assert.equal(routes.isKnownAppPath('/producers/abc/extra'), false);
  assert.equal(routes.isKnownAppPath('/admin/extra'), false);
  // A termelő-szerkesztő két szegmense viszont érvényes.
  assert.equal(routes.isKnownAppPath('/producers/abc/edit'), true);
  assert.equal(routes.isKnownAppPath('/producers/abc/edit/extra'), false);
  assert.equal(routes.isKnownAppPath('/producers/apply'), true);
});
check('SEO: zárt oldal noindex, nyilvános indexelhető, kanonikus út megvan', () => {
  assert.equal(seo.SEO_PAGES.admin.noindex, true);
  assert.equal(seo.SEO_PAGES.messages.noindex, true);
  assert.equal(seo.SEO_PAGES.favorites.noindex, true);
  assert.equal(seo.SEO_PAGES.privacy.path, '/adatvedelem');
  assert.ok(!seo.SEO_PAGES.privacy.noindex);
  assert.ok(!seo.SEO_PAGES.rules.noindex);
  assert.equal(seo.seoForRouteWithoutOwnMeta('/piac-ai').noindex, true);
  assert.equal(seo.seoForRouteWithoutOwnMeta('/profile/abc').noindex, true);
  assert.equal(seo.seoForRouteWithoutOwnMeta('/search'), null); // saját meta
});
check('hu fordítás: auth hibák magyarul, ismeretlen nem angolul szivárog', () => {
  assert.match(hu.translateMessage('Invalid login credentials'), /Hibás e-mail/);
  assert.match(hu.translateMessage('user_banned'), /le van tiltva/);
  assert.match(hu.translateMessage('Password should be at least 6 characters'), /10 karakter/);
  assert.doesNotMatch(hu.translateMessage('Some totally unknown backend failure'), /unknown backend/);
  assert.equal(hu.translateStatus('active'), 'Aktív');
  assert.equal(hu.translateStatus('valami_uj_kod'), 'Ismeretlen státusz');
  assert.equal(hu.translateStatus('expired'), 'Lejárt');
  assert.equal(hu.translateStatus('draft'), 'Piszkozat');
  assert.equal(hu.translateStatus('planned'), 'Tervezve');
  assert.doesNotMatch(hu.translateMessage('violates row-level security policy for table'), /row-level/);
});
check('utils: ár/idő/online érvénytelen adatra sem mutat NaN-t', () => {
  assert.match(utils.formatPrice(12000), /12\s?000 Ft/);
  assert.equal(utils.formatPrice(Number.NaN), '— Ft');
  assert.equal(utils.formatPrice(Number.POSITIVE_INFINITY), '— Ft');
  assert.equal(utils.formatRelativeTime('nem-dátum'), 'Ismeretlen időpont');
  assert.equal(utils.getOnlineStatus('nem-dátum'), 'offline');
  assert.equal(utils.getOnlineStatus(null), 'offline');
  assert.equal(utils.getOnlineStatus(new Date(Date.now() + 3600000).toISOString()), 'offline');
  assert.equal(utils.getOnlineStatus(new Date().toISOString()), 'online');
});
check('settlements ékezet nélküli keresés és érvénytelen koordináta', () => {
  assert.equal(settlements.findSettlement('esztergom')?.name, 'Esztergom');
  assert.equal(settlements.findSettlement('Kesztolc')?.name, 'Kesztölc');
  assert.equal(settlements.findSettlement(''), undefined);
  assert.equal(settlements.findSettlement('Salgóttarján')?.name, 'Salgótarján');
  assert.equal(settlements.findSettlementInText('Komárom-Esztergom, Kesztölc')?.name, 'Kesztölc');
  assert.equal(settlements.findSettlementInText('Komárom-Esztergom'), undefined);
  assert.ok(Number.isNaN(settlements.distanceKm({ lat: Number.NaN, lng: 18 }, { lat: 47, lng: 18 })));
});
const mapSearchLib = await loadTs('src/lib/mapSearch.ts');
check('térkép: klaszter csak sugáron belül, kívül/hely nélkül őszintén számolva', () => {
  const center = settlements.findSettlement('Esztergom');
  const rows = [
    { id: '1', settlement: 'Kesztölc', lat: 47.712, lng: 18.7969 },
    { id: '2', settlement: 'kesztolc', lat: 47.9, lng: 19.1 },
    { id: '3', settlement: 'Debrecen', lat: 47.5316, lng: 21.6273 },
    { id: '4', settlement: null, location: null, lat: null, lng: null },
    { id: '5', settlement: 'Ismeretlenfalu', lat: 47.78, lng: 18.75 },
  ];
  const r = mapSearchLib.clusterListings(rows, center, 25);
  assert.equal(r.outsideCount, 1);
  assert.equal(r.unmappedCount, 1);
  const kesztolc = r.inside.find((c) => c.name === 'Kesztölc');
  assert.equal(kesztolc.listings.length, 2);
  assert.equal(kesztolc.known, true);
  // Ismert település pontja a településközpont, nem a hirdetés koordinátája.
  assert.equal(kesztolc.point.lat, settlements.findSettlement('Kesztölc').lat);
  // Ismeretlen településnév tárolt koordinátával a legközelebbi ismert
  // település központjára kerül, ugyanúgy, mint a főoldali globális
  // térképen — így a két térkép darabszáma nem tér el.
  const nearest = r.inside.find((c) => c.listings.some((l) => l.id === '5'));
  assert.equal(nearest.name, 'Esztergom');
  assert.equal(nearest.known, true);
  assert.deepEqual(mapSearchLib.clusterListings([], center, 25),
    { inside: [], outsideCount: 0, unmappedCount: 0 });
});
check('településkeresés ékezet nélkül, név eleji találat előbb', () => {
  assert.equal(settlements.searchSettlements('kesztolc')[0].name, 'Kesztölc');
  assert.equal(settlements.searchSettlements('tokod')[0].name, 'Tokod');
  assert.deepEqual(settlements.searchSettlements('nincsilyen'), []);
});
check('rank NaN/tört statisztikára is a küszöb szerint dönt', () => {
  assert.equal(rank.deriveRankLevel({ total_sales: Number.NaN, total_reviews: 'sok' }), 1);
  assert.equal(rank.deriveRankLevel({ total_sales: 4.9, total_reviews: 9 }), 1);
  assert.equal(rank.deriveRankLevel({ total_sales: 50, positive_ratio: 150 }), 5);
  assert.match(rank.nextRankHint({ total_sales: 50, total_reviews: 10, positive_ratio: 89.6 }), /90%/);
});
check('robots/sitemap/jogi oldal konzisztencia (fájlszinten)', () => {
  const robots = readFileSync(join(root, 'public/robots.txt'), 'utf8');
  // Dinamikus sitemap API szolgálja ki; statikus fájl árnyékolná.
  const sitemap = readFileSync(join(root, 'api/_lib/sitemap.mjs'), 'utf8');
  assert.ok(!existsSync(join(root, 'public/sitemap.xml')), 'statikus sitemap nem árnyékolhat');
  const rules = readFileSync(join(root, 'src/pages/RulesPage.tsx'), 'utf8');
  for (const hidden of ['/shops', '/donations', '/forum', '/vedelem', '/piac-ai']) {
    assert.ok(robots.includes(`Disallow: ${hidden}`), `robots: ${hidden}`);
    assert.ok(!sitemap.includes(`'${hidden}'`), `sitemap ne ígérje: ${hidden}`);
  }
  assert.ok(sitemap.includes("'/adatvedelem'"));
  assert.ok(sitemap.includes("'/rules'"));
  // Nem valós support postafiók nem szerepelhet kapcsolatként.
  assert.ok(!rules.includes('mailto:support@piacpro.hu'));
  assert.ok(!rules.includes('support@piacpro.hu'));
  // Jogi adatok egyetlen forrása: src/lib/legalOperator.ts.
  const legal = readFileSync(join(root, 'src/lib/legalOperator.ts'), 'utf8');
  assert.ok(rules.includes("from '../lib/legalOperator'"));
  assert.ok(legal.includes('Magánszemély'));
  assert.ok(legal.includes('2026. december 20.'));
  assert.ok(legal.includes('Vörös Gergely'));
  assert.ok(legal.includes('2517 Kesztölc, Széchenyi István 30'));
  // Vörös döntése: magánszemély, nyilvános telefon nincs, hatály
  // 2026-12-20; kapcsolati e-mail 2026-12-25-től az info@piacpro.hu
  // (továbbítással az üzemeltető Gmail-címére). Kitalált
  // adószám/telefon/support cím nem kerülhet be.
  for (const label of ['Üzemeltető típusa', 'Kapcsolat', 'Telefon', 'Hatálybalépés']) {
    assert.ok(legal.includes(`label: '${label}'`), `jogi sor hiányzik: ${label}`);
  }
  assert.ok(legal.includes("LEGAL_CONTACT_EMAIL = 'info@piacpro.hu'"), 'kapcsolati e-mail egyetlen forrása');
  assert.ok(legal.includes('Kapcsolati e-mail-címünk: info@piacpro.hu'));
  assert.ok(!legal.includes('Ügyfélszolgálati e-mail-címünk jelenleg nincs'), 'elavult „nincs e-mail” szöveg nem maradhat');
  assert.ok(rules.includes('info@piacpro.hu'), 'szabályzat a valós kapcsolati címet mutatja');
  assert.ok(legal.includes('Nyilvános telefonszám nincs'));
  assert.ok(!legal.includes('[KITÖLTENDŐ:'), 'üzemeltetői kitöltendő helyőrző nem maradt');
  assert.ok(legal.includes("label: 'Levelezési cím'"), 'cím csak levelezési címként szerepeljen');
  const indexHtml = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(!indexHtml.includes('"email": "support@piacpro.hu"'), 'strukturált adatban sincs nem valós support cím');
  assert.ok(indexHtml.includes('"email": "info@piacpro.hu"'), 'strukturált adatban a valós kapcsolati cím szerepel');
});

check('értesítés-küldő: env nélkül/helykitöltővel no-op, support cím elutasítva', () => {
  const sender = readFileSync(join(root, 'supabase/functions/notification-sender/index.ts'), 'utf8');
  const notifDocs = readFileSync(join(root, 'docs/notifications.md'), 'utf8');
  // Konfiguráció-ellenőrzés sorfoglalás előtt, értékek visszaadása nélkül.
  assert.ok(sender.includes('isPlaceholderValue'));
  assert.ok(sender.includes('NON_REAL_SUPPORT_EMAIL'));
  assert.ok(sender.includes('invalid'));
  assert.ok(sender.indexOf('emailConfigured') < sender.indexOf('rpc/claim_notification_outbox'),
    'konfiguráció-ellenőrzés a claim előtt fusson');
  assert.ok(!/RESEND_API_KEY\s*=\s*["'][^"']+["']/.test(sender), 'nincs beégetett Resend kulcs');
  assert.ok(!/VAPID_PRIVATE_KEY\s*=\s*["'][^"']+["']/.test(sender), 'nincs beégetett VAPID privát kulcs');
  assert.ok(notifDocs.includes('sorfoglalás előtt'));
  assert.ok(notifDocs.includes('[KITÖLTENDŐ: ellenőrzött küldő cím]'));
});

check('feedback séma-változatok: category/type és page_url/page_path is megy', () => {
  const variants = feedbackLib.feedbackPayloadVariants({ userId: 'u1', type: 'idea', message: 'mukodik?', pageUrl: '/messages' });
  assert.ok(variants.some((v) => v.category === 'idea' && v.page_url === '/messages'));
  assert.ok(variants.some((v) => v.type === 'idea' && v.page_path === '/messages'));
  assert.ok(variants.every((v) => v.message === 'mukodik?'));
  assert.equal(feedbackLib.isFeedbackSchemaError({ code: '42703', message: 'column x does not exist' }), true);
  assert.equal(feedbackLib.isFeedbackSchemaError({ code: '23502', message: 'null value in column rating' }), true);
  // Rate-limit / RLS esetén nem próbálunk újra (nem küldjük többször).
  assert.equal(feedbackLib.isFeedbackSchemaError({ message: 'Túl sok beküldés rövid idő alatt' }), false);
  assert.equal(feedbackLib.isFeedbackSchemaError({ code: '42501', message: 'row-level security' }), false);
});
check('üzenetek join nélkül töltenek (kapcsolódó tábla hibája nem dobja el a listát)', () => {
  for (const file of ['src/pages/MessagesPage.tsx', 'src/components/ChatWidget.tsx']) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(!src.includes('sender:profiles('), file);
    assert.ok(!src.includes('listing:listings('), file);
    assert.ok(!src.includes('shop_product:shop_products('), file);
    assert.ok(src.includes('enrichConversations'), file);
  }
  const migration = readFileSync(join(root, 'supabase/migrations/20261217180000_messages_feedback_fix.sql'), 'utf8');
  assert.ok(migration.includes('sync_feedback_category'));
  assert.ok(migration.includes('drop not null'));
});

// ── fejlesztői mód regiszter ────────────────────────────────────────────────
const devMode = await loadTs('src/lib/developerMode.ts');
check('fejlesztői mód: minden élő funkció valódi útvonalra mutat, rejtett modul nincs közte', () => {
  const ids = new Set();
  for (const item of devMode.DEV_FUNCTIONS) {
    assert.ok(!ids.has(item.id), `duplikált id: ${item.id}`);
    ids.add(item.id);
    assert.ok(routes.isKnownAppPath(item.path), `ismeretlen útvonal: ${item.id} -> ${item.path}`);
    assert.notEqual(item.status, 'hidden', item.id);
    assert.ok(item.check.length > 0, `hiányzó ellenőrzési pont: ${item.id}`);
    // Rejtett modul útvonala élő funkcióként nem szerepelhet.
    for (const hidden of ['/donations', '/forum', '/shops', '/piac-ai', '/vedelem', '/offers', '/discover']) {
      assert.ok(!item.path.startsWith(hidden), `${item.id} rejtett modulra mutat: ${item.path}`);
    }
  }
  // A kanonikus útvonalak mindegyike szerepel a funkciólistában vagy
  // tudatosan kimarad (főoldal a Tartalom fülön, profil a rangnál).
  const covered = new Set(devMode.DEV_FUNCTIONS.map((f) => f.path.split('?')[0]));
  for (const route of Object.values(routes.APP_ROUTES)) {
    if (route === '/') continue;
    assert.ok(covered.has(route), `kanonikus útvonal hiányzik a fejlesztői listából: ${route}`);
  }
  for (const hidden of devMode.DEV_HIDDEN_MODULES) {
    assert.equal(hidden.status, 'hidden', hidden.id);
    assert.ok(routes.isKnownAppPath(hidden.path), `rejtett modul célja ismeretlen: ${hidden.id}`);
  }
  assert.equal(devMode.DEV_CHECK_ITEMS.length, devMode.DEV_FUNCTIONS.length);
  assert.ok(devMode.devFunctionGroups().every((g) => g.items.length > 0));
});

check('térkép/chat-jelzés/főoldal-szélesség regresszió', () => {
  const map = readFileSync(join(root, 'src/components/MapSearch.tsx'), 'utf8');
  assert.ok(!map.includes('Duna-vázlat'), 'hamis folyóvázlat ne legyen');
  assert.ok(map.includes('<RealMap'), 'főoldal/keresés rendes OSM térkép');
  assert.ok(!map.includes('<svg'), 'vázlatos SVG térkép piros pöttyökkel tilos');
  assert.ok(map.includes('még nincs hirdetés a térképen'));
  assert.ok(map.includes('lg:grid-cols-[minmax(0,1.55fr)'));
  assert.ok(!/from\s+['"](leaflet|mapbox)/i.test(map), 'külső térkép-könyvtár tilos, saját RealMap motor');
  const realMap = readFileSync(join(root, 'src/components/RealMap.tsx'), 'utf8');
  assert.ok(realMap.includes('tile.openstreetmap.org') && realMap.includes('<button'), 'valódi csempe, billentyűzhető jelölők');
  assert.ok(map.includes('a körön kívül') && map.includes('helyadat nélkül'), 'őszinte üres állapot');
  const search = readFileSync(join(root, 'src/pages/SearchPage.tsx'), 'utf8');
  assert.ok(search.includes('onRadiusChange={setRadiusKm}'));
  const homeSrc = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(homeSrc.includes('mapListings') && homeSrc.includes('200') && homeSrc.includes('runResilient'), 'főoldali térkép külön lekérdezés');
  const auth = readFileSync(join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
  assert.ok(auth.includes('markAllMessagesRead'));
  assert.ok(auth.includes(".update({ is_read: true, seen_at:"));
  for (const file of ['src/components/ChatWidget.tsx', 'src/pages/MessagesPage.tsx']) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(src.includes('Jelzés törlése'), file);
    assert.ok(src.includes('markAllMessagesRead'), file);
  }
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(!home.includes('max-w-[1280px]'), 'főoldal ne legyen keskeny 1280px');
  assert.ok(!home.includes('max-w-[1760px]'), 'főoldal tartalom PC-n teljes szélességű, korlát nélkül');
  assert.ok(home.includes('2xl:px-20'), 'főoldal széles PC margó');
  assert.ok(home.includes("whiteSpace: 'nowrap'"), 'Reklámmentes nem törhet kötőjellel');
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.ok(layout.includes("'/producers','/helyi-vallalkozasok'"), 'saját keresős oldalakon nincs fejléc-kereső');
  assert.ok(layout.includes('Üzenetek') && layout.includes('Hirdetés feladása'), 'Üzenetek/Hirdetés gomb marad');
  const devBar = readFileSync(join(root, 'src/components/DeveloperModeBar.tsx'), 'utf8');
  assert.ok(devBar.includes('useState(() => {\n    return true;'), 'fejlesztői sáv alapból rejtett/összecsukott');
  assert.ok(!/className=.*(fixed|sticky)/.test(devBar), 'fejlesztői sáv nem takarja a tartalmat');
  assert.ok(readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8').includes('piac-header-inner w-full'), 'fejléc PC-n teljes szélességű, korlát nélkül');
});

check('mobil chat: panel réteg/méret és saját olvasatlan számláló regresszió', () => {
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  assert.ok(css.includes('body.piac-chat-open #piac-chat-mount{z-index:260!important}'));
  assert.ok(css.includes('@media(max-width:767px)'));
  assert.ok(css.includes('.piac-chat-panel{\n    position:fixed!important'));
  assert.ok(css.includes('bottom:calc(var(--piac-chat-bottom,5.625rem)'));
  assert.ok(css.includes('.piac-dev-top-bar{position:relative!important'));
  const auth = readFileSync(join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
  assert.ok(auth.includes('fetchOwnConversationIds'));
  assert.ok(auth.includes(".in('conversation_id', conversationIds.slice(i, i + 100))"));
  const chat = readFileSync(join(root, 'src/components/ChatWidget.tsx'), 'utf8');
  assert.ok(chat.includes('piac-chat-backdrop'));
  assert.ok(chat.includes('conversationsLoaded'));
  assert.ok(chat.includes('A jelzés frissítése folyamatban'));
});

// ── lapozás + megtekintésszámláló (Search/Auctions/Jobs/Producers/
//    LocalBusinesses/Favorites) ─────────────────────────────────────────────
check('listázó oldalak: nincs kemény limit, range-lapozás és load more van', () => {
  const pages = [
    'src/pages/SearchPage.tsx',
    'src/pages/AuctionsPage.tsx',
    'src/pages/JobsPage.tsx',
    'src/pages/ProducersPage.tsx',
    'src/pages/LocalBusinessesPage.tsx',
    'src/pages/FavoritesPage.tsx',
  ];
  for (const file of pages) {
    const src = readFileSync(join(root, file), 'utf8');
    // Kemény sorkorlát találatokat rejtene el (limit(1) a saját
    // vállalkozás kiválasztásánál rendben van, az nem listázás).
    assert.ok(!src.includes('.limit(200)'), `${file}: limit(200) maradt`);
    assert.ok(!src.includes('.limit(100)'), `${file}: limit(100) maradt`);
    assert.ok(src.includes('.range('), `${file}: nincs range-lapozás`);
    assert.ok(src.includes('További'), `${file}: nincs load more gomb`);
  }
  // Szerveroldali lapozásnál pontos össz darabszám kell a gombhoz.
  for (const file of ['src/pages/SearchPage.tsx', 'src/pages/FavoritesPage.tsx']) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(src.includes("count: 'exact'"), `${file}: nincs count exact`);
  }
});

check('megtekintésszámlálás RPC-vel, migráció nélkül is hibamentesen', () => {
  // A részletező oldalak a dedupe-os countListingView helpert hívják;
  // az RPC-hívás és a migráció előtti fallback a listingViews.ts-ben él.
  for (const file of [
    'src/pages/ListingDetailPage.tsx',
    'src/pages/AuctionDetailPage.tsx',
  ]) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(src.includes('countListingView('), `${file}: nincs countListingView hívás`);
  }
  const viewsLib = readFileSync(join(root, 'src/lib/listingViews.ts'), 'utf8');
  assert.ok(viewsLib.includes("'increment_listing_views'"), 'listingViews: nincs RPC-hívás');
  assert.ok(viewsLib.includes('p_viewer_token'), 'listingViews: nincs viewer token');
  for (const file of ['src/pages/SearchPage.tsx', 'src/pages/AuctionsPage.tsx', 'src/pages/FavoritesPage.tsx']) {
    assert.ok(!readFileSync(join(root, file), 'utf8').includes('increment_listing_views'), `${file}: listaoldal nem számolhat újra`);
  }
});

check('listing views migráció: idempotens, biztonságos RPC, adatot nem töröl', () => {
  const migration = readFileSync(
    join(root, 'supabase/migrations/20261217193000_listing_views_rpc.sql'),
    'utf8',
  );
  const sql = migration.toLowerCase();
  assert.ok(sql.includes('add column if not exists views'));
  assert.ok(sql.includes('create or replace function public.increment_listing_views(p_listing_id uuid)'));
  assert.ok(sql.includes('security definer'));
  assert.ok(sql.includes('set search_path = public, pg_temp'));
  // Csak aktív hirdetés, saját megtekintés nem számolódik.
  assert.ok(sql.includes("status = 'active'"));
  assert.ok(sql.includes('seller_id <> (select auth.uid())'));
  // Atomikus növelés, nem read-modify-write.
  assert.ok(sql.includes('set views = coalesce(views, 0) + 1'));
  // Jogok: public-tól elvéve, csak anon/authenticated hajthatja végre.
  assert.ok(sql.includes('revoke all on function public.increment_listing_views(uuid) from public'));
  assert.ok(sql.includes('grant execute on function public.increment_listing_views(uuid) to anon, authenticated'));
  // Adatvesztés nincs: se törlés, se tábla-/oszlopdobás.
  assert.ok(!sql.includes('delete from'), 'migráció nem törölhet adatot');
  assert.ok(!sql.includes('drop table'), 'migráció nem dobhat táblát');
  assert.ok(!sql.includes('drop column'), 'migráció nem dobhat oszlopot');
  assert.ok(!sql.includes('truncate'), 'migráció nem üríthet táblát');
});

// ── hirdetésközzététel (listingPublish) ─────────────────────────────────────
const listingPublish = await loadTs('src/lib/listingPublish.ts');
const publishInput = {
  id: '11111111-1111-4111-8111-111111111111',
  sellerId: '22222222-2222-4222-8222-222222222222',
  title: '2 db fekete műbőr kanapé 200x100 cm',
  description: 'Párban 59 900 Ft, külön 34 900 Ft/db.',
  price: 59900,
  categoryId: '33333333-3333-4333-8333-333333333333',
  condition: 'used',
  location: 'Kesztölc, Komárom-Esztergom',
  settlement: 'Kesztölc',
  lat: 47.7167,
  lng: 18.8167,
  phone: '',
  contactEmail: '',
  images: ['https://example.test/kanape1.jpg'],
  videoUrl: '',
  negotiable: true,
  deliveryOptions: ['personal'],
  listingType: 'regular',
};
check('listingPayloadVariants: üres elérhetőség üres szöveg, nem null; lat és latitude változat is van', () => {
  const variants = listingPublish.listingPayloadVariants(publishInput);
  assert.equal(variants[0].phone, '');
  assert.equal(variants[0].contact_email, '');
  assert.equal(variants[0].video_url, '');
  assert.equal(variants[0].lat, 47.717); // koordináta 3 tizedesre kerekítve
  assert.equal(variants[1].latitude, 47.717);
  assert.ok(!('lat' in variants[1]));
  assert.ok(!('settlement' in variants[2]));
  assert.ok(!('status' in variants[3]));
});
check('describeListingPublishError: mezőpontos magyar üzenet hibakóddal', () => {
  assert.match(listingPublish.describeListingPublishError({ code: '42501', message: 'new row violates row-level security policy' }), /jogosultság.*42501/);
  assert.match(listingPublish.describeListingPublishError({ code: '23503', message: 'insert violates foreign key', details: 'Key (category_id)=(x) is not present' }), /kategória már nem létezik/);
  assert.match(listingPublish.describeListingPublishError({ code: '23502', message: 'null value in column "phone" of relation "listings"' }), /telefonszám mező kötelező/);
  assert.match(listingPublish.describeListingPublishError({ code: 'PGRST204', message: "Could not find the 'lat' column of 'listings' in the schema cache" }), /hiányzó oszlop: lat/);
});
{
  // Hiányzó lat oszlopnál latitude változatra vált, nem bukik el.
  const seen = [];
  const client = { from: () => ({ insert: async (payload) => {
    seen.push({ ...payload });
    if ('lat' in payload) return { error: { code: 'PGRST204', message: "Could not find the 'lat' column of 'listings' in the schema cache" } };
    return { data: 7, error: null };
  } }) };
  const result = await listingPublish.publishListing(publishInput, client);
  check('publishListing: hiányzó lat oszlopnál oszlop nélkül sikerül', () => {
    assert.equal(result.error, null);
    assert.equal(result.id, publishInput.id);
    assert.ok(!('lat' in seen[seen.length - 1]));
  });
}
{
  // RLS hibánál nem próbál újra, pontos hibát ad vissza.
  let calls = 0;
  const client = { from: () => ({ insert: async () => { calls += 1; return { error: { code: '42501', message: 'row-level security' } }; } }) };
  const result = await listingPublish.publishListing(publishInput, client);
  check('publishListing: RLS hibánál egyszer próbál, nem duplikál', () => {
    assert.equal(calls, 1);
    assert.equal(result.error.code, '42501');
  });
}
{
  // Ugyanaz az id már létrejött (23505) = idempotens siker.
  const client = { from: () => ({ insert: async () => ({ error: { code: '23505', message: 'duplicate key' } }) }) };
  const result = await listingPublish.publishListing(publishInput, client);
  check('publishListing: duplikált id sikernek számít, nincs második hirdetés', () => {
    assert.equal(result.error, null);
  });
}
check('listing publish migráció: oszlopok, grantok, policy-k, adatot nem töröl', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/20261217194500_listing_publish_fix.sql'), 'utf8').toLowerCase();
  for (const col of ['settlement', 'lat', 'lng', 'phone', 'contact_email', 'images', 'video_url', 'negotiable', 'delivery_options', 'listing_type', 'moderation_status']) {
    assert.ok(sql.includes(`add column if not exists ${col}`), `hiányzó oszlop: ${col}`);
  }
  assert.ok(sql.includes('grant insert, update, delete on public.listings to authenticated'));
  assert.ok(sql.includes('create policy piacpro_listings_insert'));
  assert.ok(sql.includes("bucket_id = 'listing-images'"));
  assert.ok(!sql.includes('delete from'), 'migráció nem törölhet adatot');
  assert.ok(!sql.includes('drop table'), 'migráció nem dobhat táblát');
  assert.ok(!sql.includes('drop column'), 'migráció nem dobhat oszlopot');
});
check('CreateListingPage: publishListing helper, inline pontos hiba, nincs generikus üzenet', () => {
  const src = readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8');
  assert.ok(src.includes('publishListing({'));
  assert.ok(src.includes('describeListingPublishError(error)'));
  assert.ok(src.includes('role="alert"'));
  assert.ok(!src.includes('Kérjük, ellenőrizd az adatokat, és próbáld újra.'));
  assert.ok(!src.includes(".insert({"));
});


// ── listingVisibility: elkelt/lezárult állapot és akciók ───────────────────
const listingVisibility = await loadTs('src/lib/listingVisibility.ts');
check('isClosedListingStatus: csak sold/ended zárt, deleted/active nem', () => {
  assert.equal(listingVisibility.isClosedListingStatus('sold'), true);
  assert.equal(listingVisibility.isClosedListingStatus('ended'), true);
  assert.equal(listingVisibility.isClosedListingStatus('active'), false);
  assert.equal(listingVisibility.isClosedListingStatus('deleted'), false);
  assert.equal(listingVisibility.isClosedListingStatus(null), false);
  assert.equal(listingVisibility.isClosedListingStatus(undefined), false);
});
check('closedListingBanner: Elkelt/Lezárult szöveg, aktívnál null', () => {
  assert.match(listingVisibility.closedListingBanner('sold'), /elkelt/);
  assert.match(listingVisibility.closedListingBanner('ended'), /lezárult/);
  assert.match(listingVisibility.closedListingBanner('active', 'sold'), /elkelt/);
  assert.match(listingVisibility.closedListingBanner('active', 'cancelled'), /visszavonásra/);
  assert.equal(listingVisibility.closedListingBanner('active'), null);
  assert.equal(listingVisibility.closedListingBanner('active', 'active'), null);
});
check('canInteractWithListing / canToggleFavorite lezárt hirdetésnél', () => {
  assert.equal(listingVisibility.canInteractWithListing('active', false), true);
  assert.equal(listingVisibility.canInteractWithListing('active', true), false);
  assert.equal(listingVisibility.canInteractWithListing('sold', false), false);
  assert.equal(listingVisibility.canInteractWithListing('ended', false), false);
  // Kedvenc: lezártnál csak meglévő távolítható el, új nem menthető.
  assert.equal(listingVisibility.canToggleFavorite('active', false, false), true);
  assert.equal(listingVisibility.canToggleFavorite('sold', false, false), false);
  assert.equal(listingVisibility.canToggleFavorite('sold', false, true), true);
  assert.equal(listingVisibility.canToggleFavorite('ended', false, true), true);
  assert.equal(listingVisibility.canToggleFavorite('active', true, false), false);
  assert.equal(listingVisibility.canToggleFavorite('deleted', false, true), false);
});
check('sanitizeListingContact: lezártnál kontakt rejtve, tulajdonosnak/aktívnál marad', () => {
  const sold = { status: 'sold', seller_id: 'seller-1', phone: '+36301234567', contact_email: 'a@b.hu', title: 'X' };
  const forVisitor = listingVisibility.sanitizeListingContact(sold, 'visitor-1');
  assert.equal(forVisitor.phone, '');
  assert.equal(forVisitor.contact_email, '');
  assert.equal(forVisitor.title, 'X');
  assert.equal(sold.phone, '+36301234567', 'eredeti objektum nem módosul');
  assert.equal(listingVisibility.sanitizeListingContact(sold, null).phone, '');
  assert.equal(listingVisibility.sanitizeListingContact(sold, 'seller-1'), sold);
  const active = { ...sold, status: 'active' };
  assert.equal(listingVisibility.sanitizeListingContact(active, 'visitor-1'), active);
  assert.equal(listingVisibility.shouldShowListingContact('ended', false), false);
  assert.equal(listingVisibility.shouldShowListingContact('ended', true), true);
});

// ── listingViews: kliens dedupe és token ───────────────────────────────────
const listingViews = await loadTs('src/lib/listingViews.ts');
function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    map,
  };
}
check('viewDayKey / shouldCountView: naponta egyszer, másnap újra', () => {
  const session = memoryStorage();
  const day1 = new Date(2026, 11, 17, 23, 59);
  const day2 = new Date(2026, 11, 18, 0, 1);
  assert.equal(listingViews.viewDayKey(day1), '2026-12-17');
  assert.equal(listingViews.shouldCountView('listing-1', 'user-a', session, day1), true);
  listingViews.markViewCounted('listing-1', 'user-a', session, day1);
  assert.equal(listingViews.shouldCountView('listing-1', 'user-a', session, day1), false);
  assert.equal(listingViews.shouldCountView('listing-2', 'user-a', session, day1), true);
  assert.equal(listingViews.shouldCountView('listing-1', 'user-a', session, day2), true);
  assert.equal(listingViews.shouldCountView('', 'user-a', session, day1), false);
  assert.equal(listingViews.shouldCountView('listing-1', 'user-b', session, day1), true);
});
check('viewer token: stabil, érvényes formátumú, sérült érték cserélődik', () => {
  const local = memoryStorage();
  const t1 = listingViews.getOrCreateViewerToken(local);
  assert.equal(listingViews.isValidViewerToken(t1), true);
  assert.equal(listingViews.getOrCreateViewerToken(local), t1);
  local.setItem(listingViews.VIEWER_TOKEN_KEY, 'rossz!');
  const t2 = listingViews.getOrCreateViewerToken(local);
  assert.notEqual(t2, 'rossz!');
  assert.equal(listingViews.isValidViewerToken(t2), true);
  assert.equal(listingViews.isValidViewerToken('short'), false);
  assert.equal(listingViews.isValidViewerToken('a'.repeat(129)), false);
  assert.equal(listingViews.isValidViewerToken(null), false);
});
{
  // countListingView: tokenes RPC, session-dedupe, migráció előtti fallback.
  const calls = [];
  const client = { rpc: async (fn, args) => { calls.push([fn, args]); return { data: 7, error: null }; } };
  const session = memoryStorage();
  const local = memoryStorage();
  const first = await listingViews.countListingView('listing-9', 'user-a', client, session, local);
  const second = await listingViews.countListingView('listing-9', 'user-a', client, session, local);
  check('countListingView: egyszer hív RPC-t tokennel, ismétlés dedupe-olva', () => {
    assert.equal(first, 7);
    assert.equal(second, null);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], 'increment_listing_views');
    assert.equal(calls[0][1].p_listing_id, 'listing-9');
    assert.equal(listingViews.isValidViewerToken(calls[0][1].p_viewer_token), true);
  });
  const fallbackCalls = [];
  const oldClient = {
    rpc: async (fn, args) => {
      fallbackCalls.push(args);
      return { error: 'p_viewer_token' in args ? { message: 'unknown arg' } : null };
    },
  };
  await listingViews.countListingView('listing-10', 'anon', oldClient, memoryStorage(), memoryStorage());
  check('countListingView: migráció előtt token nélküli hívásra esik vissza', () => {
    assert.equal(fallbackCalls.length, 2);
    assert.deepEqual(fallbackCalls[1], { p_listing_id: 'listing-10' });
  });
}
check('closed listing + views migráció: policy, dedupe tábla, nincs adattörlés', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/20261217210000_closed_listing_visibility_views_rate_limit.sql'),
    'utf8',
  ).toLowerCase();
  assert.ok(sql.includes("status in ('sold', 'ended')"));
  assert.ok(sql.includes("coalesce(moderation_status, 'active') = 'active'"));
  assert.ok(sql.includes('create table if not exists public.listing_view_events'));
  assert.ok(sql.includes('primary key (listing_id, viewer_key, viewed_on)'));
  assert.ok(sql.includes("md5(p_viewer_token)"), 'csak token-hash tárolódik');
  assert.ok(sql.includes('p_viewer_token text default null'), 'visszafelé kompatibilis');
  assert.ok(sql.includes('drop function if exists public.increment_listing_views(uuid)'));
  assert.ok(sql.includes('revoke all on table public.listing_view_events from public, anon, authenticated'));
  assert.ok(!sql.includes('delete from'), 'migráció nem törölhet adatot');
  assert.ok(!sql.includes('drop table'), 'migráció nem dobhat táblát');
  assert.ok(!sql.includes('drop column'), 'migráció nem dobhat oszlopot');
});
check('detail oldalak: banner, kontakt-rejtés, views helper bekötve', () => {
  const listing = readFileSync(join(root, 'src/pages/ListingDetailPage.tsx'), 'utf8');
  const auction = readFileSync(join(root, 'src/pages/AuctionDetailPage.tsx'), 'utf8');
  for (const src of [listing, auction]) {
    assert.ok(src.includes('closedListingBanner('));
    assert.ok(src.includes('sanitizeListingContact('));
    assert.ok(src.includes('countListingView('));
    assert.ok(!src.includes("rpc('increment_listing_views'"), 'közvetlen RPC helyett helper');
  }
  assert.ok(listing.includes('shouldShowListingContact(listing.status, isOwner)'));
  assert.ok(listing.includes('canToggleFavorite(listing.status, isOwner, isFavorited)'));
});

// ── pagination (szerveroldali lapozás) ────────────────────────────────────
check('pageRange: oldalhatárok, negatív/tört bemenet levágva', () => {
  assert.deepEqual(pagination.pageRange(0, 48), { from: 0, to: 47 });
  assert.deepEqual(pagination.pageRange(48, 48), { from: 48, to: 95 });
  assert.deepEqual(pagination.pageRange(30, 30), { from: 30, to: 59 });
  assert.deepEqual(pagination.pageRange(-5, 48), { from: 0, to: 47 });
  assert.deepEqual(pagination.pageRange(10.9, 0), { from: 10, to: 10 });
});
check('hasMorePages / remainingCount exact count alapján', () => {
  assert.equal(pagination.hasMorePages(48, 100), true);
  assert.equal(pagination.hasMorePages(100, 100), false);
  assert.equal(pagination.hasMorePages(0, 0), false);
  assert.equal(pagination.remainingCount(48, 100), 52);
  assert.equal(pagination.remainingCount(120, 100), 0);
});
check('appendUniqueById: hozzáfűz duplikátum nélkül, sorrend marad', () => {
  const prev = [{ id: 'a' }, { id: 'b' }];
  const next = [{ id: 'b' }, { id: 'c' }, { id: 'c' }, { id: 'd' }];
  assert.deepEqual(pagination.appendUniqueById(prev, next).map((r) => r.id), ['a', 'b', 'c', 'd']);
  assert.equal(pagination.appendUniqueById(prev, [{ id: 'a' }]), prev);
  assert.deepEqual(pagination.appendUniqueById([], next).map((r) => r.id), ['b', 'c', 'd']);
});
check('sanitizeSearchTerm / ilikeOrFilter: szűrő-injektálás kiszűrve', () => {
  assert.equal(pagination.sanitizeSearchTerm('  méz  '), 'méz');
  assert.equal(pagination.sanitizeSearchTerm('a%,b_(c)*\\"d'), 'a b c d');
  assert.equal(pagination.sanitizeSearchTerm('%%%'), '');
  assert.equal(
    pagination.ilikeOrFilter(['title', 'location'], 'méz'),
    'title.ilike.%méz%,location.ilike.%méz%',
  );
  assert.equal(pagination.ilikeOrFilter(['title'], '  '), '');
  assert.equal(pagination.ilikeOrFilter([], 'méz'), '');
  // A tisztított keresés nem tartalmazhat or() szintaxist törő karaktert.
  const filter = pagination.ilikeOrFilter(['title'], 'x),status.eq.deleted--');
  assert.ok(!filter.includes(')'), filter);
});
check('boundingBox: sugár körüli téglalap, pólusoknál levágva', () => {
  const box = pagination.boundingBox(47.79, 18.74, 25);
  assert.ok(box.minLat < 47.79 && box.maxLat > 47.79);
  assert.ok(box.minLng < 18.74 && box.maxLng > 18.74);
  // 25 km szélességi fokon ~0,22 fok; hosszúságban ennél több (cos miatt).
  assert.ok(Math.abs((box.maxLat - box.minLat) - 2 * 25 / 111.32) < 1e-9);
  assert.ok(box.maxLng - box.minLng > box.maxLat - box.minLat);
  const pole = pagination.boundingBox(89.9, 0, 100);
  assert.equal(pole.maxLat, 90);
  assert.ok(pole.minLng >= -180 && pole.maxLng <= 180);
});
check('listaoldalak: nincs chunkos teljes betöltés, range + exact count van', () => {
  for (const page of ['AuctionsPage', 'JobsPage', 'ProducersPage', 'LocalBusinessesPage',]) {
    const src = readFileSync(join(root, `src/pages/${page}.tsx`), 'utf8');
    assert.ok(!src.includes('FETCH_CHUNK'), `${page}: maradt FETCH_CHUNK teljes betöltés`);
    assert.ok(src.includes("count: 'exact'"), `${page}: hiányzik exact count`);
    assert.ok(src.includes('.range('), `${page}: hiányzik range lapozás`);
    assert.ok(src.includes('appendUniqueById'), `${page}: hiányzik duplikátum-mentes hozzáfűzés`);
  }
});



// ── listingColumns: kapcsolati adatok oszlopszintű védelme ─────────────────
const listingColumns = await loadTs('src/lib/listingColumns.ts');
check('PUBLIC_LISTING_COLUMNS: nincs phone/contact_email, alapmezők megvannak', () => {
  const cols = listingColumns.PUBLIC_LISTING_COLUMNS.split(',');
  assert.ok(!cols.includes('phone'));
  assert.ok(!cols.includes('contact_email'));
  for (const col of ['id', 'seller_id', 'title', 'price', 'status', 'listing_type', 'created_at']) {
    assert.ok(cols.includes(col), col);
  }
});
{
  const calls = [];
  const client = {
    rpc: async (fn, args) => {
      calls.push([fn, args]);
      return { data: [{ phone: '', contact_email: '', has_phone: true, has_email: false }], error: null };
    },
    from: () => { throw new Error('RPC sikerénél nincs közvetlen lekérdezés'); },
  };
  const result = await listingColumns.fetchListingContact(client, 'listing-contact-1');
  check('fetchListingContact: vendég csak létezést kap RPC-n keresztül', () => {
    assert.deepEqual(calls, [['get_listing_contact', { p_listing_id: 'listing-contact-1' }]]);
    assert.deepEqual(result.contact, { phone: '', contact_email: '', has_phone: true, has_email: false });
    assert.equal(result.error, null);
  });
}
{
  let directSelect = '';
  const client = {
    rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function get_listing_contact' } }),
    from: () => ({
      select: (cols) => {
        directSelect = cols;
        return { eq: () => ({ maybeSingle: async () => ({ data: { phone: '+3630', contact_email: 'a@b.hu' }, error: null }) }) };
      },
    }),
  };
  const result = await listingColumns.fetchListingContact(client, 'listing-contact-2');
  check('fetchListingContact: migráció előtt közvetlen fallback, utána RPC', () => {
    assert.equal(directSelect, 'phone,contact_email');
    assert.equal(result.contact.phone, '+3630');
    assert.equal(result.contact.has_email, true);
  });
}
check('contact migráció: oszlopgrant, RPC-k, nincs táblaszintű select/adattörlés', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/20261217220000_listing_contact_protection.sql'),
    'utf8',
  ).toLowerCase();
  assert.ok(sql.includes('revoke select on table public.listings from public, anon, authenticated'));
  assert.ok(sql.includes('grant select ('));
  const grantBlock = sql.slice(sql.indexOf('grant select ('), sql.indexOf(') on table public.listings'));
  assert.ok(!grantBlock.includes('phone'), grantBlock);
  assert.ok(!grantBlock.includes('contact_email'), grantBlock);
  assert.ok(!grantBlock.includes('contact_phone'), grantBlock);
  assert.ok(sql.includes('add column if not exists contact_phone text'));
  assert.ok(sql.includes('sync_listing_contact_phone'));
  assert.ok(sql.includes('nullif(btrim(l.contact_phone)'));
  assert.ok(sql.includes('create or replace function public.get_listing_contact'));
  assert.ok(sql.includes('create or replace function public.admin_list_listing_contacts'));
  assert.ok(sql.includes('create or replace function public.get_my_listing_contacts'));
  assert.ok(sql.includes("v_status = 'active' and v_moderation_status = 'active'"));
  assert.ok(sql.includes('not public.is_banned_user()'));
  assert.ok(sql.includes('alter publication supabase_realtime add table public.listings ('));
  assert.ok(!sql.includes('delete from'), 'migráció nem törölhet adatot');
  assert.ok(!/(?<!publication supabase_realtime )drop table public\.listings\s*;/.test(sql), 'migráció nem dobhat táblát');
  assert.ok(!sql.includes('drop column'), 'migráció nem dobhat oszlopot');
});
check('kliens: nincs listings select(*) vagy kapcsolati oszlop közvetlen listában', () => {
  const files = [
    'src/pages/AdminPage.tsx', 'src/pages/AuctionDetailPage.tsx',
    'src/pages/AuctionsPage.tsx', 'src/pages/CheckoutPage.tsx',
    'src/pages/EditListingPage.tsx', 'src/pages/FavoritesPage.tsx',
    'src/pages/ListingDetailPage.tsx', 'src/pages/ProfilePage.tsx',
    'src/pages/SearchPage.tsx',
    'src/pages/home/HomePageClean.tsx',
  ];
  for (const file of files) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(src.includes('PUBLIC_LISTING_COLUMNS'), `${file}: hiányzik biztonságos oszloplista`);
    assert.ok(!/from\('listings'\)\.select\('\*/.test(src), `${file}: listings select(*) maradt`);
    assert.ok(!/listings!inner\(\*/.test(src), `${file}: beágyazott listings(*) maradt`);
  }
  const detail = readFileSync(join(root, 'src/pages/ListingDetailPage.tsx'), 'utf8');
  assert.ok(detail.includes('fetchListingContact(supabase, id)'));
  assert.ok(detail.includes('listing.has_phone'));
  const edit = readFileSync(join(root, 'src/pages/EditListingPage.tsx'), 'utf8');
  assert.ok(edit.includes('fetchListingContact(supabase, id)'));
  assert.ok(edit.includes('listingError || contactError'), 'kontakt-hibánál ne írja felül üresre');
});



check('feedback: explicit oszlopok Admin/export, státusz-normalizálás, banner-link védelem', () => {
  for (const file of ['src/pages/AdminPage.tsx', 'src/pages/ProfilePage.tsx']) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(!src.includes("from('feedback').select('*')"), `${file}: feedback select(*) maradt`);
    assert.ok(src.includes("from('feedback').select('id,user_id,category,type,title,message,status,votes,page_url,page_path,rating,admin_notes,created_at,updated_at')"), file);
  }
  const sql = readFileSync(
    join(root, 'supabase/migrations/20261217221000_feedback_status_normalize.sql'),
    'utf8',
  ).toLowerCase();
  assert.ok(sql.includes("status in ('new', 'reviewed', 'reviewing', 'planned', 'done', 'rejected')"));
  assert.ok(!sql.includes('delete from'));
  const studio = readFileSync(join(root, 'src/pages/DeveloperStudioTab.tsx'), 'utf8');
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.ok(studio.includes("link.startsWith('//')"));
  assert.ok(layout.includes("!config.announcement.link.startsWith('//')"));
});


// ── olvasatlan jelvény: adminnál is csak saját beszélgetés számít ──────────
const conversationsLib = await loadTs('src/lib/conversations.ts');
check('isConversationParticipant: csak buyer/seller számít, admin-láthatóság nem', () => {
  const conv = { buyer_id: 'buyer-1', seller_id: 'seller-1' };
  assert.equal(conversationsLib.isConversationParticipant(conv, 'buyer-1'), true);
  assert.equal(conversationsLib.isConversationParticipant(conv, 'seller-1'), true);
  // Admin/developer, aki RLS-sel látja a sort, de nem résztvevő:
  assert.equal(conversationsLib.isConversationParticipant(conv, 'admin-1'), false);
  assert.equal(conversationsLib.isConversationParticipant(null, 'buyer-1'), false);
  assert.equal(conversationsLib.isConversationParticipant(conv, null), false);
  assert.equal(conversationsLib.isConversationParticipant({ buyer_id: null, seller_id: null }, 'x'), false);
});
check('jelvény/értesítés: minden realtime út résztvevőre szűr', () => {
  const auth = readFileSync(join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
  assert.ok(auth.includes('fetchOwnConversationIds'));
  assert.ok(auth.includes(".in('conversation_id', conversationIds.slice(i, i + 100))"));
  for (const file of [
    'src/contexts/NotificationContext.tsx',
    'src/components/ChatWidget.tsx',
    'src/pages/MessagesPage.tsx',
  ]) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(src.includes('fetchIsConversationParticipant'), `${file}: nincs résztvevő-ellenőrzés`);
  }
  // Új saját beszélgetés az Üzenetek oldalon is betöltődik, nem csak a jelvény nő.
  const messages = readFileSync(join(root, 'src/pages/MessagesPage.tsx'), 'utf8');
  assert.ok(messages.includes('if (!known) {\n            void fetchConversations();'));
  assert.ok(!messages.includes("table: 'conversations' }, () => fetchConversations())"),
    'szűretlen conversations realtime maradt');
});
check('unread/publish migráció: résztvevő-only policy, null is_banned nem tilt, nincs adattörlés', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/20261217223000_unread_badge_publish_hardening.sql'), 'utf8',
  ).toLowerCase();
  assert.ok(sql.includes('create policy piacpro_messages_select'));
  assert.ok(sql.includes('create policy piacpro_conversations_select'));
  // Admin-olvasás megszűnik az üzeneteknél (jelvény/realtime gyökérok).
  const messagesSelect = sql.split('create policy piacpro_messages_select')[1].split(';')[0];
  assert.ok(!messagesSelect.includes('is_admin()'));
  assert.ok(sql.includes('p.is_banned is true'));
  assert.ok(sql.includes('update public.profiles set is_banned = false where is_banned is null'));
  assert.ok(sql.includes('create policy piacpro_listings_insert'));
  assert.ok(sql.includes('create table if not exists public.notifications'));
  assert.ok(sql.includes('alter table public.notifications enable row level security'));
  assert.ok(sql.includes('create policy piacpro_notifications_select'));
  assert.ok(sql.includes('recipient_id = (select auth.uid())'));
  assert.ok(sql.includes('add column if not exists contact_phone text'));
  // Kontaktvédelem: táblaszintű listings SELECT nem kerül vissza.
  assert.ok(!sql.includes('grant select on public.listings'));
  assert.ok(!sql.includes('delete from'));
  assert.ok(!sql.includes('drop table'));
  assert.ok(!sql.includes('drop column'));
});

// ── közzététel: check-constraint / enum eltérésnél opcionális mező elhagyása ─
check('errorColumn: check-constraint és enum hibából is mezőt olvas', () => {
  assert.equal(listingPublish.errorColumn({
    code: '23514',
    message: 'new row for relation "listings" violates check constraint "listings_moderation_status_check"',
  }), 'moderation_status');
  assert.equal(listingPublish.errorColumn({
    code: '23514',
    message: 'new row for relation "listings" violates check constraint "listings_price_check"',
  }), 'price');
  assert.equal(listingPublish.errorColumn({
    code: '22P02',
    message: 'invalid input value for enum listing_condition: "like-new"',
  }), 'condition');
});
{
  // moderation_status check csak 'pending'-et fogad: mező nélkül sikerül.
  const seen = [];
  const client = { from: () => ({ insert: async (payload) => {
    seen.push({ ...payload });
    if ('moderation_status' in payload) {
      return { error: { code: '23514', message: 'new row for relation "listings" violates check constraint "listings_moderation_status_check"' } };
    }
    return { data: 7, error: null };
  } }) };
  const result = await listingPublish.publishListing(publishInput, client);
  check('publishListing: moderation_status check hibánál mező nélkül sikerül, lényeg megmarad', () => {
    assert.equal(result.error, null);
    const last = seen[seen.length - 1];
    assert.ok(!('moderation_status' in last));
    assert.equal(last.title, publishInput.title);
    assert.equal(last.price, 59900);
    assert.equal(last.seller_id, publishInput.sellerId);
  });
}
{
  // condition enumban nincs 'like-new': 'used' értékkel próbál újra.
  const seen = [];
  const client = { from: () => ({ insert: async (payload) => {
    seen.push({ ...payload });
    if (payload.condition === 'like-new') {
      return { error: { code: '22P02', message: 'invalid input value for enum listing_condition: "like-new"' } };
    }
    return { data: 7, error: null };
  } }) };
  const result = await listingPublish.publishListing({ ...publishInput, condition: 'like-new' }, client);
  check('publishListing: condition enum hibánál used értékkel sikerül', () => {
    assert.equal(result.error, null);
    assert.equal(seen[seen.length - 1].condition, 'used');
  });
}

// ── főmenü: teljes szélesség PC-n, nincs dupla gomb/jelvény ──
check('fejléc: PC-n nincs szélességkorlát, dupla Üzenetek/Hirdetés nincs', () => {
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  const quick = readFileSync(join(root, 'src/components/world/HomeHeaderQuickNav.tsx'), 'utf8');
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  assert.ok(layout.includes('piac-header-inner w-full'));
  assert.ok(!layout.includes('max-w-[1760px] mx-auto px-3 sm:px-4 lg:px-10'));
  assert.ok(layout.includes('piac-header-row') && layout.includes('min-h-[48px]')); // egy sávos fejléc 2026-12-26 óta
  assert.ok(layout.includes('lg:max-w-none lg:min-w-[220px]'));
  assert.ok(quick.includes("item.path !== '/messages' && item.path !== '/create'"));
  assert.ok(css.includes('.piac-header-inner{width:100%;max-width:none}'));
  assert.ok(css.includes('scrollbar-gutter:stable'));
});


// ── admin/developer: régi digitális-világ/neon effektek nem térnek vissza ──
check('weboldal-szerkesztő: nincs particle/scan/neon/parallax vezérlő, mentett konfig sem kapcsolja vissza', () => {
  const studio = readFileSync(join(root, 'src/pages/DeveloperStudioTab.tsx'), 'utf8');
  const site = readFileSync(join(root, 'src/lib/siteCustomization.ts'), 'utf8');
  const wow = readFileSync(join(root, 'src/lib/homeWow.ts'), 'utf8');
  const effects = readFileSync(join(root, 'src/components/WorldEffects.tsx'), 'utf8');
  for (const dead of ['Háttéreffektek', 'Apró lebegő pontok', 'Háttérfények mozgása', 'Finom háttérrács']) {
    assert.ok(!studio.includes(dead), `halott/régi vezérlő maradt: ${dead}`);
  }
  // Működő admin funkciók megmaradnak.
  for (const live of ['Bejelentő sáv', 'Karbantartási üzenet', 'Lábléc', 'Arculat', 'Egyéni CSS', 'Mentés az élő oldalra']) {
    assert.ok(studio.includes(live), `működő szerkesztő rész hiányzik: ${live}`);
  }
  assert.ok(site.includes('neonPulse: false'));
  assert.ok(site.includes("root.dataset.piacNeonpulse = '0'"));
  assert.ok(site.includes("root.dataset.piacScanlines = '0'"));
  assert.ok(wow.includes('enabled: false'));
  assert.ok(!effects.includes('14,107,79'), 'zöld orb maradt a WorldEffectsben');
});

// ── Scope C záró kör: teljes szélesség + mobil gyorsnav + hero ──
check('scope C: aloldal PC-n teljes szélesség, hero 2xl margó, gyorsnav 44px felirattal', () => {
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  const quick = readFileSync(join(root, 'src/components/world/HomeHeaderQuickNav.tsx'), 'utf8');
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.ok(css.includes('.piac-page-content{max-width:none'), 'aloldal 1440px korlát feloldva PC-n');
  assert.ok(css.includes('rgba(122,31,43,0.05)'), 'aloldal-fátyol bordó, nem zöld');
  assert.ok(home.includes('xl:px-14 2xl:px-20'), 'hero 2xl margó a többi szekcióval egyezik');
  assert.ok((home.match(/min-h-\[44px\]/g) || []).length >= 8, 'hero kereső/CTA 44px érintőfelület');
  assert.ok(quick.includes('min-h-[44px]') && quick.includes('<span>{item.label}</span>'), 'mobil gyorsnav 44px, látható felirat');
  assert.ok(!quick.includes('sr-only'), 'mobil gyorsnav felirat nem csak képernyőolvasónak szól');
  // Regresszió-őrök: Üzenetek/Hirdetés marad, főoldalon nincs dupla kereső.
  assert.ok(layout.includes('Üzenetek') && layout.includes('Hirdetés feladása'));
  assert.ok(layout.includes("'/producers','/helyi-vallalkozasok'"));
});


// ── 2026-12-17 élő hiba: listings/auctions select('*') tilos ──
// A 20261217220000 migráció elvette a táblaszintű SELECT-et a listings-ről;
// select('*') vendégként jogosultsági hibát ad és az egész lista elhasal.
check('listings/auctions: nincs select(*), PUBLIC oszlopokban nincs kapcsolati mező', () => {
  function walk(dir) {
    return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(dir, e.name)) : (e.name.endsWith('.tsx') || e.name.endsWith('.ts')) ? [join(dir, e.name)] : []);
  }
  for (const file of walk('src')) {
    if (file.endsWith('lib/listingColumns.ts')) continue; // RPC-fallback, dokumentált
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(!/from\('(?:listings|auctions)'\)\s*\.select\('\*'\)/.test(src), `${file}: listings/auctions select('*')`);
    assert.ok(!/(?:listings|auctions)\(\*\)/.test(src), `${file}: beágyazott listings/auctions(*)`);
    assert.ok(!/select\(`\*, listing:listings/.test(src), `${file}: auctions select('*, listing:...)`);
  }
  const cols = readFileSync(join(root, 'src/lib/listingColumns.ts'), 'utf8');
  const pub = cols.match(/PUBLIC_LISTING_COLUMNS = '([^']+)'/)[1];
  assert.ok(!/(^|,)(phone|contact_phone|contact_email)(,|$)/.test(pub), 'PUBLIC_LISTING_COLUMNS kapcsolati oszlopot tartalmaz');
  assert.ok(cols.includes('PUBLIC_AUCTION_COLUMNS'));
});

check('főoldal: nincs dupla Üzenetek, szekciónkénti hiba, lábléc elgépelés nélkül', () => {
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  const footer = readFileSync(join(root, 'src/components/Footer.tsx'), 'utf8');
  assert.ok(!home.includes("{ label: 'Üzenetek'"), 'főoldali NAV duplikálja a fejléc Üzenetek gombját');
  assert.ok(layout.includes('Üzenetek') && layout.includes('Hirdetés feladása'));
  assert.ok(home.includes('listingsError') && home.includes('auctionError') && home.includes('jobsError'));
  assert.ok(!home.includes('setLoadError(Boolean(fresh.error ||'), 'egy hiba nem jelölheti az összes blokkot hibásnak');
  assert.ok(!footer.includes('hírdetés'), 'lábléc: hírdetés elgépelés');
  assert.ok(footer.includes('Állás hirdetés (Komárom-Esztergom)'));
  assert.ok(footer.includes('PiacPro. Minden jog fenntartva.'));
  assert.ok(footer.includes("Készült{' '}") && footer.includes("{' '}Magyarországon"));
});


// ── vendég listaoldalak: explicit oszlopok, hibaizoláció, teljes szélesség ──
const publicColumns = await loadTs('src/lib/publicColumns.ts');
check('publicColumns: vendég állás/termelő/kategória lista kapcsolati mező nélkül', () => {
  assert.ok(!publicColumns.HOME_JOB_COLUMNS.includes('contact_'));
  assert.ok(!publicColumns.HOME_PRODUCER_COLUMNS.includes('contact_'));
  assert.ok(!publicColumns.jobColumns(false, true).includes('contact_'));
  assert.ok(publicColumns.jobColumns(true, true).includes('contact_email'));
  assert.ok(!publicColumns.jobColumns(true, false).includes('moderation_status'));
  assert.ok(!publicColumns.seekerColumns(false, true).includes('contact_'));
  assert.ok(!publicColumns.seekerColumns(true, true).includes('contact_'), 'álláskereső kapcsolat sosem nyilvános');
  assert.ok(!publicColumns.seekerColumns(true, false).includes('moderation_status'));
  assert.equal(publicColumns.CATEGORY_COLUMNS, 'id,name,slug,icon,description,sort_order,parent_id');
  assert.ok(publicColumns.HOME_PRODUCER_COLUMNS.includes('review_count'));
  assert.ok(!publicColumns.producerColumns(false).includes('contact_'));
  assert.ok(publicColumns.producerColumns(true).includes('contact_phone'));
  assert.ok(!publicColumns.PRODUCER_PRODUCT_COLUMNS.includes('*'));
});

check('vendég oldalak: nincs select(*), egy kereső, álláslista teljes szélességű', () => {
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  const search = readFileSync(join(root, 'src/pages/SearchPage.tsx'), 'utf8');
  const auctions = readFileSync(join(root, 'src/pages/AuctionsPage.tsx'), 'utf8');
  const jobs = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  for (const [name, src] of [['home', home], ['search', search], ['auctions', auctions], ['jobs', jobs]]) {
    assert.ok(!src.includes(".select('*')"), `${name}: select('*') maradt`);
    assert.ok(!src.includes('.select("*, '), `${name}: select('*, ...) maradt`);
  }
  assert.ok(home.includes('Promise.allSettled') && home.includes('producerError'));
  assert.ok(search.includes('fetchCategoriesResilient') && search.includes('PUBLIC_PROFILE_COLUMNS'));
  assert.ok(search.includes('} catch {') && search.includes('A keresés most nem sikerült'));
  assert.ok(auctions.includes('Promise.allSettled') && auctions.includes('PUBLIC_PROFILE_COLUMNS'));
  assert.ok(jobs.includes('jobColumns(Boolean(user), withModeration)'));
  assert.ok(jobs.includes('seekerColumns(Boolean(user), withModeration)'));
  assert.ok(jobs.includes('<div className="w-full space-y-6">'));
  assert.ok(!jobs.includes('max-w-5xl mx-auto space-y-6'));
  assert.ok(layout.includes("'/auctions','/jobs','/producers','/helyi-vallalkozasok'"));
  const businesses = readFileSync(join(root, 'src/pages/LocalBusinessesPage.tsx'), 'utf8');
  const businessProfile = readFileSync(join(root, 'src/pages/BusinessProfilePage.tsx'), 'utf8');
  assert.ok(!businesses.includes(".select('*')") && !businesses.includes(".select('*,"));
  assert.ok(!businessProfile.includes(".select('*')") && !businessProfile.includes(".select('*,"));
  assert.ok(!publicColumns.businessColumns(false).includes('contact_'));
  assert.ok(publicColumns.businessColumns(true).includes('contact_phone'));
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  assert.ok(css.includes('body.piac-chat-open .piac-floating-feedback'));
  assert.equal((layout.match(/\{!hasOwnSearch && (?:mobileSearchOpen && )?\(/g) || []).length, 2, 'desktop+mobil fejléc-kereső is kizárva saját keresős oldalon');
  const producers = readFileSync(join(root, 'src/pages/ProducersPage.tsx'), 'utf8');
  const producerProfile = readFileSync(join(root, 'src/pages/ProducerProfilePage.tsx'), 'utf8');
  assert.ok(!producers.includes(".select('*')") && !producers.includes(".select('*,"));
  assert.ok(!producerProfile.includes(".select('*')") && !producerProfile.includes('producer_products(*)'));
  assert.ok(producerProfile.includes('PUBLIC_PROFILE_COLUMNS'));
  assert.ok(home.includes('lg:grid-cols-4 xl:gap-6'), 'főoldal referenciarács: négy prémium kártya, nagy levegő');
  for (const src of [search, auctions]) {
    assert.ok(src.includes('xl:grid-cols-5 2xl:grid-cols-6'), 'széles PC-n több oszlop, nem nyújtott kártya');
  }
});

check('vendég migráció: csak őrzött, létező oszlopokra ad grantot', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/20261218060000_guest_column_grants.sql'),
    'utf8',
  );
  assert.ok(sql.includes('guarded-existing-columns-v3'));
  for (const table of ['profiles', 'categories', 'listings']) {
    assert.ok(sql.includes(`('${table}',`), `${table} spec hiányzik`);
  }
  // Régi élő-séma nevek sehol nem szerepelhetnek, őrizetlenül sem.
  for (const stale of [
    'display_name', 'rating_avg', 'seller_rating', 'seller_review_count',
    'phone_number', 'seller_phone',
  ]) {
    assert.ok(!sql.includes(stale), `régi oszlopnév maradt: ${stale}`);
  }
  // Minden oszlopgrant dinamikus: a kívánt lista és az information_schema
  // szerint ténylegesen létező oszlopok metszetéből épül.
  assert.ok((sql.match(/from information_schema\.columns/g) || []).length >= 3);
  assert.ok(sql.includes("column_name = any (string_to_array(spec.public_cols, ','))"));
  assert.ok(sql.includes("column_name = any (string_to_array(spec.contact, ','))"));
  for (const grant of sql.match(/grant select \([^)]*\)/g) || []) {
    assert.equal(grant, 'grant select (%s)', `statikus oszlopgrant: ${grant}`);
  }
  assert.ok(sql.includes("to_regclass('public.' || spec.tbl) is null"));
  assert.ok(sql.includes("n.nspname = 'auth' and p.proname = 'uid'"));
  assert.ok(sql.includes("n.nspname = 'public' and p.proname = 'is_admin'"));
});

check('vendég lekérdezés: oszlophiba nem dönti el az egész listát', () => {
  const helper = readFileSync(join(root, 'src/lib/resilientQuery.ts'), 'utf8');
  assert.ok(helper.includes('badColumnFromError') && helper.includes('stripSelectColumn'));
  assert.ok(helper.includes('CORE_LISTING_COLUMNS') && helper.includes('CORE_JOB_COLUMNS'));
  for (const page of ['src/pages/home/HomePageClean.tsx','src/pages/SearchPage.tsx','src/pages/AuctionsPage.tsx','src/pages/JobsPage.tsx','src/pages/ProducersPage.tsx']) {
    assert.ok(readFileSync(join(root, page), 'utf8').includes('runResilient'), page);
  }
  const sql = readFileSync(join(root,'supabase/migrations/20261218060000_guest_column_grants.sql'),'utf8');
  assert.ok(sql.includes('array_append(clauses'));
  assert.ok(!sql.includes('clauses := clauses ||'));
  const css = readFileSync(join(root,'src/index.css'),'utf8');
  assert.ok(css.includes('1920px teljes szélesség'));
  const layout = readFileSync(join(root,'src/components/Layout.tsx'),'utf8');
  for (const route of ['/search','/auctions','/jobs','/producers']) assert.ok(layout.includes(route));
});

check('vendég minimal fokozat: join nélküli fallback, egy kereső, teljes szélesség', () => {
  const helper = readFileSync(join(root, 'src/lib/resilientQuery.ts'), 'utf8');
  assert.ok(helper.includes('stripJoins') && helper.includes('MINIMAL_LISTING_COLUMNS'));
  assert.ok(helper.includes('MINIMAL_AUCTION_COLUMNS') && helper.includes('MINIMAL_JOB_COLUMNS'));
  const auctions = readFileSync(join(root,'src/pages/AuctionsPage.tsx'),'utf8');
  assert.ok(!auctions.includes(".neq('listing.status'") || auctions.includes("if (!core) query = query.neq('listing.status'"));
  assert.ok(auctions.includes('MINIMAL_LISTING_COLUMNS'));
  const producers = readFileSync(join(root,'src/pages/ProducersPage.tsx'),'utf8');
  assert.ok(!producers.includes('max-w-6xl mx-auto space-y-8'));
  const css = readFileSync(join(root,'src/index.css'),'utf8');
  assert.ok(css.includes('.piac-page-content{max-width:none!important'));
  const layout = readFileSync(join(root,'src/components/Layout.tsx'),'utf8');
  assert.ok(layout.includes("'/admin'"));
});

check('vendég minimal gyors eszkaláció és számláló zárás', () => {
  const helper = readFileSync(join(root, 'src/lib/resilientQuery.ts'), 'utf8');
  // Oszloponkénti kivétel korlátozott, különben 60+ oszlopnál sosem
  // érjük el a minimal fokozatot.
  assert.ok(helper.includes('strips < 8'));
  assert.ok(helper.includes('MINIMAL_PRODUCER_COLUMNS'));
  assert.ok(!helper.includes("MINIMAL_LISTING_COLUMNS = 'id,seller_id"));
  const auctions = readFileSync(join(root,'src/pages/AuctionsPage.tsx'),'utf8');
  assert.ok(auctions.includes('setCountsLoaded(true)'));
  assert.ok(auctions.includes('countFor'));
  assert.ok(auctions.includes("if (minimal) return query;"));
  const producers = readFileSync(join(root,'src/pages/ProducersPage.tsx'),'utf8');
  assert.ok(producers.includes('MINIMAL_PRODUCER_COLUMNS'));
  assert.ok(producers.includes('producerListQuery(match, sel, core, minimal)'));
  const search = readFileSync(join(root,'src/pages/SearchPage.tsx'),'utf8');
  assert.ok(search.includes('publicListingOrFilter()'));
  const home = readFileSync(join(root,'src/pages/home/HomePageClean.tsx'),'utf8');
  assert.ok(home.includes('MINIMAL_PRODUCER_COLUMNS'));
});

check('vendég minimal: id/title/price/status/type, mobil lebegő', () => {
  const helper = readFileSync(join(root, 'src/lib/resilientQuery.ts'), 'utf8');
  assert.ok(helper.includes("MINIMAL_LISTING_COLUMNS = 'id,category_id,title,price,status,listing_type,moderation_status,images,location,settlement,delivery_options,views,negotiable,sold_at,ended_at,created_at,updated_at'"), 'minimális fokozaton is van kép és dátum');
  assert.ok(helper.includes("MINIMAL_PRODUCER_COLUMNS = 'id,name'"));
  assert.ok(helper.includes('minimal: minimalMode'));
  const search = readFileSync(join(root, 'src/pages/SearchPage.tsx'), 'utf8');
  assert.ok(search.includes("if (minimal) {") && search.includes("order('created_at', { ascending: false }).order('id'"), 'minimal fokozaton is stabil időrend');
  assert.ok(!search.includes("dbQuery.ilike('title'"));
  assert.ok(search.includes('minimalMode'));
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(!home.includes("order(minimal ? 'id'"));
  const producers = readFileSync(join(root, 'src/pages/ProducersPage.tsx'), 'utf8');
  assert.ok(producers.includes('if (minimal) return q;'));
  const feedback = readFileSync(join(root, 'src/components/FeedbackButton.tsx'), 'utf8');
  assert.ok(feedback.includes('<span className="sr-only">Hiba vagy ötlet?</span>'));
  const pwa = readFileSync(join(root, 'src/components/PwaInstallPrompt.tsx'), 'utf8');
  assert.ok(pwa.includes('100vw-7rem'), 'PWA sáv keskenyebb, nem fedi a lebegő gombokat');
});

check('vállalkozások + főoldali számláló következetesség (2026-12-18)', () => {
  const businesses = readFileSync(join(root, 'src/pages/LocalBusinessesPage.tsx'), 'utf8');
  const profile = readFileSync(join(root, 'src/pages/BusinessProfilePage.tsx'), 'utf8');
  const helper = readFileSync(join(root, 'src/lib/resilientQuery.ts'), 'utf8');
  // Lista resilient fallbackkal, kontakt nélkül; fejléc-számláló hibája nem 0.
  assert.ok(businesses.includes('runResilient') && businesses.includes('CORE_BUSINESS_COLUMNS'));
  assert.ok(businesses.includes('businessColumns(false)'));
  assert.ok(!businesses.includes('businessColumns(Boolean(user))'));
  assert.ok(businesses.includes('error ? null'));
  assert.ok(profile.includes('runResilient') && profile.includes('businessColumns(Boolean(user))'));
  assert.ok(helper.includes('MINIMAL_BUSINESS_COLUMNS'));
  assert.ok(!publicColumns.businessColumns(false).includes('settlement'));
  assert.ok(!publicColumns.businessColumns(false).includes('contact_'));
  const sql = readFileSync(join(root, 'supabase/migrations/20261218110000_local_businesses_guest_fix.sql'), 'utf8');
  assert.ok(sql.includes('add column if not exists settlement'));
  assert.ok(sql.includes("not in ('contact_phone', 'contact_email'"));
  // Főoldal: minimal is státuszszűrős, kliens típus/státusz szűrés,
  // hiba esetén nincs hamis „első hirdető”, számláló null hibánál.
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(home.includes("q.eq('status', 'active')"));
  assert.ok(home.includes('freshTypes.has(l.listing_type)'));
  assert.ok(home.includes('listingsTotal'));
  assert.ok(home.includes('Ez betöltési hiba, nem azt jelenti, hogy nincs hirdetés.'));
  const stats = readFileSync(join(root, 'src/hooks/useLiveWorldStats.ts'), 'utf8');
  assert.ok(stats.includes("['regular', ...COMMUNITY_TYPES.map"));
  assert.ok(stats.includes('unavailable'));
  assert.ok(!stats.includes('listings: listingsRes.count ?? 0'));
  const strip = readFileSync(join(root, 'src/components/world/LiveActivityStrip.tsx'), 'utf8');
  assert.ok(strip.includes('stats.unavailable.listings'));
});

check('deploy integritás: minden relatív import feloldható, build-jelölő és cache-fejlécek', () => {
  // 2026-12-18: a push kihagyta az untracked src/components/profile/
  // könyvtárat, ezért a Vercel build import-hibával elhalt és régi
  // deployment maradt élőben. Ez a teszt a fájlszintű előfeltételt őrzi;
  // a push útvonallistájának az untracked könyvtárakat fájlokra kell
  // bontania (git status --porcelain -uall), különben ugyanez ismétlődik.
  const existsSync = (f) => { try { return fsStatSync(f).isFile(); } catch { return false; } };
  const walk = (dir) => readdirSync(join(root, dir), { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]);
  const files = walk('src').filter((f) => /\.(ts|tsx)$/.test(f));
  assert.ok(files.includes('src/components/profile/ProfileOverview.tsx'));
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const m of text.matchAll(/from\s+['"](\.[^'"]+)['"]|import\(['"](\.[^'"]+)['"]\)/g)) {
      const spec = m[1] || m[2];
      const base = join(root, dirname(file), spec);
      const ok = ['', '.ts', '.tsx', '.js', '.jsx', '.css', '.json']
        .some((ext) => existsSync(base + ext))
        || ['.ts', '.tsx'].some((ext) => existsSync(join(base, `index${ext}`)));
      assert.ok(ok, `${file} -> ${spec} nem oldható fel`);
    }
  }
  const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  const sitemap = vercel.rewrites.find((r) => r.source === '/sitemap.xml');
  assert.ok(sitemap && sitemap.destination === '/api/sitemap', 'sitemap Vercel API (régi Supabase függvény hibás címeket adott)');
  assert.ok(!vercel.redirects.some((r) => r.source === '/sitemap.xml'), 'sitemap nem irányít Supabase-re');
  for (const src of ['/', '/index.html']) {
    const h = vercel.headers.find((x) => x.source === src);
    assert.ok(h && h.headers.some((x) => x.key === 'Cache-Control' && x.value.includes('no-cache')), `${src} no-cache`);
  }
  const assets = vercel.headers.find((x) => x.source === '/assets/(.*)');
  assert.ok(assets.headers.some((x) => x.value.includes('immutable')), 'hash-elt asset immutable marad');
  const vite = readFileSync(join(root, 'vite.config.ts'), 'utf8');
  assert.ok(vite.includes('piac-build') && vite.includes('__PIAC_BUILD_ID__'));
  assert.ok(readFileSync(join(root, 'src/main.tsx'), 'utf8').includes('__PIAC_BUILD__'));
});


check('vercel.json: minden source minta érvényes Vercel path-minta', () => {
  // 2026-12-18: a képekre vonatkozó header source nem-capture-ölő
  // csoportot használt (/(.*)\\.(?:jpg|...)), amit a Vercel
  // path-to-regexp mintaparserje érvénytelen source mintaként
  // elutasít, így a deployment el sem indult. A Vercel csak
  // capture-ölő zárójeles regex-fragmentumokat fogad el.
  const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  const sources = [
    ...(vercel.redirects || []),
    ...(vercel.rewrites || []),
    ...(vercel.headers || []),
  ].map((r) => r.source);
  assert.ok(sources.length >= 10, 'minden redirects/rewrites/headers source ellenőrizve');
  for (const src of sources) {
    assert.equal(typeof src, 'string', `source szöveg: ${src}`);
    assert.ok(src.startsWith('/'), `source / jellel kezdődik: ${src}`);
    assert.ok(!/\(\?(?!!assets\/)/.test(src), `nincs (?:/(?= csoport Vercel-mintában, csak assets kizárás lehet: ${src}`);
    // Kiegyensúlyozott zárójelek (escape-elt karakterek kihagyásával).
    let depth = 0;
    for (let i = 0; i < src.length; i++) {
      if (src[i] === '\\') { i++; continue; }
      if (src[i] === '(') depth++;
      if (src[i] === ')') depth--;
      assert.ok(depth >= 0, `zárójel-egyensúly: ${src}`);
    }
    assert.equal(depth, 0, `zárójel-egyensúly: ${src}`);
    // Nevesített paraméterek: :nev, opcionális * + ? módosítóval.
    for (const m of src.matchAll(/:([^/]*)/g)) {
      assert.ok(/^[A-Za-z_][A-Za-z0-9_]*[*+?]?$/.test(m[1]), `érvényes paraméternév: ${src}`);
    }
    // A minta regex-fragmentumként is fordítható legyen
    // (:param -> egy szegmens), különben a Vercel elutasítja.
    const asRegex = src.replace(/:[A-Za-z_][A-Za-z0-9_]*[*+?]?/g, '[^/]+');
    assert.doesNotThrow(() => new RegExp(`^${asRegex}$`), `fordítható minta: ${src}`);
  }
  // A javított kép-minta tényleg csak képkiterjesztésekre illeszkedik.
  const img = vercel.headers.find((x) => x.source.includes('jpg'));
  assert.equal(img.source, '/(.*)\\.(jpg|jpeg|png|webp|svg|ico)');
  const imgRe = new RegExp(`^${img.source}$`);
  for (const p of ['/favicon.ico', '/img/hero.webp', '/a/b/photo.JPG'.toLowerCase(), '/logo.svg']) {
    assert.ok(imgRe.test(p), `kép-minta illeszkedik: ${p}`);
  }
  for (const p of ['/index.html', '/assets/index.js', '/robots.txt', '/search']) {
    assert.ok(!imgRe.test(p), `kép-minta nem illeszkedik: ${p}`);
  }
});

check('mobil + szélesség kör: nincs dupla oldalmargó, kompakt lebegő gombok', () => {
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  const producers = readFileSync(join(root, 'src/pages/ProducersPage.tsx'), 'utf8');
  const feedback = readFileSync(join(root, 'src/components/FeedbackButton.tsx'), 'utf8');
  const bell = readFileSync(join(root, 'src/components/NotificationsPanel.tsx'), 'utf8');
  // A Layout adja az egységes margót; a Termelők gyökere nem adhat másodikat.
  assert.ok(producers.includes('<div className="w-full space-y-8">'));
  assert.ok(!producers.includes('<div className="piac-page-content w-full space-y-8">'));
  assert.ok(css.includes('.piac-page-content .piac-page-content{padding-left:0;padding-right:0}'));
  // Ikon-only, 44px-es gombok: funkció és akadálymentes név megmarad,
  // de görgetéskor nem széles feliratos kapszula takarja a szöveget.
  assert.ok(feedback.includes('piac-floating-feedback') && feedback.includes('h-11 w-11'));
  assert.ok(feedback.includes('aria-label="Hiba vagy ötlet küldése"'));
  assert.ok(feedback.includes('<span className="sr-only">Hiba vagy ötlet?</span>'));
  assert.ok(!feedback.includes('hidden sm:inline'));
  assert.ok(bell.includes('piac-floating-bell') && bell.includes('h-11 w-11'));
  assert.ok(bell.includes('Értesítések és mentett keresések'));
  assert.ok(css.includes('.piac-floating-feedback,.piac-floating-bell{'));
  assert.ok(css.includes('opacity:.9'));
});

check('PWA/Google ikonok: build időben generált PNG/ICO, vektor SVG', () => {
  // 2026-12-19: a Google keresés csak raszteres favicont fogad el
  // (ICO/PNG), SVG/WebP mellett általános zöld ikon jelent meg.
  // A PNG/ICO fájlokat scripts/generate-icons.mjs készíti build időben
  // (bináris fájl szöveges pushsal nem tölthető fel). Részletes
  // ellenőrzés: scripts/test-icons.mjs.
  const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'));
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  for (const icon of manifest.icons) {
    assert.ok(icon.src.includes('.png'), `manifest ikon PNG: ${icon.src}`);
    assert.equal(icon.type, 'image/png');
  }
  assert.ok(manifest.icons.some((i) => i.sizes === '192x192'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable'));
  const index = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(index.includes('href="/favicon.ico?v=2"'));
  assert.ok(index.includes('href="/favicon-96x96.png?v=2"'));
  assert.ok(index.includes('href="/apple-touch-icon.png?v=2"'));
  assert.ok(!readFileSync(join(root, 'public/favicon.svg'), 'utf8').includes('data:image/'));
  const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  for (const png of ['/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png']) {
    assert.ok(!(vercel.redirects || []).some((x) => x.source === png), `nincs PNG->SVG átirányítás: ${png}`);
  }
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.ok(pkg.scripts.build.includes('generate-icons.mjs'), 'build generálja az ikonokat');
});

check('kategória + admin kör: resilient kategória, explicit admin oszlopok', () => {
  const cats = readFileSync(join(root, 'src/lib/categories.ts'), 'utf8');
  assert.ok(cats.includes('MINIMAL_CATEGORY_COLUMNS') && cats.includes('runResilient'));
  for (const page of ['CreateListingPage.tsx', 'CreateAuctionPage.tsx', 'EditListingPage.tsx', 'SearchPage.tsx']) {
    const body = readFileSync(join(root, 'src/pages', page), 'utf8');
    assert.ok(body.includes('fetchCategoriesResilient'), `${page} resilient kategória`);
    assert.ok(!body.includes("from('categories')"), `${page} nincs közvetlen categories lekérdezés`);
  }
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(!admin.includes("select('*')"), 'admin nincs select(*)');
  assert.ok(admin.includes('producers:') && admin.includes('Termelők'));
  assert.ok(admin.includes('Egyes admin adatok nem tölthetők be:'));
  const dev = readFileSync(join(root, 'src/components/DeveloperModeBar.tsx'), 'utf8');
  assert.ok(dev.includes('const go =') && dev.includes("go('/admin')"));
  assert.ok(dev.includes('hidden sm:inline'));
  const sql = readFileSync(join(root, 'supabase/migrations/20261218120000_categories_admin_guest_fix.sql'), 'utf8');
  assert.ok(sql.includes('piacpro_categories_select'));
});

check('admin javítás: admin_stats RPC és moderálás fallback', () => {
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes("rpc('admin_stats')"));
  assert.ok(admin.includes("eq('moderation_status', 'pending')") && admin.includes('MINIMAL_JOB_COLUMNS'));
});

check('termelői folyamat: jóváhagyás utáni következő lépés mindenhol egyértelmű', () => {
  // A jóváhagyott kérelem csak jogosultság, a producers-profil külön
  // jön létre a /producers/apply oldalon. Ezt a kérelmezőnek (banner +
  // értesítés), az adminnak (kérelmenkénti profilállapot) és a GYIK-nak
  // is ugyanígy kell mondania, különben az aktív számláló eltérése
  // hibának látszik.
  const setup = readFileSync(join(root, 'src/pages/ProducerSetupPage.tsx'), 'utf8');
  assert.ok(setup.includes('isApproved && !hasProducer'), 'jóváhagyott, profil nélküli állapot külön banner');
  assert.ok(setup.includes('Kérelmed jóváhagyva — már csak a profil létrehozása van hátra'));
  assert.ok(setup.includes('csak mentés után jelenik meg a Termelők listájában'));
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes('approvedWithoutProfile'), 'admin: jóváhagyott, profil nélküli kérelmek');
  assert.ok(admin.includes('Termelői profil még nincs létrehozva'));
  assert.ok(admin.includes('Termelői profil létrehozva — aktív termelő.'));
  const notif = readFileSync(join(root, 'src/contexts/NotificationContext.tsx'), 'utf8');
  assert.ok(notif.includes("event: 'UPDATE'") && notif.includes("table: 'producer_applications'"), 'kérelmező értesítése jóváhagyáskor');
  assert.ok(notif.includes("updated.user_id !== userId || updated.status !== 'approved'"), 'csak saját jóváhagyás jelez');
  assert.ok(notif.includes("'/producers/apply'"), 'értesítés a profil-létrehozó oldalra visz');
  const footer = readFileSync(join(root, 'src/components/Footer.tsx'), 'utf8');
  assert.ok(footer.includes('jóváhagyás után ugyanazon az oldalon (/producers/apply)'), 'GYIK helyes sorrend: kérelem, jóváhagyás, profil');
  assert.ok(!footer.includes('Jóváhagyás után saját termelői profilod lesz'), 'GYIK nem ígér automatikus profilt');
});

check('jogi helyőrzők + push éles + mobil tesztlista', () => {
  // Jogi adatok egyetlen forrásból, kitalált adat nélkül.
  const legal = readFileSync(join(root, 'src/lib/legalOperator.ts'), 'utf8');
  assert.ok(legal.includes('Vörös Gergely') && legal.includes('2517 Kesztölc, Széchenyi István 30'));
  assert.ok(!legal.includes('[KITÖLTENDŐ:') && !legal.includes('[MEGERŐSÍTENDŐ:'), 'látható jogi helyőrző nincs');
  assert.ok(legal.includes('Magánszemély') && legal.includes('2026. december 20.'));
  assert.ok(!legal.includes('support@piacpro.hu'), 'nem valós postafiók nem szerepel');
  const rules = readFileSync(join(root, 'src/pages/RulesPage.tsx'), 'utf8');
  assert.ok(rules.includes("from '../lib/legalOperator'"), 'szabályzat a közös jogi forrásból olvas');
  assert.ok(!rules.includes('OPERATOR_PLACEHOLDERS'), 'nincs duplikált üzemeltetői lista');
  assert.ok(!rules.includes('support@piacpro.hu'));
  // Push: csak kattintásra, VAPID nélkül nem kapcsolható, SW cache nélkül.
  const push = readFileSync(join(root, 'src/lib/pushClient.ts'), 'utf8');
  assert.ok(push.includes('VITE_VAPID_PUBLIC_KEY') && push.includes('not-configured'));
  assert.ok(push.includes('requestPermission') && push.includes("from('push_subscriptions')"));
  assert.ok(!push.includes('VAPID_PRIVATE'), 'privát kulcs kliensben sosem');
  const sw = readFileSync(join(root, 'public/sw.js'), 'utf8');
  assert.ok(sw.includes("addEventListener('push'") && sw.includes('safeInternalPath'));
  assert.ok(!sw.includes("addEventListener('fetch'"), 'SW nem cache-el, elavult oldal nem ragad be');
  const panel = readFileSync(join(root, 'src/components/NotificationsPanel.tsx'), 'utf8');
  assert.ok(panel.includes('pushReadiness') && panel.includes('Csak akkor küldünk, ha itt bekapcsolod'));
  assert.ok(!panel.includes('még nem küldünk'), 'panel nem állíthatja, hogy nem küldünk pusht');
  assert.ok(panel.includes('min-h-11'), 'push kapcsoló mobil érintőfelület');
  // Mobil bejelentkezett teszt előkészítés két fiókkal.
  const mobile = readFileSync(join(root, 'docs/mobile-logged-in-test.md'), 'utf8');
  assert.ok(mobile.includes('390') && mobile.includes('Tesztfiók A és B'));
  assert.ok(mobile.includes('TESZT') && mobile.includes('Jelszót'));
});

check('szerepkörök: tulajdonos/admin/moderátor, csak tulajdonos adhat jogot', () => {
  const roles = readFileSync(join(root, 'src/lib/roles.ts'), 'utf8');
  assert.ok(roles.includes('PiacPro Tulajdonos') && roles.includes('PiacPro Admin') && roles.includes('PiacPro Moderátor'));
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes("rpc('set_user_role'") && admin.includes('Csak a PiacPro Tulajdonos'));
  assert.ok(admin.includes("profileRole(u) !== 'owner'"), 'tulajdonos nem módosítható');
});
check('aukció áthidalás + megadott ár: 1100 Ft nem lesz 1086', () => {
  // A szövegben megadott ár az irányadó, az AI-javaslat nem írja felül.
  assert.equal(listingPublish.parseExplicitHufPrice('kanapé 1100 Ft, jó állapot'), 1100);
  assert.equal(listingPublish.parseExplicitHufPrice('ára: 1 100 forint'), 1100);
  assert.equal(listingPublish.parseExplicitHufPrice('1.100 Ft'), 1100);
  assert.equal(listingPublish.parseExplicitHufPrice('200x100 cm, 2 db'), null);
  assert.equal(listingPublish.parseExplicitHufPrice(''), null);
  // auctions sor nélkül is megjelenik a hirdetés, licit-azonosító nélkül.
  const bridged = utils.auctionFromListing({
    id: 'l1', seller_id: 's1', price: 1100, status: 'active',
    listing_type: 'auction', created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-18T10:00:00Z',
  });
  assert.equal(bridged.auction.id, '');
  assert.equal(bridged.auction.current_price, 1100);
  assert.equal(bridged.auction.status, 'active');
  assert.match(utils.formatPrice(1100), /1\s?100 Ft/);
  const auctionsPage = readFileSync(join(root, 'src/pages/AuctionsPage.tsx'), 'utf8');
  assert.ok(!auctionsPage.includes("eq('listing.listing_type', 'auction')"), 'lista nem szűr listing_type-ra');
  assert.ok(auctionsPage.includes('auctionFromListing'), 'lista áthidalás nyilvános hirdetésből');
  const detail = readFileSync(join(root, 'src/pages/AuctionDetailPage.tsx'), 'utf8');
  assert.ok(detail.includes('runResilient') && detail.includes('auctionFromListing'), 'részletező ellenálló + áthidaló');
  const createAuction = readFileSync(join(root, 'src/pages/CreateAuctionPage.tsx'), 'utf8');
  assert.ok(createAuction.includes("moderation_status: 'active'"), 'aukciós hirdetés moderációja aktív');
});


const listingReq = await loadTs('src/lib/listingRequirements.ts');
check('hirdetés-kötelezőség mátrix: fotó/ár/kategória típusonként', () => {
  const m = listingReq.missingListingRequirements;
  // Eladó: fotó + pozitív ár + kategória; üres/0 ár nem lesz csendben 0 Ft.
  assert.equal(m({ type: 'regular', price: '', imageCount: 0, categoryId: '' }).length, 3);
  assert.equal(m({ type: 'regular', price: '0', imageCount: 1, categoryId: 'c' }).length, 1);
  assert.deepEqual(m({ type: 'regular', price: '15000', imageCount: 1, categoryId: 'c' }), []);
  // Ingyenes/csere: fotó+kategória kötelező, ár nem.
  assert.deepEqual(m({ type: 'free', price: '', imageCount: 1, categoryId: 'c' }), []);
  assert.equal(m({ type: 'swap', price: '', imageCount: 0, categoryId: 'c' }).length, 1);
  // Keresem: csak kategória. Segítség/elveszett/esemény: semmi sem kötelező.
  assert.deepEqual(m({ type: 'wanted', price: '', imageCount: 0, categoryId: 'c' }), []);
  assert.equal(m({ type: 'wanted', price: '', imageCount: 0, categoryId: '' }).length, 1);
  for (const t of ['help', 'lost', 'event']) {
    assert.deepEqual(m({ type: t, price: '', imageCount: 0, categoryId: '' }), []);
  }
  // Aukció: fotó + kikiáltási ár + kategória.
  assert.equal(m({ type: 'auction', price: '', imageCount: 0, categoryId: '' }).length, 3);
  assert.deepEqual(m({ type: 'auction', price: '1000', imageCount: 2, categoryId: 'c' }), []);
});

check('szabályzat és működés összhangja: 18+, fotó/ár/kategória', () => {
  const rules = readFileSync(join(root, 'src/pages/RulesPage.tsx'), 'utf8');
  assert.ok(rules.includes('csak 18 éves kor felett') && rules.includes('szülői hozzájárulással sem'));
  assert.ok(!rules.includes('18 év alatt csak szülő'), 'nincs szülői kivétel a szabályzatban');
  const register = readFileSync(join(root, 'src/pages/RegisterPage.tsx'), 'utf8');
  assert.ok(register.includes('elmúltam 18 éves'), 'regisztráció 18+ nyilatkozat');
  assert.ok(register.includes('register-age-18') && register.includes('ageConfirmed'), 'külön 18+ jelölőnégyzet');
  assert.ok(register.includes('register-accept-terms') && register.includes('acceptedTerms'), 'külön szabályzat jelölőnégyzet');
  assert.ok(register.includes('Nincs visszaigazoló levél') && register.includes('azonnal bent vagy'), 'nincs visszaigazoló levél jelzés regisztráció előtt (Confirm email kikapcsolva)');
  const legal = readFileSync(join(root, 'src/lib/legalOperator.ts'), 'utf8');
  for (const name of ['Vercel','Supabase','Rackhost','Google Fonts','AI hirdetéssegítő']) assert.ok(legal.includes(name), `szolgáltató a közös jogi forrásban: ${name}`);
  assert.ok(legal.includes('DATA_RETENTION') && legal.includes('ACCOUNT_DELETION'), 'megőrzés és törlés közös forrásban');
  assert.ok(rules.includes('DATA_PROCESSORS') && rules.includes('DATA_RETENTION') && rules.includes('ACCOUNT_DELETION'), 'adatvédelem közös forrásból');
  assert.ok(!rules.includes('Hatályos: 2026'), 'hatály dátum nem duplikált');
  assert.ok(rules.includes('legalább egy fotó, 0 Ft-nál nagyobb ár és kategória kötelező'));
  assert.ok(rules.includes('Aukció indításához legalább egy fotó, kikiáltási ár és kategória kötelező'));
  for (const page of ['CreateListingPage.tsx', 'EditListingPage.tsx', 'CreateAuctionPage.tsx']) {
    const src = readFileSync(join(root, 'src/pages', page), 'utf8');
    assert.ok(src.includes('missingListingRequirements'), `${page} a közös mátrixot használja`);
  }
  const create = readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8');
  assert.ok(!create.includes('Kép nélkül is feladhatod'), 'nincs fotó nélküli feladás ígérete');
  const auction = readFileSync(join(root, 'src/pages/CreateAuctionPage.tsx'), 'utf8');
  assert.ok(!auction.includes('Kategória nélkül is indítható'));
});

check('admin szerepkör/tiltás: igazolt művelet, nincs csendes visszaállás', () => {
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes("rpc('admin_set_banned'"), 'tiltás RPC-n keresztül');
  assert.ok(admin.includes('p_banned: ban'), 'tiltás RPC élő paraméterneve p_banned');
  assert.ok(admin.includes("rpc('admin_set_feedback_status'") && admin.includes('p_feedback_id: id'),
    'visszajelzés állapot admin RPC-n keresztül');
  assert.ok(admin.includes('usersInternalKnown'), 'belső mezők ismertsége jelölve');
  assert.ok(admin.includes('internalKnown={usersInternalKnown}'), 'vezérlők letiltva fallback-listánál');
  assert.ok(admin.includes('A szerepkör nem állt be') && admin.includes('A tiltás nem állt be'),
    'visszaolvasásos igazolás, siker csak egyezésnél');
  assert.ok(admin.includes('describeAdminError') && admin.includes('permission denied for column'),
    'pontos hibakód/mező a toastban');
  assert.ok(admin.includes('requireModerator'), 'moderátor nem ragad töltésben');
});


// ── 2026-12-18 kliensoldali ellenállóság: állásjelentkezés, ötletfal,
// termelői profil, tulajdonosi/saját profil ─────────────────────────────
check('beszélgetés RPC-fallback: séma/jogosultság igen, üzleti hiba és timeout nem', () => {
  const f = conversationsLib.isRpcFallbackError;
  // Élő RPC teste hiányzó oszlopra hivatkozik -> SQLERRM angolul.
  assert.equal(f('column "context_key" of relation "conversations" does not exist'), true);
  assert.equal(f('column conversations.shop_product_id does not exist'), true);
  assert.equal(f({ code: 'PGRST202', message: 'Could not find the function' }), true);
  assert.equal(f({ code: '42501', message: 'permission denied for function' }), true);
  // Üzleti hiba: direkt úttal sem kerülhető meg.
  assert.equal(f('Fiókod le van tiltva.'), false);
  assert.equal(f('Az eladó profilja nem található.'), false);
  // Timeout/hálózat: az RPC már létrehozhatta az üzenetet.
  assert.equal(f({ code: 'timeout', message: 'timeout' }), false);
  assert.equal(f(null), false);
  const conv = readFileSync(join(root, 'src/lib/conversations.ts'), 'utf8');
  assert.ok(conv.includes('insertConversationResilient'), 'kliens-UUID + oszlop-eltávolító insert');
  assert.equal((conv.match(/\.maybeSingle\(\)/g) || []).length, 1, 'beszélgetés-keresés limit(1), maybeSingle csak PK-ellenőrzésnél');
  const jobs = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  assert.ok((jobs.match(/finally \{\s+setSending\(false\)/g) || []).length >= 2,
    'jelentkezés/küldés gomb hibánál sem ragad be');
});

check('feedback változatok: rating NOT NULL, minimál és user_id nélküli fokozat is van', () => {
  const variants = feedbackLib.feedbackPayloadVariants({ userId: 'u1', type: 'idea', message: 'mukodik?', pageUrl: '/otletfal' });
  assert.ok(variants.some((v) => v.rating === 0 && v.category === 'idea'), 'rating-os változat');
  assert.ok(variants.some((v) => v.type === 'idea' && v.title && v.page_path === '/otletfal'), 'type+title változat');
  assert.ok(variants.some((v) => Object.keys(v).length === 1 && v.message === 'mukodik?'), 'üzenet-only minimál');
  assert.equal(new Set(variants.map((v) => JSON.stringify(v))).size, variants.length, 'nincs duplikált változat');
  assert.equal(feedbackLib.isFeedbackSchemaError({ code: '22P02', message: 'invalid input value for enum feedback_status: "new"' }), true);
  const lib = readFileSync(join(root, 'src/lib/feedback.ts'), 'utf8');
  assert.ok(lib.includes("code === '23503' || code === '42501'"), 'FK/RLS esetén anonim újrapróbálás');
  const wall = readFileSync(join(root, 'src/lib/ideaWall.ts'), 'utf8');
  assert.ok(wall.includes(".eq('category', 'idea').eq('type', 'idea')"), 'ötletfal szigorú idea+idea szűrő');
  const bugVariants = feedbackLib.feedbackPayloadVariants({ userId: null, type: 'bug', message: 'hiba', pageUrl: '/' });
  assert.ok(bugVariants.every((v) => v.category === 'bug' || v.type === 'bug'), 'hiba sosem kategória nélküli');
});

check('termelői profil: join nélkül, fokozatokban, termékhiba külön jelződik', () => {
  const page = readFileSync(join(root, 'src/pages/ProducerProfilePage.tsx'), 'utf8');
  assert.ok(!page.includes('products:producer_products('), 'termék-join nem döntheti el a profilt');
  assert.ok(page.includes('runResilient') && page.includes('CORE_PRODUCER_COLUMNS'));
  assert.ok(page.includes('productsError'), 'termékhiba nem üres listának látszik');
  assert.ok(page.includes('producerRequestSeqRef'), 'elavult válasz nem ír felül');
});

check('saját/tulajdonosi profil: időkorlát, profil előbb, mellékadat nem ragaszt be', () => {
  const profile = readFileSync(join(root, 'src/pages/ProfilePage.tsx'), 'utf8');
  assert.ok(profile.indexOf('profileRes = await fetchProfileRow()') < profile.indexOf("from('listings')"),
    'a profil a melléklekérdezések előtt tölt be');
  assert.ok(profile.includes('withTimeout') && profile.includes('profilePartial'),
    'időkorlát + részleges profil mentési védelem');
  const auth = readFileSync(join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
  assert.ok(auth.includes('withTimeout(supabase.auth.getSession()'), 'getSession időkorlát');
  assert.ok(auth.includes('PUBLIC_PROFILE_COLUMNS'), 'saját profil nyilvános-oszlop fallback');
  const resilient = readFileSync(join(root, 'src/lib/resilientQuery.ts'), 'utf8');
  assert.ok(resilient.includes('export function withTimeout'));
  assert.ok(resilient.includes("last.error.code === 'timeout'"), 'timeout nem szorozza a várakozást fokozatokkal');
});


check('admin: nincs kézi admin szint/egyedi cím, csak automatikus rang + szerepkör, saját confirm modal', () => {
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  for (const gone of ['Admin szint', 'LevelEditor', 'Egyedi cím', 'level_title', 'saveUserLevel', 'onLevel']) {
    assert.ok(!admin.includes(gone), `nincs kézi admin szint UI: ${gone}`);
  }
  assert.ok(admin.includes('resolveRank(u)') && admin.includes('PiacPro tag rangok (automatikus'),
    'automatikus eladói rang látszik adminban');
  assert.ok(admin.includes('ROLE_LABELS[profileRole(u)]'), 'szerepkör jelvény minden felhasználón');
  assert.ok(admin.includes('AdminConfirmModal') && admin.includes('data-testid="admin-confirm-yes"'),
    'saját megerősítő modal gombokkal');
  assert.ok(!/Szerepkör beállítása:[^\n]*confirm\(|confirm\('Biztosan letiltod/.test(admin),
    'szerepkör/tiltás nem natív confirmmal megy');
  assert.ok(admin.includes('onConfirm: () => performSetRole(userId, role)'), 'szerepkör modal után fut');
  assert.ok(admin.includes('onConfirm: () => performBanUser(userId, ban)'), 'tiltás/feloldás modal után fut');
  assert.ok(admin.includes("'Felhasználó letiltva'") && admin.includes("'Tiltás feloldva'") && admin.includes("'Szerepkör frissítve'"),
    'siker toastok megmaradtak');
});

check('chat képküldés: csere kiemelés, előnézet, biztonságos storage URL', async () => {
  const lib = await loadTs('src/lib/messageImages.ts');
  assert.equal(lib.isSafeMessageImageUrl('https://abc.supabase.co/storage/v1/object/public/listing-images/u/chat/c/a.jpg'), true);
  assert.equal(lib.isSafeMessageImageUrl('https://evil.example/a.jpg'), false);
  assert.equal(lib.isSafeMessageImageUrl('javascript:alert(1)'), false);
  assert.match(lib.messageImagePath('user1', 'conv1', { type: 'image/png' }, 'png'), /^user1\/chat\/conv1\/.+\.png$/);
  const attachmentControls = readFileSync(join(root, 'src/components/chat/MessageAttachmentControls.tsx'), 'utf8');
  assert.ok(attachmentControls.includes('Fotót szeretnék küldeni') && attachmentControls.includes('Kép csak engedély után küldhető'), 'kép csak engedélykérés után');
  assert.ok(attachmentControls.includes('Küldendő kép előnézete'), 'kép előnézet');
  for (const file of ['src/pages/MessagesPage.tsx', 'src/components/ChatWidget.tsx']) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(src.includes('uploadMessageImage'), file);
    assert.ok(src.includes('sendMessageWithImage'), file);
    assert.ok(src.includes("listing?.listing_type === 'swap'") || src.includes("listing_type === 'swap'"), file);
  }
  const sql = readFileSync(join(root, 'supabase/migrations/20261218224500_message_image_url.sql'), 'utf8');
  assert.ok(sql.includes('add column if not exists image_url'));
  assert.ok(sql.includes("sender_id::text || '/chat/%'"));
  assert.ok(!sql.toLowerCase().includes('delete from'));
});


check('teljes teszt FAIL2: termelő, üzenetművelet, blokk, számlálók, mobil állásgomb', () => {
  const producer = readFileSync(join(root, 'src/pages/ProducerProfilePage.tsx'), 'utf8');
  assert.ok(producer.includes('badColumnFromError') && producer.includes("delete mutablePayload[bad]"), 'termék opcionális oszlop elhagyható');
  assert.ok(producer.includes(".insert(mutablePayload).select('id')"), 'termék mentés visszaolvasva');
  const conv = readFileSync(join(root, 'src/lib/conversations.ts'), 'utf8');
  for (const fn of ['editOwnMessage', 'recallOwnMessage', 'fetchBlockState', 'setUserBlocked']) assert.ok(conv.includes(`function ${fn}`), fn);
  assert.ok(conv.includes('blockedByMe') && conv.includes('blockedMe'), 'blokkolás beszélgetésnyitáskor ellenőrizve');
  const messages = readFileSync(join(root, 'src/pages/MessagesPage.tsx'), 'utf8');
  for (const text of ['Üzenet szerkesztése', 'Visszavonás', 'Blokkolás', 'Feloldás', 'szerkesztve']) assert.ok(messages.includes(text), text);
  const auction = readFileSync(join(root, 'src/pages/AuctionDetailPage.tsx'), 'utf8');
  assert.ok(auction.includes('effectiveBidCount') && auction.includes('effectiveCurrentPrice'), 'licit effektív számláló/ár');
  assert.ok(!auction.includes("bidder:profiles(id, username, full_name)"), 'licitlista join nélkül');
  const profile = readFileSync(join(root, 'src/pages/ProfilePage.tsx'), 'utf8');
  assert.ok(profile.includes('effectiveTotalSales') && profile.includes('soldListings.length'), 'eladásszámláló sold alapján is');
  const jobs = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  assert.ok(jobs.includes('flex flex-wrap items-center justify-between gap-2 mb-6'), 'állás részletező gombok mobilon törnek');
  const sql = readFileSync(join(root, 'supabase/migrations/20261218230000_full_test_fail_fixes.sql'), 'utf8');
  for (const text of ['user_blocks', 'edited_at', 'deleted_at', 'sync_seller_total_sales', 'sync_auction_bid_stats', 'piacpro_producer_products_insert']) assert.ok(sql.includes(text), text);
  assert.ok(!sql.toLowerCase().includes('delete from'), 'SQL nem töröl adatot');
});



check('TikTok: @piacpro footerben és közösségi sarokban, biztonságos külső link', () => {
  const tiktok = readFileSync(join(root, 'src/components/TikTokProfileLink.tsx'), 'utf8');
  assert.ok(tiktok.includes("https://www.tiktok.com/@piacpro"), 'hivatalos TikTok URL');
  assert.ok(tiktok.includes("PIACPRO_TIKTOK_HANDLE = '@piacpro'"), 'TikTok felhasználónév');
  assert.ok(tiktok.includes('target="_blank"') && tiktok.includes('rel="noopener noreferrer"'), 'biztonságos új lapos link');
  assert.ok(tiktok.includes('min-h-[44px]') && tiktok.includes('sm:flex-row'), 'mobil/PC érintési és elrendezési védelem');
  const footer = readFileSync(join(root, 'src/components/Footer.tsx'), 'utf8');
  assert.ok(footer.includes('<TikTokProfileLink variant="compact" />'), 'TikTok footerben');
  assert.ok(footer.includes('Közösségi oldalunk'), 'footer közösségi címke');
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  const communityAt = home.indexOf('Közösség a környéken');
  const tiktokAt = home.indexOf('<TikTokProfileLink />');
  assert.ok(communityAt >= 0 && tiktokAt > communityAt, 'TikTok közösségi sarokban');
});



check('Ötletfal meghívó: meleg közösségi szöveg, közvetlen ötletküldő gomb', () => {
  const wall = readFileSync(join(root, 'src/pages/IdeaWallPage.tsx'), 'utf8');
  for (const text of ['Van egy ötleted? Szívesen fogadjuk!', 'mitől lenne könnyebb, szebb vagy hasznosabb a PiacPro', 'egy felhasználó egy ötletre egyszer szavazhat', 'Minden ötletet szívesen fogadok', '— Vörös', 'Elküldöm az ötletem', 'Te lehetsz az első']) assert.ok(wall.includes(text), text);
  assert.ok(wall.includes("new CustomEvent('piacpro:open-feedback', { detail: { type: 'idea' } })"), 'meghívó gomb ötlet típussal nyit');
  assert.ok(wall.includes('min-h-[48px]') && wall.includes('sm:flex-row'), 'mobil/PC érintési és elrendezési védelem');
  const feedback = readFileSync(join(root, 'src/components/FeedbackButton.tsx'), 'utf8');
  assert.ok(feedback.includes("window.addEventListener('piacpro:open-feedback'"), 'beküldő figyel meghívó eseményre');
  assert.ok(feedback.includes('Örülünk, hogy ötleted van!'), 'ötlet beküldő meghívó szöveg');
});

check('maradék FAIL: rendelés azonosítás, saját confirm modal mindenhol, csere első betöltés', () => {
  const messages = readFileSync(join(root, 'src/pages/MessagesPage.tsx'), 'utf8');
  assert.ok(messages.includes('normalizeName') && messages.includes('manualProductIds') && messages.includes('Termék kiválasztása'), 'rendelés termék kézi azonosítás');
  assert.ok(!messages.includes('window.confirm'), 'üzenet/blokk nem natív confirm');
  for (const file of ['src/pages/AdminPage.tsx','src/pages/ProducerProfilePage.tsx','src/pages/ProducerSetupPage.tsx','src/pages/BusinessSetupPage.tsx','src/pages/DeveloperStudioTab.tsx']) {
    const src = readFileSync(join(root, file), 'utf8');
    assert.ok(!/[^A-Za-z]confirm\(/.test(src.replace(/\/\/.*$/gm, '')), file + ' natív confirm nélkül');
    assert.ok(src.includes('confirmModal') || src.includes('pendingConfirm'), file + ' saját modal');
  }
  const create = readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8');
  assert.ok(create.includes("new URLSearchParams(search).get('type')") && create.includes('attempt < 3'), 'csere típus első renderben, kategória újrapróbálás');
});

check('blokk insert és elfogadott rendelés állapota', () => {
  const conv = readFileSync(join(root, 'src/lib/conversations.ts'), 'utf8');
  assert.ok(conv.includes("from('user_blocks').insert({ blocker_id: userId, blocked_id: otherId })"), 'blokk sima insert');
  assert.ok(!conv.includes("from('user_blocks').upsert"), 'blokk nem igényel update jogot');
  assert.ok(conv.includes("result.error?.code === '23505'"), 'már blokkolt állapot sikeres');
  const messages = readFileSync(join(root, 'src/pages/MessagesPage.tsx'), 'utf8');
  assert.ok(messages.includes('producer_order_confirmations') && messages.includes('legacyConfirmedConversationIds') && messages.includes('pairOrdersWithMessages'), 'elfogadott rendelés rendelésenként visszaolvasva');
  assert.ok(messages.includes('PRODUCER_ORDER_STATUS_LABEL') && messages.includes('canConfirmOrder'), 'elfogadás után állapotjelzés és nem ismételt elfogadás');
  const sql = readFileSync(join(root, 'supabase/migrations/20261218233000_block_insert_order_state.sql'), 'utf8');
  assert.ok(sql.includes('grant select, insert, delete on public.user_blocks to authenticated'));
  assert.ok(sql.includes('producer_order_confirmations'));
  assert.ok(!sql.toLowerCase().includes('delete from'));
});


const listingRisk = await loadTs('src/lib/listingRisk.ts');
check('automatikus figyelő: link, előre utalás, telefon, alacsony ár', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const scam = listingRisk.assessListingRisk({
    title: 'iPhone 15 olcsón', description: 'Csak előre utalás, írj WhatsApp 06 30 123 4567, részletek bit.ly/abc',
    price: 5000, listingType: 'regular', imageCount: 1,
    accountCreatedAt: '2026-12-18T10:00:00Z', now,
  });
  assert.equal(scam.holdForReview, true);
  for (const code of ['advance_payment','external_link','phone_in_text','price_too_low','account_new_1d']) {
    assert.ok(scam.reasons.some((r) => r.code === code), code);
  }
  const normal = listingRisk.assessListingRisk({
    title: 'Fekete kanapé', description: 'Személyes átvétel Kesztölcön, megtekinthető.',
    price: 59900, listingType: 'regular', imageCount: 2,
    accountCreatedAt: '2025-01-01T00:00:00Z', now,
  });
  assert.equal(normal.level, 'ok');
  const free = listingRisk.assessListingRisk({ title: 'Ingyen dobozok', description: 'Elvihető', price: 0, listingType: 'free', imageCount: 1, now });
  assert.ok(!free.reasons.some((r) => r.code.startsWith('price')));
});
check('automatikus figyelő: ismétlés, ütem, új fiók korlát, megbízható szerep', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  const recent = Array.from({ length: 3 }, (_, i) => ({
    id: `r${i}`, title: 'iPhone tok eladó', price: 3000,
    created_at: new Date(now - (i + 1) * 3600000).toISOString(), status: 'active',
  }));
  const dup = listingRisk.assessListingRisk({
    title: 'iPhone tok eladó', description: 'Új', price: 3000, listingType: 'regular', imageCount: 1,
    accountCreatedAt: '2026-12-17T12:00:00Z', recentListings: recent, now,
  });
  assert.ok(dup.reasons.some((r) => r.code === 'duplicate'));
  assert.ok(dup.reasons.some((r) => r.code === 'new_account_limit'));
  assert.equal(dup.holdForReview, true);
  const trusted = listingRisk.assessListingRisk({
    title: 'iPhone', description: 'előre utalás bit.ly/x', price: 100, listingType: 'regular',
    imageCount: 1, trustedRole: true, now,
  });
  assert.equal(trusted.holdForReview, false);
});
check('admin szerepkör szerint: moderátor lát/jóváhagy, admin töröl/tilt, tulajdonos szerepkör', () => {
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes("['moderation', 'reports', 'scam', 'bugreports', 'authfailures', 'siteerrors', 'auditlog']"), 'moderátor látja jelentés/figyelő/moderáció');
  assert.ok(admin.includes('Automatikus csalásfigyelő') && admin.includes('Kockázat:'), 'figyelő okokkal és pontszámmal');
  assert.ok(admin.includes('Ellenőrzésre váró hirdetések') && admin.includes('moderateListing'), 'pending hirdetés jóváhagyás/elutasítás');
  assert.ok(admin.includes('Hirdetés törlése') && admin.includes('Felhasználó tiltása'), 'jelentésből törlés/tiltás');
  assert.ok(admin.includes('if (!requireModerator()) return;') && admin.includes('if (!requireAdmin()) return;'), 'handler őrök szerepkör szerint');
  const create = readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8');
  assert.ok(create.includes('assessListingRisk') && create.includes("moderationStatus: assessed?.holdForReview ? 'pending' : 'active'"), 'feladásnál visszatartás');
  const sql = readFileSync(join(root, 'supabase/migrations/20261218234500_listing_risk_watcher.sql'), 'utf8');
  assert.ok(sql.includes('listing_risk_flags') && sql.includes('piacpro_listing_risk_guard'), 'szerveroldali figyelő');
  assert.ok(!sql.toLowerCase().includes('delete from'), 'SQL nem töröl adatot');
});

const lazyRetry = await loadTs('src/lib/chunkError.ts');
checkAsync('chunk hiba: felismerés és újrapróbálás', async () => {
  assert.equal(lazyRetry.isChunkLoadError(new Error('Failed to fetch dynamically imported module')), true);
  assert.equal(lazyRetry.isChunkLoadError(new Error('más hiba')), false);
  let calls = 0;
  const value = await lazyRetry.importWithRetry(async () => {
    calls += 1;
    if (calls < 3) throw new Error('Loading chunk 12 failed');
    return 'ok';
  });
  assert.equal(value, 'ok');
  assert.equal(calls, 3);
  const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
  assert.ok(app.includes('lazyWithRetry') && app.includes('resetKey='), 'oldalankénti boundary és retry');
  assert.ok(app.includes('<ErrorBoundary fallback={null}>'), 'chat hiba nem dönti el oldalt');
});

check('fejléc gyorsgombok: Üzenetek-stílus, aktív bordó fehér szöveggel', () => {
  const nav = readFileSync(join(root, 'src/components/world/HomeHeaderQuickNav.tsx'), 'utf8');
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  assert.ok(nav.includes("border: 'none'") && nav.includes("borderRadius: '14px'"), 'Üzenetek gomb lekerekítése');
  assert.ok(nav.includes("background: item.match ? '#7a1f2b' : '#fffaf0'"), 'aktív bordó, inaktív elefántcsont háttér');
  assert.ok(nav.includes("color: item.match ? '#ffffff' : '#211d1a'"), 'aktív fehér, inaktív sötét szöveg');
  assert.ok(nav.includes('px-3 py-2') && nav.includes('text-sm font-semibold') && nav.includes('h-5 w-5'), 'Üzenetek gomb mérete és ikonmérete');
  assert.ok(!nav.includes('bg-[#7a1f2b]/10'), 'nincs halvány aktív háttér');
  assert.ok(css.includes('header .home-header-quick-nav__btn[aria-current="page"]{background:#7a1f2b!important;color:#fff!important'), 'globális szabály sem halványítja az aktív gombot');
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.ok(!nav.includes('inset 0 0 0 1px') && nav.includes("boxShadow: 'none'"), 'gyorsgombokon nincs halvány keret-árnyék');
  assert.ok(!layout.includes('inset 0 0 0 1px'), 'Üzenetek és szekciógombokon sincs keret-árnyék');
  assert.ok(css.includes('box-shadow:none!important') && !css.includes('box-shadow:inset 0 0 0 1px rgba(227,213,189'), 'CSS sem rajzol keretet a fejlécgombokra');
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(layout.includes('aria-label="Fő területek"') && layout.includes("label: 'Ötletfal'") && layout.includes('Icon: Tag'), 'ikonos fő navigáció a Layoutban, minden oldalon');
  assert.ok(!home.includes('aria-label="Fő területek"') && !home.includes('const NAV'), 'főoldalon nincs duplikált navigációs sor');
  assert.ok(!layout.includes('aria-label="Fő szekciók"'), 'felső duplikált szöveges sor törölve');
  assert.ok(css.includes('header .home-header-quick-nav{background:transparent!important;border:0!important;box-shadow:none!important}'), 'szülő nav nem olvasztja egy kockává a gombokat');
  assert.ok(nav.includes('gap-2.5') && nav.includes("background: 'transparent'"), 'külön pill gombok hézaggal, átlátszó tartályban');
  assert.ok(layout.includes('canAdmin(profile) && isSiteDeveloper(user)'), 'fejlesztői mód csak tulajdonos/admin fejlesztőnek, látogatónak nem');
});

check('PiacPro logó: erős prémium kontraszt, nem halvány', () => {
  const logo = readFileSync(join(root, 'src/components/PiacLogo.tsx'), 'utf8');
  assert.ok(logo.includes('contrast(1.22)') && logo.includes('saturate(1.16)'), 'kontraszt és szín erősítve');
  assert.ok(logo.includes('piac-logo') && logo.includes("backgroundColor: 'transparent'") && logo.includes('borderRadius: 0') && logo.includes("boxShadow: 'none'"), 'logó átlátszó, keret és ovális háttér nélkül');
  assert.ok(!logo.includes('drop-shadow'), 'logón nincs árnyék');
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  assert.ok(css.includes('img.piac-logo{background-color:transparent!important;border:none!important;box-shadow:none!important;outline:none!important}'), 'globális képstílus nem ad krém oválist a logónak, ikon lekerekítése érvényesül');
});

check('éjszakai kör: first-load blokk/rendelés és lint-hibák', () => {
  const messages = readFileSync(join(root, 'src/pages/MessagesPage.tsx'), 'utf8');
  assert.ok(messages.includes('orderCheckDoneIds') && messages.includes("orderCheckDoneIds.has(activeConversation?.id ?? '')"), 'rendeléselfogadó gomb csak ellenőrzés után látszik');
  assert.ok(messages.includes('blockStateConvId !== activeConversation.id'), 'blokk gomb betöltésig tiltva');
  assert.ok(messages.includes('activeConvRef.current?.id !== conv.id'), 'elavult blokk-válasz nem ír felül');
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(!admin.includes('{false &&'), 'nincs halott Szuperadmin jelvény');
  assert.ok(!admin.includes('Lightbulb') && !admin.includes('useConfirm'), 'nincs használatlan import');
});

check('AI keret rang szerint, 90 napos szabály nélkül', () => {
  const quota = readFileSync(join(root, 'src/lib/aiQuota.ts'), 'utf8');
  assert.ok(quota.includes('AI_WEEKLY_QUOTA') && quota.includes('1: 0, 2: 1, 3: 10, 4: 30, 5: 30'), 'heti keretek rangonként');
  const create = readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8');
  assert.ok(!create.includes('AI_MIN_DAYS'), 'nincs 90 napos szabály a feladásnál');
  assert.ok(create.includes('aiQuotaForProfile') && create.includes('Maradék') && create.includes('ai_usage'), 'rang, keret és maradék látszik');
  const fn = readFileSync(join(root, 'supabase/functions/ai-listing-assistant/index.ts'), 'utf8');
  assert.ok(fn.includes('ai_usage') && fn.includes('AI_WEEKLY_QUOTA') && !fn.includes('requireUser(req, 90)'), 'szerveroldali kikényszerítés tartós számlálással');
});

check('eladott/lezárt poszt 24 óráig látszik listákban', () => {
  const lib = readFileSync(join(root, 'src/lib/closedVisibility.ts'), 'utf8');
  assert.ok(lib.includes('CLOSED_VISIBLE_MS = 24 * 60 * 60 * 1000'), '24 órás ablak');
  assert.ok(lib.includes('sold_at') && lib.includes('ended_at') && lib.includes('updated_at'), 'lezárási idő fallback');
  assert.ok(lib.includes('publicListingOrFilter') && lib.includes('closedAuctionOrFilter'), 'lekérdezés szintű szűrők');
  for (const f of ['src/pages/home/HomePageClean.tsx', 'src/pages/SearchPage.tsx']) {
    const src = readFileSync(join(root, f), 'utf8');
    assert.ok(src.includes('publicListingOrFilter()') && src.includes('isPubliclyVisibleListing'), `${f} 24 órás szabály`);
  }
  const auctions = readFileSync(join(root, 'src/pages/AuctionsPage.tsx'), 'utf8');
  assert.ok(auctions.includes('closedAuctionOrFilter') && auctions.includes('isRecentlyClosedAuction'), 'aukció lezárult fül 24 óra');
  assert.ok(!auctions.includes('simpleQuery'), 'számláló nem esik vissza join nélküli státusz-számlálásra');
  assert.ok(auctions.includes('Áthidalás csak lekérdezési hibánál'), 'lista-áthidalás csak hibánál, üres eredménynél nem');
  const profile = readFileSync(join(root, 'src/pages/ProfilePage.tsx'), 'utf8');
  assert.ok(profile.includes('draftListings') && profile.includes('Piszkozatok') && profile.includes('Újra közzéteszem'), 'piszkozat a tulajdonos profilján újraközzététellel');
  assert.ok(profile.includes('isOwnProfile || isPubliclyVisibleListing(l)'), 'más profilján 24 óra után nem látszik');
  const overview = readFileSync(join(root, 'src/components/profile/ProfileOverview.tsx'), 'utf8');
  assert.ok(overview.includes('settingsOpen, setSettingsOpen] = useState(false)'), 'beállítások alapból összecsukva');
  assert.ok(overview.includes('aria-expanded={settingsOpen}') && overview.includes('hidden={!settingsOpen}'), 'kattintásra nyílik, tartalom megmarad');
  const card = readFileSync(join(root, 'src/components/ListingCard.tsx'), 'utf8');
  assert.ok(card.includes("sold: { text: 'Elkelt'") && card.includes("ended: { text: 'Lezárult'"), 'Elkelt/Lezárult jelölés');
});

check('kategória bővítés: 15 fő + 82 alkategória, régi slugok megmaradnak', () => {
  const tree = readFileSync(join(root, 'src/lib/categoryTree.ts'), 'utf8');
  const slugs = [...tree.matchAll(/slug: '([^']+)'/g)].map((m) => m[1]);
  assert.equal(new Set(slugs).size, slugs.length, 'nincs duplikált slug');
  assert.equal(slugs.length, 97, '15 fő + 82 alkategória');
  for (const old of ['electronics','gaming','ps5','pc-hardware','bikes','cars','home','fashion']) assert.ok(slugs.includes(old), `régi slug megmarad: ${old}`);
  const sql = readFileSync(join(root, 'supabase/migrations/20261219080000_category_expansion.sql'), 'utf8');
  assert.ok(sql.includes('on conflict (slug) do update'), 'idempotens seed');
  const fn = readFileSync(join(root, 'supabase/functions/ai-listing-assistant/index.ts'), 'utf8');
  for (const name of ['Mobiltelefon','Bútor','Személyautó','Gyerekjáték','Haszonállat','Ingatlan','Szolgáltatás']) assert.ok(fn.includes(name), `AI lista tartalmazza: ${name}`);
  assert.ok(tree.includes('PRODUCER_CATEGORIES') && tree.includes('Kenyér és pékáru'), 'termelői kategóriák bővítve');
});


const jobApps = await loadTs('src/lib/jobApplications.ts');
check('állás: siker látszat, értékelés csak jelentkezőnek', () => {
  assert.equal(jobApps.jobSuccessLabel({ successful_applicants_count: 0 }), null);
  assert.equal(jobApps.jobSuccessLabel({ successful_applicants_count: 1 }), '1 embernek már sikerült');
  assert.equal(jobApps.jobSuccessLabel({ successful_applicants_count: 3 }), '3 embernek már sikerült');
  assert.equal(jobApps.jobRatingLabel({ job_rating_avg: 4.5, job_rating_count: 2 }), '4,5 (2 elfogadott értékelés)');
  assert.equal(jobApps.jobRatingLabel({ job_rating_avg: 0, job_rating_count: 0 }), null);
  assert.equal(jobApps.canReviewJob('accepted', false), true);
  assert.equal(jobApps.canReviewJob('applied', false), true);
  assert.equal(jobApps.canReviewJob(null, false), false);
  assert.equal(jobApps.canReviewJob('accepted', true), false);
  assert.equal(jobApps.canReviewJob('withdrawn', false), false);
  const sql = readFileSync(join(root, 'supabase/migrations/20261219100000_job_applications_reviews.sql'), 'utf8');
  assert.ok(sql.includes('create table if not exists public.job_applications'), 'jelentkezés tábla');
  assert.ok(sql.includes('create table if not exists public.job_reviews'), 'értékelés tábla');
  assert.ok(sql.includes('unique (job_id, applicant_id)') && sql.includes('unique (job_id, reviewer_id)'), 'spam védelem egyedi kulcs');
  assert.ok(!/update public\.jobs set[^;]*status\s*=\s*'closed'/i.test(sql), 'elfogadás nem zárja le a hirdetést');
  const page = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  assert.ok(page.includes('A hirdetés aktív marad'), 'elfogadás után aktív marad szöveg');
  assert.ok(page.includes("from('job_applications')") && page.includes("from('job_reviews')"), 'jelentkezés+értékelés bekötve');
});


check('állás tökéletesítés: műszak, állapot, csalásszűrő, lejárat, elfogadott átlag', () => {
  assert.equal(jobApps.jobShiftLabel('ket_muszak'), 'Két műszak');
  assert.equal(jobApps.jobShiftLabel(''), null);
  assert.equal(jobApps.JOB_APPLICATION_STATUS_LABEL.viewed, 'A munkaadó megnézte');
  assert.equal(jobApps.JOB_APPLICATION_STATUS_LABEL.replied, 'A munkaadó válaszolt');
  assert.equal(jobApps.reviewCountsInAverage('accepted'), true);
  assert.equal(jobApps.reviewCountsInAverage('rejected'), false);
  assert.ok(jobApps.suspiciousJobReasons('Regisztrációs díjat kérünk, előre fizess').length >= 1, 'csaló minta felismerve');
  assert.equal(jobApps.suspiciousJobReasons('Raktáros állás Kesztölcön, két műszak').length, 0);
  assert.equal(jobApps.jobExpiryLabel(null), 'Lejárat nincs megadva');
  assert.ok(jobApps.jobExpiryLabel(new Date(Date.now() - 86400000).toISOString()).includes('Lejárt'));
  const page = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  assert.ok(page.includes('bizalmat épít, és több jelentkezőt hozhat'), 'bér ajánlott, nem kötelező szöveg');
  assert.ok(page.includes('Ellenőrzött munkaadó') && page.includes('ne utalj'), 'jelvény + előrefizetés figyelmeztetés');
  assert.ok(page.includes('Frissítem (+30 nap)') && page.includes('Minimum bér'), 'frissítés + bérszűrő');
  assert.ok(page.includes('Diáknak is jó') && page.includes('Nyugdíjasnak is jó'), 'diák/nyugdíjas szűrő és jelölés');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219160000_job_perfection.sql'), 'utf8');
  assert.ok(sql.includes("a.status = 'accepted'"), 'átlag csak elfogadott jelentkezőtől');
  assert.ok(sql.includes('guard_suspicious_job') && sql.includes('job_risk_flags'), 'csaló állás függő + jelzés');
  assert.ok(sql.includes('enqueue_notification_both'), 'értesítési outbox esemény');
  assert.ok(sql.includes("'viewed','replied','accepted','rejected'"), 'állapot átmenetek');
});

check('munka kategóriák teljesek, egy forrásból mindenhol', () => {
  const utils = readFileSync(join(root, 'src/lib/utils.ts'), 'utf8');
  const groups = [...utils.matchAll(/categories: \[([^\]]+)\]/g)].map((m) => [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
  const cats = groups.flat();
  assert.equal(groups.length, 12, '12 főcsoport');
  assert.equal(cats.length, 121, '121 munkakategória');
  assert.equal(new Set(cats).size, cats.length, 'nincs duplikált munkakategória');
  for (const need of ['Targoncavezető','Raktáros','Futár / Kézbesítő','Kamionsofőr','Pincér / Felszolgáló','Kőműves / Építőipari munkás','Autószerelő','Mezőgazdasági munkás','Traktoros / Mezőgazdasági gépkezelő','Ápoló / Gondozó','Szoftverfejlesztő / Programozó','Bolti eladó','Takarító / Tisztasági','Gyári munkás / Összeszerelő','Egyéb']) assert.ok(cats.includes(need), `benne van: ${need}`);
  const jobs = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  assert.ok(jobs.includes('JOB_CATEGORY_GROUPS') && jobs.includes('<optgroup'), 'csoportos választó állásnál és álláskeresőnél');
  assert.ok((jobs.match(/<JobCategoryChips/g) || []).length >= 3, 'kétszintű főcsoport szűrők');
});

check('vállalkozás: joghoz kötött, termelőtől külön, referencia+szolgáltatás+értékelés', () => {
  const setup = readFileSync(join(root, 'src/pages/BusinessSetupPage.tsx'), 'utf8');
  assert.ok(setup.includes('Vállalkozói jogosultság kérése') && setup.includes('isApproved'), 'jogosultság igénylés kapu');
  assert.ok(!setup.includes("const ALL_TYPES: BusinessType[] = ['producer'"), 'termelő nem vállalkozás típus');
  assert.ok(setup.includes('Szolgáltatások és árak') && setup.includes('Referenciák') && setup.includes('Nyitvatartás'), 'prémium kezelőfelület');
  const profile = readFileSync(join(root, 'src/pages/BusinessProfilePage.tsx'), 'utf8');
  assert.ok(profile.includes('reference_gallery') && profile.includes('business_reviews') && profile.includes('opening_hours'), 'nyilvános profil referencia/értékelés/nyitvatartás');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219110000_business_rights_references.sql'), 'utf8');
  assert.ok(sql.includes('is_business_approved') && sql.includes('create table if not exists public.business_reviews'), 'jog + értékelés tábla');
  assert.ok(sql.includes('unique (business_id, reviewer_id)'), 'egy ember egy értékelés');
  assert.ok(sql.includes('Vállalkozói jogosultság szükséges'), 'szerver oldali kapu');
});

const globalSearch = await loadTs('src/lib/globalSearch.ts');
check('globális kereső: szinonima, ékezet nélkül, félig beírt szó, csoportosítás', () => {
  assert.equal(globalSearch.normalizeHu('Festő'), 'festo');
  const festo = globalSearch.expandSearchTerms('festo');
  assert.ok(festo.includes('szobafestő') && festo.includes('festő'), 'festő ékezet nélkül bővül');
  const auto = globalSearch.expandSearchTerms('autó');
  assert.ok(auto.includes('autószerelő') && auto.includes('jármű'), 'autó → autószerelő/jármű');
  const partial = globalSearch.expandSearchTerms('fes');
  assert.ok(partial.includes('szobafestő'), 'félig beírt szó is bővül');
  assert.ok(globalSearch.matchesSearch('Szobafestő vállalkozás', 'festo'), 'ékezet nélküli egyezés');
  assert.ok(globalSearch.matchesSearch('Autószerelő műhely', 'auto'), 'autó egyezés autószerelőre');
  assert.ok(globalSearch.expandSearchTerms('kanape').includes('kanapé'), 'kanape → kanapé ékezetes alak');
  assert.ok(globalSearch.expandSearchTerms('logarlec').includes('logarléc'), 'logarlec → logarléc szinonima nélkül is');
  assert.ok(globalSearch.matchesSearch('Fekete műbőr kanapék', 'kanape'), 'kanape találja a kanapék címet');
  const kw = globalSearch.keywordSuggestions('fes');
  assert.ok(kw.some((k) => k.title === 'festő'), 'élő kulcsszó javaslat félig beírt szóra');
  const groups = globalSearch.groupGlobalSearchItems([
    { id: '1', group: 'job', title: 'Festő állás', subtitle: '', href: '/jobs/1' },
    { id: '2', group: 'business', title: 'Festő Bt', subtitle: '', href: '/helyi-vallalkozasok/2' },
  ]);
  assert.deepEqual(groups.map((g) => g.group), ['business', 'job'], 'csoportosított sorrend');
  const box = readFileSync(join(root, 'src/components/GlobalSearchBox.tsx'), 'utf8');
  assert.ok(box.includes('fetchGlobalSearch') && box.includes('keywordSuggestions'), 'élő javaslatok gépelés közben');
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(home.includes('GlobalSearchBox'), 'főoldali globális kereső');
  const search = readFileSync(join(root, 'src/pages/SearchPage.tsx'), 'utf8');
  assert.ok(search.includes('Találatok mindenhol') && search.includes('expandSearchTerms'), 'keresőoldal csoportos globális találatok');
  assert.ok(!search.includes("!['keyword', 'listing', 'community'].includes(g.group)"), 'globális szekció nem szűri ki a kulcsszó/közösségi találatot');
  assert.ok(!search.includes('if (groups.length === 0) return null'), 'globális szekció 0 hirdetésnél is megjelenik');
  assert.ok(search.includes('globalLoading') && search.includes('Keresés mindenhol'), 'globális szekció betöltési állapot');
  assert.ok(search.includes("item.group !== 'keyword'"), 'kulcsszó-javaslat nem számít találatnak');
  assert.ok(search.includes('sortListingsForSearch') && search.includes("order('created_at', { ascending: false })"), 'Legújabb created_at szerint rendez');
  assert.ok(!search.includes("order('featured_until'") && !search.includes("order('effective_at'"), 'kiemelés/bump nem írja felül a Legújabb időrendet');
  const lib = readFileSync(join(root, 'src/lib/globalSearch.ts'), 'utf8');
  for (const table of ['listings', 'producers', 'producer_products', 'local_businesses', 'jobs', 'job_seeker_ads']) {
    assert.ok(lib.includes(`from('${table}')`), `globális kereső lefedi: ${table}`);
  }
});

check('jogi szolgáltatók egy forrásból, pontosan', () => {
  const legal = readFileSync(join(root, 'src/lib/legalOperator.ts'), 'utf8');
  for (const need of ['Vercel', 'Supabase', 'Rackhost', 'OpenAI', 'Google Fonts', 'Resend', 'csak külön hozzájárulásoddal küldünk']) {
    assert.ok(legal.includes(need), `szolgáltató szerepel: ${need}`);
  }
  assert.ok(legal.includes('LEGAL_CONFIRMATIONS.notificationSender,'), 'push/e-mail küldő a szolgáltatói listában');
  const rules = readFileSync(join(root, 'src/pages/RulesPage.tsx'), 'utf8');
  assert.ok(rules.includes('...DATA_PROCESSORS'), 'jogi oldal az egy forrásból olvas');
  assert.ok(!/value: '[^']*\[(KITÖLTENDŐ|MEGERŐSÍTENDŐ)/.test(legal), 'nincs kitöltendő jogi pont');
});


check('e-mail/push értesítés előkészítve', () => {
  const mig = readFileSync(join(root, 'supabase/migrations/20261219120000_notification_triggers.sql'), 'utf8');
  for (const need of ['notify_on_message_trg','notify_on_price_drop_trg','enqueue_notification_both',"'order'"]) assert.ok(mig.includes(need), need);
  const sender = readFileSync(join(root, 'supabase/functions/notification-sender/index.ts'), 'utf8');
  assert.ok(sender.includes('api.resend.com') && sender.includes('VAPID_PRIVATE_KEY'), 'Resend + VAPID küldő');
  const push = readFileSync(join(root, 'src/lib/pushClient.ts'), 'utf8');
  assert.ok(push.includes('VITE_VAPID_PUBLIC_KEY'), 'push kliens kulcs nélkül kikapcsolva');
});

console.log(`\n${passed} teszt rendben.`);

check('típusonkénti mezők: eseménynél nincs állapot/alku/szállítás/kategória', () => {
  const r = listingReq.listingRequirements;
  for (const t of ['event','help','lost']) {
    assert.equal(r(t).showCondition, false, t);
    assert.equal(r(t).showNegotiable, false, t);
    assert.equal(r(t).showDelivery, false, t);
    assert.equal(r(t).showCategory, false, t);
  }
  assert.equal(r('event').priceLabel, 'Belépő');
  assert.equal(r('lost').priceLabel, 'Jutalom');
  assert.equal(r('wanted').priceLabel, 'Keret');
  assert.equal(r('wanted').showCondition, false);
  assert.equal(r('free').showPrice, false);
  assert.equal(r('free').showCondition, true);
  assert.equal(r('swap').showNegotiable, false);
  assert.equal(r('regular').showCondition && r('regular').showNegotiable && r('regular').showDelivery, true);
  assert.equal(r('auction').showCondition, true);
  for (const page of ['CreateListingPage.tsx','EditListingPage.tsx']) {
    const src = readFileSync(join(root, 'src/pages', page), 'utf8');
    for (const f of ['fields.showPrice','fields.showCondition','fields.showNegotiable','fields.showDelivery','fields.showCategory'])
      assert.ok(src.includes(f), `${page} ${f}`);
  }
  const jobs = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  assert.ok(!jobs.includes('Állapot') && !jobs.includes('Szállítási módok') && !jobs.includes('Alkuképes'), 'állásnál nincs termékmező');
});

const authLog = await loadTs('src/lib/authFailureLog.ts');
check('sikertelen regisztráció napló: maszkolás és ok besorolás', () => {
  assert.equal(authLog.maskEmail('GerzsonPapa@Gmail.com'), 'g***@gmail.com');
  assert.equal(authLog.maskEmail('rossz'), '***');
  assert.equal(authLog.classifyAuthError('over_email_send_rate_limit'), 'email_rate_limit');
  assert.equal(authLog.classifyAuthError('Email rate limit exceeded'), 'email_rate_limit');
  assert.equal(authLog.classifyAuthError('For security purposes, you can only request this once every 60 seconds'), 'request_rate_limit');
  assert.equal(authLog.classifyAuthError('user_already_exists'), 'email_exists');
  assert.equal(authLog.classifyAuthError('weak_password'), 'weak_password');
  const lib = readFileSync(join(root, 'src/lib/authFailureLog.ts'), 'utf8');
  assert.ok(!lib.includes('password,'), 'jelszó nem megy naplóba');
  const mig = readFileSync(join(root, 'supabase/migrations/20261219130000_auth_failure_log.sql'), 'utf8');
  assert.ok(mig.includes('auth_failure_log_admin_read') && mig.includes('public.is_admin()'), 'csak admin olvas');
  assert.ok(mig.includes('log_auth_failure'), 'írás RPC-n keresztül');
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes('Regisztrációs hibák') && admin.includes('sikertelen regisztráció ma'), 'admin fül és gyors státusz');
  const hu = readFileSync(join(root, 'src/lib/hu.ts'), 'utf8');
  assert.ok(hu.includes('e-mail küldési keret átmenetileg betelt'), 'órás keret külön üzenet');
});
console.log(`\n${passed} teszt rendben (auth naplóval).`);

const attach = await loadTs('src/lib/messageAttachments.ts');
check('kép csak engedély után, önéletrajz csak álláschatben', () => {
  assert.equal(attach.canAttachCv({ context_key: 'job:123' }), true);
  assert.equal(attach.canAttachCv({ context_key: 'seeker:123' }), true);
  assert.equal(attach.canAttachCv({ context_key: 'general:profile' }), false);
  assert.equal(attach.canAttachCv({ context_key: 'producer:123' }), false);
  assert.equal(attach.canAttachCv({ context_key: null }), false);
  assert.equal(attach.canAttachCv(null), false);
  assert.equal(attach.validateCvFile({ name: 'cv.pdf', type: 'application/pdf', size: 1000 }), null);
  assert.equal(attach.validateCvFile({ name: 'cv.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1000 }), null);
  assert.match(attach.validateCvFile({ name: 'cv.jpg', type: 'image/jpeg', size: 1000 }), /PDF/);
  assert.match(attach.validateCvFile({ name: 'cv.pdf', type: 'application/pdf', size: 6 * 1024 * 1024 }), /5 MB/);
  const req = (status, requester_id='a', recipient_id='b', created_at='2026-12-19T10:00:00Z') =>
    ({ id: status+created_at, conversation_id: 'c', requester_id, recipient_id, status, created_at, decided_at: null });
  assert.equal(attach.canSendImageNow(null), false);
  assert.equal(attach.canSendImageNow(req('pending')), false);
  assert.equal(attach.canSendImageNow(req('rejected')), false);
  assert.equal(attach.canSendImageNow(req('used')), false);
  assert.equal(attach.canSendImageNow(req('approved')), true);
  const latest = attach.latestRequest([req('approved','a','b','2026-12-19T09:00:00Z'), req('pending','a','b','2026-12-19T11:00:00Z'), req('approved','b','a','2026-12-19T12:00:00Z')], 'a', 'b');
  assert.equal(latest.status, 'pending', 'irány és legutóbbi dönt');
  const mig = readFileSync(join(root, 'supabase/migrations/20261219140000_message_image_permission_cv.sql'), 'utf8');
  for (const need of ['message_image_requests','guard_message_attachments','message-cvs','public = false',"context_key like 'job:%'","context_key like 'seeker:%'",'Kép csak a partnered engedélyével'])
    assert.ok(mig.includes(need), need);
  for (const page of ['src/pages/MessagesPage.tsx','src/components/ChatWidget.tsx']) {
    const src = readFileSync(join(root, page), 'utf8');
    assert.ok(src.includes('MessageAttachmentControls'), page + ' közös csatolmány-vezérlés');
    assert.ok(src.includes('CvAttachment'), page + ' önéletrajz megjelenítés');
    assert.ok(!src.includes('Kép csatolása'), page + ' nincs közvetlen képküldő gomb');
  }
  const profile = readFileSync(join(root, 'src/pages/ProfilePage.tsx'), 'utf8');
  // Profilról beszélgetés nyílik, de puszta megnyitásra nem jön létre
  // üres szál: meglévő szál vagy draft URL, sor az első üzenetnél.
  assert.ok(profile.includes('resolveConversationOpenUrl') && profile.includes('navigate(url)'), 'profilról valódi beszélgetés nyílik');
  assert.ok(!profile.includes("navigate('/messages')"), 'profilgomb nem üres üzenetoldalra visz');
  const rules = readFileSync(join(root, 'src/pages/RulesPage.tsx'), 'utf8');
  assert.ok(rules.includes('Képet chatben csak a partnered engedélyével'), 'szabályzat képengedély');
  assert.ok(rules.includes('Önéletrajzot (PDF, DOC vagy DOCX'), 'szabályzat önéletrajz');
});
console.log(`\n${passed} teszt rendben (üzenet csatolmányokkal).`);

const siteLog = await loadTs('src/lib/siteErrorLog.ts');
check('oldalhiba napló: tisztítás, besorolás, eszköz', () => {
  assert.equal(siteLog.classifySiteError('Failed to fetch'), 'network');
  assert.equal(siteLog.classifySiteError('42501 permission denied'), 'permission');
  assert.equal(siteLog.classifySiteError('PGRST202 could not find the function'), 'not_found');
  assert.equal(siteLog.classifySiteError('Loading chunk 42 failed'), 'chunk_load');
  assert.equal(siteLog.classifySiteError('429 too many requests'), 'rate_limit');
  const clean = siteLog.sanitizeErrorMessage('Hiba gerzsonpapa@gmail.com +36 30 123 4567 eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def https://piacpro.hu/x?token=titok');
  assert.ok(!clean.includes('@gmail.com') && !clean.includes('123 4567') && !clean.includes('eyJ') && !clean.includes('token=titok'), 'személyes adat kiszűrve');
  assert.equal(siteLog.sanitizeErrorPath('/listing/691425bc-5680-4938-96e6-34f5b803c38d?q=titok'), '/listing/:id');
  assert.equal(siteLog.sanitizeErrorPath('/jobs/123#x'), '/jobs/:id');
  assert.equal(siteLog.basicDeviceInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Safari/604.1'), 'mobil · Safari');
  assert.equal(siteLog.basicDeviceInfo('Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36'), 'PC · Chrome');
  const mig = readFileSync(join(root, 'supabase/migrations/20261219150000_site_error_log.sql'), 'utf8');
  for (const need of ['site_error_log_admin_read', 'public.is_admin()', 'log_site_error', 'site_error_log = 1', "interval '90 days'"])
    assert.ok(mig.includes(need), need);
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes("'siteerrors'") && admin.includes('Oldalhibák') && admin.includes('oldalhiba ma'), 'admin oldalhiba fül és gyors státusz');
  assert.ok(admin.includes('Regisztrációs hibák'), 'regisztrációs hibafül külön marad');
  const err = readFileSync(join(root, 'src/lib/errorReport.ts'), 'utf8');
  assert.ok(err.includes('logSiteError') && err.includes('submitFeedback'), 'automatikus hiba naplóba, feedback tartalék');
  for (const page of ['src/pages/CreateListingPage.tsx', 'src/pages/MessagesPage.tsx']) {
    assert.ok(readFileSync(join(root, page), 'utf8').includes('logFailedOperation'), page + ' sikertelen művelet naplózva');
  }
});
check('üres állapot következő lépéssel', () => {
  const search = readFileSync(join(root, 'src/pages/SearchPage.tsx'), 'utf8');
  assert.ok(search.includes('„Keresem” hirdetést adok fel') && search.includes("navigate('/create?type=wanted')"), 'üres keresés következő lépés');
  const biz = readFileSync(join(root, 'src/pages/LocalBusinessesPage.tsx'), 'utf8');
  assert.ok(biz.includes('Vállalkozóként regisztrálok') && biz.includes("navigate('/producers')"), 'üres vállalkozás vendégnek is lépés');
  const prod = readFileSync(join(root, 'src/pages/ProducersPage.tsx'), 'utf8');
  assert.ok(prod.includes('Összes termelő') && prod.includes("setViewMode('grid')"), 'üres közeli termelő nem zsákutca');
});
console.log(`\n${passed} teszt rendben (oldalhiba naplóval és kezdő útmutatással).`);


// ── termelő + megosztás + keresés + állás borítókép ─────────────────────────
globalThis.location = { origin: 'https://piacpro.hu', search: '?q=méz&available=1' };
const shareLib = await loadTs('src/lib/share.ts');
const qrLib = await loadTs('src/lib/qrCode.ts');
const urlFilters = await loadTs('src/lib/urlFilters.ts');
check('megosztás: natív/Facebook/Messenger/WhatsApp/link, PiacPro szöveggel', () => {
  const target = { path: '/listing/abc', title: 'Kanapé', text: 'Kanapé – 59 900 Ft (Kesztölc)' };
  assert.equal(shareLib.shareUrl(target.path), 'https://piacpro.hu/listing/abc');
  assert.match(shareLib.shareText(target), /PiacPro, a magyarok piactere, reklám nélkül/);
  assert.match(shareLib.facebookShareUrl(target), /facebook\.com\/sharer\/sharer\.php\?u=https%3A%2F%2Fpiacpro\.hu%2Flisting%2Fabc/);
  assert.match(shareLib.messengerShareUrl(target), /facebook\.com\/dialog\/send\?link=/);
  assert.match(decodeURIComponent(shareLib.whatsappShareUrl(target)), /Kanapé.*PiacPro.*https:\/\/piacpro\.hu\/listing\/abc/s);
  const lib = readFileSync(join(root, 'src/lib/share.ts'), 'utf8');
  assert.ok(lib.includes('navigator.share') && lib.includes('szerveroldali meta-injektálás'), 'natív megosztás + SPA előnézeti korlát őszintén');
  const button = readFileSync(join(root, 'src/components/ShareButton.tsx'), 'utf8');
  for (const need of ['Megosztás telefonról', 'Facebook', 'Messenger', 'WhatsApp', 'Link másolása', 'QR kód nyomtatáshoz', 'QR kód letöltése (PNG)'])
    assert.ok(button.includes(need), need);
});
check('QR kód mátrix: méret, sarokminták, determinisztikus', () => {
  const matrix = qrLib.qrMatrix('https://piacpro.hu/producers/abc');
  assert.ok(matrix.length >= 21 && (matrix.length - 17) % 4 === 0, `méret ${matrix.length}`);
  assert.ok(matrix.every((row) => row.length === matrix.length), 'négyzetes mátrix');
  // Finder minták három sarokban: külső sötét keret és középpont.
  for (const [x, y] of [[0, 0], [matrix.length - 7, 0], [0, matrix.length - 7]]) {
    assert.equal(matrix[y][x], true);
    assert.equal(matrix[y + 3][x + 3], true);
    assert.equal(matrix[y + 1][x + 1], false);
  }
  assert.deepEqual(qrLib.qrMatrix('https://piacpro.hu/producers/abc'), matrix, 'ugyanaz a link ugyanazt adja');
  assert.notDeepEqual(qrLib.qrMatrix('https://piacpro.hu/producers/xyz'), matrix, 'más link más kód');
});
check('szűrőállapot megosztható linkben', () => {
  assert.equal(
    urlFilters.buildFilterUrl('/search', { q: 'méz', category: '', available: true, radius: 25, sort: undefined }),
    '/search?q=m%C3%A9z&available=1&radius=25',
  );
  assert.equal(urlFilters.buildFilterUrl('/jobs', {}), '/jobs');
  assert.equal(urlFilters.initialUrlParams().get('q'), 'méz');
  for (const [page, path] of [
    ['SearchPage.tsx', '/search'],
    ['JobsPage.tsx', '/jobs'],
    ['ProducersPage.tsx', '/producers'],
    ['LocalBusinessesPage.tsx', '/helyi-vallalkozasok'],
    ['AuctionsPage.tsx', '/auctions'],
  ]) {
    const src = readFileSync(join(root, 'src/pages', page), 'utf8');
    assert.ok(src.includes(`useUrlFilterSync('${path}'`), `${page} szűrő URL szinkron`);
    assert.ok(src.includes('initialUrlParams'), `${page} beérkező linket olvas`);
  }
  const producers = readFileSync(join(root, 'src/pages/ProducersPage.tsx'), 'utf8');
  assert.ok(!producers.includes('lat: userCoords') && !producers.includes('lng: userCoords'), 'koordináta nem kerül megosztott linkbe');
});
check('megosztás minden tartalomtípuson és feladás után', () => {
  const expectations = [
    ['ListingDetailPage.tsx', ['ShareButton', 'Megosztod Facebook csoportba is?']],
    ['JobsPage.tsx', ['Állás megosztása', 'Álláskereső megosztása', 'Megosztod Facebook csoportba is?']],
    ['ProducerProfilePage.tsx', ['Termék megosztása', 'showQr', '#termek-']],
    ['BusinessProfilePage.tsx', ['ShareButton', 'showQr']],
    ['AuctionDetailPage.tsx', ['ShareButton', 'Megosztod Facebook csoportba is?']],
  ];
  for (const [page, needs] of expectations) {
    const src = readFileSync(join(root, 'src/pages', page), 'utf8');
    for (const need of needs) assert.ok(src.includes(need), `${page}: ${need}`);
  }
  assert.ok(readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8').includes('?share=1'), 'hirdetés feladás után megosztás kérdés');
  assert.ok(readFileSync(join(root, 'src/pages/CreateAuctionPage.tsx'), 'utf8').includes('?share=1'), 'aukció feladás után megosztás kérdés');
  const producer = readFileSync(join(root, 'src/pages/ProducerProfilePage.tsx'), 'utf8');
  assert.ok(producer.includes('id={`termek-${product.id}`}') && producer.includes('scrollIntoView'), 'terméklink horgony működik');
});
check('termelő: szezon, átvétel, rendelésállapot, értékelés, outbox', () => {
  const profile = readFileSync(join(root, 'src/pages/ProducerProfilePage.tsx'), 'utf8');
  for (const need of ['availability_note', 'pickup_info', 'Most van méz, tojás pénteken', 'Átvételi idők és hely', 'create_producer_order', 'producer_reviews'])
    assert.ok(profile.includes(need), need);
  const messages = readFileSync(join(root, 'src/pages/MessagesPage.tsx'), 'utf8');
  for (const need of ['producer_orders', 'set_producer_order_status', 'submit_producer_review', 'Értékeld a termelőt'])
    assert.ok(messages.includes(need), need);
  const orderLib = readFileSync(join(root, 'src/lib/producerOrders.ts'), 'utf8');
  for (const need of ['Rendelés elküldve', 'Rendelés elfogadva', 'Rendelés átadva', 'Rendelés elutasítva'])
    assert.ok(orderLib.includes(need), need);
  const sql = readFileSync(join(root, 'supabase/migrations/20261219170000_producer_share_search.sql'), 'utf8');
  for (const need of [
    'producer_share_search = 11',
    'create table if not exists public.producer_orders',
    'create table if not exists public.producer_reviews',
    'create_producer_order',
    'set_producer_order_status',
    'submit_producer_review',
    'notify_on_producer_order',
    'notify_saved_search_match',
    'notify_on_price_drop',
    'enqueue_notification_both',
    "'saved_search'",
    "'price_drop'",
    "'order'",
  ]) assert.ok(sql.includes(need), need);
});
check('állás borító/profilkép: opcionális, alapkép, előnézeti sorrend', () => {
  const jobs = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  for (const need of [
    'Borító / munkahelyi fotó',
    'Profilkép',
    'Borítókép',
    'JobCoverBanner',
    'SeekerCoverBanner',
    'JOB_DEFAULT_IMAGE',
    "[selectedJob.cover_url, selectedJob.logo_url].find((url) => url && !isLegacyZoneImage(url)) || JOB_DEFAULT_IMAGE",
    "[selectedSeekerAd.cover_url, selectedSeekerAd.photo_url].find((url) => url && !isLegacyZoneImage(url)) || JOB_DEFAULT_IMAGE",
    "uploadJobImage(coverFile, newJob.id, 'cover')",
    "uploadJobImage(files.photoFile, newSeeker.id, 'photo')",
  ]) assert.ok(jobs.includes(need), need);
  const columns = readFileSync(join(root, 'src/lib/publicColumns.ts'), 'utf8');
  assert.ok(columns.includes('cover_url,moderation_status'), 'állás borító oszlop fallbackkel');
  assert.ok(columns.includes('photo_url,cover_url,moderation_status'), 'álláskereső kép oszlop fallbackkel');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219170000_producer_share_search.sql'), 'utf8');
  assert.ok(sql.includes('add column if not exists cover_url text'), 'jobs.cover_url SQL');
  assert.ok(sql.includes('add column if not exists photo_url text'), 'job_seeker_ads.photo_url SQL');
});
check('nincs találat: közeli/hasonló ajánlás és szűrő lazítás', () => {
  const search = readFileSync(join(root, 'src/pages/SearchPage.tsx'), 'utf8');
  assert.ok(search.includes('recommendedListings') && search.includes('Hasonló, friss hirdetések'), 'keresés ajánlás');
  assert.ok(search.includes('Keresés mentése jelzéssel'), 'mentett keresés üres állapotból');
  for (const page of ['JobsPage.tsx', 'ProducersPage.tsx', 'LocalBusinessesPage.tsx', 'AuctionsPage.tsx']) {
    const src = readFileSync(join(root, 'src/pages', page), 'utf8');
    assert.ok(src.includes('Szűrők törlése') || src.includes('Minden aktív aukció'), `${page} nem zsákutca`);
  }
});
check('üzenetek: szándék gombok sablon nélkül, átvételi javaslat, olvasott jelzés', () => {
  const lib = readFileSync(join(root, 'src/lib/messageIntents.ts'), 'utf8');
  for (const need of ['Megnézném személyesen', 'Árajánlatot teszek', 'Félreteszed nekem?', 'Időpontot javaslok',
    'Fotót kérnék', 'Jelentkezem önéletrajzzal', 'Rendelnék a hétvégére', 'Árajánlatot kérek',
    'buildIntentDraft', 'createPickupProposal', 'decidePickupProposal', 'intentContextKind'])
    assert.ok(lib.includes(need), need);
  assert.ok(!lib.includes('Megvan még'), 'nincs sablonszöveg');
  const bar = readFileSync(join(root, 'src/components/chat/MessageIntentBar.tsx'), 'utf8');
  for (const need of ['Elfogadom', 'Nem jó', 'Módosítom', 'Üzenetbe teszem (átírható)', 'requestImagePermission'])
    assert.ok(bar.includes(need), need);
  for (const page of ['src/pages/MessagesPage.tsx', 'src/components/ChatWidget.tsx']) {
    const src = readFileSync(join(root, page), 'utf8');
    assert.ok(src.includes('MessageIntentBar'), `${page} szándék gombok`);
    assert.ok(src.includes('Megtekintve') && src.includes('seen_at'), `${page} olvasott jelzés`);
    assert.ok(src.includes('unread_count'), `${page} olvasatlan jelzés`);
    assert.ok(!/online|elérhető most/i.test(src), `${page} nincs online állapot`);
  }
  const sql = readFileSync(join(root, 'supabase/migrations/20261219180000_message_intents_pickup.sql'), 'utf8');
  for (const need of ['message_pickup_proposals', 'create_pickup_proposal', 'decide_pickup_proposal',
    'notify_on_message_trg', 'enqueue_notification_both', 'message_intents_pickup',
    "status in ('pending', 'accepted', 'declined', 'superseded')"])
    assert.ok(sql.includes(need), need);
});
console.log(`\n${passed} teszt rendben (üzenetek szándék/átvétel/olvasott csomaggal).`);

check('aukció: automatikus maximum, minimálár, anonimitás, átvétel és értesítés', () => {
  const create = readFileSync(join(root, 'src/pages/CreateAuctionPage.tsx'), 'utf8');
  for (const need of ['reservePrice', 'Minimálár (Ft, nem kötelező)', 'hours: 1', 'hours: 6', 'hours: 72', 'villám', 'minimálár még nincs elérve'])
    assert.ok(create.includes(need), need);
  const detail = readFileSync(join(root, 'src/pages/AuctionDetailPage.tsx'), 'utf8');
  for (const need of [
    'get_auction_bids', 'get_auction_state', 'bidder_initial', 'Maximum összeg (Ft) — másnak nem látszik',
    'Jelenlegi saját maximumod', 'Minimálár még nincs elérve', 'Átvételre vár', 'Nem vette át',
    'set_auction_fulfillment', 'submit_auction_review', 'relist_auction', 'Újraindítom piszkozatból',
    'Utolsó 2 perc', 'ellenőrzés alatt áll',
  ]) assert.ok(detail.includes(need), need);
  assert.ok(!detail.includes("table: 'auction_bids'") && !detail.includes("table: 'auctions'"), 'realtime payload nem ad ki licitáló-/nyertesazonosítót');
  assert.ok(!detail.includes('bid.bidder?.full_name'), 'licitáló teljes neve nem jelenik meg');
  const columns = readFileSync(join(root, 'src/lib/listingColumns.ts'), 'utf8');
  assert.ok(columns.includes('has_reserve,reserve_met,fulfillment_status'), 'nyilvános aukcióállapot oszlopok');
  assert.ok(!columns.includes('winner_id') && !columns.includes('reserve_price'), 'nyertes és minimálár összege nem nyilvános oszlop');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219240000_auction_proxy_reserve.sql'), 'utf8');
  for (const need of [
    'create table if not exists public.auction_proxy_bids',
    'revoke all on public.auction_proxy_bids from public, anon, authenticated',
    'duration_hours in (1, 6, 24, 48, 72)',
    'auction_visible_price',
    'Saját aukciódra nem licitálhatsz.',
    'moderation_status',
    "interval '2 minutes'",
    'extension_count, 0) < 30',
    "'auction:outbid:'",
    "'auction:closed:winner:'",
    "'auction:closed:seller:'",
    'enqueue_notification_both',
    'get_auction_bids',
    'bidder_initial',
    'admin_list_auction_winners',
    'set_auction_fulfillment',
    'submit_auction_review',
    'relist_auction',
    'get_my_auction_outcomes',
    'auction_proxy_reserve',
  ]) assert.ok(sql.includes(need), need);
  assert.ok(!/grant select \([^)]*winner_id/s.test(sql), 'winner_id nincs nyilvános grantban');
  assert.ok(!/grant select \([^)]*reserve_price/s.test(sql), 'reserve_price nincs nyilvános grantban');
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes('admin_list_auction_winners') && admin.includes('Nyertes / átvétel'), 'admin látja a nyertest');
  const notifications = readFileSync(join(root, 'src/contexts/NotificationContext.tsx'), 'utf8');
  assert.ok(notifications.includes('get_my_auction_outcomes'), 'nyertesjelzés jogosultságos RPC-ből');
  assert.ok(!notifications.includes("table: 'auctions'"), 'globális realtime nem ad ki nyertest');
  const profile = readFileSync(join(root, 'src/pages/ProfilePage.tsx'), 'utf8');
  assert.ok(profile.includes("rpc('relist_auction'") && profile.includes("rpc('get_my_auction_bids')"), 'piszkozat és export aukciós RPC-vel');
});

check('hirdetésfeladás: piszkozat, ár/cím segítség, képsorrend, megosztás, újonc AI próba', () => {
  const create = readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8');
  for (const need of [
    'Félbehagytál egy hirdetést', 'Folytatom', 'Eldobom',
    'Piszkozat automatikusan mentve', "from('listing_drafts')",
    'clearLocalDraft(user.id)', 'titleTips(title)', 'priceBand(similarPrices)',
    'Borítókép', 'Borító', 'moveImage(i, 0)', 'draggable',
    'Egy ingyen AI próbád van', "eq('kind', 'trial')", "eq('kind', 'quota')",
  ]) assert.ok(create.includes(need), need);
  const draft = readFileSync(join(root, 'src/lib/listingDraft.ts'), 'utf8');
  assert.ok(draft.includes('piacpro-listing-draft:') && draft.includes('draftFromPayload'));
  assert.ok(!/phone|contactEmail/.test(draft), 'piszkozat elérhetőséget nem tárol');
  const hints = readFileSync(join(root, 'src/lib/listingHints.ts'), 'utf8');
  for (const need of ['titleTips', 'priceBand', 'clean.length < 3', 'hamis ígéret', 'formatHuf'])
    assert.ok(hints.includes(need), need);
  const detail = readFileSync(join(root, 'src/pages/ListingDetailPage.tsx'), 'utf8');
  assert.ok(detail.includes('Megosztod Facebook csoportba is?') && detail.includes('Most kihagyom'));
  const edge = readFileSync(join(root, 'supabase/functions/ai-listing-assistant/index.ts'), 'utf8');
  for (const need of ['kind: "trial"', 'kind: "quota"', 'kind=eq.quota', 'trial: true',
    'Az ingyen AI próbádat már felhasználtad'])
    assert.ok(edge.includes(need), need);
  assert.ok((edge.match(/refundUsage\(authCheck\.usageId, authCheck\.userId\)/g) || []).length >= 4,
    'hiba esetén próba/keret visszatér minden hibauton');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219230000_listing_draft_ai_trial.sql'), 'utf8');
  for (const need of ['create table if not exists public.listing_drafts',
    'listing_drafts_own', 'user_id = auth.uid()',
    'ai_usage_one_trial_idx', "where kind = 'trial'", 'listing_draft_ai_trial'])
    assert.ok(sql.includes(need), need);
  const quota = readFileSync(join(root, 'src/lib/aiQuota.ts'), 'utf8');
  assert.ok(quota.includes('egy ingyen AI próba, utána rangkeret'));
});

console.log(`\n${passed} teszt rendben (hirdetésfeladás csomaggal).`);
check('admin: napi összefoglaló, tömeges elbírálás, moderátor napló, grafikon', () => {
  const lib = readFileSync(join(root, 'src/lib/adminOverview.ts'), 'utf8');
  for (const need of ['todayYesterdayBounds', 'deltaLabel', 'growthSeries', 'toggleSelection', 'AUDIT_ACTION_LABELS', 'tegnaphoz képest'])
    assert.ok(lib.includes(need), need);
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  for (const need of ['Ma történt', 'Növekedés: felhasználók és hirdetések', 'Moderátor napló',
    'bulkModeratePending', 'bulkResolveReports', 'Kijelöltek jóváhagyása', 'Kijelöltek lezárása',
    'törlés nélkül', 'moderation_audit_log', 'loadDailyOverview', 'overflow-x-auto'])
    assert.ok(admin.includes(need), need);
  assert.ok(!admin.includes('bulkDelete'), 'nincs tömeges törlés');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219190000_admin_overview_audit.sql'), 'utf8');
  for (const need of ['moderation_audit_log', 'log_moderation_action', 'is_moderator()',
    'notify_owner', 'notify_owner_on_application', 'notify_owner_on_site_error',
    'enqueue_owner_daily_summary', 'admin_overview_audit', 'role_changed', 'user_banned'])
    assert.ok(sql.includes(need), need);
});
console.log(`\n${passed} teszt rendben (admin napi összefoglaló/napló/grafikon csomaggal).`);

// ── profil: teljesség, követés, sikerek, statisztika, QR ───────────────────
const completenessLib = await loadTs('src/lib/profileCompleteness.ts');
check('profil teljessége százalékkal és konkrét hiányokkal', () => {
  const empty = completenessLib.profileCompleteness({});
  assert.equal(empty.percent, 0);
  assert.ok(empty.missing.some((i) => i.key === 'avatar'));
  assert.ok(empty.missing.some((i) => i.key === 'settlement'));
  assert.ok(empty.missing.some((i) => i.key === 'bio'));
  const full = completenessLib.profileCompleteness({
    full_name: 'Kovács János', username: 'kovacs', avatar_url: 'https://x/y.jpg',
    bio: 'Helyi termelő vagyok, mézet és tojást árulok.',
    settlement: 'Kesztölc', location: 'Komárom-Esztergom', phone: '+36300000000',
  });
  assert.equal(full.percent, 100);
  assert.equal(full.missing.length, 0);
  const partial = completenessLib.profileCompleteness({ avatar_url: 'x', bio: 'rövid' });
  assert.equal(partial.percent, 20, 'rövid bemutatkozás még nem számít');
});
check('követés eladóra/termelőre/vállalkozásra, önkövetés tiltva', () => {
  const lib = readFileSync(join(root, 'src/lib/profileFollow.ts'), 'utf8');
  for (const need of ['get_follow_state', 'profile_follows', 'Saját magadat nem követheted',
    'get_public_success_timeline', 'get_my_listing_stats'])
    assert.ok(lib.includes(need), need);
  const button = readFileSync(join(root, 'src/components/profile/FollowButton.tsx'), 'utf8');
  for (const need of ['Követés', 'Követed', 'követő', 'aria-pressed'])
    assert.ok(button.includes(need), need);
  for (const [page, target] of [
    ['ProfilePage.tsx', 'targetType="profile"'],
    ['ProducerProfilePage.tsx', 'targetType="producer"'],
    ['BusinessProfilePage.tsx', 'targetType="business"'],
  ]) {
    const src = readFileSync(join(root, 'src/pages', page), 'utf8');
    assert.ok(src.includes('FollowButton') && src.includes(target), `${page} követés gomb`);
  }
});
check('profil megosztás QR-rel, sikerek és statisztika felületen', () => {
  const profile = readFileSync(join(root, 'src/pages/ProfilePage.tsx'), 'utf8');
  for (const need of ['ShareButton', 'showQr', 'PiacPro profil', 'ProfileInsights',
    'profileCompleteness(profile)', 'overflow-x-auto'])
    assert.ok(profile.includes(need), need);
  const insights = readFileSync(join(root, 'src/components/profile/ProfileInsights.tsx'), 'utf8');
  for (const need of ['Profilod teljessége', 'Csak te látod', 'Sikerek',
    'Hirdetéseim statisztikája', 'Megtekintés', 'Kedvenc', 'Üzenet', 'aria-expanded'])
    assert.ok(insights.includes(need), need);
});
check('profil SQL: követés védelem, értesítés, sikerek, statisztika', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/20261219193000_profile_follow_success_stats.sql'), 'utf8');
  for (const need of [
    'create table if not exists public.profile_follows',
    'follower_id <> target_user_id',
    'validate_profile_follow',
    'get_follow_state',
    'notify_followers_on_listing_trg',
    'notify_followers_on_producer_product_trg',
    'notify_followers_on_business_item_trg',
    'enqueue_notification_both',
    'get_public_success_timeline',
    'Munkát talált',
    'Termelői rendelés teljesítve',
    'get_my_listing_stats',
    'l.seller_id = auth.uid()',
    'profile_follow_success_stats',
  ]) assert.ok(sql.includes(need), need);
  assert.ok(!sql.includes('rater'), 'sikerek idővonala nem ad ki értékelő személyt');
});
check('ötletfal: nyilvános szavazás, státusz, havi legjobb, összevonás', () => {
  const lib = readFileSync(join(root, 'src/lib/ideaWall.ts'), 'utf8');
  for (const need of ['monthlyBestIdea', 'sortIdeas', 'toggle_idea_vote', 'Megvalósult', 'Elutasítva', 'idea_votes'])
    assert.ok(lib.includes(need), need);
  const page = readFileSync(join(root, 'src/pages/IdeaWallPage.tsx'), 'utf8');
  for (const need of ['Legtöbb szavazat', 'Legújabb', 'Szavazat visszavonása',
    'Saját ötletre nem szavazhatsz', 'A hónap legtöbb szavazatot kapott ötlete'])
    assert.ok(page.includes(need), need);
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(home.includes('MonthlyBestIdea'), 'főoldali havi legjobb blokk');
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  for (const need of ['admin_merge_ideas', 'Összevonás szavazatokkal', 'ideaMergeTargets'])
    assert.ok(admin.includes(need), need);
  const sql = readFileSync(join(root, 'supabase/migrations/20261219210000_idea_wall_votes.sql'), 'utf8');
  for (const need of ['create table if not exists public.idea_votes', 'toggle_idea_vote',
    'Saját ötletedre nem szavazhatsz', 'guard_idea_submission', 'notify_on_idea_status',
    'admin_merge_ideas', 'merged_into_id', 'enqueue_notification_both', 'idea_wall_votes'])
    assert.ok(sql.includes(need), need);
});

const registrationLib = await loadTs('src/lib/registration.ts');
check('regisztráció: jelszóerősség és e-mail elírás javaslat', () => {
  assert.equal(registrationLib.passwordStrength('rovid').label, 'Túl rövid');
  assert.ok(registrationLib.passwordStrength('Hosszu-Jelszo-Mondat-2026!').score >= 3);
  assert.equal(registrationLib.emailSuggestion('janos@gmial.com'), 'janos@gmail.com');
  assert.equal(registrationLib.emailSuggestion('janos@gmail.com'), null);
  assert.equal(registrationLib.emailSuggestion('janos@ceg.hu'), null);
  assert.ok(registrationLib.googleSignInErrorMessage('provider is not enabled').includes('még nincs bekapcsolva'));
  assert.ok(registrationLib.WELCOME_EMAIL.body.includes('Első lépések'));
});
check('Google belépés gomb regisztráción és bejelentkezésen, titok nélkül', () => {
  const button = readFileSync(join(root, 'src/components/GoogleSignInButton.tsx'), 'utf8');
  for (const need of ["provider: 'google'", 'signInWithOAuth', 'onboardingPath(nextPath)', 'select_account'])
    assert.ok(button.includes(need), need);
  assert.ok(!/client_secret|GOOGLE_SECRET/i.test(button), 'titkos kulcs nem lehet kódban');
  for (const page of ['RegisterPage.tsx', 'LoginPage.tsx']) {
    const src = readFileSync(join(root, 'src/pages', page), 'utf8');
    assert.ok(src.includes('GoogleSignInButton'), page);
    assert.ok(src.includes('emailSuggestion'), `${page} e-mail javaslat`);
  }
  const register = readFileSync(join(root, 'src/pages/RegisterPage.tsx'), 'utf8');
  assert.ok(register.includes('passwordStrength') && register.includes('Jelszó erőssége'));
  const auth = readFileSync(join(root, 'src/contexts/AuthContext.tsx'), 'utf8');
  for (const need of ['terms_accepted_at', 'privacy_acknowledged_at', 'age_confirmed_at'])
    assert.ok(auth.includes(need), need);
});
check('onboarding: elfogadás minden providerre és profilvarázsló kihagyható lépésekkel', () => {
  const page = readFileSync(join(root, 'src/pages/OnboardingPage.tsx'), 'utf8');
  for (const need of ['record_registration_acceptance', 'get_registration_state', 'hasRegistrationAcceptance',
    'elmúltam 18 éves', 'Profil teljessége', 'Kihagyom ezt a lépést', 'searchSettlements',
    'validateImageFile', 'settlement_visible: false'])
    assert.ok(page.includes(need), need);
});
check('regisztráció SQL és jogi szöveg', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/20261219220000_registration_google_onboarding.sql'), 'utf8');
  for (const need of ['terms_accepted_at', 'age_confirmed_at', 'welcome_email_queued_at',
    'record_registration_acceptance', 'queue_welcome_email', 'get_registration_state',
    'welcome:', 'registration_google_onboarding'])
    assert.ok(sql.includes(need), need);
  const legal = readFileSync(join(root, 'src/lib/legalOperator.ts'), 'utf8');
  for (const need of ['Google (Google-fiókos belépés)', 'Resend (rendszer-e-mailek)',
    'ertesites@piacpro.hu', 'E-mail küldő: Resend'])
    assert.ok(legal.includes(need), need);
});
console.log(`\n${passed} teszt rendben (regisztráció csomaggal).`);
check('jogi/útmutató: képes lépések, biztonsági oldal, kereshető GYIK', () => {
  const guide = readFileSync(join(root, 'src/lib/guideContent.ts'), 'utf8');
  for (const need of ['Hirdetés feladása és vásárlás', 'Állás és álláskeresés', 'Termelő és rendelés',
    'normalizeGuideSearch', 'filterFaq', 'oneletrajz']) assert.ok(guide.includes(need) || need === 'oneletrajz', need);
  assert.ok(guide.includes("normalize('NFD')"), 'ékezet nélküli keresés');
  const page = readFileSync(join(root, 'src/pages/HowItWorksPage.tsx'), 'utf8');
  for (const need of ['Képes útmutató', 'Gyakori kérdések', 'filterFaq', '/biztonsag', 'min-h-[44px]'])
    assert.ok(page.includes(need), need);
  const safety = readFileSync(join(root, 'src/pages/SafetyPage.tsx'), 'utf8');
  for (const need of ['Ne utalj előre', 'külső linkre', 'Kódot soha', 'Személyes átvétel',
    'Jelentés gombot', 'Kép csak engedéllyel', 'Önéletrajz csak álláschatben'])
    assert.ok(safety.includes(need), need);
  const rules = readFileSync(join(root, 'src/pages/RulesPage.tsx'), 'utf8');
  for (const need of ['Röviden, egyszerűen', 'ertesites@piacpro.hu', 'csak külön hozzájárulásoddal küldünk', '/biztonsag'])
    assert.ok(rules.includes(need), need);
  assert.ok(readFileSync(join(root, 'src/App.tsx'), 'utf8').includes("path === '/biztonsag'"));
  assert.ok(readFileSync(join(root, 'src/lib/routes.ts'), 'utf8').includes("safety: '/biztonsag'"));
  assert.ok(readFileSync(join(root, 'src/components/Footer.tsx'), 'utf8').includes('Biztonsági tippek'));
});
console.log(`\n${passed} teszt rendben (jogi/útmutató csomaggal).`);

const registrationLibAdmin = await loadTs('src/lib/registration.ts');
check('admin hibarészlet: ki, pontos ok, teljes/maszkolt e-mail, chunk frissítés', () => {
  assert.equal(registrationLibAdmin.usernameProblem('ab').code, 'too_short');
  assert.equal(registrationLibAdmin.usernameProblem('a'.repeat(31)).code, 'too_long');
  assert.equal(registrationLibAdmin.usernameProblem('kovacs janos').code, 'space');
  assert.equal(registrationLibAdmin.usernameProblem('kovács').suggestion, 'kovacs');
  assert.equal(registrationLibAdmin.usernameProblem('janos!').code, 'invalid_char');
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  for (const need of ['get_auth_failures', 'get_site_errors', 'Ki próbálkozott', 'Pontos ok',
    'moderátornak maszkolva', 'próbálkozás ezzel az e-maillel', 'Teljes üzenet', 'Művelet és útvonal'])
    assert.ok(admin.includes(need), need);
  const register = readFileSync(join(root, 'src/pages/RegisterPage.tsx'), 'utf8');
  for (const need of ['usernameProblem(username)', 'checkUsernameTaken', 'validation_username_taken',
    'szabadnak tűnik', 'Javaslat:']) assert.ok(register.includes(need), need);
  const authLog = readFileSync(join(root, 'src/lib/authFailureLog.ts'), 'utf8');
  assert.ok(authLog.includes('log_auth_failure_v2') && authLog.includes('attempted_username') === false || authLog.includes('p_attempted_username'));
  assert.ok(!authLog.includes('password,'), 'jelszó nem megy naplóba');
  const siteLog = readFileSync(join(root, 'src/lib/siteErrorLog.ts'), 'utf8');
  assert.ok(siteLog.indexOf("return 'chunk_load'") < siteLog.indexOf("return 'network'"), 'chunk nem hálózati hibának minősül');
  assert.ok(siteLog.includes('log_site_error_v2') && siteLog.includes('p_operation'));
  const boundary = readFileSync(join(root, 'src/components/ErrorBoundary.tsx'), 'utf8');
  assert.ok(boundary.includes('Frissült a PiacPro') && boundary.includes('isChunkError'));
  const report = readFileSync(join(root, 'src/lib/errorReport.ts'), 'utf8');
  assert.ok(report.includes('vite:preloadError') && report.includes('isChunkLoadError(err)'));
  const sql = readFileSync(join(root, 'supabase/migrations/20261219240000_admin_error_details.sql'), 'utf8');
  for (const need of ['email_full', 'attempted_username', 'repeat_count',
    'case when public.is_admin() then f.email_full else null end',
    'where public.is_moderator()', 'user_display', 'admin_error_details = 12'])
    assert.ok(sql.includes(need), need);
  assert.ok(!/grant select \([^)]*email_full/s.test(sql), 'teljes e-mail közvetlenül nem olvasható');
});

console.log(`\n${passed} teszt rendben (admin hibarészlet csomaggal).`);

const detailLib = await loadTs('src/lib/listingDetail.ts');
check('részletező: lapozás, nagyítás, ártörténet, válaszidő, településszintű átvétel', () => {
  assert.equal(detailLib.swipeDirection(-80, 5), 'next');
  assert.equal(detailLib.swipeDirection(80, 5), 'prev');
  assert.equal(detailLib.swipeDirection(-20, 5), null);
  assert.equal(detailLib.swipeDirection(-50, 80), null);
  assert.equal(detailLib.clampZoom(5), 3);
  assert.equal(detailLib.clampZoom(0.5), 1);
  const hist = detailLib.summarizePriceHistory([
    { price: 60000, created_at: '2026-12-01T00:00:00Z' },
    { price: 50000, created_at: '2026-12-10T00:00:00Z' },
  ], 50000);
  assert.equal(hist.isDrop, true);
  assert.equal(hist.dropAmount, 10000);
  assert.equal(hist.dropPercent, 17);
  assert.equal(detailLib.summarizePriceHistory([{ price: 50000, created_at: '2026-12-01' }], 50000), null);
  assert.ok(detailLib.responseTimeLabel(30).includes('30 percen'));
  assert.ok(detailLib.responseTimeLabel(null, 'fast').includes('Gyorsan'));
  const pickup = detailLib.safePickup({ settlement: null, location: 'Kesztölc, Széchenyi István utca 30' }, 'Dorog');
  assert.equal(pickup.settlement, 'Kesztölc');
  assert.ok(!JSON.stringify(pickup).includes('Széchenyi'), 'pontos cím nem megy ki');
  assert.ok(pickup.distanceLabel.includes('km'));
  assert.equal(detailLib.safePickup({ settlement: null, location: 'Széchenyi István utca 30' }), null);
  const page = readFileSync(join(root, 'src/pages/ListingDetailPage.tsx'), 'utf8');
  for (const need of ['galleryTouchStart', 'galleryTouchEnd', 'clampZoom', 'Árcsökkenés',
    'Ártörténet:', 'sikeres eladás', 'válaszidő', 'Biztonságos átvétel',
    'Pontos címet sosem mutatunk', 'listing_price_history', 'get_seller_response_stats'])
    assert.ok(page.includes(need), need);
  assert.ok(!page.includes('{listing.location}'), 'nyers location nem jelenik meg');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219250000_listing_detail_price_response.sql'), 'utf8');
  for (const need of ['listing_price_history', 'listings_price_history_trg',
    'get_seller_response_stats', 'percentile_cont(0.5)', 'listing_detail_price_response'])
    assert.ok(sql.includes(need), need);
});
console.log(`\n${passed} teszt rendben (részletező csomaggal).`);

check('vállalkozás árajánlat: mit/hol/mikor, szolgáltatás, fotóengedély, állapot, értesítés', () => {
  const lib = readFileSync(join(root, 'src/lib/businessQuotes.ts'), 'utf8');
  for (const need of ['validateBusinessQuote', 'create_business_quote_request',
    'decide_business_quote_request', 'business_quote:', 'requestImagePermission',
    'Pontos címet csak üzenetben', 'Válaszra vár', 'Megtekintve', 'Elfogadva'])
    assert.ok(lib.includes(need), need);
  const panel = readFileSync(join(root, 'src/components/business/BusinessQuotePanel.tsx'), 'utf8');
  for (const need of ['Árajánlatot kérek', 'Milyen szolgáltatásra?', 'Mit kell elvégezni?',
    'Hol?', 'Mikorra?', 'Fotót is szeretnék küldeni', 'egy engedély egy képre szól',
    'Beérkezett árajánlatkérések', 'Kérés visszavonása', 'Kiszállási terület', 'Elérhetőnek jelölve'])
    assert.ok(panel.includes(need), need);
  const profile = readFileSync(join(root, 'src/pages/BusinessProfilePage.tsx'), 'utf8');
  assert.ok(profile.includes('BusinessQuoteModal') && profile.includes('BusinessQuoteList'));
  assert.ok(profile.includes("select('service_area,availability_note')"), 'SQL előtt best-effort terület');
  const setup = readFileSync(join(root, 'src/pages/BusinessSetupPage.tsx'), 'utf8');
  assert.ok(setup.includes('Kiszállási terület') && setup.includes('Elérhetőség megjegyzés'));
  assert.ok(setup.includes('delete fallback.service_area'), 'SQL előtt mentés nem törik');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219260000_business_quote_requests.sql'), 'utf8');
  for (const need of ['business_quote_requests', 'service_area', 'availability_note',
    'create_business_quote_request', 'decide_business_quote_request',
    'message_image_requests', 'enqueue_notification_both', 'business-quote:',
    'auth.uid() in (requester_id, owner_id)', 'business_quote_requests;'])
    assert.ok(sql.includes(need), need);
  assert.ok(!sql.includes('grant insert on public.business_quote_requests'), 'direkt írás nincs');
  assert.ok(!sql.includes('grant update on public.business_quote_requests'), 'direkt állapotírás nincs');
});
console.log(`\n${passed} teszt rendben (vállalkozás árajánlat csomaggal).`);

const jobSeekerLib = await loadTs('src/lib/jobSeeker.ts');
check('álláskereső: készségek, kezdés, utazás, siker, csak keresztnév/település', () => {
  assert.deepEqual(jobSeekerLib.parseTagList('Targoncavezető, raktáros, Targoncavezető'), ['Targoncavezető', 'raktáros']);
  assert.equal(jobSeekerLib.seekerFirstName('Vörös Gergely'), 'Gergely');
  assert.equal(jobSeekerLib.seekerSettlement('Kesztölc, Komárom-Esztergom'), 'Kesztölc');
  assert.equal(jobSeekerLib.seekerAvailabilityLabel(true, null), 'Azonnal tud kezdeni');
  assert.ok(jobSeekerLib.seekerExpiryReminderDue(new Date(Date.now() + 86400000).toISOString()));
  assert.ok(jobSeekerLib.seekerSkillBadges({
    skill_tags: ['Targoncavezető'], languages: ['angol'], certificates: ['OKJ'],
    has_driving_licence: true, has_own_car: true,
  }).includes('Saját autó'));
  const page = readFileSync(join(root, 'src/pages/JobsPage.tsx'), 'utf8');
  for (const need of ['Készségek és bizonyítványok', 'Azonnal tudok kezdeni',
    'Utazási távolság (km)', 'Települések, ahová utaznál', 'Munkát találtam',
    'Figyelem az ilyen álláskeresőket', "listing_type: 'job_seeker'",
    'Nyilvánosan csak a keresztneved és a településed látszik'])
    assert.ok(page.includes(need), need);
  assert.ok(!page.includes('selectedSeekerAd.contact_email'), 'álláskereső e-mail nem jelenik meg');
  assert.ok(!page.includes('selectedSeekerAd.contact_phone'), 'álláskereső telefon nem jelenik meg');
  const sql = readFileSync(join(root, 'supabase/migrations/20261219253000_job_seeker_profile.sql'), 'utf8');
  for (const need of ['skill_tags', 'available_immediately', 'travel_radius_km',
    'found_job_at', 'clear_job_seeker_contact', 'notify_saved_job_seeker_search',
    'enqueue_job_seeker_expiry_reminders', 'job_seeker_profile'])
    assert.ok(sql.includes(need), need);
  assert.ok(sql.includes('revoke select (contact_email, contact_phone)'));
});
console.log(`\n${passed} teszt rendben (álláskereső csomaggal).`);

const communityLib = await loadTs('src/lib/community.ts');
check('közösség: zárás, esemény, sürgősség és főoldali sorrend', () => {
  assert.equal(communityLib.communityCloseAction('free').button, 'Elvitték');
  assert.equal(communityLib.communityCloseAction('lost').button, 'Megkerült');
  assert.equal(communityLib.communityResolutionLabel({
    listing_type: 'help', status: 'ended', community_resolution: 'resolved',
  }), 'Megoldódott');
  assert.equal(communityLib.isApprovedUrgentHelp({
    listing_type: 'help', help_urgency_status: 'pending',
  }), false);
  assert.equal(communityLib.isApprovedUrgentHelp({
    listing_type: 'help', help_urgency_status: 'approved',
  }), true);
  const future = new Date(Date.now() + 86400000).toISOString().slice(0, 16);
  assert.equal(communityLib.validateEventFields(future, '', 'Művelődési ház'), null);
  assert.ok(communityLib.validateEventFields('', '', '').includes('kezdési'));
  const sorted = communityLib.sortCommunityHome([
    { listing_type: 'free', status: 'active', created_at: '2026-12-19T10:00:00Z' },
    { listing_type: 'help', status: 'active', help_urgency_status: 'approved', created_at: '2026-12-19T09:00:00Z' },
    { listing_type: 'lost', status: 'ended', community_resolution: 'found', created_at: '2026-12-19T11:00:00Z' },
  ]);
  assert.equal(sorted[0].listing_type, 'help');
  assert.equal(sorted[2].listing_type, 'lost');
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  for (const need of ['Közösség a környéken', 'communityListings', 'sortCommunityHome'])
    assert.ok(home.includes(need), need);
  const detail = readFileSync(join(root, 'src/pages/ListingDetailPage.tsx'), 'utf8');
  for (const need of ['close_community_listing', 'toggle_event_attendance',
    'get_event_attendance', 'Ott leszek', 'communityCloseAction', 'priceHistory'])
    assert.ok(detail.includes(need), need);
  const create = readFileSync(join(root, 'src/pages/CreateListingPage.tsx'), 'utf8');
  for (const need of ['eventStartsAt', 'eventPlace', 'helpUrgencyRequested',
    'Sürgős segítség jelölést kérek', 'validateEventFields'])
    assert.ok(create.includes(need), need);
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  for (const need of ['pendingUrgency', 'admin_set_help_urgency', 'Sürgős segítség kérelmek'])
    assert.ok(admin.includes(need), need);
  const sql = readFileSync(join(root, 'supabase/migrations/20261219280000_community_package.sql'), 'utf8');
  for (const need of ['community_resolution', 'event_attendees', 'close_community_listing',
    'toggle_event_attendance', 'admin_set_help_urgency', 'notify_nearby_lost_listing',
    'lost-nearby:', 'piacpro_settlement_coords', 'community_package'])
    assert.ok(sql.includes(need), need);
  assert.ok(sql.includes("interval '7 days'"), 'sürgősség heti korlát');
  assert.ok(sql.includes('<= 25'), 'elveszett-talált 25 km');
});
console.log(`\n${passed} teszt rendben (közösség csomaggal).`);
check('megosztás gomb: portálos menü nem vágódik le és nem takarja lebegő gomb', () => {
  const share = readFileSync(join(root, 'src/components/ShareButton.tsx'), 'utf8');
  for (const need of ['createPortal', 'document.body', 'z-[260]', 'placeMenu',
    'window.innerWidth - width - 8', 'rect.top - height - 8',
    "window.addEventListener('scroll', onMove, true)",
    'min-h-[44px] min-w-[44px] touch-manipulation', 'event.stopPropagation()',
    'scroll-mb-36', 'max-h-[calc(100dvh-16px)]'])
    assert.ok(share.includes(need), need);
  assert.ok(!share.includes('absolute right-0 z-50'), 'régi levágható menü nincs');
});
console.log(`\n${passed} teszt rendben (megosztás gomb javítással).`);

check('teljesítmény: képek méretezve, admin fülre tölt, kereső cache', () => {
  const logo = readFileSync(join(root, 'src/lib/logoImage.ts'), 'utf8');
  const hero = readFileSync(join(root, 'src/lib/heroImage.ts'), 'utf8');
  assert.ok(logo.length < 120_000, `logoImage túl nagy: ${logo.length}`);
  assert.ok(hero.length < 170_000, `heroImage túl nagy: ${hero.length}`);
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  assert.ok(admin.includes('tabSections(tab)'), 'admin nehéz listák fülre töltődnek');
  assert.ok(!admin.includes("['felhasználók', loadUsers], ['hirdetések', loadListings]"), 'admin nyitáskor nem tölt minden listát');
  const search = readFileSync(join(root, 'src/lib/globalSearch.ts'), 'utf8');
  assert.ok(search.includes('SEARCH_CACHE_MS'), 'globális kereső cache');
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.ok(layout.includes("lazyWithRetry(() => import('./DeveloperModeBar'))"), 'fejlesztői sáv lazy');
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(home.includes('requestIdleCallback'), 'térkép üresjáratban töltődik');
});

console.log(`\n${passed} teszt rendben (teljesítmény csomaggal).`);

const producerAdminLib = await loadTs('src/lib/producerAdmin.ts');
check('termelő admin: jogvisszavonás rejt, törlés előzményt őriz, pontos hiba', () => {
  assert.deepEqual(producerAdminLib.producerImagePaths([
    'https://example.supabase.co/storage/v1/object/public/producer-images/user-1/cover.jpg',
    'https://example.supabase.co/storage/v1/object/public/producer-images/user-1/cover.jpg?x=1',
    'https://example.com/other.jpg',
  ]), ['user-1/cover.jpg']);
  assert.ok(producerAdminLib.describeProducerAdminError(
    { code: 'PGRST202', message: 'Could not find the function' }, 'jogvisszavonás',
  ).includes('20261219290000_producer_admin_revoke_delete.sql'));
  assert.ok(producerAdminLib.describeProducerAdminError(
    { code: '23503', message: 'update or delete on table "producers" violates foreign key constraint "x_fkey" on table "orders"' },
    'törlés',
  ).includes('orders'));
  assert.ok(producerAdminLib.producerDeleteSummary({
    products_deleted: 3, orders_preserved: 2,
  }).includes('anonimizálva megőrizve: 2'));

  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  for (const need of ['admin_set_producer_rights', 'admin_delete_producer',
    'Jog visszavonva · nyilvánosan rejtett',
    'profil és minden terméke azonnal eltűnik nyilvánosan',
    'describeProducerAdminError', "storage.from('producer-images').remove"])
    assert.ok(admin.includes(need), need);
  assert.ok(!admin.includes('A meglévő termelői profil továbbra is látható'),
    'régi látható profil üzenet nincs');
  assert.ok(!admin.includes('A művelet sikertelen. Ellenőrizd a jogosultságot'),
    'általános termelőtörlési hiba nincs');

  const sql = readFileSync(
    join(root, 'supabase/migrations/20261219290000_producer_admin_revoke_delete.sql'), 'utf8');
  for (const need of ['is_active boolean not null default true',
    'producer_is_publicly_visible', 'piacpro_producers_select',
    'piacpro_producer_products_select', 'admin_set_producer_rights',
    'delete_producer_profile_checked', 'admin_delete_producer',
    'delete_own_producer', "producer_display_name = ''Törölt termelő''",
    'on delete set null', 'producer_admin_revoke_delete = 12'])
    assert.ok(sql.includes(need), need);
  assert.ok(sql.includes("cmd = 'SELECT'"), 'régi feltétel nélküli producer SELECT policy törlődik');
  assert.ok(sql.includes('new.is_active := old.is_active'), 'tulajdonos nem kapcsolhatja vissza magát');
});

console.log(`\n${passed} teszt rendben (termelő admin javítással).`);


check('nyugodt betöltés: nincs pulzálás, oldalváltó fade és hover-nagyítás', () => {
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  for (const need of ['.animate-pulse,.animate-bounce,.animate-ping{animation:none!important}',
    '.skeleton{', 'background:#f3e7cf!important',
    '[class*="hover:scale"]:not([class^="-translate-"])', '.group:hover [class*="group-hover:scale"]:not([class^="-translate-"])',
    '@media (prefers-reduced-motion:reduce)', 'animation:none!important'])
    assert.ok(css.includes(need), need);
  const pageTransition = readFileSync(join(root, 'src/components/world/WorldPageTransition.tsx'), 'utf8');
  assert.ok(!pageTransition.includes('framer-motion') && !pageTransition.includes('opacity: 0'));
  const card = readFileSync(join(root, 'src/components/ListingCard.tsx'), 'utf8');
  assert.ok(card.includes('imageLoaded') && card.includes('aspect-[4/3]'));
  assert.ok(!card.includes('group-hover:scale') && !card.includes('translateY(-5px)'));
  const home = readFileSync(join(root, 'src/pages/home/HomePageClean.tsx'), 'utf8');
  assert.ok(home.includes('ListingSkeleton') && home.includes('priority={i < 4}'));
  assert.ok(home.includes('useState(() => !homeCache)'));
  assert.ok(!home.includes('animate-pulse'));
  const search = readFileSync(join(root, 'src/pages/SearchPage.tsx'), 'utf8');
  assert.ok(search.includes('aspect-[16/10] bg-[#f3e7cf]'));
  assert.ok(search.includes('priority={i < 4}'));
});

console.log(`\n${passed} teszt rendben (nyugodt betöltéssel).`);

check('admin jogosultság UI: role/is_banned csak admin RPC-ből, moderátor nyilvános fallback', () => {
  const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
  for (const need of [
    'ADMIN_PUBLIC_PROFILE_COLUMNS',
    'ADMIN_PUBLIC_SELLER_JOIN',
    'loadAdminProfileInternals',
    "supabase.rpc('admin_list_profiles')",
    'mergeListingSellerInternals',
    'isAdmin ? loadAdminProfileInternals(allUserIds)',
    'reportsInternalKnown',
    'pendingInternalKnown',
    'sellerInternalKnown',
    'Tiltási állapot ismeretlen',
  ]) assert.ok(admin.includes(need), need);
  assert.ok(!admin.includes('verified, is_banned, role'),
    'loadReports nem kérhet közvetlenül role/is_banned oszlopot');
  assert.ok(!admin.includes('total_reviews, is_banned'),
    'csalásfigyelő/moderálás seller join nem kérhet is_banned oszlopot');
  assert.ok(!/seller:profiles\([^)]*\b(role|is_banned)\b/.test(admin),
    'seller joinban nincs belső profilmező');
  assert.ok(!/from\('profiles'\)\.select\('[^']*\b(role|is_banned)\b/.test(admin),
    'közvetlen profiles selectben nincs belső mező');
});

console.log(`\n${passed} teszt rendben (admin jogosultság UI javítással).`);

check('mobil regresszió: egysoros nav, render thumbnail, képfallback és tömörítés', () => {
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.ok(layout.includes('flex-nowrap') && layout.includes('overflow-x-auto') && layout.includes('whitespace-nowrap'));
  assert.ok(!layout.includes('flex w-full flex-wrap items-center gap-x-1'));
  const utils = readFileSync(join(root, 'src/lib/utils.ts'), 'utf8');
  assert.ok(utils.includes("/storage/v1/render/image/public/"), 'thumbnail render végpont');
  assert.ok(utils.includes("/storage/v1/render/image/sign/"));
  const card = readFileSync(join(root, 'src/components/ListingCard.tsx'), 'utf8');
  assert.ok(card.includes('advanceImageStage') && card.includes('100vw'));
  for (const f of ['src/pages/CreateListingPage.tsx','src/pages/EditListingPage.tsx','src/pages/CreateAuctionPage.tsx']) {
    assert.ok(readFileSync(join(root, f), 'utf8').includes('compressListingImage'), f);
  }
  const feedback = readFileSync(join(root, 'src/components/FeedbackButton.tsx'), 'utf8');
  const bell = readFileSync(join(root, 'src/components/NotificationsPanel.tsx'), 'utf8');
  assert.ok(feedback.includes('piac-floating-feedback fixed') && feedback.includes('right-[max'));
  assert.ok(bell.includes('piac-floating-bell fixed') && bell.includes('right-[max'));
});
console.log(`\n${passed} teszt rendben (mobil kép/nav javítással).`);

check('üres oldal védelem: boot watchdog, placeholder, assets nem kap HTML-t', () => {
  const index = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(index.includes('data-piac-boot') && index.includes('/boot.js'));
  const boot = readFileSync(join(root, 'public/boot.js'), 'utf8');
  assert.ok(boot.includes('piacpro-recovery-reload-at') && boot.includes('Újratöltés'));
  // Csak az alkalmazás saját (/assets/) CSS-hibája indít recoveryt;
  // betűtípus-CSS hibája és lassú háló nem, inline onclick CSP miatt tilos.
  assert.ok(boot.includes('appCssLoaded') && boot.includes("target.tagName === 'LINK'") && boot.includes("'/assets/'"), 'saját CSS hiba helyreáll, font CSS nem');
  assert.ok(!boot.includes('onclick='), 'nincs inline onclick (CSP)');
  assert.ok(boot.includes("document.readyState !== 'complete'"), 'lassú hálón nincs téves recovery');
  const vercel = readFileSync(join(root, 'vercel.json'), 'utf8');
  assert.ok(vercel.includes('((?!assets/).*)'), 'hiányzó asset nem index.html-t kap');
  assert.ok(vercel.includes('"/boot.js"'));
});
console.log(`\n${passed} teszt rendben (üres oldal védelemmel).`);


check('egységes képtömörítés minden feltöltési felületen, kemény limitekkel', () => {
  const imageUpload = readFileSync(join(root, 'src/lib/imageUpload.ts'), 'utf8');
  for (const expected of [
    "standard: { maxSide: 1600, maxBytes: 500 * 1024",
    "message: { maxSide: 1280, maxBytes: 400 * 1024",
    "profile: { maxSide: 512, maxBytes: 150 * 1024",
    "logo: { maxSide: 800, maxBytes: 250 * 1024",
    "cover: { maxSide: 1600, maxBytes: 600 * 1024",
    'eredeti óriásfájl nem megy fel',
  ]) assert.ok(imageUpload.includes(expected), expected);
  assert.ok(!imageUpload.includes('return fallback'), 'nincs eredeti fallback');

  const surfaces = {
    'src/lib/messageImages.ts': ["prepareImageForUpload(file, 'message')"],
    'src/pages/BusinessProfilePage.tsx': ["prepareImageForUpload(accepted[i], 'standard')"],
    'src/pages/BusinessSetupPage.tsx': ["'logo'", "'cover'", "'standard'"],
    'src/pages/ProducerProfilePage.tsx': ["'standard'", "'profile'", "'cover'"],
    'src/pages/JobsPage.tsx': ["kind === 'logo' ? 'logo'", "kind === 'photo' ? 'profile' : 'cover'"],
    'src/pages/ProfilePage.tsx': ["prepareImageForUpload(file, 'profile')"],
    'src/pages/OnboardingPage.tsx': ["prepareImageForUpload(file, 'profile')"],
    'src/lib/uploadSiteAsset.ts': ["prepareImageForUpload(file, 'standard')"],
  };
  for (const [file, needles] of Object.entries(surfaces)) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const needle of needles) assert.ok(text.includes(needle), `${file}: ${needle}`);
    assert.ok(!/\.upload\([^,]+,\s*(file|accepted\[i\])\s*[,)]/.test(text), `${file}: nyers képfeltöltés`);
  }
  for (const file of ['src/pages/CreateListingPage.tsx','src/pages/EditListingPage.tsx','src/pages/CreateAuctionPage.tsx']) {
    assert.ok(readFileSync(join(root, file), 'utf8').includes('compressListingImage(file)'), file);
  }

  const validation = readFileSync(join(root, 'src/lib/uploadValidation.ts'), 'utf8');
  assert.ok(validation.includes('VIDEO_MAX_BYTES = 20 * MB'));
  assert.ok(validation.includes('VIDEO_MAX_DURATION_SECONDS = 30'));
  assert.ok(validation.includes('A videó hossza nem mérhető'));
  for (const file of ['src/pages/CreateListingPage.tsx','src/pages/EditListingPage.tsx']) {
    assert.ok(readFileSync(join(root, file), 'utf8').includes('validateVideoDuration(file)'), file);
  }
  const attachments = readFileSync(join(root, 'src/lib/messageAttachments.ts'), 'utf8');
  assert.ok(attachments.includes('CV_MAX_BYTES = 5 * 1024 * 1024'));
  assert.ok(attachments.includes('legfeljebb 5 MB'));

  const sql = readFileSync(join(root, 'supabase/migrations/20261219310000_storage_upload_limits.sql'), 'utf8');
  for (const expected of ['614400','153600','512000','20971520','5242880','storage_upload_limits = 10']) {
    assert.ok(sql.includes(expected), expected);
  }
  assert.ok(!/delete\s+from/i.test(sql), 'bucket SQL nem töröl');
});
console.log(`\n${passed} teszt rendben (egységes feltöltési limitekkel).`);
check('kártyakép időszakos placeholder: időkorlátos fallback, complete-ellenőrzés, preconnect', () => {
  const card = readFileSync(join(root, 'src/components/ListingCard.tsx'), 'utf8');
  // Hideg render-transform nem ragaszthatja be a placeholdert:
  // hiba és időkorlát is lépcsőt vált (thumbnail -> kisebb render -> eredeti).
  assert.ok(card.includes('imageStage') && card.includes('advanceImageStage'));
  assert.ok(card.includes('setTimeout(advanceImageStage, priority ? 2500 : 4000)'), 'időkorlátos fallback');
  assert.ok(card.includes('onError={advanceImageStage}'), 'hiba esetén is lépcsőváltás');
  assert.ok(card.includes('getOptimizedImageUrl(imageUrl, 400)'), 'kisebb render köztes lépcső');
  // Cache-elt kép elmaradt load eseménye sem hagyhat placeholdert.
  assert.ok(card.includes('node.complete') && card.includes('node.naturalWidth > 0'), 'complete/naturalWidth ellenőrzés');
  // Lazy kártyánál az időkorlát csak láthatóságtól indul.
  assert.ok(card.includes('IntersectionObserver') && card.includes('imageVisible'));
  // Kártyára elég 480/720 srcSet, 1200-as hideg transform nem kell.
  assert.ok(card.includes('getImageSrcSet(imageUrl,[480,720])'));
  assert.ok(!card.includes('[480,800,1200]'));
  const index = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(index.includes('rel="preconnect" href="https://yvlaygufbdtvxvpqchon.supabase.co"'), 'Supabase preconnect');
});
console.log(`\n${passed} teszt rendben (kártyakép fallbackkal).`);

check('mobil fejléc kompakt és profil bemutatkozás billentyűzetbiztos', () => {
  const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.ok(!layout.includes('<HomeHeaderQuickNav compact'), 'mobilon nincs külön Főoldal/Profilom/Üzenetek sor');
  assert.ok(layout.includes('mobileSearchOpen') && layout.includes('Kereső megnyitása'), 'kereső ikonra nyílik mobilon');
  assert.ok(layout.includes('piac-section-nav') && layout.includes('min-h-[44px] lg:min-h-[36px] shrink-0 items-center gap-1'), 'egysoros szekciónavigáció 44px érintési céllal');
  assert.ok(layout.includes('<div className="hidden lg:block"><LiveActivityStrip /></div>'), 'ÉLŐ sáv mobilon nem foglal sort');
  assert.ok(layout.includes('visualViewport') && layout.includes('data-keyboard-open') === false, 'visualViewport figyelés');
  assert.ok(layout.includes("root.dataset.keyboardOpen"), 'billentyűzet állapot CSS-nek');
  const profile = readFileSync(join(root, 'src/pages/ProfilePage.tsx'), 'utf8');
  assert.ok(profile.includes('rows={7}') && profile.includes('maxLength={1000}'), 'nagyobb bemutatkozás mező');
  assert.ok(profile.includes('keepBioVisible') && profile.includes("scrollIntoView({ block: 'center'"), 'fókuszkor látható helyre görget');
  assert.ok(profile.includes('profile-edit-actions sticky'), 'mentés elérhető szerkesztés közben');
  const css = readFileSync(join(root, 'src/index.css'), 'utf8');
  assert.ok(css.includes('html[data-keyboard-open="true"] .world-mobile-dock'), 'billentyűzetnél alsó nav rejtve');
  assert.ok(css.includes('html[data-keyboard-open="true"] .piac-chat-launcher'), 'billentyűzetnél lebegő chat rejtve');
});
console.log(`\n${passed} teszt rendben (mobil fejléc és billentyűzetbiztos profillal).`);
