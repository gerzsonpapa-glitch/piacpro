// Regresszió: SEO/boot/jog audit javítócsomag (2026-12-19 D szekció).
// Sitemap moderációs szűrő + állás URL-ek + hangos hiba + valós lastmod,
// boot CSP-kompatibilis gomb és lassú hálós watchdog, részletező noindex,
// jogi szolgáltatólista (Nominatim, anon token, GPS), sw.js cache fejléc,
// zónakép-verziózás, tesztlánc bekötése.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

const sitemap = read('supabase/functions/sitemap/index.ts');
const boot = read('public/boot.js');
const vercel = JSON.parse(read('vercel.json'));
const pkg = JSON.parse(read('package.json'));
const seo = read('src/lib/seo.ts');
const legal = read('src/lib/legalOperator.ts');
const rules = read('src/pages/RulesPage.tsx');
const guide = read('src/lib/guideContent.ts');
const createListing = read('src/pages/CreateListingPage.tsx');
const jobs = read('src/pages/JobsPage.tsx');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS ${name}`);
}

check('sitemap: moderation_status szűrő minden nyilvános tartalomra', () => {
  const filters = sitemap.match(/\.eq\('moderation_status', 'active'\)/g) ?? [];
  assert.equal(filters.length, 4, 'listings, auctions, jobs, job_seeker_ads');
});

check('sitemap: /biztonsag + állás/álláskereső részletező', () => {
  assert.ok(sitemap.includes("path: '/biztonsag'"));
  assert.ok(sitemap.includes("from('jobs')"));
  assert.ok(sitemap.includes("from('job_seeker_ads')"));
  assert.ok(sitemap.includes('`/jobs/${row.id}`'));
  assert.ok(sitemap.includes('`/jobs/seeker/${row.id}`'));
});

check('sitemap: lekérdezési hiba hangos 500, nem csendes statikus', () => {
  assert.ok(sitemap.includes('failed.length > 0'));
  assert.ok(sitemap.includes('status: 500'));
  assert.ok(!sitemap.includes('data ?? []') || sitemap.includes('failed'));
});

check('sitemap: lastmod valós updated_at, statikus oldalon nincs hamis dátum', () => {
  assert.ok(sitemap.includes('row.updated_at'));
  assert.ok(sitemap.includes('STATIC_PAGES.map(p => url(p.path, null'));
  assert.ok(!sitemap.includes("new Date().toISOString().split('T')[0]"));
});

check('boot: nincs inline onclick, külső eseménykezelő köti a gombot', () => {
  assert.ok(!boot.includes('onclick='));
  assert.ok(boot.includes("getElementById('piac-boot-reload')"));
  assert.ok(boot.includes("addEventListener('click', reloadFresh)"));
});

check('boot: font CSS hiba nem indít recoveryt, csak saját /assets/', () => {
  assert.ok(boot.includes("src.indexOf('/assets/')"));
  assert.ok(!boot.includes('setTimeout(recover, 4000)'));
});

check('boot: lassú hálón nincs téves recovery (readyState guard)', () => {
  assert.ok(boot.includes("document.readyState !== 'complete'"));
  assert.ok(boot.includes('fatalAssetError'));
});

check('részletező noindex nem létező tartalomra', () => {
  assert.ok(read('src/pages/ListingDetailPage.tsx').includes('noindex: listingMissing'));
  assert.ok(read('src/pages/AuctionDetailPage.tsx').includes('noindex: auctionMissing'));
  assert.ok(read('src/pages/ProducerProfilePage.tsx').includes('noindex: producerMissing'));
  assert.ok(read('src/pages/BusinessProfilePage.tsx').includes('noindex: businessMissing'));
  assert.ok(jobs.includes('detailMissing'));
  assert.ok(jobs.includes('noindex: true'));
});

check('OG/meta útvonalanként: főoldal visszaállítása is megvan', () => {
  assert.ok(seo.includes("case '/': return SEO_PAGES.home;"));
  assert.ok(seo.includes("setMeta('og:title'"));
});

check('jog: Nominatim/OpenStreetMap a szolgáltatólistában', () => {
  assert.ok(legal.includes('Nominatim / OpenStreetMap'));
});

check('jog: anon view token és GPS nevesítve', () => {
  assert.ok(legal.includes('anon néző-token'));
  assert.ok(legal.includes('Helymeghatározás (GPS)'));
  assert.ok(rules.includes('VIEW_AND_LOCATION_NOTES'));
});

check('jog: értesítés szöveg hozzájáruláshoz köti a küldést', () => {
  assert.ok(!jobs.includes('értesítést kapsz, ha engedélyezted'));
  assert.ok(jobs.includes('E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.'));
  assert.ok(!jobs.includes('még nem küldünk'));
});

check('jog: AI képelemzés tájékoztatás a felületen és adatvédelemben', () => {
  assert.ok(createListing.includes('OpenAI AI-szolgáltatásának küldjük el'));
  assert.ok(legal.includes('OpenAI (AI hirdetéssegítő)'));
});

check('jog: aukció visszaszámlálás GYIK = szabályzat/űrlap', () => {
  assert.ok(guide.includes('visszaszámlálás az első licittel indul'));
  assert.ok(guide.includes('legfeljebb 30 alkalommal'));
  assert.ok(rules.includes('legfeljebb 30 alkalommal'));
});

check('vercel: sw.js no-cache fejléc', () => {
  const entry = vercel.headers.find((h) => h.source === '/sw.js');
  assert.ok(entry, 'sw.js header bejegyzés');
  assert.ok(entry.headers.some((h) => h.key === 'Cache-Control' && h.value.includes('no-cache')));
});

check('zónaképek verziózott URL-t kapnak', () => {
  assert.ok(read('src/lib/zoneAssets.ts').includes('ZONE_ASSET_VERSION'));
  for (const f of ['src/lib/cityMapBuildings.ts', 'src/lib/homeBuildingLayouts.ts', 'src/components/world/CityMapView.tsx']) {
    const src = read(f);
    const unversioned = src.match(/\/zones\/[A-Za-z0-9_-]+\.(jpg|webp|png)(?!\?v=)/g) ?? [];
    assert.equal(unversioned.length, 0, `${f} verziótlan zónakép: ${unversioned}`);
  }
});

check('tesztlánc: acceptance + permissions + audit-seo bekötve', () => {
  assert.ok(pkg.scripts.test.includes('test-acceptance.mjs'));
  assert.ok(pkg.scripts.test.includes('test-permissions.mjs'));
  assert.ok(pkg.scripts.test.includes('test-audit-seo.mjs'));
});

console.log(`test-audit-seo PASS (${passed} ellenőrzés)`);
