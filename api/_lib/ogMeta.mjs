/**
 * Tartalomspecifikus megosztási előnézet (5/8) — tiszta logika.
 *
 * A Facebook/Messenger/WhatsApp/X crawler nem futtat JavaScriptet,
 * ezért a kliensoldali useSEO-t sosem látja: minden megosztott
 * hirdetés/aukció/állás/termelő/vállalkozás link az általános
 * index.html OG-metáját kapta. Ezt a modult a Vercel serverless
 * function (api/og-preview.js) hívja, amelyet a vercel.json csak
 * crawler User-Agent esetén irányít a részletező útvonalakra.
 * A válasz ugyanaz az index.html (az SPA változatlanul betölt),
 * csak a <head> metaadatai tartalomspecifikusak.
 *
 * Adatforrás: Supabase REST anon kulccsal, tehát az RLS a vendég
 * láthatóságot érvényesíti; ezen felül itt is csak nyilvános
 * kritériumoknak megfelelő sorból készül előnézet (függő/elutasított/
 * rejtett/törölt tartalom címe, képe sosem szivárog ki előnézetben).
 * Bármely hiba esetén null a visszatérés: a hívó az általános
 * előnézetet adja, a megosztás sosem törik el emiatt.
 */

export const SITE_NAME = 'PiacPro';
export const BASE_URL = 'https://piacpro.hu';
export const DEFAULT_IMAGE = `${BASE_URL}/og-image.jpg?v=20261219`;
export const JOB_DEFAULT_IMAGE = '/placeholders/jobs.svg';
export const PRODUCER_DEFAULT_IMAGE = '/placeholders/producers.svg';
export const BUSINESS_DEFAULT_IMAGE = '/placeholders/business.svg';
export const AUCTION_DEFAULT_IMAGE = '/placeholders/auction.svg';
export const MARKETPLACE_DEFAULT_IMAGE = '/placeholders/marketplace.svg';
export const DEFAULT_TITLE = 'PiacPro – magyar közösségi piactér';
export const DEFAULT_DESC =
  'PiacPro – reklámmentes magyar közösségi piactér. Adj el, vegyél, licitálj, keress munkát, találj helyi termelőt a közeledben. Ingyenes hirdetésfeladás.';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Megosztott részletező útvonal felismerése; más útvonalra null. */
export function parseSharePath(pathname) {
  const path = String(pathname || '').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  let m;
  if ((m = path.match(/^\/listing\/([^/]+)$/))) return { kind: 'listing', id: decodeSafe(m[1]), path };
  if ((m = path.match(/^\/auction\/([^/]+)$/))) return { kind: 'auction', id: decodeSafe(m[1]), path };
  if ((m = path.match(/^\/jobs\/seeker\/([^/]+)$/))) return { kind: 'seeker', id: decodeSafe(m[1]), path };
  if ((m = path.match(/^\/jobs\/([^/]+)$/))) return { kind: 'job', id: decodeSafe(m[1]), path };
  if ((m = path.match(/^\/producers\/([^/]+)$/))) {
    if (m[1] === 'apply') return null;
    return { kind: 'producer', id: decodeSafe(m[1]), path };
  }
  if ((m = path.match(/^\/helyi-vallalkozasok\/([^/]+)$/))) {
    return { kind: 'business', id: decodeSafe(m[1]), path };
  }
  return null;
}

function decodeSafe(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function cleanText(value, max = 200) {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function formatFt(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `${new Intl.NumberFormat('hu-HU').format(Math.round(n))} Ft`;
}

/** Csak http(s) kép mehet OG-metába; relatív útvonal abszolúttá válik. */
function isLegacyZoneImage(value) {
  const base = String(value || '').split('?')[0].toLowerCase();
  return /\/zones\/[a-z-]+\.(?:jpg|jpeg|png|webp|gif)$/.test(base);
}

function firstRealImage(...values) {
  return values.find((value) => typeof value === 'string' && value.trim() && !isLegacyZoneImage(value));
}

export function safeImageUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || isLegacyZoneImage(raw)) return DEFAULT_IMAGE;
  if (raw.startsWith('/')) return `${BASE_URL}${raw}`;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch { /* érvénytelen kép: általános előnézetkép */ }
  return DEFAULT_IMAGE;
}

function firstImage(images) {
  if (Array.isArray(images)) return images.find((i) => typeof i === 'string' && i.trim());
  return typeof images === 'string' ? images : undefined;
}

function fullTitle(title) {
  const t = cleanText(title, 110);
  if (!t) return DEFAULT_TITLE;
  return t.endsWith(`| ${SITE_NAME}`) ? t : `${t} | ${SITE_NAME}`;
}

function meta({ title, description, image, path, type = 'website', price = null, jsonLd = null }) {
  const pageTitle = fullTitle(title);
  return {
    title: pageTitle,
    description: cleanText(description || DEFAULT_DESC, 200),
    image: safeImageUrl(image),
    imageAlt: pageTitle,
    url: `${BASE_URL}${path}`,
    type,
    price: Number.isFinite(Number(price)) && Number(price) > 0 ? Math.round(Number(price)) : null,
    jsonLd,
  };
}

const EMPLOYMENT_TYPE = { teljes: 'FULL_TIME', reszmunka: 'PART_TIME', szabaduszo: 'CONTRACTOR', gyakorlat: 'INTERN', diak: 'PART_TIME', nyugdijas: 'PART_TIME' };

function productJsonLd(row, path, price, ended) {
  const url = `${BASE_URL}${path}`;
  const img = safeImageUrl(firstRealImage(firstImage(row.images)) || MARKETPLACE_DEFAULT_IMAGE);
  const ld = {
    '@context': 'https://schema.org', '@type': 'Product',
    name: cleanText(row.title, 150), description: cleanText(row.description, 300) || cleanText(row.title, 150),
    image: [img], url,
  };
  if (Number(price) > 0) {
    ld.offers = {
      '@type': 'Offer', url, priceCurrency: 'HUF', price: Math.round(Number(price)),
      availability: ended ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/UsedCondition',
    };
  }
  return ld;
}

function jobJsonLd(row, path) {
  const ld = {
    '@context': 'https://schema.org', '@type': 'JobPosting',
    title: cleanText(row.title, 150),
    description: cleanText(row.description, 1000) || cleanText(row.title, 150),
    url: `${BASE_URL}${path}`,
    hiringOrganization: { '@type': 'Organization', name: cleanText(row.company, 120) || 'PiacPro' },
  };
  if (row.created_at) ld.datePosted = row.created_at;
  if (row.expires_at) ld.validThrough = row.expires_at;
  if (EMPLOYMENT_TYPE[row.type]) ld.employmentType = EMPLOYMENT_TYPE[row.type];
  if (row.location) ld.jobLocation = { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: cleanText(row.location, 80), addressCountry: 'HU' } };
  if (row.remote) { ld.jobLocationType = 'TELECOMMUTE'; ld.applicantLocationRequirements = { '@type': 'Country', name: 'HU' }; }
  if (Number(row.salary_min) > 0 || Number(row.salary_max) > 0) {
    ld.baseSalary = { '@type': 'MonetaryAmount', currency: row.salary_currency || 'HUF',
      value: { '@type': 'QuantitativeValue', minValue: Number(row.salary_min) || undefined, maxValue: Number(row.salary_max) || undefined, unitText: 'MONTH' } };
  }
  return ld;
}

function localJsonLd(row, path, kind) {
  return {
    '@context': 'https://schema.org',
    '@type': kind === 'producer' ? 'LocalBusiness' : 'LocalBusiness',
    name: cleanText(row.name, 120),
    description: cleanText(row.bio || row.description || row.tagline, 300) || undefined,
    url: `${BASE_URL}${path}`,
    image: safeImageUrl(firstRealImage(row.cover_url, row.avatar_url, row.logo_url) || (kind === 'producer' ? PRODUCER_DEFAULT_IMAGE : BUSINESS_DEFAULT_IMAGE)),
    address: row.location ? { '@type': 'PostalAddress', addressLocality: cleanText(row.location, 80), addressCountry: 'HU' } : undefined,
  };
}

/**
 * Sor -> előnézet-meta, a kliensoldali useSEO szövegeivel egyezően,
 * hogy a böngészőben és a megosztásban ugyanaz jelenjen meg.
 * Nem nyilvános sorra null (általános előnézet, kiszivárgás nélkül).
 */
export function buildShareMeta(kind, row, path, extra = {}) {
  if (!row || typeof row !== 'object') return null;
  switch (kind) {
    case 'listing': {
      if (!isPublicListing(row)) return null;
      const closed = row.status === 'sold' ? 'Elkelt' : row.status === 'ended' ? 'Lezárult' : null;
      const price = formatFt(row.price);
      return meta({
        title: closed ? `${row.title} (${closed})` : row.title,
        description: [
          price || 'Ár egyeztetés',
          row.settlement || row.location,
          cleanText(row.description, 120),
        ].filter(Boolean).join(' | '),
        image: firstRealImage(firstImage(row.images)) || MARKETPLACE_DEFAULT_IMAGE,
        path,
        type: 'product',
        price: row.price,
        jsonLd: productJsonLd(row, path, row.price, Boolean(closed)),
      });
    }
    case 'auction': {
      if (!isPublicListing(row)) return null;
      const auction = extra.auction || {};
      const ended = row.status !== 'active' || ['sold', 'ended', 'cancelled'].includes(auction.status);
      const current = formatFt(auction.current_price ?? row.price);
      return meta({
        title: ended ? `Licit lezárult: ${row.title}` : `Licit: ${row.title}`,
        description: [
          ended ? 'Ez az aukció lezárult' : 'Licitálj most!',
          current ? `jelenlegi ár: ${current}` : 'még nincs ajánlat',
          row.settlement || row.location,
          Array.isArray(row.delivery_options) && row.delivery_options.length
            ? row.delivery_options.join(', ')
            : null,
        ].filter(Boolean).join(' | '),
        image: firstRealImage(firstImage(row.images)) || AUCTION_DEFAULT_IMAGE,
        path,
        type: 'product',
        price: auction.current_price ?? row.price,
        jsonLd: productJsonLd(row, path, auction.current_price ?? row.price, ended),
      });
    }
    case 'job': {
      if (!isPublicJob(row)) return null;
      const salary = salaryText(row.salary_min, row.salary_max);
      return meta({
        title: row.company ? `${row.title} – ${row.company}` : row.title,
        description: [
          `${row.title} állás${row.company ? ` ${row.company} cégnél` : ''}${row.location ? `, ${row.location}` : ''}`,
          salary,
          'Jelentkezz a PiacPrón, reklám nélkül.',
        ].filter(Boolean).join(' | '),
        image: firstRealImage(row.cover_url, row.logo_url) || JOB_DEFAULT_IMAGE,
        path,
        type: 'article',
        jsonLd: jobJsonLd(row, path),
      });
    }
    case 'seeker': {
      if (!isPublicJob(row)) return null;
      return meta({
        title: `${row.title} – álláskereső`,
        description: `${row.title} munkát keres${row.location ? `, ${row.location}` : ''}. Írj neki a PiacPrón, reklám nélkül.`,
        image: firstRealImage(row.cover_url, row.photo_url) || JOB_DEFAULT_IMAGE,
        path,
        type: 'article',
      });
    }
    case 'producer': {
      if (row.is_active === false) return null;
      return meta({
        title: row.name,
        description: [
          `${row.name} – helyi termelő${row.location ? `, ${row.location}` : ''}`,
          cleanText(row.bio, 120),
          'PiacPro Termelők',
        ].filter(Boolean).join(' | '),
        image: firstRealImage(row.cover_url, row.avatar_url) || PRODUCER_DEFAULT_IMAGE,
        path,
        jsonLd: localJsonLd(row, path, 'producer'),
      });
    }
    case 'business': {
      if (row.is_active === false || row.is_approved === false) return null;
      return meta({
        title: row.name,
        description: [
          `${row.name}${row.tagline ? ` – ${row.tagline}` : ''}`,
          row.location,
          cleanText(row.description, 120),
          'PiacPro Helyi vállalkozások',
        ].filter(Boolean).join(' | '),
        image: firstRealImage(row.cover_url, row.logo_url) || BUSINESS_DEFAULT_IMAGE,
        path,
        jsonLd: localJsonLd(row, path, 'business'),
      });
    }
    default:
      return null;
  }
}

function salaryText(min, max) {
  const lo = formatFt(min);
  const hi = formatFt(max);
  if (lo && hi && lo !== hi) return `${lo} – ${hi}`;
  return lo || hi;
}

/** Nyilvános hirdetés/aukció: aktív moderálás, nem törölt/függő. */
export function isPublicListing(row, now = Date.now()) {
  if (!['active', 'sold', 'ended'].includes(row.status)) return false;
  if (row.moderation_status != null && row.moderation_status !== 'active') return false;
  // Lejárt, de még aktív státuszú hirdetés nem nyilvános (sitemap-szabály);
  // elkelt/lezárult megosztott linkje viszont értelmes előnézetet kap.
  if (row.status === 'active' && row.expires_at && Date.parse(row.expires_at) <= now) return false;
  return true;
}

/** Nyilvános állás/álláskereső: aktív + aktív moderálás + nem lejárt. */
export function isPublicJob(row, now = Date.now()) {
  if (row.status !== 'active') return false;
  if (row.moderation_status != null && row.moderation_status !== 'active') return false;
  if (row.expires_at && Date.parse(row.expires_at) <= now) return false;
  return true;
}

const QUERIES = {
  listing: (id) => ({
    table: 'listings',
    select: 'id,title,description,price,location,settlement,images,status,moderation_status,listing_type,delivery_options,condition,created_at',
    filter: `id=eq.${encodeURIComponent(id)}`,
  }),
  job: (id) => ({
    table: 'jobs',
    select: 'id,title,company,description,location,salary_min,salary_max,salary_currency,logo_url,cover_url,status,moderation_status,type,remote,category,created_at,expires_at',
    filter: `id=eq.${encodeURIComponent(id)}`,
  }),
  seeker: (id) => ({
    table: 'job_seeker_ads',
    select: 'id,title,description,location,photo_url,cover_url,status,moderation_status,category,type,remote,expected_salary_min,expected_salary_max,expires_at,created_at',
    filter: `id=eq.${encodeURIComponent(id)}`,
  }),
  producer: (id) => ({
    table: 'producers',
    select: 'id,name,slug,bio,cover_url,avatar_url,location,categories,is_active,created_at',
    filter: `id=eq.${encodeURIComponent(id)}`,
  }),
  business: (id) => ({
    table: 'local_businesses',
    select: 'id,name,slug,tagline,description,logo_url,cover_url,location,categories,services,website,is_active,is_approved,created_at',
    // A részletező oldal UUID-t és slugot is elfogad; az előnézet is.
    filter: UUID_RE.test(id) ? `id=eq.${encodeURIComponent(id)}` : `slug=eq.${encodeURIComponent(id)}`,
  }),
};

async function fetchRow(fetchImpl, supabaseUrl, anonKey, { table, select, filter }) {
  const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${table}?select=${encodeURIComponent(select)}&${filter}&limit=1`;
  const res = await fetchImpl(url, {
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
  });
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] ?? null : null;
}

/**
 * Útvonal -> részletező sor + előnézet-meta Supabase REST-ből, vagy null.
 * A prerender (api/_lib/prerender.mjs) a sort is használja a bodyhoz;
 * a fetchShareMeta vékony wrapper a régi hívóknak.
 * Aukciónál az URL hirdetés- és aukció-azonosítót is hordozhat
 * (mint az AuctionDetailPage), mindkettőt kezeljük.
 */
export async function fetchShareDetail(pathname, { fetchImpl = fetch, supabaseUrl, anonKey } = {}) {
  const parsed = parseSharePath(pathname);
  if (!parsed || !supabaseUrl || !anonKey) return null;
  try {
    if (parsed.kind === 'auction') {
      let listing = await fetchRow(fetchImpl, supabaseUrl, anonKey, QUERIES.listing(parsed.id));
      let auction = null;
      if (listing) {
        auction = await fetchRow(fetchImpl, supabaseUrl, anonKey, {
          table: 'auctions',
          select: 'id,listing_id,current_price,ends_at,status,bid_count,timer_started',
          filter: `listing_id=eq.${encodeURIComponent(listing.id)}`,
        });
      } else {
        auction = await fetchRow(fetchImpl, supabaseUrl, anonKey, {
          table: 'auctions',
          select: 'id,listing_id,current_price,ends_at,status,bid_count,timer_started',
          filter: `id=eq.${encodeURIComponent(parsed.id)}`,
        });
        if (auction?.listing_id) {
          listing = await fetchRow(fetchImpl, supabaseUrl, anonKey, QUERIES.listing(auction.listing_id));
        }
      }
      return { parsed, row: listing, auction, meta: buildShareMeta('auction', listing, parsed.path, { auction }) };
    }
    const row = await fetchRow(fetchImpl, supabaseUrl, anonKey, QUERIES[parsed.kind](parsed.id));
    return { parsed, row, auction: null, meta: buildShareMeta(parsed.kind, row, parsed.path) };
  } catch {
    return null;
  }
}

export async function fetchShareMeta(pathname, options = {}) {
  const detail = await fetchShareDetail(pathname, options);
  return detail ? detail.meta : null;
}

function setTag(html, regex, replacement) {
  return regex.test(html) ? html.replace(regex, replacement) : html;
}

/**
 * Meta injektálása az index.html <head>-jébe. Csak meglévő címkéket
 * ír felül (az index.html mindegyiket tartalmazza), így a dokumentum
 * szerkezete és az SPA-boot változatlan marad. meta=null esetén
 * általános előnézet + noindex (nem létező/nem nyilvános tartalom
 * megosztott linkje ne indexelődjön tartalomként).
 */
export function injectShareMeta(html, meta) {
  const m = meta || {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESC,
    image: DEFAULT_IMAGE,
    imageAlt: 'PiacPro – A magyarok piactere',
    url: `${BASE_URL}/`,
    type: 'website',
  };
  const title = escapeHtml(m.title);
  const desc = escapeHtml(m.description);
  const image = escapeHtml(m.image);
  const alt = escapeHtml(m.imageAlt || m.title);
  const url = escapeHtml(m.url);
  const isDefaultImage = m.image === DEFAULT_IMAGE;

  let out = String(html);
  out = setTag(out, /<title>[^<]*<\/title>/, `<title>${title}</title>`);
  out = setTag(out, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${desc}" />`);
  out = setTag(out, /<meta name="robots" content="[^"]*" \/>/,
    `<meta name="robots" content="${meta ? 'index,follow,max-image-preview:large,max-snippet:-1' : 'noindex,nofollow'}" />`);
  out = setTag(out, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`);
  out = out.replace(/<link rel="alternate" hreflang="(hu|x-default)" href="[^"]*" \/>/g,
    `<link rel="alternate" hreflang="$1" href="${url}" />`);
  out = setTag(out, /<meta property="og:type" content="[^"]*" \/>/, `<meta property="og:type" content="${escapeHtml(m.type)}" />`);
  out = setTag(out, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${title}" />`);
  out = setTag(out, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${desc}" />`);
  out = setTag(out, /<meta property="og:image:alt" content="[^"]*" \/>/, `<meta property="og:image:alt" content="${alt}" />`);
  out = setTag(out, /<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`);
  out = setTag(out, /<meta property="og:image" content="[^"]*" \/>/, `<meta property="og:image" content="${image}" />`);
  out = setTag(out, /<meta property="og:image:secure_url" content="[^"]*" \/>/, `<meta property="og:image:secure_url" content="${image}" />`);
  // A kép mérete/típusa csak az alapértelmezett 1200×630-as képnél
  // ismert; tartalomképnél a régi érték félrevezető lenne.
  if (isDefaultImage) {
    out = setTag(out, /<meta property="og:image:width" content="[^"]*" \/>/, '<meta property="og:image:width" content="1200" />');
    out = setTag(out, /<meta property="og:image:height" content="[^"]*" \/>/, '<meta property="og:image:height" content="630" />');
    out = setTag(out, /<meta property="og:image:type" content="[^"]*" \/>/, '<meta property="og:image:type" content="image/jpeg" />');
  } else {
    out = out
      .replace(/\s*<meta property="og:image:width" content="[^"]*" \/>/, '')
      .replace(/\s*<meta property="og:image:height" content="[^"]*" \/>/, '')
      .replace(/\s*<meta property="og:image:type" content="[^"]*" \/>/, '');
  }
  out = setTag(out, /<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${title}" />`);
  out = setTag(out, /<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${desc}" />`);
  out = setTag(out, /<meta name="twitter:image" content="[^"]*" \/>/, `<meta name="twitter:image" content="${image}" />`);
  out = setTag(out, /<meta name="twitter:image:alt" content="[^"]*" \/>/, `<meta name="twitter:image:alt" content="${alt}" />`);
  if (meta?.jsonLd) {
    const ld = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');
    const tag = `<script type="application/ld+json" data-piac-detail="1">${ld}</script>`;
    out = out.includes('</head>') ? out.replace('</head>', `    ${tag}\n  </head>`) : `${out}\n${tag}`;
  }
  if (meta?.price) {
    const priceTags = [
      `<meta property="product:price:amount" content="${meta.price}" />`,
      '<meta property="product:price:currency" content="HUF" />',
      `<meta property="og:price:amount" content="${meta.price}" />`,
      '<meta property="og:price:currency" content="HUF" />',
    ].join('\n    ');
    out = out.includes('</head>') ? out.replace('</head>', `    ${priceTags}\n  </head>`) : `${out}\n${priceTags}`;
  }
  return out;
}
