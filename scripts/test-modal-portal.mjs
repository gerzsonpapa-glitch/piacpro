import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

let pass = 0;
function check(name, cond) {
  if (!cond) { console.error('FAIL', name); process.exit(1); }
  pass += 1;
}
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const css = readFileSync('src/index.css', 'utf8');
const portal = readFileSync('src/components/ModalPortal.tsx', 'utf8');
check('portal to body', portal.includes('createPortal(children, document.body)'));
check('body scroll locked', portal.includes("document.body.style.overflow = 'hidden'"));
check('overlay above header', /\.piac-modal-overlay \{\s*\n\s*\/\* Portálban[^}]*z-index: 160/.test(css));
check('overlay does not scroll', css.includes('overflow: hidden !important') && css.includes('touch-action: none'));
check('panel inner scroll only', css.includes('touch-action: pan-y') && css.includes('overscroll-behavior: contain'));
check('safe area margins', css.includes('env(safe-area-inset-top') && css.includes('env(safe-area-inset-bottom'));
check('sticky header/footer', css.includes('.piac-modal-header') && css.includes('.piac-modal-footer') && css.includes('position:sticky'));
check('mobile 16px inputs', css.includes('.piac-modal-overlay input') && css.includes('font-size:16px!important'));

let overlays = 0;
let wrapped = 0;
for (const f of walk('src').filter((x) => x.endsWith('.tsx'))) {
  const s = readFileSync(f, 'utf8');
  overlays += (s.match(/piac-modal-overlay fixed inset-0/g) || []).length;
  wrapped += (s.match(/<ModalPortal><div/g) || []).length;
  if (s.includes('piac-modal-overlay')) check(`ModalPortal import in ${f}`, s.includes('ModalPortal'));
}
check('at least 25 overlays', overlays >= 25);
check('every overlay in portal', wrapped === overlays);

const producer = readFileSync('src/pages/ProducerProfilePage.tsx', 'utf8');
check('product sticky header', producer.includes('piac-modal-header'));
check('product sticky footer cancel+save', producer.includes('piac-modal-footer') && producer.includes('Mégse'));
check('product labels visible', producer.includes('htmlFor="producer-product-price"') && producer.includes('>Ár (Ft)</label>'));
check('product fields stack mobile', producer.includes('grid grid-cols-1 gap-3 sm:grid-cols-2'));
check('no clipped placeholder-only price', !producer.includes('placeholder="Ár (Ft)"'));

const card = readFileSync('src/components/ListingCard.tsx', 'utf8');
check('card bg always visible', card.includes('piac-card-img-bg absolute inset-0') && !/piac-card-img-bg[^`]*opacity-0/.test(card) && !card.includes('opacity-60'));
check('card bg blurred fill', card.includes('blur-2xl saturate-150'));
const idea = readFileSync('src/pages/IdeaWallPage.tsx', 'utf8');
check('idea icon cover not contain', idea.includes('rounded-xl object-cover') && !idea.includes('object-contain p-0.5'));
const logo = readFileSync('src/components/PiacLogo.tsx', 'utf8');
check('logo icon radius from class', logo.includes("variant === 'lockup' ? { border: 'none', borderRadius: 0 }"));
console.log(`test-modal-portal: ${pass} PASS`);
