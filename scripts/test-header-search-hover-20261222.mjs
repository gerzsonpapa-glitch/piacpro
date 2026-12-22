import fs from 'node:fs';
import path from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const css = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
const layout = fs.readFileSync(path.join(root, 'src/components/Layout.tsx'), 'utf8');
let n = 0;
const ok = (cond, msg) => {
  if (!cond) { console.error('FAIL', msg); process.exit(1); }
  n++; console.log('PASS', msg);
};

// Gyökérok: a fejléc Keresés gombja top-1/2 + -translate-y-1/2 pozicionálású.
// Globális button:hover transform-szabály ezt nem írhatja felül, különben
// hoverre a gomb fél magasságnyit lesüllyed és a keresőmező levágja.
ok(layout.includes('top-1/2 min-h-[44px] -translate-y-1/2') && layout.includes('hover:brightness-110'),
  'fejléc Keresés gomb középre igazítva, hover csak fényerő');

const exclusion = ':not([class^="-translate-"]):not([class*=" -translate-"]):not([class^="translate-"]):not([class*=" translate-"])';
ok(!/(^|[}\s])button:(hover|active)\s*\{[^}]*transform/.test(css),
  'nincs csupasz button:hover/active transform szabály');
ok(css.includes(`button${exclusion}:hover{transform:translateY(-1px)}`),
  'korai hover-emelés pozicionáló translate-et nem bánt');
ok(css.includes(`button${exclusion}:active{transform:translateY(0) scale(.99)}`),
  'korai active szabály pozicionáló translate-et nem bánt');
ok(css.includes(`button${exclusion}:hover,button${exclusion}:active,.card-hover:hover`),
  'nyugodt hover transform:none pozicionáló translate-et nem bánt');
ok(css.includes(`[class*="active:scale"]${exclusion}:active`),
  'active:scale sem süllyeszti a középre igazított gombot (galérianyilak)');
ok((css.match(/button:hover\{transform/g) ?? []).length === 0,
  'hover:none/reduced-motion ágakban sincs csupasz button:hover transform');

// Minden középre igazított gomb ugyanazt a védelmet kapja: fejléc kereső,
// galérianyilak, jelszószemek, keresőtörlő, térképjelölő.
const files = [
  'src/components/Layout.tsx',
  'src/components/ui/ListSearchField.tsx',
  'src/components/RealMap.tsx',
  'src/pages/ListingDetailPage.tsx',
  'src/pages/AuctionDetailPage.tsx',
  'src/pages/ProducerProfilePage.tsx',
  'src/pages/LoginPage.tsx',
  'src/pages/RegisterPage.tsx',
  'src/pages/ResetPasswordPage.tsx',
];
for (const f of files) {
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  ok(/(^|["\s])-translate-[xy]-/.test(src), `${f}: pozicionáló translate jelen van, globális védelem fedi`);
}

console.log(`header-search-hover: ${n} PASS, 0 FAIL`);
