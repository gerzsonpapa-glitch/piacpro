import fs from 'node:fs';
const read=f=>fs.readFileSync(f,'utf8'); let n=0;
const ok=(c,m)=>{if(!c)throw new Error(m);n++;console.log('PASS',m)};
const dock=read('src/components/world/WorldMobileDock.tsx'), css=read('src/index.css');
for(const [label,target] of [['Főoldal',"target: '/'"],['Hirdetések',"target: '/search'"],['Állások',"target: '/jobs'"],['Termelők',"target: '/producers'"],['Vállalkozások',"target: '/helyi-vallalkozasok'"]]){ok(dock.includes(`label: '${label}'`),label);ok(dock.includes(target),label+' cel')}
ok(dock.includes('world-mobile-dock--fixed')&&dock.includes('inset-x-0 bottom-0')&&!dock.includes('--floating'),'rogzitett sav');
ok(css.includes('.world-mobile-dock--fixed')&&css.includes('border-radius:0!important'),'rogzitett sav css');
ok(!dock.includes("label: 'Feladás'")&&!dock.includes('center: true'),'nincs Feladas gomb');
ok(dock.includes('h-[26px] w-[26px]')&&dock.includes('text-[10px]')&&dock.includes('min-h-[60px]'),'nagyobb ikon felirat nyomofelulet');
ok(css.includes('padding-bottom:min(env(safe-area-inset-bottom,0px),0.35rem)!important'),'safe-area korlatozva');
ok(dock.includes('pb-1')&&dock.includes('min-h-[68px]'),'sav meret');
console.log(n+' PASS');
