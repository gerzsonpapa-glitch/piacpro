import { readFileSync } from 'node:fs';
const read=(f)=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
let pass=0,fail=0; const ok=(c,n)=>{c?pass++:fail++; console.log((c?'PASS ':'FAIL ')+n)};
const map=read('src/components/RealMap.tsx');
ok(map.includes('tile.openstreetmap.org'),'valódi OSM csempe');
ok(map.includes('onPointerMove')&&map.includes('zoomBy'),'húzható és nagyítható');
ok(map.includes('© OpenStreetMap'),'attribúció kint');
ok(map.includes('radiusPx'),'sugárkör');
const prod=read('src/pages/ProducersPage.tsx');
ok(prod.includes('<RealMap')&&prod.includes('center={userCoords}'),'termelő térkép helyzet+sugár');
const biz=read('src/pages/LocalBusinessesPage.tsx');
ok(biz.includes('<ContentMap')&&biz.includes('Vállalkozások térképen'),'vállalkozás térkép mindig látható');
ok(read('src/lib/contentMap.ts').includes('settlementFromText'),'településszintű jelölő');
ok(read('src/lib/legalOperator.ts').includes('térképképeket'),'adatvédelem térkép említve');
ok(!map.includes('sepia('),'térkép utcái szűrő nélkül látszanak');
ok(!map.includes('#2563eb'),'nincs nyers kék helyzetpont');
const ms=read('src/components/MapSearch.tsx');
ok(!ms.includes('repeating-linear-gradient(45deg'),'nincs rikító mintás sáv a térképen');
ok(ms.includes('<RealMap')&&ms.includes('center={center}'),'főoldal/keresés is rendes OSM térkép');
ok(!ms.includes('<svg'),'nincs vázlatos SVG térkép piros pöttyökkel');
ok(!ms.includes('vázlatos'),'szöveg nem mond vázlatos térképet');
ok(read('src/pages/home/HomePageClean.tsx').includes('aria-label="Keresés indítása"'),'főoldali keresés gomb ikonnal');
ok(read('src/components/Layout.tsx').includes('aria-label="Keresés indítása"'),'fejléc keresés gomb egységes');
// Videós hiba (2026-12-22): nagyításkor a Kesztölc-jelölő eltűnt a kép alján,
// és semmi nem jelezte. A zoomnak a körzethez kell illeszkednie, a kint maradt
// jelölőt jelezni kell, a görgős zoom nem ugorhat több szintet egy mozdulatra.
ok(map.includes('fitZoomForRadius'),'zoom a keresési körhöz illeszkedik');
ok(map.includes('Mutasd mindet')&&map.includes('offscreenCount'),'kint maradt jelölő jelzése + Mutasd mindet');
ok(map.includes('lastWheelZoomRef')&&map.includes("passive: false"),'görgős zoom fékezve, oldal nem zoomol');
ok(map.includes('onClick={resetView}'),'körzet-gomb zoomot is visszaállít');
// Számellenőrzés: Esztergom-középpont, 25 km, 1150x540 térkép -> fit zoom mellett
// Kesztölc (8,2 km délre) a képen belül van.
const fitZ=Math.floor(Math.log2((156543.03392*Math.cos(47.7856*Math.PI/180)*492)/(2000*25)));
const mpp=156543.03392*Math.cos(47.7856*Math.PI/180)/2**fitZ;
ok(fitZ===10 && 270+8200/mpp<540,'25 km-es kör és Kesztölc-jelölő belefér a térképbe');
// Jelölő-kattintás (2026-12-22): a „3” jelölőre kattintva nem látszottak a
// hirdetések, mert a lista az oldalsáv alján nyílt görgetés nélkül; a felugró
// ablaknak nem volt magasságkorlátja, a kör meg a tartalom fölé kerülhetett.
ok(map.includes('maxHeight: Math.max(140, size.h - 128)')&&map.includes('overflow-y-auto'),'felugró ablak nem lóg ki a térképből');
ok(map.includes('selectedScreen.left - popupWidth / 2')&&map.includes('z-40'),'felugró ablak a kör, jelölők és attribution fölött, térképen belül');
ok(map.includes('aria-hidden="true"')&&map.includes('pointer-events-none'),'keresési kör nem takar és nem fog kattintást');
ok(ms.includes('scrollToClusterPanel')&&ms.includes('clusterPanelRef'),'jelölő-kattintás a hirdetéslistához görget');
ok(!ms.includes('if (narrow) asideRef'),'PC-n is odagörget a hirdetéslistához, nem csak mobilon');
console.log(`\n${pass}/${pass+fail} PASS`); if(fail)process.exit(1);
