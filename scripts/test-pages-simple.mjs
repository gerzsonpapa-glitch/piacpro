import { readFileSync } from 'node:fs';
const jobs=readFileSync('src/pages/JobsPage.tsx','utf8');
const biz=readFileSync('src/pages/LocalBusinessesPage.tsx','utf8');
const prod=readFileSync('src/pages/ProducersPage.tsx','utf8');
const home=readFileSync('src/pages/home/HomePageClean.tsx','utf8');
let fail=0; const check=(n,c)=>{console.log((c?'PASS ':'FAIL ')+n); if(!c)fail++};
// Állás: dupla CTA kártya ki, fül+egy feladás gomb marad, erős funkciók maradnak
check('állás dupla CTA kártya ki',!jobs.includes('CTA cards'));
check('állás egy kontextus feladás gomb',jobs.includes("mainTab === 'offers' ? 'Álláshirdetés feladása'"));
check('állás fülek maradnak',jobs.includes("setMainTab('offers')")&&jobs.includes("setMainTab('seekers')"));
check('állás szűrők maradnak',jobs.includes('Minimum bér (Ft/hó)')&&jobs.includes('Távolság ettől a településtől'));
check('álláskereső szűrők maradnak',jobs.includes('Figyelem az ilyen álláskeresőket'));
check('állás jelentkezés marad',/Jelentkez/.test(jobs));
// Vállalkozás: típusgomb csak egyszer, darabszám megmarad, szűrők maradnak
check('vállalkozás típusgomb egyszer',(biz.match(/BUSINESS_TYPE_LABELS\[t\]/g)||[]).length===1);
check('vállalkozás darabszám megmarad',biz.includes('typeCounts[t]'));
check('vállalkozás szűrők maradnak',biz.includes('Elérhetőnek jelölve')&&biz.includes('Csak ellenőrzöttek'));
check('vállalkozás regisztráció marad',biz.includes('/vallalkozas-regisztracio'));
// Termelő: kereső elöl, kategória utána, térkép+szűrők maradnak
check('termelő kereső kategória előtt',prod.indexOf('Search + toolbar')<prod.indexOf('Category filters'));
check('termelő térkép marad',prod.includes('Termelők térképen')&&prod.includes('MapAccessButton')&&prod.includes('Helymeghatározás bekapcsolása'));
check('termelő szűrők maradnak',prod.includes('Elérhetőnek jelölve')&&prod.includes('Csak jóváhagyottak'));
check('termelő profil gomb marad',prod.includes('/producers/apply'));
// Egységes fejléc mindhárom oldalon
check('egységes fejléc',jobs.includes('Munka, ami közel van hozzád')&&biz.includes('WorldZonePageHeader')&&prod.includes('WorldZonePageHeader'));
check('meleg bizalmi szöveg',home.includes('Gyanús tartalmat ember vizsgál felül')&&!home.includes('Ember dönt, nem automatikus törlés'));
process.exit(fail?1:0);
