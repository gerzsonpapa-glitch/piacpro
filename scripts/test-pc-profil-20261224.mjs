import { readFileSync } from 'node:fs';
const page = readFileSync('src/pages/ProfilePage.tsx','utf8');
const ov = readFileSync('src/components/profile/ProfileOverview.tsx','utf8');
const ins = readFileSync('src/components/profile/ProfileInsights.tsx','utf8');
let pass=0; const ok=(c,m)=>{ if(!c){console.error('FAIL',m);process.exitCode=1;} else {pass++;console.log('PASS',m);} };
// PC compact
ok(page.includes('lg:max-w-[1280px]'),'PC container wider 1280');
ok(page.includes('lg:h-[72px]'),'cover lower on PC');
ok(page.includes('lg:w-20 lg:h-20'),'avatar smaller on PC');
ok(page.includes('lg:text-[28px]'),'name smaller on PC');
ok(page.includes('lg:grid lg:grid-cols-2'),'access+stats one row on PC');
ok(page.includes('lg:min-h-[76px]'),'access cards lower on PC');
ok(page.includes('lg:grid-cols-4'),'listings 4 cols on PC');
ok(ov.includes('lg:p-4') && ins.includes('lg:p-4'),'settings cards compact padding PC');
ok(ov.includes('lg:space-y-4'),'settings stack gap smaller PC');
// mobile unchanged markers
ok(page.includes('max-w-6xl space-y-6'),'mobile container unchanged');
ok(page.includes('min-h-[104px]'),'mobile access card height unchanged');
ok(page.includes('grid-cols-2 gap-3 sm:grid-cols-3'),'mobile listings grid unchanged');
ok(page.includes('w-24 h-24'),'mobile avatar unchanged');
console.log(`${pass} PASS`);
