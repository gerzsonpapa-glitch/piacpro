import fs from 'node:fs';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const seo=read('src/lib/seo.ts'),css=read('src/index.css'),prod=read('src/pages/ProducersPage.tsx'),prof=read('src/pages/ProfilePage.tsx');
const checks=[
[seo.includes("title: 'Értesítések'")&&seo.includes("case '/notifications'"),'notifications title'],
[seo.includes("title: 'Beállítások'")&&seo.includes("case '/settings'"),'settings title'],
[css.includes('.piac-dev-top-bar--collapsed{left:.35rem!important;right:auto!important'),'dev pill left'],
[prod.includes('piac-chip-scroll flex gap-2 overflow-x-auto'),'producer chip fade'],
[prof.includes('block break-words')&&prof.includes('mt-0.5 block font-semibold'),'profile location layout'],
[css.includes('.world-dock-diamond{display:none!important}'),'single active indicator'],
];
let fail=0; for(const [ok,name] of checks){console.log(ok?'PASS':'FAIL',name); if(!ok)fail++}
process.exit(fail?1:0);
