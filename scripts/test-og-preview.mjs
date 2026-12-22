import { readFileSync } from 'node:fs';
import {
  parseSharePath, buildShareMeta, fetchShareMeta, injectShareMeta,
  escapeHtml, safeImageUrl, DEFAULT_IMAGE,
} from '../api/_lib/ogMeta.mjs';

let pass = 0;
const ok = (cond, name) => {
  if (!cond) throw new Error(`FAIL: ${name}`);
  pass++;
};

// Útvonal-felismerés
ok(parseSharePath('/listing/abc')?.kind === 'listing', 'listing path');
ok(parseSharePath('/auction/abc')?.kind === 'auction', 'auction path');
ok(parseSharePath('/jobs/abc')?.kind === 'job', 'job path');
ok(parseSharePath('/jobs/seeker/abc')?.kind === 'seeker', 'seeker path before job');
ok(parseSharePath('/producers/abc')?.kind === 'producer', 'producer path');
ok(parseSharePath('/producers/apply') === null, 'producer apply excluded');
ok(parseSharePath('/helyi-vallalkozasok/balogh-gabor')?.kind === 'business', 'business slug path');
ok(parseSharePath('/') === null && parseSharePath('/search') === null, 'non-detail paths excluded');
ok(parseSharePath('/listing/abc/extra') === null, 'nested path excluded');

// Hirdetés-meta
const listing = {
  title: 'Fekete műbőr kanapé', description: 'Két darab, jó állapotban.',
  price: 59900, settlement: 'Kesztölc', images: ['https://cdn.example/kanape.jpg'],
  status: 'active', moderation_status: 'active',
};
const lm = buildShareMeta('listing', listing, '/listing/x');
ok(lm.title === 'Fekete műbőr kanapé | PiacPro', 'listing title');
ok(lm.description.includes('59 900 Ft') || lm.description.includes('59 900 Ft'), 'listing price in description');
ok(lm.description.includes('Kesztölc'), 'listing settlement in description');
ok(lm.image === 'https://cdn.example/kanape.jpg', 'listing image');
ok(lm.type === 'product' && lm.url === 'https://piacpro.hu/listing/x', 'listing type/url');
ok(buildShareMeta('listing', { ...listing, status: 'sold' }, '/listing/x').title.includes('(Elkelt)'), 'sold marked');
ok(buildShareMeta('listing', { ...listing, moderation_status: 'pending' }, '/listing/x') === null, 'pending listing not leaked');
ok(buildShareMeta('listing', { ...listing, status: 'deleted' }, '/listing/x') === null, 'deleted listing not leaked');
ok(buildShareMeta('listing', { ...listing, expires_at: '2020-01-01T00:00:00Z' }, '/listing/x') === null, 'expired active listing not leaked');
ok(buildShareMeta('listing', { ...listing, images: [] }, '/listing/x').image === 'https://piacpro.hu/placeholders/marketplace.svg', 'no image falls back to marketplace artwork');
ok(buildShareMeta('listing', { ...listing, images: ['javascript:alert(1)'] }, '/listing/x').image === DEFAULT_IMAGE, 'unsafe image rejected');
ok(buildShareMeta('listing', { ...listing, images: ['/zones/marketplace.jpg'] }, '/listing/x').image === 'https://piacpro.hu/placeholders/marketplace.svg', 'legacy listing image replaced');

// Aukció-meta
const am = buildShareMeta('auction', { ...listing, title: 'Karóra', delivery_options: ['Személyes átvétel', 'GLS futár'] },
  '/auction/x', { auction: { current_price: 1100, status: 'active' } });
ok(am.title.startsWith('Licit: Karóra'), 'auction title');
ok(am.description.includes('jelenlegi ár'), 'auction current price');
ok(am.description.includes('Személyes átvétel'), 'auction delivery prominent');
const amEnded = buildShareMeta('auction', { ...listing, status: 'ended' }, '/auction/x', { auction: { status: 'ended', current_price: 1100 } });
ok(amEnded.title.includes('lezárult'), 'ended auction marked');

// Állás / álláskereső
const job = {
  title: 'Raktáros', company: 'TESZT-E2E', location: 'Kesztölc',
  salary_min: 400000, salary_max: 500000, cover_url: null, logo_url: null,
  status: 'active', moderation_status: 'active', expires_at: null,
};
const jm = buildShareMeta('job', job, '/jobs/x');
ok(jm.title === 'Raktáros – TESZT-E2E | PiacPro', 'job title');
ok(jm.description.includes('Kesztölc') && jm.description.includes('Ft'), 'job location+salary');
ok(jm.image === 'https://piacpro.hu/placeholders/jobs.svg', 'job default image absolute');
ok(buildShareMeta('job', { ...job, cover_url: '/zones/jobs.jpg' }, '/jobs/x').image === 'https://piacpro.hu/placeholders/jobs.svg', 'legacy job cover replaced');
ok(buildShareMeta('job', { ...job, moderation_status: 'pending' }, '/jobs/x') === null, 'pending job not leaked');
ok(buildShareMeta('job', { ...job, expires_at: '2020-01-01T00:00:00Z' }, '/jobs/x') === null, 'expired job not leaked');
const sm = buildShareMeta('seeker', { title: 'Raktáros', location: 'Kesztölc', status: 'active', moderation_status: 'active' }, '/jobs/seeker/x');
ok(sm.title.includes('álláskereső'), 'seeker title');

// Termelő / vállalkozás
const pm = buildShareMeta('producer', { name: 'Zöldséges', location: 'Kesztölc', bio: 'Friss zöldség.', cover_url: 'https://cdn.example/cover.jpg', is_active: true }, '/producers/x');
ok(pm.title === 'Zöldséges | PiacPro' && pm.description.includes('helyi termelő'), 'producer meta');
ok(buildShareMeta('producer', { name: 'X', is_active: false }, '/producers/x') === null, 'inactive producer not leaked');
const bm = buildShareMeta('business', { name: 'Balogh Gábor', tagline: 'Festő', location: 'Salgótarján', logo_url: 'https://cdn.example/logo.png', is_active: true, is_approved: true }, '/helyi-vallalkozasok/x');
ok(bm.title === 'Balogh Gábor | PiacPro' && bm.description.includes('Festő'), 'business meta');
ok(buildShareMeta('business', { name: 'X', is_active: true, is_approved: false }, '/helyi-vallalkozasok/x') === null, 'unapproved business not leaked');

// Escape / képbiztonság
ok(escapeHtml('<script>"x"</script>') === '&lt;script&gt;&quot;x&quot;&lt;/script&gt;', 'html escape');
ok(safeImageUrl('/placeholders/jobs.svg') === 'https://piacpro.hu/placeholders/jobs.svg', 'relative image absolute');
ok(safeImageUrl('/zones/jobs.jpg') === DEFAULT_IMAGE, 'legacy zone image rejected');
ok(safeImageUrl('data:image/png;base64,xx') === DEFAULT_IMAGE, 'data image rejected');

// Injektálás valódi index.html-be
const indexHtml = readFileSync('index.html', 'utf8');
const injected = injectShareMeta(indexHtml, lm);
ok(injected.includes('<title>Fekete műbőr kanapé | PiacPro</title>'), 'inject title');
ok(injected.includes('property="og:image" content="https://cdn.example/kanape.jpg"'), 'inject og:image');
ok(injected.includes('property="og:url" content="https://piacpro.hu/listing/x"'), 'inject og:url');
ok(injected.includes('rel="canonical" href="https://piacpro.hu/listing/x"'), 'inject canonical');
ok(!injected.includes('og:image:width'), 'content image drops wrong dimensions');
ok(injected.includes('<div id="root">'), 'SPA root preserved');
const generic = injectShareMeta(indexHtml, null);
ok(generic.includes('noindex,nofollow'), 'missing content noindex');
ok(generic.includes('property="og:image:width" content="1200"'), 'default image keeps 1200 width');
const evil = injectShareMeta(indexHtml, buildShareMeta('listing', { ...listing, title: '"><script>alert(1)</script>' }, '/listing/x'));
ok(!evil.includes('<script>alert(1)</script>'), 'title injection escaped');

// fetchShareMeta hamis Supabase REST-tel
const calls = [];
const fakeFetch = async (url, opts) => {
  calls.push({ url, opts });
  const body = url.includes('/rest/v1/auctions?') && url.includes('id=eq.auction-1')
    ? [{ id: 'auction-1', listing_id: 'listing-1', current_price: 1100, status: 'active' }]
    : url.includes('/rest/v1/listings?')
      ? [{ ...listing, id: 'listing-1' }]
      : url.includes('/rest/v1/auctions?')
        ? [{ id: 'auction-1', listing_id: 'listing-1', current_price: 1100, status: 'active' }]
        : [];
  return { ok: true, json: async () => body };
};
const fetched = await fetchShareMeta('/listing/listing-1', { fetchImpl: fakeFetch, supabaseUrl: 'https://x.supabase.co', anonKey: 'anon' });
ok(fetched?.title.startsWith('Fekete'), 'fetch listing meta');
ok(calls[0].opts.headers.apikey === 'anon', 'anon key header');
ok(!calls[0].url.includes('contact'), 'no contact columns requested');
const fetchedAuction = await fetchShareMeta('/auction/auction-1', { fetchImpl: fakeFetch, supabaseUrl: 'https://x.supabase.co', anonKey: 'anon' });
ok(fetchedAuction?.title.startsWith('Licit:'), 'auction id resolves to listing');
ok(await fetchShareMeta('/listing/x', { fetchImpl: fakeFetch }) === null, 'missing env falls back');
ok(await fetchShareMeta('/search', { fetchImpl: fakeFetch, supabaseUrl: 'https://x.supabase.co', anonKey: 'anon' }) === null, 'non-detail path null');
const failing = await fetchShareMeta('/listing/x', {
  fetchImpl: async () => { throw new Error('network'); },
  supabaseUrl: 'https://x.supabase.co', anonKey: 'anon',
});
ok(failing === null, 'network error falls back, never throws');

// Vercel rewrite: csak crawler, SPA catch-all előtt
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const sources = vercel.rewrites.map((r) => r.source);
for (const s of ['/listing/:id', '/auction/:id', '/jobs/:id', '/jobs/seeker/:id', '/producers/:id', '/helyi-vallalkozasok/:id']) {
  ok(sources.includes(s), `rewrite ${s}`);
  const rule = vercel.rewrites.find((r) => r.source === s);
  ok(rule.destination.startsWith('/api/og-preview?path='), `rewrite destination ${s}`);
  ok(rule.has?.[0]?.key === 'user-agent' && rule.has[0].value.includes('facebookexternalhit'), `crawler-only ${s}`);
}
ok(sources.indexOf('/listing/:id') < sources.indexOf('/((?!assets/).*)'), 'crawler rewrites before SPA catch-all');
ok(readFileSync('src/lib/seo.ts', 'utf8').includes("setMeta('og:image:width', '1200'"), 'client seo og width fixed');

console.log(`test-og-preview: ${pass} PASS`);
