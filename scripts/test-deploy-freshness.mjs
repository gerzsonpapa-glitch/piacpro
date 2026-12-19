import { readFileSync } from 'node:fs';

let pass = 0;
function check(name, cond) {
  if (!cond) { console.error('FAIL', name); process.exit(1); }
  pass += 1;
}

const css = readFileSync('src/index.css', 'utf8');
const card = readFileSync('src/components/ListingCard.tsx', 'utf8');
const logo = readFileSync('src/components/PiacLogo.tsx', 'utf8');
const update = readFileSync('src/lib/updateCheck.ts', 'utf8');
const main = readFileSync('src/main.tsx', 'utf8');

// Ikon: globális piac-logo szabály nem írhatja felül a rounded-* osztályt.
check('logo radius not forced square', !/img\.piac-logo\{[^}]*border-radius:0!important/.test(css));
check('lockup stays square inline', logo.includes("borderRadius: 0"));

// Kártyakép: elmosott háttér nem vár a fő kép onLoad állapotára,
// különben bézs felület marad a kép alatt/szélén.
check('card bg always visible', card.includes('piac-card-img-bg absolute inset-0') && !/piac-card-img-bg[^`]*opacity-0/.test(card));
check('card bg cover css', css.includes('.piac-listing-card img.piac-card-img-bg'));
check('card main contain css', css.includes('.piac-listing-card img.piac-card-img-main'));

// Deploy-frissesség: nyitott munkamenet észleli az új buildet.
check('update check wired', main.includes('startUpdateCheck(__PIAC_BUILD_ID__)'));
check('update check no-store fetch', update.includes("cache: 'no-store'"));
check('update check parses marker', update.includes('piac-build'));
check('update banner manual reload', update.includes('Frissítés') && update.includes('reloadFresh'));
check('update check interval+focus', update.includes('CHECK_INTERVAL_MS') && update.includes('visibilitychange'));

console.log(`test-deploy-freshness: ${pass} PASS`);
