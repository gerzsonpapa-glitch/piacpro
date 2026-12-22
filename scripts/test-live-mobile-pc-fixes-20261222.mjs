import fs from 'node:fs';
const read=(p)=>fs.readFileSync(p,'utf8'); let n=0; const ok=(c,m)=>{if(!c)throw new Error(m);n++;};
const css=read('src/index.css'),map=read('src/components/ContentMap.tsx'),real=read('src/components/RealMap.tsx'),chat=read('src/components/ChatWidget.tsx'),jobs=read('src/pages/JobsPage.tsx');
ok(css.includes('piac-section-nav button[aria-current="page"]'),'active nav white');
ok(map.includes("clusters.length ? 'lg:grid-cols-")&&map.includes("'lg:grid-cols-1'"),'empty map full width');
ok(!map.includes('Még nincs térképre tehető találat'),'duplicate empty removed');
ok(!map.includes('linear-gradient(170deg,#fffdf8,#f3e7cf)'),'aside beige gradient removed');
ok(real.includes('selectedScreen.left - popupWidth / 2'),'popup anchored marker');
ok(chat.includes('launcherCovered')&&chat.includes('data-hide-chat-launcher'),'chat launcher hides over content');
ok(jobs.includes('JOB_DEFAULT_IMAGE_WIDE')&&jobs.includes('absolute left-3 top-3'),'job artwork/category top');
for(const [p,t] of [['src/pages/AuctionsPage.tsx','Aukciók betöltése'],['src/pages/ProducersPage.tsx','Termelők betöltése'],['src/pages/LocalBusinessesPage.tsx','Vállalkozások betöltése'],['src/pages/ProfilePage.tsx','Profil betöltése']]) ok(read(p).includes(t),t);
console.log(`live-mobile-pc-fixes: ${n} PASS`);
// Maradék élő hibák második kör
const app=read('src/App.tsx'),idea=read('src/pages/IdeaWallPage.tsx'),msg=read('src/pages/MessagesPage.tsx'),prof=read('src/pages/ProfilePage.tsx'),auc=read('src/pages/AuctionsPage.tsx'),mapSearch=read('src/components/MapSearch.tsx'),btn=read('src/components/ui/PiacButton.tsx');
ok(css.includes(':not(.piac-btn-burgundy)')&&css.includes(':not([aria-current="page"])'),'header burgundy/current not dark');
ok(btn.includes('piac-btn-burgundy text-white'),'primary button burgundy class');
ok(jobs.includes('piac-job-default-image')&&jobs.includes('JOB_DEFAULT_IMAGE_WIDE')&&jobs.includes('object-cover object-center'),'job default artwork fills frame');
ok(auc.includes('max-w-2xl')&&!auc.includes('py-20 piac-card'),'auction empty compact');
ok(app.includes('Oldal betöltése…')&&!app.includes('aspect-[16/10]'),'page loader labeled compact');
ok(idea.includes('Ötletek betöltése…')&&!idea.includes('piac-skeleton h-24'),'idea skeleton labeled');
ok(msg.includes('Beszélgetések betöltése…'),'messages skeleton labeled');
ok(prof.includes('Profil betöltése…')&&!prof.includes('h-64 piac-bubble'),'profile skeleton labeled compact');
ok(chat.includes('hideLauncherForPage')&&chat.includes("path.startsWith('/profile/')")&&chat.includes("get('view') === 'map'"),'launcher hidden profile/search map');
ok(mapSearch.includes('data-hide-chat-launcher="true"'),'search map marked hide launcher');
ok(real.includes('centerSelectedPoint')&&real.includes('popupTailLeft'),'popup centered on marker with tail');
console.log(`live-mobile-pc-fixes residual: ${n} PASS total`);
// Mobil 540x1171 további hibák
const zones=read('src/lib/worldZones.ts'),biz=read('src/pages/LocalBusinessesPage.tsx'),searchField=read('src/components/ui/ListSearchField.tsx'),contentLib=read('src/lib/contentMap.ts');
ok(zones.includes("label: 'Vállalkozások'")&&zones.includes("path: '/helyi-vallalkozasok'"),'dock businesses plural list');
ok(!zones.includes("'/favorites', '/create'"),'dock create not listings active');
ok(css.includes('.piac-folk-divider{height:7px;opacity:.45}'),'black folk triangles softened');
ok(css.includes('.overflow-x-auto::-webkit-scrollbar{display:none'),'chip row black scrollbar hidden');
ok(css.includes('.piac-section-nav{flex-wrap:wrap'),'top chip menu wraps mobile');
ok(css.includes('button.piac-pill-active,button.piac-pill-active *'),'primary burgundy buttons white');
ok(real.includes('minInitial')&&real.includes('radiusKm <= 25 ? 11'),'map base zoom street level');
ok(real.includes('markerPositions')&&real.includes('Math.abs(q.left - left) < 48'),'overlapping markers decluttered clickable');
ok(contentLib.includes('imageUrl?: string | null')&&map.includes('item.imageUrl')&&mapSearch.includes('listing.images?.[0]'),'popup lists have images');
ok(biz.includes('basis-full sm:basis-auto')&&searchField.includes('min-w-0 max-w-full'),'business search placeholder no overlap');
ok(jobs.includes('bg-[#7a1f2b] px-3 py-2.5')&&!jobs.includes('absolute inset-x-0 bottom-0 flex items-center gap-2 bg-black/50'),'job cover bar below artwork not black overlay');
ok(prof.includes('h-2 opacity-35'),'profile cover stripe softened');
console.log(`live-mobile-pc-fixes mobile540: ${n} PASS total`);

// Maradék kontraszt/kép 2026-12-22
const profileOverview=read('src/components/profile/ProfileOverview.tsx'),artwork=read('src/lib/defaultArtwork.ts'),jobsWide=read('public/placeholders/jobs-wide.svg');
ok(real.includes('piac-real-map__offscreen')&&css.includes('.piac-real-map button.piac-real-map__offscreen{background:#fffdf8;color:#5f1620}')&&!real.includes('hover:bg-[#7a1f2b] hover:text-white'),'map white capsule dark text');
ok(read('src/components/world/WorldZonePageHeader.tsx').includes('<motion.section')&&!read('src/components/world/WorldZonePageHeader.tsx').includes('<motion.header'),'zone header not html header dark rule');
ok(profileOverview.includes('piac-btn-burgundy rounded-full bg-[#7a1f2b]')&&biz.includes('piac-btn-burgundy piac-pill-active'),'settlement/register burgundy buttons marked');
ok(artwork.includes("jobsWide: '/placeholders/jobs-wide.svg'")&&jobsWide.includes('viewBox="0 0 1200 512"')&&jobsWide.includes('font-size="82"'),'wide job artwork large text');
console.log(`live-mobile-pc-fixes contrast-wide: ${n} PASS total`);
