import { readFileSync } from 'node:fs';
const page = readFileSync('src/pages/ProfilePage.tsx','utf8');
const ov = readFileSync('src/components/profile/ProfileOverview.tsx','utf8');
const ins = readFileSync('src/components/profile/ProfileInsights.tsx','utf8');
let pass=0; const ok=(c,m)=>{ if(!c){console.error('FAIL',m);process.exitCode=1;} else {pass++;console.log('PASS',m);} };
// PC compact
ok(page.includes('lg:max-w-[1240px]'),'PC container refined 1240');
ok(page.includes('lg:h-[32px]'),'cover refined on PC');
ok(page.includes('lg:w-16 lg:h-16'),'avatar smaller on PC');
ok(page.includes('lg:text-[25px]'),'name smaller on PC');
ok(page.includes('lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]'),'access+stats one row on PC');
ok(page.includes('lg:min-h-[64px]'),'access cards lower on PC');
ok(page.includes('lg:grid-cols-4'),'listings 4 cols on PC');
ok(ov.includes('lg:px-6 lg:py-5') && ins.includes('lg:px-6 lg:py-5'),'settings cards refined padding PC');
ok(ov.includes('lg:space-y-4'),'settings stack gap smaller PC');
// mobile unchanged markers
ok(page.includes('max-w-6xl space-y-6'),'mobile container unchanged');
ok(page.includes('min-h-[132px]'),'mobile access cards reference height');
ok(page.includes('grid-cols-3 gap-2'),'mobile listings 3 in a row reference');
ok(page.includes('h-[104px] w-[104px]'),'mobile avatar centered reference');
console.log(`${pass} PASS`);
// 2026-12-24 visual FAIL fix round 2
const layout = readFileSync('src/components/Layout.tsx','utf8');
const live = readFileSync('src/components/world/LiveActivityStrip.tsx','utf8');
ok(layout.includes('lg:h-[56px]'),'PC header 56px');
ok(layout.includes('lg:min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap'),'PC section nav 36px');
ok(live.includes('lg:py-1'),'PC live strip compact');
ok(page.includes('lg:h-[32px]'),'PC cover 32px');
ok(page.includes('lg:w-16 lg:h-16'),'PC avatar 64px');
ok(page.includes('lg:grid-cols-[minmax(0,1fr)_260px]'),'PC profile two columns refined');
ok(page.includes("key === 'listings' || key === 'favorites' ? 'lg:hidden'"),'PC duplicate access cards hidden');
ok(page.includes('roleCount === 0'),'PC stats full width without role cards');
ok(!page.includes('divide-x divide-piac-line'),'stats curved divide removed');
ok(page.includes('border-l border-piac-line px-0.5 text-center first:border-l-0'),'stats straight separators');
ok(page.includes('lg:line-clamp-2') && page.includes('lg:max-w-none'),'PC bio wider, 2 lines');
ok(page.includes('min-h-[132px]'),'mobile access cards reference');
console.log(`${pass} PASS total`);

// round 3: refined proportions, lower sections, price above fold
const css = readFileSync('src/index.css','utf8');
const footer = readFileSync('src/components/Footer.tsx','utf8');
ok(css.includes('.profile-listings-grid .piac-card-image-box{aspect-ratio:16/9!important}'),'PC profile card image 16/9, price higher');
ok(page.includes('profile-listings-grid'),'profile listings grid hook');
ok(page.includes('mt-0.5 text-sm lg:hidden'),'PC duplicate summary row hidden');
ok(page.includes("profile.bio.replace(/\\s+/g, ' ').trim()"),'bio collapsed whitespace normalized, no lone dots line');
ok(page.includes('lg:bottom-0 lg:right-0') && page.includes('lg:w-16 lg:h-16 rounded-full'),'online dot on avatar corner PC');
ok(page.includes('lg:grid-cols-[minmax(0,1fr)_auto]'),'GDPR elegant two-column PC');
ok(ov.includes('lg:min-h-[38px]') && ins.includes('lg:min-h-[38px]'),'lower section rows refined PC');
ok(footer.includes('lg:min-h-[34px]') && footer.includes('h-14 w-auto'),'footer refined PC');
ok(page.includes('h-[104px]') && page.includes('min-h-[132px]'),'mobile reference markers');
console.log(`${pass} PASS total round3`);

// round 4: visual FAIL 1920x855 + badge set 2026-12-24
const layout2 = readFileSync('src/components/Layout.tsx','utf8');
const badge = readFileSync('src/components/RankBadge.tsx','utf8');
const tiktok = readFileSync('src/components/TikTokProfileLink.tsx','utf8');
ok(css.includes('aspect-ratio:16/9!important'),'PC profile card image 16/9 price above fold');
ok(page.includes('lg:h-[32px]') && page.includes('lg:space-y-3'),'PC profile top refined tighter');
ok(page.includes('bg-emerald-500') && !page.includes("onlineStatus === 'online' ? 'bg-[#7a1f2b]'"),'online dot green not burgundy');
ok(page.includes('whitespace-nowrap') && page.includes('Csak te látod'),'location chip refined no ugly break');
ok(ov.includes('lg:grid-cols-2') && ins.includes('lg:grid-cols-2'),'lower cards columns aligned PC');
ok(ins.includes("{' '}") && ins.includes('Legutóbbi:'),'Sikereim space + closed summary');
ok(ins.includes('megtekintés ·') && page.includes('Export: profil'),'stats/account cards not empty closed');
ok(layout2.includes('lg:pb-10') && layout2.includes('lg:pb-0'),'no empty band under footer PC');
ok(tiktok.includes('lg:max-w-[300px]') && tiktok.includes('lg:min-h-[48px]'),'TikTok card refined proportion PC');
ok(badge.includes('radial-gradient(circle at 35% 30%, #9c2b3c, #5f1620') && badge.includes('HungarianTulip'),'owner badge burgundy gold tulip circle');
ok(badge.includes('#45454a, #1d1d20') && badge.includes('m9 11.5 2.2 2.2'),'admin badge graphite gold shield check');
ok(badge.includes('#1f5c3d, #0e3524') && badge.includes('<Scale'),'moderator badge deep green gold scales');
ok(badge.includes("h-[30px]") && badge.includes("h-[22px]"),'badge set refined size not too big');
ok(page.includes('h-[104px]') && page.includes('min-h-[132px]'),'mobile reference markers round4');
console.log(`${pass} PASS total round4`);

// round 5: mobile profile reference telibe
ok(page.includes('order-1 flex justify-center') && page.includes('text-center lg:mt-1 lg:text-left'),'mobile centered avatar name bio');
ok(page.includes('Szerkesztés') && page.includes('profile-actions order-3'),'mobile Megosztas + Szerkesztes row');
ok(page.includes('Alapadatok és bemutatkozás') && page.includes('Cég és elérhetőségek') && page.includes('Aktív és lezárt hirdetések'),'mobile 3 access cards reference texts');
ok(page.includes('profile.is_producer_approved && roleProfiles.producer') && page.includes('profile.is_business_owner && roleProfiles.business'),'role cards only with rights');
ok(page.includes('Profil gyorsmenü') && page.includes('Értesítések, adatvédelem') && page.includes('Megtekintések és statisztikák'),'mobile ratings settings activity rows');
ok(css.includes('@media (max-width:1023px)') && css.includes('height:38px!important'),'mobile badge bigger reference');
console.log(`${pass} PASS total round5`);
