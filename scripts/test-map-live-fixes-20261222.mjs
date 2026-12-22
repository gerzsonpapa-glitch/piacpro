import fs from 'node:fs';
const read = (p) => fs.readFileSync(p, 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) throw new Error(m); n++; };

const settlements = read('src/lib/settlements.ts');
const contentMapLib = read('src/lib/contentMap.ts');
const mapSearchLib = read('src/lib/mapSearch.ts');
const community = read('src/lib/community.ts');
const realMap = read('src/components/RealMap.tsx');
const contentMap = read('src/components/ContentMap.tsx');
const mapSearch = read('src/components/MapSearch.tsx');
const profile = read('src/pages/ProfilePage.tsx');
const favorites = read('src/pages/FavoritesPage.tsx');
const businesses = read('src/pages/LocalBusinessesPage.tsx');
const home = read('src/pages/home/HomePageClean.tsx');
const search = read('src/pages/SearchPage.tsx');

// 1) Kedvencek: profilfülön is egységes Térkép gomb + szakasz, mint /favorites.
ok(profile.includes('MapAccessButton targetId="profil-kedvencterkep"'), 'profil kedvencek Térkép gomb');
ok(profile.includes('id="profil-kedvencterkep"') && profile.includes('Kedvenceid térképen'), 'profil kedvencek térképszakasz');
ok(profile.includes("listingTab === 'favorites'"), 'profil térkép csak kedvencek fülön');
ok(favorites.includes('MapAccessButton targetId="kedvencterkep"'), 'kedvencek oldal gomb megmaradt');

// 2) Salgóttarján elírás: kanonikus Salgótarján koordinátával, alias + dupla betű.
ok(settlements.includes("{ name: 'Salgótarján', county: 'Nógrád', lat: 48.0985, lng: 19.7993 }"), 'Salgótarján koordináta');
ok(settlements.includes("salgottarjan: 'Salgótarján'"), 'Salgóttarján alias');
ok(settlements.includes('collapseRepeatedLetters'), 'dupla betűs elírás normalizálása');
ok(settlements.includes('findSettlementInText'), 'közös településfelismerés');
ok(contentMapLib.includes('findSettlementInText'), 'tartalmi térkép közös felismerést használ');
ok(!businesses.includes("location: 'Salgótarján'"), 'kártya valós helyadata nincs átírva');

// 3) Üres térkép: hint nem takarja az üres állapotot.
ok(realMap.includes('{points.length > 0 && ('), 'hint csak jelölővel jelenik meg');
ok(contentMap.includes('bottom-20'), 'üres állapot a hint/attribution fölött');
ok(mapSearch.includes('bottom-20'), 'kereső üres állapot sem takart');

// 4) Marker popup tömör, olvasható.
ok(realMap.includes('piac-real-map__popup') && realMap.includes('bg-[#fffdf8] shadow'), 'popup tömör háttér');
ok(!realMap.includes('bg-[#fffdf8]/97'), 'popup nem áttetsző');

// 5) Számolás egységesítése + őszinte címkék.
ok(mapSearchLib.includes('settlementForItem'), 'kereső térkép ugyanazzal számol, mint főoldal');
ok(community.includes('findSettlementInText(listing.location)'), 'hirdetés településfelismerés egységes');
ok(settlements.includes('COUNTY_NAMES'), 'megyenév nem számít településnek');
ok(home.includes('mapFailedTypes') && home.includes('darabszám ezért hiányos lehet'), 'főoldal részleges hiba őszintén jelezve');
ok(home.includes('24 órán belül lezárt is szerepelhet'), 'főoldali hatókör feliratozva');
ok(home.includes('dedupedItems'), 'globális térkép duplikátum nélkül számol');
ok(search.includes('scopeNote='), 'kereső térkép hatókör-felirat');
ok(contentMap.includes('kindBreakdown'), 'településenkénti típus-bontás darabszámmal');
ok(contentMap.includes('kindCounts.length > 0'), 'típus-darabszám egy típusnál is látszik');

// 6) Vállalkozások Lista/Térkép olvasható felirattal.
ok(businesses.includes('aria-label="Lista nézet"') && businesses.includes('> Lista</button>'), 'vállalkozás Lista felirat');
ok(businesses.includes('aria-label="Térkép nézet"') && businesses.includes('> Térkép</button>'), 'vállalkozás Térkép felirat');

console.log(`map-live-fixes-20261222: ${n} PASS`);
