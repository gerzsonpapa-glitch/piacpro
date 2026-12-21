// Regresszió: e-mail/push élesítés (2026-12-21, tulajdonosi próba PASS)
// után egyetlen felület sem állíthatja, hogy nem küldünk értesítést.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('..', import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; } else { fail++; console.error('FAIL', name); } };
const files = [];
const walk = (d) => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|html)$/.test(e)) files.push(p); } };
walk(join(root, 'src'));
const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
for (const stale of ['még nem küldünk', 'jelenleg nem küldünk', 'összefoglaló e-mailt jelenleg nem', 'push értesítést még nem', 'AI hirdetéssegítő élesítés alatt', 'Napi összefoglaló (előkészítés)']) {
  check(`nincs elavult szöveg: ${stale}`, !all.includes(stale));
}
check('hozzájárulásos közlemény él', all.includes('csak akkor küldünk, ha itt külön bekapcsolod'));
check('adatvédelem hozzájárulásos', all.includes('csak külön hozzájárulásoddal küldünk'));
check('reklámmentesség kimondva', all.includes('Reklámot sosem küldünk'));
console.log(`notification-text-live: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
