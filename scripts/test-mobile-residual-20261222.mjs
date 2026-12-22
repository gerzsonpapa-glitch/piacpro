import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let fail = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`); if (!ok) fail++; };
const css = read('src/index.css');
check('dock aktív fehér felirat+ikon', css.includes('.world-dock-item-active{background:#7a1f2b;color:#fff!important') && !css.includes('.world-dock-item-active{color:#7a1f2b!important}'));
check('dock aktív lekerekített pill', css.includes('.world-dock-item-active{background:#7a1f2b;color:#fff!important;border-radius:14px!important}'));
check('fekete hero-sarok ki', css.includes('.page-hero::after{background:none}') && css.includes('html,body{background:#f7f1e7}'));
check('kártyakép kitölt', css.includes('.piac-listing-card img.piac-card-img-main{position:absolute;inset:0'));
const card = read('src/components/ListingCard.tsx');
check('kártyakép nem rejtett töltés közben', !card.includes("imageLoaded || imageStage >= 2 ? (status"));
const detail = read('src/pages/ListingDetailPage.tsx');
check('részletkép eredeti fallback', detail.includes('imageFallback') && !detail.includes('onError={() => markImageBroken'));
for (const p of ['src/pages/SearchPage.tsx','src/pages/LocalBusinessesPage.tsx','src/pages/ProducersPage.tsx'])
  check(`${p} chip sor fekete maszk/sáv nélkül görgethető`, read(p).includes('overflow-x-auto') && !read(p).includes('mask-image:linear-gradient(to_right,black'));
for (const p of ['src/pages/SearchPage.tsx','src/pages/LocalBusinessesPage.tsx','src/pages/JobsPage.tsx'])
  check(`${p} szűrő fix magasság`, read(p).includes('h-12 min-h-[44px] shrink-0 self-start'));
check('profil borító padding nélkül', read('src/pages/ProfilePage.tsx').includes('world-identity-card piac-card !p-0'));
if (fail) process.exit(1);
console.log('mobile residual ok');
