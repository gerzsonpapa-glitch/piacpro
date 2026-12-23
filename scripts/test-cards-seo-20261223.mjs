import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { buildShareMeta, injectShareMeta } from '../api/_lib/ogMeta.mjs';
const read=(p)=>readFileSync(new URL('../'+p, import.meta.url),'utf8');
let n=0; const check=(name,fn)=>{fn();n++;console.log('PASS',name)};

check('ListingCard valódi link',()=>{
  const s=read('src/components/ListingCard.tsx');
  assert.ok(s.includes('<a\n      href={href}')); assert.ok(s.includes('spaLinkClick'));
  assert.ok(!s.includes('onClick={() => navigate(href)}'));
});
check('aukció/vállalkozás/termelő/térkép/állás kártyák linkek',()=>{
  assert.ok(read('src/pages/AuctionsPage.tsx').includes('href={`/auction/${listing.id}`}'));
  assert.ok(read('src/pages/LocalBusinessesPage.tsx').includes('href={href}'));
  assert.ok(read('src/pages/ProducersPage.tsx').includes('href={`/producers/${producer.id}`}'));
  assert.ok(read('src/pages/ProducersPage.tsx').includes('href={`/producers/${p.id}`}'));
  assert.ok(read('src/components/MapSearch.tsx').includes('href={`/listing/${listing.id}`}'));
  assert.ok(read('src/components/ContentMap.tsx').includes('href={item.href'));
  assert.ok(read('src/pages/JobsPage.tsx').includes('href={`/jobs/${job.id}`}'));
  assert.ok(read('src/pages/JobsPage.tsx').includes('href={`/jobs/seeker/${ad.id}`}'));
  assert.ok(read('src/components/world/HomeHeroDock.tsx').includes('href={`/listing/${l.id}`}'));
});
check('spaLinkClick módosítót nem fog el',()=>{
  const s=read('src/lib/cardLink.ts');
  for(const k of ['metaKey','ctrlKey','shiftKey','altKey','button !== 0']) assert.ok(s.includes(k));
});
check('robots sitemap + api tiltás',()=>{
  const s=read('public/robots.txt');
  assert.ok(s.includes('Sitemap: https://piacpro.hu/sitemap.xml'));
  assert.ok(s.includes('Disallow: /api/'));
});
check('Product JSON-LD árral',()=>{
  const m=buildShareMeta('listing',{title:'Kanapé',description:'Jó',price:59900,settlement:'Kesztölc',images:['https://x.hu/a.jpg'],status:'active',moderation_status:'active'},'/listing/abc');
  assert.equal(m.jsonLd['@type'],'Product');
  assert.equal(m.jsonLd.offers.price,59900);
  assert.equal(m.jsonLd.offers.priceCurrency,'HUF');
  const html=injectShareMeta(read('index.html'),m);
  assert.ok(html.includes('data-piac-detail="1"'));
  assert.ok(html.includes('hreflang="hu" href="https://piacpro.hu/listing/abc"'));
  assert.ok(html.includes('rel="canonical" href="https://piacpro.hu/listing/abc"'));
});
check('JobPosting JSON-LD',()=>{
  const m=buildShareMeta('job',{title:'Raktáros',company:'Cég',description:'Munka',location:'Dorog',salary_min:400000,salary_max:500000,salary_currency:'HUF',type:'teljes',remote:false,created_at:'2026-12-23T00:00:00Z',expires_at:'2027-01-23T00:00:00Z',status:'active',moderation_status:'active'},'/jobs/abc');
  assert.equal(m.jsonLd['@type'],'JobPosting');
  assert.equal(m.jsonLd.employmentType,'FULL_TIME');
  assert.equal(m.jsonLd.baseSalary.value.minValue,400000);
});
check('LocalBusiness JSON-LD termelő/vállalkozás',()=>{
  const p=buildShareMeta('producer',{name:'Mézes',bio:'Méz',location:'Kesztölc',is_active:true},'/producers/abc');
  assert.equal(p.jsonLd['@type'],'LocalBusiness');
  const b=buildShareMeta('business',{name:'Bolt',description:'x',location:'Dorog',is_active:true,is_approved:true},'/helyi-vallalkozasok/bolt');
  assert.equal(b.jsonLd['@type'],'LocalBusiness');
});
console.log(`\n${n} PASS`);
