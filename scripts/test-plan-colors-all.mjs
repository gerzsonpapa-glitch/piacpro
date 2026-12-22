import fs from 'node:fs';
import path from 'node:path';
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; console.log('PASS', m); };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const files = walk(new URL('../src', import.meta.url).pathname).filter((f) => f.endsWith('.tsx'));
const bad = [];
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8').replace(/'glass'/g, "''"); // cardStyle enum értéke, nem osztály
  // world-zone-glass-header: régi CSS-osztálynév, külön körben nevezendő át;
  // glassBlur: fejlesztői beállítás mezőneve, nem szín.
  if (/zinc-/.test(s) || /(?<![\w-])glass(?![\w-])/.test(s) || /glass-(pill|input|bubble|strong|subtle)/.test(s)) bad.push(f);
}
ok(bad.length === 0, `nincs zinc/glass osztály a tsx-ekben (${bad.join(', ')})`);
console.log(`plan-colors-all: ${n} PASS, 0 FAIL`);
