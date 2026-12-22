import fs from 'node:fs';
const read = (p) => fs.readFileSync(p, 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };

const home = read('src/pages/home/HomePageClean.tsx');
const search = read('src/pages/SearchPage.tsx');
const realMap = read('src/components/RealMap.tsx');
const css = read('src/index.css');

// Főoldal: nagy Térkép gomb a kereső alatt, nem csak a lap legalján lévő térkép.
ok(home.includes('MapAccessButton targetId="terkep"'), 'főoldali egységes Térkép gomb');
ok(home.includes('Minden találat térképen'), 'főoldali globális térkép');
ok(home.indexOf('MapAccessButton targetId="terkep"') < home.indexOf('aria-label="Fő kártyák"'),
  'Térkép gomb a hero-ban, a fő kártyák előtt van');
ok(read('src/components/ContentMap.tsx').includes('min-h-[48px]'), 'mobilon nagy Térkép gomb');
ok(home.includes('id="terkep"'), 'főoldali térképszakasz horgonya');

// Kereső: Lista/Térkép váltó külön, mindig látható sorban.
ok(search.includes('aria-label="Nézet választása"'), 'nézetváltó csoport');
const toggleAt = search.indexOf('aria-label="Nézet választása"');
const typeFilterAt = search.indexOf('aria-label="Hirdetéstípus"');
ok(toggleAt > -1 && typeFilterAt > -1 && toggleAt < typeFilterAt,
  'nézetváltó a görgethető típusszűrő-sor előtt van');
ok(!search.slice(typeFilterAt, search.indexOf('Keresés mentése', typeFilterAt)).includes('> Térkép'),
  'Térkép gomb nem bújuk a görgethető szűrősorban');
ok(search.includes("flex min-h-[48px] flex-1 items-center justify-center"),
  'mobilon nagy, fél szélességű váltógombok');

// Térképnézetben a térkép közvetlenül a váltó/szűrősor után jön,
// nem a kategória/rendezés sorok és szűrőpanel alatt.
const mapAt = search.indexOf("{viewMode === 'map' && (");
const compactAt = search.indexOf('Compact filter chips row');
ok(mapAt > -1 && compactAt > -1 && mapAt < compactAt,
  'térkép a kompakt szűrősor előtt jelenik meg');


// Élő mobil hibák: fekete váltósáv, bordó fedőréteg, takart attribution.
ok(search.includes("background: '#fffdf8', color: '#5f1620'"), 'inaktív váltógomb világos, olvasható');
ok(css.includes('.piac-map-view-toggle button[aria-pressed="true"]'), 'aktív váltógomb CSS');
ok(!realMap.includes('sepia('), 'csempén nincs sepia mosás');
ok(!realMap.includes('linear-gradient(160deg'), 'nincs fedő gradiens a térképen');
ok(realMap.includes('bg-transparent'), 'keresési kör kitöltés nélkül');
ok(realMap.includes('bottom-14'), 'hint nem takarja az attributiont');
ok(css.includes('.piac-real-map__tile'), 'csempe védve globális img szabálytól');

console.log(`mobile-map-visible: ${n} PASS`);
