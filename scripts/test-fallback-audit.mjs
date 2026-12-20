import { readFileSync } from 'node:fs';
const read=(p)=>readFileSync(p,'utf8');
let n=0; const ok=(c,m)=>{if(!c)throw new Error(m);n++;};
const rq=read('src/lib/resilientQuery.ts');
for (const c of ['CORE_SEEKER_COLUMNS','MINIMAL_SEEKER_COLUMNS','CORE_LISTING_DETAIL_COLUMNS','MINIMAL_LISTING_DETAIL_COLUMNS','CORE_DONATION_COLUMNS','CORE_OFFER_COLUMNS','CORE_SHOP_COLUMNS'])
  ok(rq.includes(c),`oszlopkonstans ${c}`);
ok(rq.includes("MINIMAL_LISTING_DETAIL_COLUMNS =\n  'id,seller_id,title,description,price,images,location,settlement,status,listing_type,moderation_status,delivery_options,created_at,updated_at,seller:profiles(id,username,full_name,avatar_url,location,verified)'"),'minimális részlet seller/kép/dátum');
const detail=read('src/pages/ListingDetailPage.tsx');
ok(detail.includes('runResilient(')&&detail.includes('MINIMAL_LISTING_DETAIL_COLUMNS'),'hirdetés részlet fokozatos fallback');
ok(detail.includes("loadError ? 'A hirdetés betöltése nem sikerült.' : '404 – A hirdetés nem található'"),'üres nem hiba részletoldalon');
const jobs=read('src/pages/JobsPage.tsx');
ok(jobs.includes('MINIMAL_SEEKER_COLUMNS'),'álláskereső lista minimális fokozat');
ok((jobs.match(/runResilient\(/g)||[]).length>=4,'állás lista+részletek resilient');
ok(jobs.includes('countPublicJobs()')&&jobs.includes('countPublicJobSeekers()'),'számláló fallback');
for (const f of ['FavoritesPage','EditListingPage','DonationsPage','ShopsPage','ShopDetailPage','DonationDetailPage','OfferDetailPage']) {
  ok(read(`src/pages/${f}.tsx`).includes('runResilient'),`${f} resilient`);
}
const don=read('src/pages/DonationsPage.tsx');
ok(don.includes("loadError ? 'A kampányok betöltése nem sikerült' : 'Nincsenek kampányok'"),'kampány üres/hiba szétválasztva');
ok(!don.includes(".select('*, creator:profiles"),'kampány lista nincs select *');
ok(!read('src/pages/ShopsPage.tsx').includes(".select('*', { count: 'exact' })"),'bolt lista nincs select *');
ok(!read('src/pages/OfferDetailPage.tsx').includes("claimer:profiles!support_offers_claimed_by_fkey(*)"),'felajánlás részlet nincs join *');
const disc=read('src/pages/DiscoverPage.tsx');
ok((disc.match(/if \(result\.error\) result = await build\(false\)/g)||[]).length===1 && disc.includes('applyPublicJobCriteria'),'felfedező állás nem tágít moderációt');
console.log(`test-fallback-audit: ${n} PASS`);
