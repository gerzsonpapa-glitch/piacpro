import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('src/index.css');
assert.match(css, /select\{[^}]*appearance:none/, 'natív fekete select-ék kikapcsolva');
assert.match(css, /\.piac-inline-select\{[^}]*stroke='%237a1f2b'/, 'inline select bordó nyíl');
assert.match(css, /\.piac-pill-active,\.piac-pill-active \*/, 'aktív fül fehér szöveg/ikon');
assert.match(css, /button\[class\*="bg-\[#7a1f2b\]"\]/, 'bordó gomb fehér kontraszt');
for (const p of ['src/pages/SearchPage.tsx','src/pages/JobsPage.tsx','src/pages/LocalBusinessesPage.tsx']) {
  assert.doesNotMatch(read(p), /hidden sm:inline">Szűrők/, `${p}: szűrőfelirat mobilon is látszik`);
}
assert.doesNotMatch(read('src/pages/home/HomePageClean.tsx'), /blur-2xl saturate-150/, 'főoldali aukciókép sötét ékei ki');
assert.doesNotMatch(read('src/pages/AuctionsPage.tsx'), /from-black\/60/, 'aukciókártya fekete gradiens ki');
assert.doesNotMatch(read('src/pages/ListingDetailPage.tsx'), /object-contain bg-black/, 'videó fekete háttere ki');
assert.match(read('src/pages/HowItWorksPage.tsx'), /<Icon className="h-5 w-5 shrink-0"/, 'útmutató ikon mobilon is látszik');
console.log('test-mobile-contrast-20261222 PASS');
