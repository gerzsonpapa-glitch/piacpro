import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

let pass = 0;
function check(name, cond) {
  if (!cond) { console.error('FAIL', name); process.exit(1); }
  pass += 1;
}
const css = readFileSync('src/index.css', 'utf8');
check('modal fixed centered', /\.piac-modal-overlay\s*\{[^}]*align-items:\s*center/.test(css));
check('overlay overscroll contained', css.includes('overscroll-behavior: contain'));
check('modal centered with margin auto (top reachable)', /\.piac-modal-overlay > \*\s*\{[^}]*margin:\s*auto/.test(css));
check('inner scrolls within viewport', css.includes('max-height: calc(100dvh - env(safe-area-inset-top') && /\.piac-modal-overlay > \*\s*\{[^}]*overflow-y:\s*auto/.test(css));

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const files = walk('src').filter((f) => f.endsWith('.tsx'));
let overlays = 0;
for (const f of files) {
  const s = readFileSync(f, 'utf8');
  overlays += (s.match(/piac-modal-overlay fixed inset-0/g) || []).length;
  // Dialog overlay without scroll class (lightbox/loading/world excluded)
  for (const m of s.matchAll(/className="(fixed inset-0[^"]*)"/g)) {
    const cls = m[1];
    if (cls.includes('bg-black/95') || cls.includes('bg-black/80') || cls.includes('pointer-events-none') || cls.includes('bg-[#f7f1e7]')) continue; // bg-black/80 = képnézegető, külön méretezett
    if (f.includes('world/') || f.includes('dev/') || f.includes('Layout')) continue;
    if (f.endsWith('JobsPage.tsx') && !cls.includes('p-4')) continue;
    check(`overlay scroll class in ${f}: ${cls.slice(0, 60)}`, false);
  }
}
check('at least 20 modal overlays covered', overlays >= 20);

const hook = readFileSync('src/hooks/useEscapeClose.ts', 'utf8');
check('escape hook listens', hook.includes("'Escape'") && hook.includes('removeEventListener'));
for (const f of ['src/pages/ProducerProfilePage.tsx','src/pages/BusinessProfilePage.tsx','src/pages/JobsPage.tsx','src/pages/MessagesPage.tsx']) {
  check(`escape wired in ${f}`, readFileSync(f, 'utf8').includes('useEscapeClose('));
}
const producer = readFileSync('src/pages/ProducerProfilePage.tsx', 'utf8');
check('producer close sticky', producer.includes('piac-modal-header'));
console.log(`test-modal-scroll: ${pass} PASS`);
