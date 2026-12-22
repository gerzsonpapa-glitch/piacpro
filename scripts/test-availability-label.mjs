import fs from 'node:fs';
import path from 'node:path';
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; console.log('PASS', m); };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const src = walk(new URL('../src', import.meta.url).pathname)
  .filter((f) => /\.(tsx|ts)$/.test(f))
  .map((f) => fs.readFileSync(f, 'utf8')).join('\n');
// Az is_available_today boolean mögött nincs dátum, ezért „Ma” nem állítható.
ok(!src.includes('Ma elérhető'), 'nincs dátum nélküli Ma elérhető felirat');
ok(src.includes('Elérhetőnek jelölve'), 'őszinte elérhetőség-felirat van');
ok((src.match(/nem jár le magától/gi) ?? []).length >= 3, 'kapcsolóknál kiírva: nem jár le magától');
console.log(`availability-label: ${n} PASS, 0 FAIL`);
