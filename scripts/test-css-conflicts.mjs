import fs from 'node:fs';
const css = fs.readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
let n = 0;
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } n++; console.log('PASS', m); };
// Modal hiba osztálya: overlay-gyerek nem írhatja felül panel max-w-jét
const modalChild = css.match(/\.piac-modal-overlay > \* \{([^}]*)\}/)?.[1] ?? '';
ok(modalChild && !/max-width\s*:/.test(modalChild), 'modal overlay-gyerek max-width nélkül');
ok(/min-width:\s*0/.test(modalChild), 'modal panel zsugorodhat');
// Chat görgetéscsapda osztálya: PC egérrel contain feloldva
ok(/@media\(min-width:768px\) and \(hover:hover\) and \(pointer:fine\)\{\s*\.piac-chat-panel[^{]*\{overscroll-behavior:auto\}/.test(css), 'chat PC overscroll auto');
// Halott, felülírt méretszabályok nem térhetnek vissza
ok((css.match(/^main\{/gm) ?? []).length === 1, 'main méretszabály egyszer');
ok(!css.includes('main{max-width:1280px'), 'halott main max-width nincs');
ok((css.match(/\.scrollbar-none \{/g) ?? []).length === 1, 'scrollbar-none egyszer');
// !important plafon: nem nőhet (2026-12-21 este: 445, halott zinc/glass felülírások ki)
ok((css.match(/!important/g) ?? []).length <= 445, '!important plafon');
ok(!css.includes('zinc'), 'halott zinc-felülírás nincs a CSS-ben');
ok(!/\.glass(?![\w-])|\.glass-(pill|input|bubble|strong|subtle)/.test(css), 'halott glass-szabály nincs a CSS-ben');
// > * szelektor méret/görgetés tulajdonsággal tilos (modal kivétel ellenőrzött fent)
const starBlocks = [...css.matchAll(/([^{}]*> \*[^{}]*)\{([^}]*)\}/g)];
ok(starBlocks.every(([, sel, body]) => sel.includes('piac-modal-overlay') || !/(width|height|overflow|overscroll)/.test(body)), '> * méret/görgetés felülírás nélkül');
console.log(`css-conflicts: ${n} PASS, 0 FAIL`);
