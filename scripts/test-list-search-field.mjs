import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; console.log('PASS', m); };
const field = read('src/components/ui/ListSearchField.tsx');
ok(field.includes('piac-input') && !field.includes('glass') && !field.includes('zinc'), 'keresőmező tervkép-osztállyal');
ok(field.includes('aria-label="Keresés törlése"'), 'keresőmezőn törlés gomb');
for (const page of ['AuctionsPage', 'ProducersPage', 'LocalBusinessesPage', 'JobsPage']) {
  const src = read(`src/pages/${page}.tsx`);
  ok(src.includes('ListSearchField'), `${page} közös keresőmezőt használ`);
}
const jobs = read('src/pages/JobsPage.tsx');
ok((jobs.match(/<ListSearchField/g) ?? []).length === 2, 'állások mindkét listája közös kereső');
console.log(`list-search-field: ${n} PASS, 0 FAIL`);
