import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) fail++; };

const producers = read('src/pages/ProducersPage.tsx');
check('termelő kártyán leírás (bio) 2 sorban', producers.includes('producer.bio?.trim()') && producers.includes('line-clamp-2 whitespace-pre-line'));
check('termelő számláló kanonikus', producers.includes('countPublicProducers()'));
check('termelő lista inaktív sor nélkül', producers.includes('prod.is_active !== false'));

const businesses = read('src/pages/LocalBusinessesPage.tsx');
check('vállalkozás kártyán leírás 2 sorban, jelmondat-duplikáció nélkül',
  businesses.includes('business.description?.trim()') && businesses.includes('business.description.trim() !== business.tagline?.trim()'));
check('vállalkozás számláló kanonikus', businesses.includes('countPublicBusinesses()'));
check('vállalkozás számláló hiba nem ragad …-ben',
  businesses.includes('allCountError') && businesses.includes("allCount ?? (allCountError ? 'nem elérhető' : '…')"));
check('vállalkozás lista inaktív/nem jóváhagyott sor nélkül',
  businesses.includes('b.is_active !== false && b.is_approved !== false'));

const resilient = read('src/lib/resilientQuery.ts');
check('core vállalkozás oszlopban leírás', /CORE_BUSINESS_COLUMNS =\s*\n\s*'[^']*tagline,description,/.test(resilient));

if (fail) process.exit(1);
console.log('pc producer/business ok');
