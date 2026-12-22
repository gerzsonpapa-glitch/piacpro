import fs from 'node:fs';
const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; console.log('PASS', m); };
ok(read('src/index.css').includes('.piac-list-card{'), 'közös listakártya-osztály definiálva');
for (const page of ['ProducersPage', 'LocalBusinessesPage', 'AuctionsPage']) {
  const src = read(`src/pages/${page}.tsx`);
  ok(src.includes('piac-list-card'), `${page} közös kártyát használ`);
  ok(!src.includes('zinc-') && !src.includes('glass'), `${page} zinc/glass nélkül`);
}
console.log(`list-card: ${n} PASS, 0 FAIL`);
