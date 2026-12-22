// Képes útmutató regressziós ellenőrzés (2026-12-19 élő hiba alapján):
// fejléc cím olvashatatlan volt (sötét szöveg sötét alapon), üres keret,
// mobil fülsor túlcsordult, minden témánál azonos ikonok voltak.
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const page = readFileSync(join(root, 'src/pages/HowItWorksPage.tsx'), 'utf8');

// Kontraszt: saját explicit színek, nincs globális glass/text-zinc réteg
assert.ok(!/className="[^"]*\bglass\b/.test(page), 'útmutató nem használhat globális glass osztályt');
assert.ok(!/className="[^"]*text-zinc/.test(page), 'útmutató nem használhat text-zinc színt');
assert.ok(page.includes("color: '#f7f1e7'"), 'fejléc cím elefántcsont');
assert.ok(page.includes('rgba(61,17,25,.94)'), 'fejléc sötét bordó fátyol a fotón');
assert.ok(page.includes('HERO_IMAGE'), 'fejléc valódi fotóval, nem üres keret');

// Mobil fülek: három egyenlő oszlop, rövid felirat, nincs vízszintes túlcsordulás
assert.ok(page.includes('grid w-full grid-cols-2 gap-2 sm:grid-cols-3'), 'fülsor mobilon 2, sm-től 3 egyenlő oszlop');
assert.ok(!page.includes('overflow-x-auto'), 'fülsor nem csordulhat túl mobilon');
assert.ok(page.includes('TOPIC_SHORT'), 'rövid fülfeliratok mobilra');

// Lépésjelenetek: hat téma × öt lépés, témánként eltérő jelenetsor
const sceneIcons = [...page.matchAll(/\{ icon: (\w+), chip:/g)].map((m) => m[1]);
assert.equal(sceneIcons.length, 30, 'hat téma × öt lépés jelenet');
const chips = [...page.matchAll(/chip: '([^']+)'/g)].map((m) => m[1]);
assert.equal(chips.length, 30, 'minden lépéshez felirat tartozik');
for (const topic of ['hirdetes', 'aukcio', 'allas', 'termelo', 'vallalkozas', 'kozosseg']) {
  assert.ok(page.includes(`${topic}: [`), `${topic} jelenetsor megvan`);
}
assert.ok(page.includes('StepIllustration'), 'lépésenkénti illusztráció komponens');

// Lebegő gombok ne takarjanak tartalmat
assert.ok(page.includes('pb-32'), 'alsó térköz a lebegő gomboknak');
assert.ok(!page.includes('max-[767px]:pr-16'), 'mobil fülek nem szűkülnek lebegő gomb miatt');

// Tartalom változatlanul elérhető: GYIK keresés + kategóriák + linkek
assert.ok(page.includes('filterFaq'), 'GYIK keresés megmaradt');
assert.ok(page.includes('/biztonsag') && page.includes('/otletfal'), 'információs linkek megvannak');

// Mobil menü regresszió: a hamburger nem ismételheti a felső
// szekciónavigáció fő területeit nagy kártyákkal; kompakt fiókmenü marad.
const layout = readFileSync(join(root, 'src/components/Layout.tsx'), 'utf8');
assert.ok(!layout.includes('WorldZoneHub'), 'mobil menüben nincs duplikált fő lehetőségek hub');
assert.ok(!layout.includes('SecondaryWorldsSheet'), 'mobil menüben nincs további világok duplikáció');
for (const label of ['Profilom és beállítások', 'Kedvenceim', 'Hirdetés feladása', 'Hogyan működik?', 'Biztonság és segítség', 'Kilépés']) {
  assert.ok(layout.includes(label), `mobil menü hasznos pontja megvan: ${label}`);
}
assert.ok(layout.includes('canModerate(profile)'), 'admin gomb csak jogosultnak látszik');
assert.ok(!layout.includes('Admin / moderálás'), 'mobil menüben nincs második admin vezérlő');
assert.ok(layout.includes('aria-label="Fő területek"') && layout.includes("label: 'Hirdetések'"), 'felső szekciónavigáció megmaradt');
assert.ok(layout.includes('id="piac-mobile-menu"') && layout.includes('sm:hidden'), 'kompakt menü csak mobilon jelenik meg');

console.log('Képes útmutató + mobil menü regresszió: PASS');
