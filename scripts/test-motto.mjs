import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const feeling = readFileSync('src/lib/motto.ts', 'utf8');
const footer = readFileSync('src/components/Footer.tsx', 'utf8');
const safety = readFileSync('src/pages/SafetyPage.tsx', 'utf8');
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

let n = 0;
const ok = (cond, label) => { assert.ok(cond, label); n += 1; console.log(`PASS ${label}`); };

ok(!feeling.includes('Magyar emberekért csak a tökéletes'), 'mottó szövege nincs kiírva');
ok(!footer.includes('PIACPRO_MOTTO') && !safety.includes('PIACPRO_MOTTO'), 'felületen nincs mottó konstans');
ok(feeling.includes('Magyar emberekért csináljuk az egészet'), 'érzés: magyar emberekért csináljuk');
ok(feeling.includes('nyugodtan adhass, vehess és dolgozhass'), 'nyugalom érzés');
ok(feeling.includes('egymásra figyelve, reklámok nélkül'), 'egymásra figyelés és reklámmentesség');
ok(footer.includes('PIACPRO_FEELING_LINE'), 'láblécben finoman megjelenik minden oldalon');
ok(safety.includes('PIACPRO_FEELING_LINE'), 'biztonsági oldalon is megjelenik');
ok(!/garantált|csalásmentes|100% biztonság|soha nem vernek át/i.test(feeling), 'nincs túlzó biztonsági ígéret');
ok(pkg.scripts.test.includes('test-motto.mjs'), 'teszt bekötve az npm test láncba');

console.log(`feeling: ${n} PASS, 0 FAIL`);
