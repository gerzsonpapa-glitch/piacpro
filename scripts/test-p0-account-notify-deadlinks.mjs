#!/usr/bin/env node
/**
 * P0: fiókváltás localStorage-névtér + push-visszavonás, őszinte
 * értesítési (tranzakciós/digest) felület, halott bolt/fórum/AI-chat
 * belső hivatkozások megszüntetése. Hálózat/SQL nélkül, stubokkal.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'piacpro-p0-'));
const ts = (await import('typescript')).default;
let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const checkAsync = async (name, fn) => { await fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => readFileSync(join(root, rel), 'utf8');

// localStorage + window stub (length/key is, mint a böngészőben)
const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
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
const dispatched = [];
globalThis.dispatchEvent = (e) => { dispatched.push(e.type); return true; };

// Supabase-stub: rögzíti a hívásokat, auth.getUser konfigurálható.
const supabaseStub = join(tmp, 'supabase-stub.mjs');
writeFileSync(supabaseStub, `
export const calls = [];
export let currentUser = null;
export function setCurrentUser(u) { currentUser = u; }
function chain(table, op, payload) {
  const self = {
    eq: (col, val) => { calls.push({ table, op: 'eq', col, val }); return self; },
    select: async () => ({ data: [{ id: 'stub-id' }], error: null }),
    then: (resolve) => resolve({ data: null, error: null }),
  };
  calls.push({ table, op, payload });
  return self;
}
export const supabase = {
  auth: { getUser: async () => ({ data: { user: currentUser } }) },
  from: (table) => ({
    insert: async (payload) => { calls.push({ table, op: 'insert', payload }); return { error: null }; },
    upsert: async (payload) => { calls.push({ table, op: 'upsert', payload }); return { error: null }; },
    update: (payload) => chain(table, 'update', payload),
    delete: () => chain(table, 'delete'),
    select: () => chain(table, 'select'),
  }),
};
`);

const prepared = new Map();
function prepareTs(rel) {
  if (prepared.has(rel)) return prepared.get(rel);
  const source = readFileSync(join(root, rel), 'utf8');
  let code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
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
const loadTs = (rel) => import(pathToFileURL(prepareTs(rel)).href);

// Régi, névtér nélküli személyes adatok: nem vehetők át egyik fiókba sem.
storage.set('piacpro:saved-searches:v1', JSON.stringify([{ id: 'regi', query: 'titok', createdAt: '2026-01-01T00:00:00Z' }]));
storage.set('piacpro:notification-prefs:v1', JSON.stringify({ emailDigest: 'weekly' }));
storage.set('piacpro_producer_cart_p1', JSON.stringify([{ productId: 'x', quantity: 1 }]));

const userStorage = await loadTs('src/lib/userStorage.ts');
const community = await loadTs('src/lib/community.ts');
const saved = await loadTs('src/lib/savedSearch.ts');
const routes = await loadTs('src/lib/routes.ts');

check('névtér-kulcs: vendég és fiók elkülönül, explicit userId felülír', () => {
  assert.equal(userStorage.userStorageKey('k'), 'k:guest');
  userStorage.setActiveStorageUser('user-a');
  assert.equal(userStorage.userStorageKey('k'), 'k:u:user-a');
  assert.equal(userStorage.userStorageKey('k', 'user-b'), 'k:u:user-b');
  assert.equal(userStorage.userStorageKey('k', null), 'k:guest');
  assert.ok(dispatched.includes(userStorage.ACTIVE_USER_STORAGE_EVENT));
});

check('régi névtér nélküli kulcs törlődik, nem öröklődik át', () => {
  assert.equal(storage.has('piacpro:saved-searches:v1'), false);
  assert.equal(storage.has('piacpro:notification-prefs:v1'), false);
  assert.equal(storage.has('piacpro_producer_cart_p1'), false);
  assert.deepEqual(saved.listSavedSearches('user-a'), []);
  assert.equal(community.loadNotificationPrefs('user-a').emailDigest, 'off');
});

await checkAsync('fiókváltás: mentett keresés/árfigyelés/beállítás nem keveredik', async () => {
  userStorage.setActiveStorageUser('user-a');
  await saved.addSavedSearch({ query: 'asztal', categorySlug: '', location: '', nearSettlement: '', radiusKm: 25, minPrice: '', maxPrice: '', listingType: '', notify: true }, 'user-a');
  await saved.addPriceAlert({ listingId: 'l1', title: 'Asztal', targetPrice: 9000 }, 'user-a');
  community.saveNotificationPrefs({ ...community.DEFAULT_NOTIFICATION_PREFS, emailDigest: 'daily', messages: false }, 'user-a');

  // Váltás B fiókra: semmit nem lát A adataiból.
  userStorage.setActiveStorageUser('user-b');
  assert.deepEqual(saved.listSavedSearches(), []);
  assert.deepEqual(saved.listPriceAlerts(), []);
  assert.equal(saved.findPriceAlertForListing('l1'), null);
  assert.equal(community.loadNotificationPrefs().emailDigest, 'off');
  assert.equal(community.loadNotificationPrefs().messages, true);
  await saved.addSavedSearch({ query: 'bicikli', categorySlug: '', location: '', nearSettlement: '', radiusKm: 25, minPrice: '', maxPrice: '', listingType: '', notify: true }, 'user-b');

  // Kijelentkezés (vendég): szintén üres névtér.
  userStorage.setActiveStorageUser(null);
  assert.deepEqual(saved.listSavedSearches(), []);
  assert.equal(community.loadNotificationPrefs().emailDigest, 'off');

  // Vissza A-ra: a saját adatai megvannak, B-é nem szivárgott át.
  userStorage.setActiveStorageUser('user-a');
  assert.deepEqual(saved.listSavedSearches().map((s) => s.query), ['asztal']);
  assert.equal(saved.listPriceAlerts().length, 1);
  assert.equal(community.loadNotificationPrefs().emailDigest, 'daily');
  assert.deepEqual(saved.listSavedSearches('user-b').map((s) => s.query), ['bicikli']);
});

check('őszinte értesítési címkék és kézbesítési közlemény', () => {
  assert.equal(saved.NOTIFICATION_FREQUENCY_LABELS.immediate, 'Felületi jelzés');
  assert.match(saved.NOTIFICATION_FREQUENCY_LABELS.daily, /előkészítés/);
  assert.match(community.NOTIFICATION_DELIVERY_NOTICE, /összefoglalót\) és push értesítést jelenleg nem küldünk/);
  assert.match(community.NOTIFICATION_DELIVERY_NOTICE, /Regisztrációs és jelszó-visszaállító e-mailt továbbra is küldünk/);
  const panel = read('src/components/NotificationsPanel.tsx');
  const profile = read('src/components/profile/ProfileOverview.tsx');
  assert.ok(panel.includes('NOTIFICATION_DELIVERY_NOTICE'));
  assert.ok(profile.includes('NOTIFICATION_DELIVERY_NOTICE'));
  assert.ok(!profile.includes('E-mail/push csak külön hozzájárulással megy'),
    'profil nem ígérhet küldést hozzájárulással');
  assert.ok(!profile.includes('>Azonnal</option>'), 'gyakoriság nem ígérhet azonnali küldést');
});

check('kanonikus útvonal halott modulokra', () => {
  assert.equal(routes.canonicalAppPath('/shops'), '/helyi-vallalkozasok');
  assert.equal(routes.canonicalAppPath('/shops/abc'), '/helyi-vallalkozasok/abc');
  assert.equal(routes.canonicalAppPath('/my-shop'), '/vallalkozasom');
  assert.equal(routes.canonicalAppPath('/forum'), '/otletfal');
  assert.equal(routes.canonicalAppPath('/forum/tema'), '/otletfal');
  assert.equal(routes.canonicalAppPath('/piac-ai'), '/');
  assert.equal(routes.canonicalAppPath('/ai-assistant'), '/');
  assert.equal(routes.canonicalAppPath('/search?q=asztal'), '/search?q=asztal');
  assert.equal(routes.isDeadModulePath('/forum/x'), true);
  assert.equal(routes.isDeadModulePath('/otletfal'), false);
  // Külső könyvjelző átirányítása megmarad (modul sorsáról nem döntünk).
  assert.equal(routes.LEGACY_REDIRECTS['/forum'], '/otletfal');
  assert.equal(routes.LEGACY_REDIRECTS['/shops'], '/helyi-vallalkozasok');
});

check('belső felület nem linkel halott bolt/fórum/AI-chat oldalra', () => {
  const files = [
    'src/lib/cityMapBuildings.ts', 'src/lib/cityMapPages.ts',
    'src/components/world/AIWorldGuide.tsx', 'src/components/world/PiacAIHomeWidget.tsx',
    'src/components/world/HomeInfoScroll.tsx', 'src/components/world/HomeMiniTour.tsx',
    'src/hooks/usePinPreview.ts',
  ];
  for (const f of files) {
    const src = read(f);
    assert.ok(!/navigate\(['"]\/(shops|my-shop|forum|piac-ai|ai-assistant)/.test(src), f);
    assert.ok(!/path: '\/(shops|my-shop|forum|piac-ai|ai-assistant)'/.test(src), f);
  }
  const buildings = read('src/lib/cityMapBuildings.ts');
  assert.ok(buildings.includes("label: 'Helyi vállalkozások'"));
  assert.ok(buildings.includes("label: 'Ötletfal'"));
  assert.ok(buildings.includes('canonicalAppPath'), 'mentett felülírás is kanonizálódik');
  assert.ok(!read('src/components/world/AIWorldGuide.tsx').includes('Teljes AI chat'));
  assert.ok(read('src/components/world/PiacAIHomeWidget.tsx').includes('return null'));
  const skins = read('src/lib/siteCustomization.ts');
  assert.ok(!skins.includes("path: '/forum'") && !skins.includes("path: '/shops'") && !skins.includes("path: '/piac-ai'"));
});

// Push-visszavonás stubolt böngésző-feliratkozással.
const push = await loadTs('src/lib/pushClient.ts');
const stub = await import(pathToFileURL(supabaseStub).href);
let unsubscribed = false;
globalThis.PushManager = class {};
globalThis.Notification = { permission: 'granted' };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
  userAgent: 'test',
  serviceWorker: {
    getRegistration: async () => ({
      pushManager: {
        getSubscription: async () => ({
          endpoint: 'https://push.example/abc',
          unsubscribe: async () => { unsubscribed = true; return true; },
        }),
      },
    }),
  },
} });

await checkAsync('push-visszavonás kijelentkezéskor: sor jelölve + feliratkozás megszűnik', async () => {
  stub.calls.length = 0; unsubscribed = false;
  await push.revokeDevicePushSubscription('user-a');
  assert.equal(unsubscribed, true);
  const update = stub.calls.find((c) => c.table === 'push_subscriptions' && c.op === 'update');
  assert.ok(update?.payload?.revoked_at, 'revoked_at bélyeg');
  assert.ok(stub.calls.some((c) => c.op === 'eq' && c.col === 'user_id' && c.val === 'user-a'));
  // Globális beállítást nem kapcsoljuk ki (más eszköz érvényes maradhat).
  assert.ok(!stub.calls.some((c) => c.table === 'notification_preferences'));
});

await checkAsync('push-visszavonás fiókváltáskor munkamenet nélkül is megszünteti a feliratkozást', async () => {
  stub.calls.length = 0; unsubscribed = false;
  await push.revokeDevicePushSubscription();
  assert.equal(unsubscribed, true);
  assert.ok(!stub.calls.some((c) => c.table === 'push_subscriptions'),
    'új fiók munkamenetével nem írunk a régi sorára');
});

check('AuthContext bekötés: névtér + push-visszavonás minden kilépési úton', () => {
  const auth = read('src/contexts/AuthContext.tsx');
  assert.ok(auth.includes('setActiveStorageUser(nextUserId)'));
  assert.ok(auth.includes('await revokeDevicePushSubscription(user?.id ?? null)'), 'kijelentkezés előtt');
  assert.ok((auth.match(/revokeDevicePushSubscription\(\)/g) || []).length >= 3,
    'váltás + lejárat utak is visszavonnak');
  const panel = read('src/components/NotificationsPanel.tsx');
  assert.ok(panel.includes('hasDevicePushSubscription()'), 'push állapot tényleges feliratkozáshoz kötött');
  assert.ok(panel.includes('ACTIVE_USER_STORAGE_EVENT'));
});

console.log(`test-p0-account-notify-deadlinks: ${passed} PASS`);
