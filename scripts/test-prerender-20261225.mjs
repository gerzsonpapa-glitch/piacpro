import { readFileSync } from 'node:fs';
import {
  parsePrerenderPath, buildPrerenderPage, injectPrerenderBody, isTestDataText,
} from '../api/_lib/prerender.mjs';
import { injectShareMeta } from '../api/_lib/ogMeta.mjs';
import handler from '../api/og-preview.js';

let pass = 0;
const ok = (cond, name) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  pass++;
};

const ENV = { supabaseUrl: 'https://x.supabase.co', anonKey: 'anon-key' };

/* Mock Supabase REST: táblánként rögzített sorok, a lekérdezés
   szűrőit nem alkalmazza — így a kliensoldali újraszűrés is bizonyított. */
const listing = {
  id: 'listing-1', title: 'Fekete műbőr kanapé', description: 'Két darab, jó állapotban.',
  price: 59900, settlement: 'Kesztölc', location: 'Kesztölc', images: ['https://cdn.example/kanape.jpg'],
  status: 'active', moderation_status: 'active', listing_type: 'regular',
  delivery_options: ['Személyes átvétel'], created_at: '2026-12-20T10:00:00Z',
};
const auctionListing = {
  ...listing, id: 'listing-2', title: 'Karóra', price: 1000, listing_type: 'auction',
  description: 'Régi karóra.', images: [],
};
const endedAuctionListing = { ...auctionListing, id: 'listing-3', title: 'Lezárt licit tárgy' };
const job = {
  id: 'job-1', title: 'Raktáros', company: 'Példa Kft.', location: 'Dorog',
  description: 'Targoncás raktáros munkakör.', salary_min: 400000, salary_max: 500000,
  remote: false, type: 'teljes', status: 'active', moderation_status: 'active', expires_at: null,
};
const seeker = {
  id: 'seeker-1', title: 'Targoncavezető', location: 'Esztergom', description: 'Munkát keresek.',
  expected_salary_min: 450000, expected_salary_max: null, remote: false,
  status: 'active', moderation_status: 'active', expires_at: null,
};
const producer = {
  id: 'prod-1', name: 'Zöldséges Anna', bio: 'Friss zöldség a kertből.', location: 'Kesztölc',
  categories: ['Zöldség'], is_active: true, cover_url: null, avatar_url: null,
};
const business = {
  id: 'biz-1', name: 'Balogh Gábor', slug: 'balogh-gabor', tagline: 'Festő', location: 'Dorog',
  description: 'Szobafestés, mázolás.', categories: ['Festő'], is_active: true, is_approved: true,
  cover_url: null, logo_url: null,
};

const calls = [];
function mockFetch(routes) {
  return async (url, opts) => {
    calls.push({ url: String(url), opts });
    for (const [match, body] of routes) {
      if (String(url).includes(match)) {
        const resolved = typeof body === 'function' ? body(String(url)) : body;
        return { ok: true, status: 200, json: async () => resolved, text: async () => JSON.stringify(resolved) };
      }
    }
    return { ok: true, status: 200, json: async () => [], text: async () => '[]' };
  };
}

const listFetch = mockFetch([
  ['/rest/v1/auctions?', [
    { id: 'a-1', listing_id: 'listing-2', current_price: 2500, status: 'active', timer_started: true, ends_at: '2999-01-01T00:00:00Z', bid_count: 3 },
    { id: 'a-2', listing_id: 'listing-3', current_price: 900, status: 'ended', timer_started: true, ends_at: '2020-01-01T00:00:00Z', bid_count: 1 },
  ]],
  // A mock a listing_type szűrőt alkalmazza (mint a valódi REST),
  // a többi szűrőt nem: azokat a kliensoldali újraszűrés bizonyítja.
  ['/rest/v1/listings?', (url) => [
    listing,
    auctionListing,
    endedAuctionListing,
    { ...listing, id: 'listing-pending', title: 'Függő hirdetés', moderation_status: 'pending' },
    { ...listing, id: 'listing-deleted', title: 'Törölt hirdetés', status: 'deleted' },
    { ...listing, id: 'listing-test', title: 'TESZT-E2E kanapé' },
    { ...listing, id: 'listing-evil', title: '"><script>alert(1)</script>', price: 100 },
  ].filter((row) => url.includes('listing_type=eq.auction')
    ? row.listing_type === 'auction'
    : row.listing_type !== 'auction')],
  ['/rest/v1/jobs?', [
    job,
    { ...job, id: 'job-pending', title: 'Függő állás', moderation_status: 'pending' },
    { ...job, id: 'job-expired', title: 'Lejárt állás', expires_at: '2020-01-01T00:00:00Z' },
    { ...job, id: 'job-test', title: 'Állás', company: 'TESZT-E2E' },
  ]],
  ['/rest/v1/job_seeker_ads?', [seeker]],
  ['/rest/v1/producers?', [
    producer,
    { ...producer, id: 'prod-off', name: 'Inaktív termelő', is_active: false },
    { ...producer, id: 'prod-test', name: 'Teszt termelő' },
  ]],
  ['/rest/v1/local_businesses?', [
    business,
    { ...business, id: 'biz-unapproved', slug: 'nem-jovahagyott', name: 'Nem jóváhagyott cég', is_approved: false },
  ]],
  ['/rest/v1/producer_products?', [
    { id: 'pp-1', name: 'Méz', description: 'Akácméz', price: 3000, unit: 'üveg', is_available: true },
    { id: 'pp-2', name: 'TESZT-E2E termék', price: 1, unit: 'db', is_available: true },
  ]],
  ['/rest/v1/local_business_items?', [
    { id: 'bi-1', name: 'Szobafestés', description: 'Falanként', price: 20000, unit: null, is_available: true },
  ]],
]);

/* Útvonal-felismerés */
for (const p of ['/', '/search', '/auctions', '/jobs', '/producers', '/helyi-vallalkozasok', '/hogyan-mukodik', '/rules', '/adatvedelem']) {
  ok(parsePrerenderPath(p) !== null, `static path ${p}`);
}
ok(parsePrerenderPath('/listing/abc')?.detailKind === 'listing', 'detail listing');
ok(parsePrerenderPath('/jobs/seeker/abc')?.detailKind === 'seeker', 'detail seeker before job');
ok(parsePrerenderPath('/producers/apply') === null, 'producer apply excluded');
ok(parsePrerenderPath('/admin') === null && parsePrerenderPath('/messages') === null, 'private paths excluded');
ok(isTestDataText('TESZT-E2E kanapé') && !isTestDataText('Tesztelt laptop'), 'test marker pattern');

/* Főoldal: szakaszok, linkek, szűrés, escape */
calls.length = 0;
const home = await buildPrerenderPage('/', { fetchImpl: listFetch, ...ENV });
ok(home.meta.title === 'PiacPro – magyar közösségi piactér', 'home meta title');
ok(home.meta.url === 'https://piacpro.hu/', 'home canonical');
ok(home.bodyHtml.includes('<h1>PiacPro – magyar közösségi piactér</h1>'), 'home h1');
ok(home.bodyHtml.includes('href="/listing/listing-1"') && home.bodyHtml.includes('Fekete műbőr kanapé'), 'home listing link');
ok(home.bodyHtml.includes('href="/auction/listing-2"') && home.bodyHtml.includes('2500 Ft'), 'home auction current price');
ok(!home.bodyHtml.includes('Lezárt licit tárgy'), 'ended auction excluded from list');
ok(home.bodyHtml.includes('href="/jobs/job-1"') && home.bodyHtml.includes('Példa Kft.'), 'home job');
ok(home.bodyHtml.includes('href="/producers/prod-1"'), 'home producer');
ok(home.bodyHtml.includes('href="/helyi-vallalkozasok/balogh-gabor"'), 'home business slug link');
ok(!home.bodyHtml.includes('Függő hirdetés') && !home.bodyHtml.includes('Törölt hirdetés'), 'non-public listings excluded');
ok(!home.bodyHtml.includes('TESZT-E2E'), 'test data excluded everywhere on home');
ok(!home.bodyHtml.includes('<script>alert(1)</script>'), 'title injection escaped');
ok(home.bodyHtml.includes('href="/hogyan-mukodik"') && home.bodyHtml.includes('href="/search"'), 'nav links');
ok(calls.every((c) => c.opts.headers.apikey === 'anon-key'), 'anon key on every REST call');
ok(calls.every((c) => !/contact|phone|email/.test(c.url)), 'no contact columns requested');
const listingCall = calls.find((c) => c.url.includes('/rest/v1/listings?') && c.url.includes('listing_type=in.'));
ok(listingCall.url.includes('status=eq.active') && listingCall.url.includes('moderation_status=eq.active'), 'public criteria in query');

/* Keresés keresőszóval */
calls.length = 0;
const search = await buildPrerenderPage('/search', { fetchImpl: listFetch, ...ENV, query: { q: 'kanapé' } });
ok(search.meta.title === 'Hirdetések | PiacPro' && search.meta.url === 'https://piacpro.hu/search', 'search meta');
ok(search.bodyHtml.includes('Hirdetések: kanapé'), 'search h1 with term');
ok(calls.some((c) => decodeURIComponent(c.url).includes('title.ilike.*kanapé*')), 'search term in REST filter');

/* Aukciólista */
const auctions = await buildPrerenderPage('/auctions', { fetchImpl: listFetch, ...ENV });
ok(auctions.bodyHtml.includes('Aktív aukciók') && auctions.bodyHtml.includes('Karóra'), 'auctions list');
ok(!auctions.bodyHtml.includes('Lezárt licit tárgy'), 'auctions ended excluded');

/* Állások + álláskeresők */
const jobs = await buildPrerenderPage('/jobs', { fetchImpl: listFetch, ...ENV });
ok(jobs.bodyHtml.includes('Munka, ami közel van hozzád'), 'jobs visible h1');
ok(jobs.bodyHtml.includes('Álláshirdetések') && jobs.bodyHtml.includes('Álláskeresők'), 'jobs both sections');
ok(jobs.bodyHtml.includes('href="/jobs/seeker/seeker-1"'), 'seeker link');
ok(!jobs.bodyHtml.includes('Függő állás') && !jobs.bodyHtml.includes('Lejárt állás'), 'non-public jobs excluded');

/* Termelők / vállalkozások lista */
const producers = await buildPrerenderPage('/producers', { fetchImpl: listFetch, ...ENV });
ok(producers.bodyHtml.includes('Zöldséges Anna') && !producers.bodyHtml.includes('Inaktív termelő'), 'producers filtered');
const businesses = await buildPrerenderPage('/helyi-vallalkozasok', { fetchImpl: listFetch, ...ENV });
ok(businesses.bodyHtml.includes('Balogh Gábor') && !businesses.bodyHtml.includes('Nem jóváhagyott cég'), 'businesses filtered');

/* Statikus oldalak: hálózati hiba mellett is teljes tartalom */
const failingFetch = async () => { throw new Error('network'); };
const how = await buildPrerenderPage('/hogyan-mukodik', { fetchImpl: failingFetch, ...ENV });
ok(how.meta.title === 'Hogyan működik? | PiacPro', 'how meta');
ok(how.bodyHtml.includes('Hirdetés feladása és vásárlás') && how.bodyHtml.includes('Gyakori kérdések'), 'how content');
ok(how.cacheControl.includes('s-maxage=3600'), 'static cache');
const rules = await buildPrerenderPage('/rules', { fetchImpl: failingFetch, ...ENV });
ok(rules.bodyHtml.includes('Felhasználási szabályzat') && rules.bodyHtml.includes('Moderáció és szankciók'), 'rules headings');
const privacy = await buildPrerenderPage('/adatvedelem', { fetchImpl: failingFetch, ...ENV });
ok(privacy.bodyHtml.includes('Milyen adatokat kezelünk?'), 'privacy headings');

/* Listaoldal hálózati hibával: cím+leírás+navigáció marad, nem dob */
const searchDown = await buildPrerenderPage('/search', { fetchImpl: failingFetch, ...ENV });
ok(searchDown.bodyHtml.includes('<h1>Hirdetések</h1>') && searchDown.meta !== null, 'list page survives fetch failure');
const noEnv = await buildPrerenderPage('/search', { fetchImpl: listFetch });
ok(noEnv.bodyHtml.includes('<h1>Hirdetések</h1>'), 'missing env still renders shell');

/* Részletezők */
const detailFetch = mockFetch([
  ['/rest/v1/listings?', [listing]],
  ['/rest/v1/producers?', [producer]],
  ['/rest/v1/producer_products?', [
    { id: 'pp-1', name: 'Méz', description: 'Akácméz', price: 3000, unit: 'üveg', is_available: true },
  ]],
  ['/rest/v1/local_businesses?', [business]],
  ['/rest/v1/local_business_items?', [
    { id: 'bi-1', name: 'Szobafestés', description: 'Falanként', price: 20000, unit: null, is_available: false },
  ]],
]);
const detail = await buildPrerenderPage('/listing/listing-1', { fetchImpl: detailFetch, ...ENV });
ok(detail.meta.title === 'Fekete műbőr kanapé | PiacPro', 'detail meta preserved');
ok(detail.bodyHtml.includes('<h1>Fekete műbőr kanapé</h1>'), 'detail h1');
ok(detail.bodyHtml.includes('Két darab, jó állapotban.'), 'detail description in body');
ok(detail.bodyHtml.includes('Kesztölc') && detail.bodyHtml.includes('Személyes átvétel'), 'detail facts');
ok(detail.bodyHtml.includes('https://cdn.example/kanape.jpg'), 'detail image');

const producerDetail = await buildPrerenderPage('/producers/prod-1', { fetchImpl: detailFetch, ...ENV });
ok(producerDetail.bodyHtml.includes('Friss zöldség a kertből.') && producerDetail.bodyHtml.includes('Méz'), 'producer detail + products');
const businessDetail = await buildPrerenderPage('/helyi-vallalkozasok/balogh-gabor', { fetchImpl: detailFetch, ...ENV });
ok(businessDetail.bodyHtml.includes('Szobafestés') && businessDetail.bodyHtml.includes('jelenleg nem elérhető'), 'business detail + items');

/* Nem nyilvános / teszt / hiányzó részletező: meta null, tartalom nem szivárog */
const pendingFetch = mockFetch([['/rest/v1/listings?', [{ ...listing, moderation_status: 'pending' }]]]);
const pending = await buildPrerenderPage('/listing/listing-1', { fetchImpl: pendingFetch, ...ENV });
ok(pending.meta === null && !pending.bodyHtml.includes('Fekete műbőr kanapé'), 'pending detail not leaked');
const testFetch = mockFetch([['/rest/v1/listings?', [{ ...listing, title: 'TESZT-E2E kanapé' }]]]);
const testDetail = await buildPrerenderPage('/listing/listing-1', { fetchImpl: testFetch, ...ENV });
ok(testDetail.meta === null && !testDetail.bodyHtml.includes('TESZT-E2E'), 'test detail not leaked');
const missing = await buildPrerenderPage('/listing/nincs-ilyen', { fetchImpl: mockFetch([]), ...ENV });
ok(missing.meta === null && missing.bodyHtml.includes('nem található'), 'missing detail generic');

/* Injektálás valódi index.html-be */
const indexHtml = readFileSync('index.html', 'utf8');
const injected = injectPrerenderBody(injectShareMeta(indexHtml, home.meta), home.bodyHtml);
ok(injected.includes('data-piac-prerender="true"'), 'prerender body injected');
ok(!injected.includes('data-piac-boot'), 'boot text replaced');
ok(injected.includes('<div id="root">') && injected.includes('/boot.js') && injected.includes('/src/main.tsx'), 'SPA boot preserved');
ok(injected.includes('<title>PiacPro – magyar közösségi piactér</title>'), 'meta injected');

/* Handler: crawler útvonal, ismeretlen útvonal, index-hiba */
const realFetch = globalThis.fetch;
const prevUrl = process.env.VITE_SUPABASE_URL;
const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
process.env.VITE_SUPABASE_URL = ENV.supabaseUrl;
process.env.VITE_SUPABASE_ANON_KEY = ENV.anonKey;
function fakeRes() {
  return {
    status: null, headers: null, body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body = '') { this.body = body; },
  };
}
try {
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith('/index.html')) {
      return { ok: true, status: 200, text: async () => indexHtml, json: async () => [] };
    }
    return listFetch(url, opts);
  };
  let res = fakeRes();
  await handler({ headers: { host: 'piacpro.hu' }, url: '/api/og-preview?path=/search&q=kanapé' }, res);
  ok(res.status === 200 && res.body.includes('data-piac-prerender'), 'handler prerenders search');
  ok(res.body.includes('<title>Hirdetések | PiacPro</title>'), 'handler search title');
  ok(res.headers.Vary === 'User-Agent', 'handler Vary header');

  res = fakeRes();
  await handler({ headers: { host: 'piacpro.hu' }, url: '/api/og-preview?path=/admin' }, res);
  ok(res.status === 200 && res.body.includes('noindex,nofollow') && !res.body.includes('data-piac-prerender'), 'handler unknown path generic noindex');

  globalThis.fetch = async () => { throw new Error('down'); };
  res = fakeRes();
  await handler({ headers: { host: 'piacpro.hu' }, url: '/api/og-preview?path=/search' }, res);
  ok(res.status === 302 && res.headers.Location === 'https://piacpro.hu/', 'handler index failure redirects home');
} finally {
  globalThis.fetch = realFetch;
  if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL; else process.env.VITE_SUPABASE_URL = prevUrl;
  if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY; else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
}

/* Vercel rewrite-ok: minden nyilvános útvonal csak crawler UA-val,
   a SPA catch-all előtt; valódi látogató az index.html-t kapja. */
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const sources = vercel.rewrites.map((r) => r.source);
const expected = ['/', '/search', '/auctions', '/jobs', '/producers', '/helyi-vallalkozasok',
  '/hogyan-mukodik', '/rules', '/adatvedelem',
  '/listing/:id', '/auction/:id', '/jobs/seeker/:id', '/jobs/:id', '/producers/:id', '/helyi-vallalkozasok/:id'];
for (const s of expected) {
  ok(sources.includes(s), `rewrite ${s}`);
  const rule = vercel.rewrites.find((r) => r.source === s);
  ok(rule.destination.startsWith('/api/og-preview?path='), `rewrite destination ${s}`);
  ok(rule.has?.[0]?.key === 'user-agent' && rule.has[0].value.includes('Googlebot')
    && rule.has[0].value.includes('facebookexternalhit'), `crawler-only ${s}`);
  ok(sources.indexOf(s) < sources.indexOf('/((?!assets/).*)'), `rewrite before catch-all ${s}`);
}
const catchAll = vercel.rewrites.find((r) => r.source === '/((?!assets/).*)');
ok(catchAll.destination === '/index.html' && !catchAll.has, 'real visitors unchanged SPA fallback');

console.log(`test-prerender-20261225: ${pass} PASS`);
