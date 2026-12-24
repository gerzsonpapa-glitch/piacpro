import fs from 'node:fs';
const read=(p)=>fs.readFileSync(p,'utf8'); let n=0;
const ok=(c,m)=>{if(!c)throw new Error(m);n++;};
const dock=read('src/components/world/WorldMobileDock.tsx');
const card=read('src/components/ListingCard.tsx');
const prof=read('src/pages/ProfilePage.tsx');
const css=read('src/index.css');
// Aktív dock: bordó háttéren fehér ikon/felirat/pötty, nincs bordó inline szín
ok(!dock.includes("color: '#7a1f2b'"),'dock nincs bordó inline szín aktív elemen');
ok(dock.includes('world-dock-icon'),'dock ikon osztaly');
ok(dock.includes('world-dock-label'),'dock felirat osztaly');
ok(dock.includes('world-dock-diamond'),'dock aktív rombusz');
ok(css.includes('.world-mobile-dock--piacpro .world-dock-item-active .world-dock-icon'),'css aktív dock bordó');
// Hirdetéskép: 4:3 keret inline aránnyal is, kép kitölti coverrel
ok(card.includes('piac-card-image-box'),'kártya képdoboz osztály');
ok(card.includes("aspectRatio: '4 / 3'"),'kártya képdoboz 4:3 inline');
ok(card.includes('object-cover object-center'),'kártya kép cover középen');
ok(css.includes('.piac-listing-card .piac-card-image-box{aspect-ratio:4/3;width:100%}'),'css képdoboz arány');
ok(css.includes('object-fit:cover!important;object-position:center!important'),'css kép kitölti keretet');
// Statisztika: Mentett keresés nem vágódik le
ok(prof.includes("'Mentett keresés'"),'statisztika mentett keresés címke');
ok(!prof.includes('block truncate text-[11px]'),'statisztika címke nem truncate');
ok(prof.includes('break-words px-0.5 text-[10px]'),'statisztika címke tördelhető');
console.log(`profil-fix-20261223: ${n} PASS`);
