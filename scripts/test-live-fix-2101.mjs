import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok) => { if (ok) { pass++; } else { fail++; console.error('FAIL', name); } };

const search = read('src/pages/SearchPage.tsx');
const css = read('src/index.css');
const card = read('src/components/ListingCard.tsx');
const home = read('src/pages/home/HomePageClean.tsx');
const idea = read('src/pages/IdeaWallPage.tsx');

// 1) /search Település/Közelben: nincs dupla keret
check('settlement select inline class', /piac-inline-select[^"]*"[^>]*aria-label="Település"/.test(search));
check('radius select inline class', /piac-inline-select[^"]*"[^>]*aria-label="Távolság"/.test(search));
check('inline select border none', /\.piac-inline-select\{[^}]*border:none!important/.test(css));
check('inline select bg transparent', /\.piac-inline-select\{[^}]*background:transparent!important/.test(css));
check('shell focus ring', css.includes('.piac-inline-select-shell:focus-within'));

// 2) Kártyakép: blur háttér + contain fő kép, nincs üres bézs
check('card blur bg img', card.includes('piac-card-img-bg') && card.includes('blur-2xl') && !card.includes('opacity-60'));
check('card main contain', card.includes('piac-card-img-main') && card.includes('object-contain'));
check('css main contain override', /\.piac-listing-card img\.piac-card-img-main\{[^}]*object-fit:contain!important/.test(css));
check('css bg cover override', /\.piac-listing-card img\.piac-card-img-bg\{[^}]*object-fit:cover!important/.test(css));
check('home auction blur+contain', home.includes('blur-2xl') && !home.includes('opacity-60') && home.includes('object-contain'));

// 3) Ötletfal: nincs levágott piros díszítő elem, teljes kifutású ikon cover
check('idea no clipped deco', !idea.includes('-right-8 -top-8'));
check('idea logo cover', /PiacLogo variant="icon"[^>]*object-cover/.test(idea));

console.log(`test-live-fix-2101: ${pass} PASS${fail ? `, ${fail} FAIL` : ''}`);
process.exit(fail ? 1 : 0);
