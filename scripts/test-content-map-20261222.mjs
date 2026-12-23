import fs from 'node:fs';
const read = (p) => fs.readFileSync(p, 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };

const lib = read('src/lib/contentMap.ts');
const comp = read('src/components/ContentMap.tsx');
const real = read('src/components/RealMap.tsx');
const css = read('src/index.css');
const home = read('src/pages/home/HomePageClean.tsx');
const search = read('src/pages/SearchPage.tsx');
const jobs = read('src/pages/JobsPage.tsx');
const auctions = read('src/pages/AuctionsPage.tsx');
const favorites = read('src/pages/FavoritesPage.tsx');
const producers = read('src/pages/ProducersPage.tsx');
const businesses = read('src/pages/LocalBusinessesPage.tsx');
const idea = read('src/pages/IdeaWallPage.tsx');

// Közös logika: csak településközpont, pontos cím nem szivárog.
ok(lib.includes('settlementFromText') && lib.includes('nearestSettlement'), 'településszintű elhelyezés');
ok(lib.includes('unmappedCount'), 'helyadat nélküli találatok őszinte számolása');
for (const kind of ['listing', 'auction', 'job', 'seeker', 'producer', 'business', 'favorite']) {
  ok(lib.includes(`'${kind}'`), `típus: ${kind}`);
}
ok(comp.includes('Pontos címet sosem mutatunk'), 'adatvédelmi felirat');
ok(comp.includes('scrollIntoView'), 'jelölő kattintásra lista a szem elé görget');
ok(comp.includes('emptyText'), 'őszinte üres állapot');

// Főoldal: globális térkép minden típussal, a friss hirdetések listája után.
for (const table of ["from('listings')", "from('jobs')", "from('job_seeker_ads')", "from('producers')", "from('local_businesses')"]) {
  ok(home.includes(table), `főoldali globális térkép lekérdezés: ${table}`);
}
ok(home.includes("kind: 'auction'") && home.includes("kind: 'seeker'"), 'aukció és munkát kereső a globális térképen');
ok(home.indexOf('id="terkep"') > home.indexOf('Friss hirdetések'), 'főoldali térkép a lista után van, csak kérésre nyílik');
ok(home.includes('MapAccessButton targetId="terkep"'), 'hero egységes Térkép gomb');
for (const [name, src] of [['jobs', jobs], ['auctions', auctions], ['favorites', favorites], ['producers', producers], ['businesses', businesses]]) {
  ok(src.includes('MapAccessButton'), `egységes Térkép gomb: ${name}`);
}
ok(comp.includes('piac-map-access-button') && comp.includes("label = 'Térkép'"), 'azonos gombfelirat és stílus minden oldalon');
ok(!home.includes('<MapSearch'), 'régi csak-hirdetéses főoldali térkép lecserélve');

// Oldalanként csak az oldalhoz illő találat.
ok(jobs.includes("kind: 'job'") && jobs.includes("kind: 'seeker'"), 'állások térkép: állás + munkát kereső');
ok(!jobs.includes("kind: 'producer'"), 'állások térképen nincs termelő');
ok(auctions.includes("kind: 'auction'") && auctions.includes('Aukciók térképen'), 'aukciók térkép');
ok(favorites.includes('Kedvenceid térképen'), 'kedvencek térkép valós helyadatból');
ok(producers.includes("kind: 'producer'") && producers.includes('Termelők térképen'), 'termelők térkép');
ok(businesses.includes("kind: 'business'") && businesses.includes('Vállalkozások térképen'), 'vállalkozások térkép');
ok(search.includes('piac-map-view-toggle'), 'hirdetések Lista/Térkép váltó');
ok(!idea.includes('ContentMap'), 'ötletfalon nincs kitalált helyű térkép (nincs helyadat)');

// Mobil hibák: fekete váltó, bordó fedőréteg, takart attribution.
ok(search.includes("background: '#fffdf8', color: '#5f1620'"), 'váltógomb világos, olvasható');
ok(css.includes('.piac-map-view-toggle button[aria-pressed="true"]'), 'aktív váltógomb bordó/fehér CSS-ben is');
ok(!real.includes('sepia('), 'csempén nincs utcaeltüntető szűrő');
ok(!real.includes('rgba(122,31,43,0.07)'), 'nincs bordó fedőréteg a térképen');
ok(real.includes('bg-transparent') && real.includes('piac-real-map__tile'), 'kör nem tömör, csempe külön osztály');
ok(css.includes('.piac-real-map img.piac-real-map__tile{border-radius:0'), 'globális img-szabály nem torzítja a csempét');
ok(real.includes('bottom-14') && real.includes('© OpenStreetMap'), 'hint nem takarja az attributiont');
ok(css.includes('scroll-margin-bottom'), 'térkép alsó navigáció fölé görgethető');

console.log(`content-map-20261222: ${n} PASS`);
