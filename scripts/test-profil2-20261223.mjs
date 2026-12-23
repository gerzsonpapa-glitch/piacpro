import fs from 'node:fs';
const read=(p)=>fs.readFileSync(p,'utf8'); let n=0;
const ok=(c,m)=>{if(!c)throw new Error(m);n++;};
const prof=read('src/pages/ProfilePage.tsx');
const ov=read('src/components/profile/ProfileOverview.tsx');
const ins=read('src/components/profile/ProfileInsights.tsx');
const dock=read('src/components/world/WorldMobileDock.tsx');
const fav=read('src/pages/FavoritesPage.tsx');
const followed=read('src/components/profile/FollowedFavorites.tsx');
const followBtn=read('src/components/profile/FollowButton.tsx');
// 2. terv: eleresek + statisztika a hirdetesek elott, attekintes utana
ok(prof.indexOf('ELÉRÉSEK (2. terv)')<prof.indexOf('── LISTINGS'),'eleresi kartyak hirdetesek elott');
ok(prof.indexOf('STATISZTIKA SÁV (2. terv)')<prof.indexOf('── LISTINGS'),'statisztika sav hirdetesek elott');
ok(prof.indexOf('<ProfileOverview')>prof.indexOf('── LISTINGS'),'attekintes hirdetesek utan');
ok(prof.indexOf('{/* ── GDPR')>prof.indexOf('── RATINGS'),'fióktörlés a profil végén');
// szerepprofil csak joggal + aktiv profillal
ok(prof.includes('profile.is_producer_approved && roleProfiles.producer'),'termeloi kartya csak joggal');
ok(prof.includes('profile.is_business_owner && roleProfiles.business'),'vallalkozoi kartya csak joggal');
ok(prof.includes("from('producers')")&&prof.includes("from('local_businesses')"),'szerepprofil rekord lekerdezes');
// kedvencek: termelo/vallalkozo is
ok(followed.includes("in('target_type', ['producer', 'business'])"),'kedvenc termelo/vallalkozo lekerdezes');
ok(prof.includes('<FollowedFavoritesSection'),'profil kedvencek fulben termelok/vallalkozok');
ok(fav.includes('<FollowedFavoritesSection'),'kedvencek oldalon termelok/vallalkozok');
ok(followBtn.includes('Kedvencekhez'),'termelo/vallalkozo kedvencekhez gomb');
// konnyites: nincs 8 csempe, osszecsukhato szakaszok, ures allapotok rejtve
ok(!ov.includes('overviewCards'),'nincs 8 attekinto csempe');
ok(ov.includes('openSections'),'masodlagos szakaszok osszecsukhatok');
ok(ins.includes('completeness.missing.length > 0'),'100%-os teljesseg nem foglal helyet');
ok(prof.includes('isOwnProfile && ratingCount === 0'),'ures sajat ertekeles rejtve');
ok(!prof.includes("key: 'all',"),'nincs duplikalt Mind ful');
// jelveny egyszer: rangdoboz kiveve a fejlecbol
ok(!prof.includes('Rang haladás'),'nincs kulon rangdoboz a fejlecben');
ok(prof.includes('Csak te látod')||ov.includes('Csak te látod'),'privat adatok beallitasokban');
// also navigacio 2. terv
for(const label of ['Hirdetések','Állások','Termelők','Feladás','Vállalkozások','Üzenetek','Profil']) ok(dock.includes(`label: '${label}'`),`dock: ${label}`);
ok(dock.includes('center: true'),'dock kozepso Feladas kiemelve');
console.log(`profil2-20261223: ${n} PASS`);
