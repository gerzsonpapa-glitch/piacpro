import { readFileSync } from 'node:fs';

let pass = 0;
function check(name, cond) {
  if (!cond) { console.error('FAIL', name); process.exit(1); }
  pass += 1;
}
const share = readFileSync('src/components/ShareButton.tsx', 'utf8');
const producer = readFileSync('src/pages/ProducerProfilePage.tsx', 'utf8');
const business = readFileSync('src/pages/BusinessProfilePage.tsx', 'utf8');
const jobs = readFileSync('src/pages/JobsPage.tsx', 'utf8');

// A gomb burkolója nem kaphat modalok (z-50) fölé emelő réteget:
// termelő profil szerkesztésekor a Megosztás gomb a leírás mező fölött maradt.
check('share wrapper has no z-index', !/relative z-\[\d+\] inline-block/.test(share));
check('share menu is portal above floating controls', share.includes('createPortal') && share.includes('fixed z-[130]'));
check('share menu closes on outside mousedown', share.includes("addEventListener('mousedown'"));
check('share menu closes on outside focus (modal open)', share.includes("addEventListener('focusin'"));
check('share menu closes on Escape', share.includes("event.key === 'Escape'"));
check('qr modal above share menu', share.includes('z-[140]'));

// Minden megosztás felület ugyanazt a komponenst használja.
for (const file of [
  'src/pages/ProducerProfilePage.tsx',
  'src/pages/BusinessProfilePage.tsx',
  'src/pages/ProfilePage.tsx',
  'src/pages/ListingDetailPage.tsx',
  'src/pages/AuctionDetailPage.tsx',
  'src/pages/JobsPage.tsx',
]) {
  check(`ShareButton used in ${file}`, readFileSync(file, 'utf8').includes('<ShareButton'));
}

// Szerkesztő modalok rétege a gomb fölött marad.
check('producer edit modal z-50', producer.includes('fixed inset-0 z-50'));
check('business modal z-50', business.includes('fixed inset-0 z-50'));
check('jobs modal z-50', jobs.includes('fixed inset-0 z-50'));
console.log(`test-share-layer ${pass} PASS`);
