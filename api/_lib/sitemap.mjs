/**
 * Dinamikus sitemap tiszta logika (3. javítás, 2026-12-23).
 * Csak ténylegesen működő útvonalak kerülhetnek bele: /listing, /auction,
 * /jobs, /jobs/seeker, /producers, /helyi-vallalkozasok + statikus oldalak.
 * Régi /hirdetes, /kategoria, /impresszum, /aszf címek NEM szerepelnek,
 * azokat a vercel.json 308-cal irányítja át a működő oldalakra.
 */
export const BASE_URL = 'https://piacpro.hu';
export const STATIC_PAGES = [
  { path: '/', priority: '1.0', changefreq: 'daily' },
  { path: '/search', priority: '0.9', changefreq: 'hourly' },
  { path: '/auctions', priority: '0.9', changefreq: 'hourly' },
  { path: '/jobs', priority: '0.8', changefreq: 'daily' },
  { path: '/uzleti', priority: '0.7', changefreq: 'daily' },
  { path: '/producers', priority: '0.8', changefreq: 'daily' },
  { path: '/otletfal', priority: '0.6', changefreq: 'daily' },
  { path: '/helyi-vallalkozasok', priority: '0.7', changefreq: 'daily' },
  { path: '/hogyan-mukodik', priority: '0.5', changefreq: 'monthly' },
  { path: '/biztonsag', priority: '0.5', changefreq: 'monthly' },
  { path: '/adatvedelem', priority: '0.4', changefreq: 'monthly' },
  { path: '/rules', priority: '0.4', changefreq: 'monthly' },
];

export function xmlEscape(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function sitemapUrl(path, lastmod, priority = '0.6', changefreq = 'weekly') {
  const lm = lastmod ? String(lastmod).split('T')[0] : null;
  return `  <url>\n    <loc>${xmlEscape(BASE_URL + path)}</loc>${lm ? `\n    <lastmod>${lm}</lastmod>` : ''}\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`;
}

export function buildSitemapXml({ listings = [], auctions = [], jobs = [], seekers = [], producers = [], businesses = [] } = {}) {
  const dates = [...listings, ...auctions, ...jobs, ...seekers, ...producers, ...businesses]
    .map((r) => r?.updated_at || r?.created_at).filter(Boolean).sort();
  const staticLastmod = dates.length ? dates[dates.length - 1] : null;
  const urls = STATIC_PAGES.map((p) => sitemapUrl(p.path, staticLastmod, p.priority, p.changefreq));
  for (const r of listings) if (r?.id) urls.push(sitemapUrl(`/listing/${r.id}`, r.updated_at, '0.7', 'daily'));
  for (const r of auctions) if (r?.id) urls.push(sitemapUrl(`/auction/${r.id}`, r.updated_at, '0.8', 'hourly'));
  for (const r of jobs) if (r?.id) urls.push(sitemapUrl(`/jobs/${r.id}`, r.updated_at, '0.7', 'daily'));
  for (const r of seekers) if (r?.id) urls.push(sitemapUrl(`/jobs/seeker/${r.id}`, r.updated_at, '0.6', 'daily'));
  for (const r of producers) if (r?.id) urls.push(sitemapUrl(`/producers/${r.id}`, r.updated_at || r.created_at, '0.7', 'weekly'));
  for (const r of businesses) if (r?.slug || r?.id) urls.push(sitemapUrl(`/helyi-vallalkozasok/${r.slug || r.id}`, r.updated_at, '0.7', 'weekly'));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
}

// Dátumos lekérdezés lastmodhoz; ha egy oszlop anon joga hiányzik,
// id-only tartalékkal próbáljuk újra, hogy a sitemap ne essen el.
const QUERIES = [
  ['listings', 'listings?select=id,updated_at&status=eq.active&moderation_status=eq.active&listing_type=neq.auction&limit=5000', 'listings?select=id&status=eq.active&moderation_status=eq.active&listing_type=neq.auction&limit=5000'],
  ['auctions', 'listings?select=id,updated_at&status=eq.active&moderation_status=eq.active&listing_type=eq.auction&limit=2000', 'listings?select=id&status=eq.active&moderation_status=eq.active&listing_type=eq.auction&limit=2000'],
  // expires_at kötelező a selectben, különben a notExpired() szűrés
  // sosem lát lejáratot, és lejárt állás/álláskereső is sitemapbe kerül.
  // (A listings táblán nincs expires_at oszlop, ott a status szűr.)
  ['jobs', 'jobs?select=id,updated_at,expires_at&status=eq.active&moderation_status=eq.active&limit=2000', 'jobs?select=id,expires_at&status=eq.active&moderation_status=eq.active&limit=2000'],
  ['seekers', 'job_seeker_ads?select=id,updated_at,expires_at&status=eq.active&moderation_status=eq.active&limit=2000', 'job_seeker_ads?select=id,expires_at&status=eq.active&moderation_status=eq.active&limit=2000'],
  ['producers', 'producers?select=id,created_at&is_active=eq.true&limit=2000', 'producers?select=id&is_active=eq.true&limit=2000'],
  ['businesses', 'local_businesses?select=id,slug,updated_at&is_active=eq.true&is_approved=eq.true&limit=2000', 'local_businesses?select=id,slug&is_active=eq.true&is_approved=eq.true&limit=2000'],
];

function notExpired(rows, now = Date.now()) {
  return rows.filter((r) => !r.expires_at || Date.parse(r.expires_at) > now);
}

/** Anon REST lekérés; hiba esetén dob, hogy ne menjen ki csonka sitemap csendben. */
export async function fetchSitemapData({ fetchImpl = fetch, supabaseUrl, anonKey } = {}) {
  if (!supabaseUrl || !anonKey) throw new Error('sitemap: hiányzó Supabase env');
  const base = supabaseUrl.replace(/\/+$/, '');
  const out = {};
  await Promise.all(QUERIES.map(async ([key, query, fallbackQuery]) => {
    const get = (q) => fetchImpl(`${base}/rest/v1/${q}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    });
    let res = await get(query);
    if (!res.ok && fallbackQuery) res = await get(fallbackQuery);
    if (!res.ok) throw new Error(`sitemap: ${key} lekérdezési hiba ${res.status}`);
    const rows = await res.json();
    out[key] = notExpired(Array.isArray(rows) ? rows : []);
  }));
  return out;
}
