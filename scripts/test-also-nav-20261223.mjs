import fs from 'node:fs';
const read=f=>fs.readFileSync(f,'utf8'); let n=0;
const ok=(c,m)=>{if(!c)throw new Error(m);n++;console.log('PASS',m)};
const dock=read('src/components/world/WorldMobileDock.tsx'), css=read('src/index.css');
for(const [label,target] of [['Főoldal',"target: '/'"],['Hirdetések',"target: '/search'"],['Állások',"target: '/jobs'"],['Termelők',"target: '/producers'"],['Vállalkozások',"target: '/helyi-vallalkozasok'"]]){ok(dock.includes(`label: '${label}'`),label);ok(dock.includes(target),label+' cel')}
ok(dock.includes('world-mobile-dock--fixed')&&dock.includes('inset-x-0 bottom-0')&&!dock.includes('--floating'),'rogzitett sav');
ok(css.includes('.world-mobile-dock--fixed')&&css.includes('border-radius:0!important'),'rogzitett sav css');
ok(!dock.includes("label: 'Feladás'")&&!dock.includes('center: true'),'nincs Feladas gomb');
ok(dock.includes('h-[29px] w-[29px]')&&dock.includes('text-[11px]')&&dock.includes('min-h-[64px]'),'nagyobb ikon felirat nyomofelulet');
ok(css.includes('padding-bottom:min(env(safe-area-inset-bottom,0px),0.35rem)!important'),'safe-area korlatozva');
ok(dock.includes('pb-1.5')&&dock.includes('min-h-[76px]'),'sav meret');
ok(dock.includes('world-mobile-dock--modern-capsule'),'modern kapszula osztaly');
for(const icon of ['Home','Tag','Briefcase','Sprout','Building2']) ok(dock.includes(icon),'modern ikon '+icon);
ok(css.includes('.world-mobile-dock--modern-capsule .world-dock-item-active')&&css.includes('background:#7a1f2b!important'),'bordo aktiv kapszula');
ok(css.includes('.world-mobile-dock--modern-capsule .world-dock-item-active .world-dock-label')&&css.includes('color:#fff!important'),'aktiv feher ikon felirat');
ok(!dock.includes("key: 'messages'")&&!dock.includes("key: 'profile'"),'lent nincs Uzenetek es Profil');
ok((dock.match(/key: '/g)||[]).length===5,'pontosan ot gomb');
console.log(n+' PASS');
