// PC teszt csomag: térkép, kereső, admin számok, menü kontraszt.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const layout = read('src/components/Layout.tsx');
const search = read('src/pages/SearchPage.tsx');
const home = read('src/pages/home/HomePageClean.tsx');
const map = read('src/components/MapSearch.tsx');
const realMap = read('src/components/RealMap.tsx');
const admin = read('src/pages/AdminPage.tsx');
const quick = read('src/components/world/HomeHeaderQuickNav.tsx');
const css = read('src/index.css');

// Térkép: hiba nem üres állapot, keresőben és főoldalon is újrapróbálható
assert.ok(map.includes('error = false') && map.includes('Újrapróbálom'), 'térkép hibaállapot újrapróbálással');
assert.ok(search.includes('error={!!error}') && search.includes('onRetry={() => void fetchListings(0)}'), 'kereső térkép hibaátadás');
assert.ok(home.includes('error={mapError}'), 'főoldali térkép hibaátadás');
assert.ok(realMap.includes('dragMovedRef'), 'húzás után kattintás nem választ jelölőt');
assert.ok(realMap.includes('touch-pan-y'), 'térkép nem csapdázza az oldal görgetését');

// Kereső: látható Keresés gomb nem csak főoldalon, Enter mellett kattintás is
assert.ok(!layout.includes('{isHome && (\n                  <button\n                    type="submit"'), 'keresőgomb nem csak főoldalon');
assert.ok(layout.includes('aria-label="Keresés indítása"'), 'keresőgomb felirata');
assert.ok(!search.includes('placeholder-[#8a7a68]'), 'halvány placeholder ki');

// Admin számok: exact count, hiba nem hamis 0, jelvény és admin ugyanaz
assert.ok(admin.includes('loadExactCounts') && admin.includes("count: 'exact'"), 'admin exact számlálók');
assert.ok(layout.includes('adminBadgeError') && layout.includes("pendingApps > 0 ? pendingApps : '!'"), 'jelvény hiba nem hamis 0');
assert.ok(layout.includes("eq('help_urgency_status', 'pending')"), 'jelvény sürgősségi moderálással');
assert.ok(admin.includes('totalPending'), 'admin teendő összesítő');

// Menü kontraszt: sötét szöveg elefántcsonton, aktív fehér bordón, látható keret
assert.ok(layout.includes("color: item.match ? '#ffffff' : '#211d1a'"), 'főmenü kontraszt');
assert.ok(layout.includes("border: '1px solid #d8c49c'"), 'üzenetek gomb kerete');
assert.ok(quick.includes('#d8c49c'), 'gyorsmenü kerete');
assert.ok(css.includes('header .home-header-quick-nav__btn{border:1px solid #d8c49c!important;'), 'CSS nem veszi le a gyorsmenü keretét');
console.log('ok - PC térkép/kereső/admin számok/menü kontraszt');
