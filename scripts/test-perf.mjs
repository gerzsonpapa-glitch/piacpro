import { readFileSync, existsSync, statSync } from 'node:fs';

let pass = 0;
function check(name, cond) {
  if (!cond) { console.error('FAIL', name); process.exit(1); }
  pass += 1;
}
const app = readFileSync('src/App.tsx', 'utf8');
const router = readFileSync('src/lib/router.tsx', 'utf8');
const prefetch = readFileSync('src/lib/routePrefetch.ts', 'utf8');
const hero = readFileSync('src/lib/heroImage.ts', 'utf8');
const categories = readFileSync('src/lib/categories.ts', 'utf8');
const detail = readFileSync('src/pages/ListingDetailPage.tsx', 'utf8');

check('route loaders registered', app.includes("registerRouteLoader('/search'") && app.includes("registerRouteLoader('/listing'"));
check('idle prefetch main routes', app.includes('prefetchMainRoutesIdle'));
check('link hover/focus/touch prefetch', router.includes('onMouseEnter') && router.includes('prefetchRoute(to)'));
check('save-data respected', prefetch.includes('saveData'));
check('labeled loader fallback', app.includes('Oldal betöltése…') && app.includes('aria-label="Oldal betöltése"') && !app.includes('aspect-[16/10]'));
check('hero not base64 in JS', !hero.includes('data:image') && hero.includes('/hero-piaci.webp'));
check('hero source exists', existsSync('scripts/hero-piaci.webp.b64') && statSync('scripts/hero-piaci.webp.b64').size > 50000);
check('hero generated at build', readFileSync('scripts/generate-hero.mjs','utf8').includes('hero-piaci.webp') && readFileSync('package.json','utf8').includes('generate-hero.mjs'));
check('categories cache', categories.includes('CATEGORIES_TTL_MS') && categories.includes('categoriesInFlight'));
check('detail contact parallel', detail.indexOf('contactPromise') < detail.indexOf("from('listings')"));
check('detail secondary non-blocking', detail.includes('Promise.allSettled') && detail.includes('setLoading(false);'));
console.log(`test-perf ${pass} PASS`);
