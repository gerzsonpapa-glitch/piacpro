#!/usr/bin/env node
/**
 * PiacPro alaplogika tesztek — függőség nélkül (node scripts/test-core.mjs).
 * A TS modulokat a meglévő typescript devDependency-vel transzpiláljuk
 * ideiglenes fájlba, így régebbi Node-on is fut.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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
    insert: async (payload) => { calls.push({ table, op: 'insert', payload }); return { error: null }; },
    upsert: async (payload) => { calls.push({ table, op: 'upsert', payload }); return { error: null }; },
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

const prepared = new Map();
function prepareTs(rel) {
  if (prepared.has(rel)) return prepared.get(rel);
  const source = readFileSync(join(root, rel), 'utf8');
  let code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  // Relatív importok átírása a transzpilált fájlokra (rekurzívan).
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
  assert.equal(rank.resolveRank({ rank_level: 3 }).title, 'Profi eladó');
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
  assert.match(upload.validateImageFile(jpg('a.jpg', 11 * upload.MB)), /túl nagy.*10 MB/);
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
  assert.match(upload.validateVideoFile({ name: 'v.mp4', type: 'video/mp4', size: 101 * upload.MB }), /100 MB/);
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
  globalThis.localStorage.setItem('piacpro:notification-prefs:v1', '{sérült');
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

await checkAsync('mentett keresés: duplikátum frissít, kapcsoló és törlés szinkronizál', async () => {
  globalThis.localStorage.clear();
  stub.calls.length = 0;
  const first = await saved.addSavedSearch({ ...baseSearch, query: 'Bicikli' }, 'user-1');
  assert.equal(first.duplicate, false);
  assert.equal(first.synced, true);
  const again = await saved.addSavedSearch({ ...baseSearch, query: 'bicikli' }, 'user-1');
  assert.equal(again.duplicate, true);
  assert.equal(again.search.id, first.search.id);
  assert.equal(saved.listSavedSearches().length, 1);

  const off = await saved.toggleSavedSearchNotify(first.search.id, false, 'user-1');
  assert.equal(off.search.notify, false);
  assert.equal(off.synced, true);
  assert.ok(stub.calls.some((c) => c.table === 'saved_searches' && c.op === 'update' && c.payload.notify === false));
  // Újramentés visszakapcsolja a jelzést, továbbra is egy példányban.
  const reSaved = await saved.addSavedSearch({ ...baseSearch, query: 'bicikli' }, 'user-1');
  assert.equal(reSaved.search.notify, true);
  assert.equal(saved.listSavedSearches().length, 1);

  const removed = await saved.removeSavedSearch(first.search.id, 'user-1');
  assert.equal(removed.synced, true);
  assert.equal(saved.listSavedSearches().length, 0);
  assert.ok(stub.calls.some((c) => c.table === 'saved_searches' && c.op === 'delete'));
});

await checkAsync('árfigyelés: duplikátum célárat frissít és újraaktivál, validáció', async () => {
  globalThis.localStorage.clear();
  const first = await saved.addPriceAlert(
    { listingId: 'listing-1', title: 'Bicikli', targetPrice: 40000, lastSeenPrice: 50000 }, 'user-1',
  );
  assert.equal(first.duplicate, false);
  await saved.togglePriceAlertActive(first.alert.id, false, 'user-1');
  assert.equal(saved.findPriceAlertForListing('listing-1').active, false);
  const updated = await saved.addPriceAlert(
    { listingId: 'listing-1', title: 'Bicikli', targetPrice: 35000, lastSeenPrice: 48000 }, 'user-1',
  );
  assert.equal(updated.duplicate, true);
  assert.equal(updated.alert.id, first.alert.id);
  assert.equal(updated.alert.targetPrice, 35000);
  assert.equal(updated.alert.active, true);
  assert.equal(saved.listPriceAlerts().length, 1);

  const byQuery = await saved.addPriceAlert({ title: 'x', query: 'Kanapé', targetPrice: 20000 });
  const byQueryAgain = await saved.addPriceAlert({ title: 'y', query: 'kanape', targetPrice: 15000 });
  assert.equal(byQueryAgain.duplicate, true);
  assert.equal(byQueryAgain.alert.id, byQuery.alert.id);
  assert.equal(saved.listPriceAlerts().length, 2);

  await assert.rejects(() => saved.addPriceAlert({ title: 'x', targetPrice: 1000 }), /keresőszó/);
  await assert.rejects(() => saved.addPriceAlert({ title: 'x', query: 'a', targetPrice: 0 }), /célárat/);
  await assert.rejects(() => saved.addPriceAlert({ title: 'x', query: 'a', targetPrice: Number.NaN }), /célárat/);

  const removed = await saved.removePriceAlert(first.alert.id, 'user-1');
  assert.equal(removed.synced, true);
  assert.equal(saved.findPriceAlertForListing('listing-1'), null);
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
  globalThis.localStorage.setItem('piacpro:saved-searches:v1', JSON.stringify([
    null, { id: 5 }, { id: 'ok', query: 'asztal', notify: 'igen', createdAt: 'nem-dátum' },
  ]));
  const searches = saved.listSavedSearches();
  assert.equal(searches.length, 1);
  assert.equal(searches[0].notify, true);
  globalThis.localStorage.setItem('piacpro:price-alerts:v1', JSON.stringify([
    { id: 'rossz', targetPrice: 'sok' },
    { id: 'ures', targetPrice: 1000 },
    { id: 'jo', listingId: 'l1', title: 'Asztal', targetPrice: 9000, active: false },
  ]));
  const alerts = saved.listPriceAlerts();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].active, false);
  globalThis.localStorage.clear();
});

console.log(`\n${passed} teszt rendben.`);
