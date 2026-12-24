import fs from 'node:fs';
// Teljes teszt vizuális javítások (2026-12-24): csak CSS/layout ellenőrzés.
const css = fs.readFileSync('src/index.css', 'utf8');
const tail = css.slice(css.indexOf('Teljes teszt vizuális javítás'));
const read = (p) => fs.readFileSync(p, 'utf8');
const search = read('src/pages/SearchPage.tsx');
const producers = read('src/pages/ProducersPage.tsx');
const favorites = read('src/pages/FavoritesPage.tsx');
const identity = read('src/components/world/SystemIdentityMenu.tsx');
const profile = read('src/pages/ProfilePage.tsx');
const settings = read('src/pages/SettingsPage.tsx');
const app = read('src/App.tsx');
const admin = read('src/pages/AdminPage.tsx');

const checks = [
  // 1) Fekete téglalap chipsor Search/Producers
  ['chipsor hattere atlatszo, nincs maszk-fade', tail.includes('.piac-chip-scroll{') && tail.includes('background:transparent!important') && tail.includes('mask-image:none!important')],
  ['chipek nem zsugorodnak/tornek', tail.includes('.piac-chip-scroll>*{flex:0 0 auto!important;white-space:nowrap}')],
  ['inaktiv chip papir, aktiv bordo', tail.includes('.piac-chip-scroll .piac-pill,.piac-chip-scroll .piac-bubble{') && tail.includes('.piac-chip-scroll .piac-pill-active{')],
  ['search chipek shrink-0 whitespace-nowrap', (search.match(/shrink-0 whitespace-nowrap rounded-full|shrink-0 items-center gap-1\.5 whitespace-nowrap/g) || []).length >= 3],
  ['producers chipsor osztaly megvan', producers.includes('piac-chip-scroll flex gap-2 overflow-x-auto')],
  // 2) Fejléc profil állandó kiemelés
  ['profil gomb alapban elefantcsont pill', tail.includes('.world-identity-trigger{') && tail.includes('background:#fffaf0!important')],
  ['profil kiemeles csak aria-current', tail.includes('.world-identity-trigger[aria-current="page"]{')],
  ['aria-current csak profiloldalon', identity.includes("aria-current={path === profilePath ? 'page' : undefined}")],
  // 3) Oldalsó fekete sávok/háromszögek
  ['gorgetosav-sin vilagos', tail.includes('::-webkit-scrollbar-track{background:#f1e8d8!important}')],
  ['hero sotet fatyol ki', tail.includes('.page-hero::after{background:none!important}') && tail.includes('.page-hero-overlay{')],
  ['oldalhatter nem log ki oldalra', tail.includes('.piac-page-content::before{inset:0 0 auto 0!important;width:100%}') && tail.includes('overflow-x:clip!important')],
  ['folk haromszogminta halvany', tail.includes('.piac-folk-pattern,.piac-folk-divider,.world-dock-folk-strip{opacity:.4}')],
  // 4) Admin ciánkék alakzat
  ['cian fill/stroke bordora', tail.includes('[class*="fill-cyan-"]') && tail.includes('[stroke="#06b6d4"]')],
  ['admin oldalon nincs cian osztaly', !/cyan-|sky-|teal-/.test(admin)],
  // 5) Betöltési váz kevésbé takaró
  ['skeleton attetszo', tail.includes('.piac-skeleton,.skeleton{') && tail.includes('background:rgba(243,231,207,.5)!important')],
  ['pageloader kompakt', app.includes('max-w-xl px-4 py-4') && app.includes('bg-[#fffdf8]/80 px-4 py-4')],
  ['elfogadas-vaz attetszo es kisebb', app.includes('bg-[#f7f1e7]/85') && app.includes('piac-skeleton h-16')],
  // 6) Lebegő elemek ne takarjanak
  ['lebegok kompakt 44px', tail.includes('.piac-floating-feedback,.piac-floating-bell{') && tail.includes('width:44px!important;height:44px!important')],
  ['horgony also ter dock fole', tail.includes('scroll-padding-bottom:calc(7rem')],
  ['pwa sav nem log ki', tail.includes('.piac-floating-pwa{max-width:min(320px,calc(100vw - 2rem))!important}')],
  // 7) Üres állapotok kompakt
  ['ures allapot kompakt padding', tail.includes('.piac-empty-compact{padding:1.25rem 1rem!important;min-height:0!important}')],
  ['search/producers/favorites ures kompakt', search.includes('piac-empty-compact text-center piac-card') && (producers.match(/piac-empty-compact/g) || []).length >= 4 && (favorites.match(/piac-empty-compact/g) || []).length >= 2],
  ['nincs py-16 ures kartya a harom oldalon', !/py-16[^"]*piac-card|piac-card[^"]*py-16/.test(search + producers + favorites)],
  // 8) Profil szerkesztés látható
  ['szerkesztes gomb PC-n is bordo/feher', profile.includes('border border-piac-burgundy bg-piac-burgundy') && !profile.includes('lg:bg-transparent lg:font-medium lg:text-piac-graphite')],
  ['szerkesztes ikon feher', profile.includes('<Pencil className="w-4 h-4 text-white"')],
  // 9) Beállítás kapcsolók láthatóak
  ['kapcsolo Be/Ki felirat', settings.includes("prefs[r.key]?'Be':'Ki'")],
  ['kapcsolo sav keretes, nem zsugorodik', settings.includes('relative inline-block h-7 w-12 shrink-0 rounded-full border')],
  ['kapcsolo role/aria megvan', settings.includes('role="switch"') && settings.includes('aria-checked={prefs[r.key]}')],
];
let fail = 0;
for (const [name, ok] of checks) { console.log((ok ? 'PASS ' : 'FAIL ') + name); if (!ok) fail++; }
console.log(fail ? `${fail} FAIL` : `Mind a ${checks.length} ellenorzes PASS`);
process.exit(fail ? 1 : 0);
