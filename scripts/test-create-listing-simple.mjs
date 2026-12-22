import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8');
const create = read('src/pages/CreateListingPage.tsx');
const draft = read('src/lib/listingDraft.ts');
const edit = read('src/pages/EditListingPage.tsx');
const auction = read('src/pages/CreateAuctionPage.tsx');
const footer = read('src/components/Footer.tsx');
let n = 0;
const check = (name, fn) => { fn(); n += 1; console.log(`PASS ${name}`); };

check('max 5 kép egy forrásból', () => {
  assert.match(draft, /MAX_LISTING_IMAGES = 5/);
  assert.match(create, /maxCount: MAX_LISTING_IMAGES/);
  assert.match(create, /imageUrls\.slice\(0, MAX_LISTING_IMAGES\)/);
  assert.doesNotMatch(create, /maxCount: 8|Képek \(max 8\)/);
});
check('szerkesztés/aukció/lábléc is max 5', () => {
  for (const src of [edit, auction]) assert.match(src, /maxCount: 5/);
  assert.match(footer, /Max 5 kép/);
  assert.doesNotMatch(footer, /max 8/);
});
check('3 lépés fent', () => {
  for (const label of ['1. Kép', '2. Mi ez?', '3. Ár és hely']) assert.ok(create.includes(label), label);
});
check('AI segítő hangsúly, szégyen nélkül', () => {
  assert.match(create, /AI segít megírni/);
  assert.match(create, /Nem kell tökéletesen írnod/);
  assert.match(create, /Kategóriát, árat és a többi mezőt te állítod be/);
  assert.doesNotMatch(create, /javasolt árat kitöltöm/);
});
check('élő előnézet valós adatokkal', () => {
  assert.match(create, /Így látja majd a vevő/);
  assert.match(create, /imageUrls\[0\]/);
  assert.doesNotMatch(create, /Nincs hirdetési díj az első 3|4,9 \(27 \(\d+ értékelés\)|Tag 2023 óta/);
});
check('érzés mottó nélkül', () => {
  assert.match(create, /Magyar emberekért csináljuk az egészet/);
  assert.doesNotMatch(create, /Magyar emberekért csak a tökéletes/);
});

check('tervkép elrendezés: fejléc, morzsamenü, alcím', () => {
  assert.match(create, /Hirdetés feladása/);
  assert.match(create, /Adj meg néhány adatot, a többit mi segítünk rendbe tenni/);
  assert.match(create, /Morzsamenü/);
});
check('kétoszlopos, ragadós előnézet, lépések jobb fent és mobilon fent', () => {
  assert.match(create, /lg:grid-cols-\[minmax\(0,1fr\)_340px\]/);
  assert.match(create, /lg:sticky lg:top-24/);
  assert.match(create, /hidden px-2 lg:block/);
  assert.match(create, /lg:hidden/);
  for (const label of ['Kép', 'Mi ez?', 'Ár és hely']) assert.ok(create.includes(label), label);
});
check('fényképek kártya: borító, új kép, hozzáadás, x/5', () => {
  assert.match(create, />Fényképek</);
  assert.match(create, /Több kép = több érdeklődő/);
  assert.match(create, /Új kép/);
  assert.match(create, /Kép hozzáadása/);
  assert.match(create, /\{imageUrls\.length\}\/\{MAX_LISTING_IMAGES\}/);
  assert.doesNotMatch(create, /max\. 8 kép|max 8/);
});
check('egy kártyában cím/leírás/kategória+állapot/ár+település/átadás', () => {
  assert.match(create, /Hirdetés címe/);
  assert.match(create, /\{title\.length\} \/ 100/);
  assert.match(create, /Kategória\+Állapot|Kategória \+ Állapot/);
  assert.match(create, /Ár \+ Település/);
  assert.match(create, /Átadás \/ Szállítás/);
  // meglévő állapotértékek megmaradnak (nem csak Új/Használt/Hibás)
  for (const v of ["'new'", "'like-new'", "'used'", "'fair'", "'poor'"]) assert.ok(create.includes(v), v);
});
check('AI sáv lent, közzététel + piszkozat mentése', () => {
  assert.match(create, /AI segít megírni/);
  assert.match(create, /mindenki egységesen, szépen adhasson fel hirdetést/);
  assert.match(create, /Piszkozat mentése/);
  assert.match(create, /saveDraftNow/);
  assert.match(create, /Közzététel előtt minden adatot ellenőrizhetsz/);
});
check('előnézet csak valós adatból, tervdísz tilos', () => {
  assert.match(create, /Élő előnézet/);
  assert.match(create, /Így fog megjelenni/);
  assert.match(create, /1 \/ \{imageUrls\.length\}/);
  assert.doesNotMatch(create, /Ellenőrzött eladó|Személyazonosság igazolva|\(\d+ értékelés\)|hirdetési díj az első|Tag \d{4} óta|Üzenet küldése/);
});
check('bizalmi sor csak igazolt: telefon bejelentkezés után', () => {
  assert.match(create, /A telefonszámod csak bejelentkezés után látható/);
});
check('meglévő funkciók nem vesztek el', () => {
  for (const t of ['Alkuképes ár', 'Válassz megyét', 'Videó hozzáadása', 'Elérhetőség', 'Mit adsz fel?', 'Sürgős segítség jelölést kérek', 'Esemény időpontja és helye', 'SafeMeetingCard']) {
    assert.ok(create.includes(t), t);
  }
});

console.log(`create-listing-simple: ${n} PASS, 0 FAIL`);
