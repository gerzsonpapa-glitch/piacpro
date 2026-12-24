import { readFileSync } from 'node:fs';
const page = readFileSync('src/pages/ProfilePage.tsx','utf8');
const ov = readFileSync('src/components/profile/ProfileOverview.tsx','utf8');
const ins = readFileSync('src/components/profile/ProfileInsights.tsx','utf8');
let pass=0; const ok=(c,m)=>{ if(!c){console.error('FAIL',m);process.exitCode=1;} else {pass++;console.log('PASS',m);} };
// PC compact
ok(page.includes('lg:max-w-[1240px]'),'PC container refined 1240');
ok(page.includes('lg:h-[40px]'),'cover refined on PC');
ok(page.includes('lg:w-16 lg:h-16'),'avatar smaller on PC');
ok(page.includes('lg:text-[26px]'),'name smaller on PC');
ok(page.includes('lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]'),'access+stats one row on PC');
ok(page.includes('lg:min-h-[64px]'),'access cards lower on PC');
ok(page.includes('lg:grid-cols-4'),'listings 4 cols on PC');
ok(ov.includes('lg:px-6 lg:py-5') && ins.includes('lg:px-6 lg:py-5'),'settings cards refined padding PC');
ok(ov.includes('lg:space-y-4'),'settings stack gap smaller PC');
// mobile unchanged markers
ok(page.includes('max-w-6xl space-y-6'),'mobile container unchanged');
ok(page.includes('min-h-[104px]'),'mobile access card height unchanged');
ok(page.includes('grid-cols-2 gap-3 sm:grid-cols-3'),'mobile listings grid unchanged');
ok(page.includes('w-24 h-24'),'mobile avatar unchanged');
console.log(`${pass} PASS`);
// 2026-12-24 visual FAIL fix round 2
const layout = readFileSync('src/components/Layout.tsx','utf8');
const live = readFileSync('src/components/world/LiveActivityStrip.tsx','utf8');
ok(layout.includes('lg:h-[56px]'),'PC header 56px');
ok(layout.includes('lg:min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap'),'PC section nav 36px');
ok(live.includes('lg:py-1'),'PC live strip compact');
ok(page.includes('lg:h-[40px]'),'PC cover 40px');
ok(page.includes('lg:w-16 lg:h-16'),'PC avatar 64px');
ok(page.includes('lg:grid-cols-[minmax(0,1fr)_260px]'),'PC profile two columns refined');
ok(page.includes("key === 'listings' || key === 'favorites' ? 'lg:hidden'"),'PC duplicate access cards hidden');
ok(page.includes('roleCount === 0'),'PC stats full width without role cards');
ok(!page.includes('divide-x divide-[#e3d5bd]'),'stats curved divide removed');
ok(page.includes('border-l border-[#e3d5bd] px-0.5 text-center first:border-l-0'),'stats straight separators');
ok(page.includes('lg:line-clamp-2') && page.includes('lg:max-w-none'),'PC bio wider, 2 lines');
ok(page.includes('min-h-[104px]'),'mobile access cards unchanged');
console.log(`${pass} PASS total`);

// round 3: refined proportions, lower sections, price above fold
const css = readFileSync('src/index.css','utf8');
const footer = readFileSync('src/components/Footer.tsx','utf8');
ok(css.includes('.profile-listings-grid .piac-card-image-box{aspect-ratio:16/10!important}'),'PC profile card image 16/10, price higher');
ok(page.includes('profile-listings-grid'),'profile listings grid hook');
ok(page.includes('mt-0.5 text-sm lg:hidden'),'PC duplicate summary row hidden');
ok(page.includes("profile.bio.replace(/\\s+/g, ' ').trim()"),'bio collapsed whitespace normalized, no lone dots line');
ok(page.includes('lg:bottom-0 lg:right-0') && page.includes('lg:w-16 lg:h-16 rounded-full'),'online dot on avatar corner PC');
ok(page.includes('lg:grid-cols-[minmax(0,1fr)_auto]'),'GDPR elegant two-column PC');
ok(ov.includes('lg:min-h-[38px]') && ins.includes('lg:min-h-[38px]'),'lower section rows refined PC');
ok(footer.includes('lg:min-h-[34px]') && footer.includes('h-14 w-auto'),'footer refined PC');
ok(page.includes('w-24 h-24') && page.includes('min-h-[104px]'),'mobile markers still unchanged');
console.log(`${pass} PASS total round3`);
