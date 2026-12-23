import { readFileSync } from 'node:fs';
const read=(p)=>readFileSync(p,'utf8');
let pass=0; const ok=(c,m)=>{if(!c)throw new Error(m);pass++;};
const css=read('src/index.css'), home=read('src/pages/home/HomePageClean.tsx'),
 layout=read('src/components/Layout.tsx'), dock=read('src/components/world/WorldMobileDock.tsx'),
 card=read('src/components/ListingCard.tsx'), tw=read('tailwind.config.js'),
 auction=read('src/pages/AuctionDetailPage.tsx'), jobs=read('src/pages/JobsPage.tsx'),
 idea=read('src/pages/IdeaWallPage.tsx');
ok(css.includes('--piac-ivory:#f7f1e7')&&css.includes('--piac-burgundy:#7a1f2b'),'tokens');
ok(css.includes('.piac-folk-pattern')&&css.includes('.piac-folk-divider'),'folk pattern');
ok(tw.includes("burgundy: '#7a1f2b'")&&tw.includes("serif:"),'tailwind tokens');
ok((home.match(/HERO_IMAGE/g)||[]).length===2,'hero image once in render (import+use)');
ok(home.includes('piac-folk-pattern'),'producer pattern not duplicate hero');
ok(home.includes('lg:grid-cols-4 xl:gap-6')&&!home.includes('2xl:grid-cols-6'),'pc density');
ok(home.includes("clamp(2.65rem"),'mobile hero');
ok(layout.includes("aria-current={path.startsWith('/messages')"),'messages active');
ok(layout.includes("background: item.match ? '#7a1f2b'"),'section nav active');
ok(dock.includes("world-dock-item-active")&&dock.includes("aria-current={active ? 'page'")&&dock.includes("label: 'Hirdetések'"),'dock active');
ok(card.includes("background: '#f3e7cf'")&&card.includes('p-4 sm:p-5'),'card premium');
ok(auction.includes("bg-[#7a1f2b] hover:bg-[#5f1620]"),'bid burgundy');
ok(!auction.includes('text-amber-300')&&!jobs.includes('bg-emerald-50'),'contrast remnants');
ok(css.includes('.piac-pill-active{background:var(--piac-burgundy)!important;color:#fff!important'),'active pill');
ok(idea.includes('mx-auto w-full max-w-[680px]')&&idea.includes('piac-folk-divider'),'idea wall centered narrow pc');
console.log(`test-premium-design: ${pass} PASS`);
