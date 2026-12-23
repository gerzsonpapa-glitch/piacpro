// Cache/frissítési loop regresszió (2026-12-19): immutable asset
// mérgezett cache-bejegyzése, CSS nélküli nyers felület.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');
let pass = 0;
const ok = (cond, msg) => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  pass += 1;
};

const boot = read('public/boot.js');
ok(boot.includes("cache: 'reload'"), 'boot cache:reload felülírás');
ok(boot.includes('caches.delete'), 'boot Cache Storage ürítés');
ok(boot.includes('cssBuildMatches') && boot.includes('--piac-build'), 'boot CSS build-jelölő ellenőrzés');
ok(boot.includes('rescueCss'), 'boot CSS rescue csere');
ok(boot.includes('piac-css-banner'), 'nyers oldal helyett kézi gombos sáv');
ok(boot.includes("searchParams.set('friss'"), 'boot friss paraméter');
ok(!boot.includes('onclick='), 'nincs inline onclick (CSP)');

const lazy = read('src/lib/lazyWithRetry.ts');
ok(lazy.includes("cache: 'reload'"), 'chunk recovery cache:reload felülírás');
ok(lazy.includes('caches.delete'), 'chunk recovery Cache Storage ürítés');
ok(lazy.includes("searchParams.set('friss'"), 'chunk recovery friss paraméter');
ok(lazy.includes('alreadyFresh'), 'URL loop-védelem tároló nélkül');
ok(lazy.includes('RELOAD_WINDOW_MS'), 'egyszeri automatikus reload időablak');

const vite = read('vite.config.ts');
ok(vite.includes('--piac-build') && vite.includes('generateBundle'), 'CSS build-jelölő generálás');
ok(vite.includes('meta name="piac-build"'), 'HTML build-jelölő');

const main = read('src/main.tsx');
ok(main.includes('htmlBuild !== __PIAC_BUILD_ID__'), 'HTML/JS verzióeltérés felismerés');
ok(main.includes('reloadOnceForChunkError()'), 'verzióeltérésnél egyszeri recovery');

const index = read('index.html');
ok(index.includes('img,svg,video{max-width:100%'), 'kritikus CSS: nincs óriási logó CSS nélkül');
ok(index.includes('.sr-only{position:absolute'), 'kritikus CSS: skip link rejtve CSS nélkül is');

const sw = read('public/sw.js');
ok(sw.includes('caches.delete'), 'SW aktiváláskor régi cache ürítés');
ok(!sw.includes("addEventListener('fetch'"), 'SW továbbra sem cache-el');

const vercel = JSON.parse(read('vercel.json'));
const assets = vercel.headers.find((h) => h.source === '/assets/(.*)');
ok(assets.headers.some((h) => h.value.includes('immutable')), 'hash-elt asset immutable marad');
for (const src of ['/', '/index.html', '/sw.js']) {
  const h = vercel.headers.find((x) => x.source === src);
  ok(h && h.headers.some((x) => x.key === 'Cache-Control' && x.value.includes('no-store')),
    `${src} no-store`);
}

const bootHeader = vercel.headers.find((x) => x.source === '/boot.js');
ok(bootHeader && bootHeader.headers.some((x) => x.key === 'Cache-Control' && x.value.includes('max-age=3600') && x.value.includes('stale-while-revalidate')),
  '/boot.js rövid cache + stale-while-revalidate (nem no-store minden betöltésnél)');
console.log(`cache-recovery: ${pass} PASS`);
