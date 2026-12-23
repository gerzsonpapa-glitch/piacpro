import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert';
import { buildSitemapXml, STATIC_PAGES } from '../api/_lib/sitemap.mjs';
import { buildShareMeta, injectShareMeta } from '../api/_lib/ogMeta.mjs';

let pass = 0;
const ok = (c, n) => { assert.ok(c, n); pass++; };

const xml = buildSitemapXml({
  listings: [{ id: 'abc', updated_at: '2026-12-23T09:31:04Z' }],
  auctions: [{ id: 'def', updated_at: '2026-12-22T00:00:00Z' }],
  jobs: [{ id: 'j1' }], seekers: [{ id: 's1' }],
  producers: [{ id: 'p1', created_at: '2026-12-01T00:00:00Z' }],
  businesses: [{ slug: 'balogh', updated_at: '2026-12-20T00:00:00Z' }],
});
ok(xml.includes('https://piacpro.hu/listing/abc'), 'listing url');
ok(xml.includes('https://piacpro.hu/auction/def'), 'auction url');
ok(xml.includes('https://piacpro.hu/jobs/j1') && xml.includes('/jobs/seeker/s1'), 'job urls');
ok(xml.includes('/producers/p1') && xml.includes('/helyi-vallalkozasok/balogh'), 'producer/business urls');
for (const bad of ['/hirdetes/', '/kategoria/', '/impresszum', '/aszf', '/hirdetesek', '/kategoriak']) {
  ok(!xml.includes(`piacpro.hu${bad}`), `sitemap no legacy ${bad}`);
}
ok(STATIC_PAGES.some((p) => p.path === '/biztonsag'), 'biztonsag static');

ok(!existsSync(new URL('../public/sitemap.xml', import.meta.url)), 'no static public sitemap shadowing api');
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
ok(vercel.rewrites.some((r) => r.source === '/sitemap.xml' && r.destination === '/api/sitemap'), 'sitemap rewrite to api');
ok(!vercel.redirects.some((r) => r.source === '/sitemap.xml'), 'no supabase sitemap redirect');
const redir = Object.fromEntries(vercel.redirects.map((r) => [r.source, r]));
ok(redir['/hirdetes/:id']?.destination === '/listing/:id' && redir['/hirdetes/:id'].permanent, 'hirdetes redirect');
ok(redir['/kategoria/:slug']?.destination === '/search?category=:slug', 'kategoria redirect');
ok(redir['/impresszum']?.destination === '/rules', 'impresszum redirect');
ok(redir['/aszf']?.destination === '/rules', 'aszf redirect');

const meta = buildShareMeta('listing', {
  title: 'Régi fa logarléc tokjával', description: 'Tokjával.', price: 9000,
  settlement: 'Kesztölc', images: ['https://cdn.example/logarlec.webp'],
  status: 'active', moderation_status: 'active',
}, '/listing/abc');
ok(meta.price === 9000 && meta.description.includes('9'), 'og price value');
const html = injectShareMeta('<html><head><title>x</title><meta property="og:title" content="x" /><meta property="og:description" content="x" /><meta property="og:image" content="x" /></head><body></body></html>', meta);
ok(html.includes('product:price:amount" content="9000"'), 'product price meta');
ok(html.includes('product:price:currency" content="HUF"'), 'price currency meta');
ok(html.includes('Régi fa logarléc'), 'og title injected');
ok(html.includes('https://cdn.example/logarlec.webp'), 'og image injected');

console.log(`test-sitemap-og-20261223: ${pass} PASS`);
