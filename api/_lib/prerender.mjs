/**
 * Szerveroldali tartalom (prerender) kereső-/megosztó-crawlereknek.
 *
 * A PiacPro SPA: JavaScript nélkül csak az index.html rövid boot-szövege
 * látszik, ezért a Google/Bing és a megosztó-crawlerek nem látták a
 * listaoldalak és a főoldal tartalmát (a részletezők OG-metáját az
 * ogMeta.mjs már adta, body nélkül). Ezt a modult az api/og-preview.js
 * hívja, amelyet a vercel.json kizárólag crawler User-Agent esetén
 * irányít a nyilvános útvonalakra. Valódi látogató változatlanul az
 * index.html-t kapja; crawlernél ugyanaz az index.html megy ki, csak a
 * <head> metaadatai oldalspecifikusak és a #root boot-szövege helyett
 * valódi, látható tartalom (cím, leírás, navigáció, nyilvános tételek
 * linkekkel) szerepel — JS-t futtató crawlernél az SPA ezt felülírja.
 *
 * Cloaking-ellenes szabály: csak olyan tartalom kerülhet ide, amit a
 * vendég látogató is lát az adott oldalon (ugyanazok a címek/leírások,
 * mint a src/lib/seo.ts SEO_PAGES-ben, ugyanazok a nyilvános sorok,
 * mint a listaoldalakon). Adatforrás: Supabase REST anon kulccsal
 * (RLS = vendég láthatóság), ezen felül explicit nyilvános kritérium
 * minden lekérdezésben ÉS kliensoldali újraszűrés (status/moderation
 * active, nem lejárt, termelő aktív, vállalkozás aktív+ jóváhagyott),
 * a sitemap.mjs / ogMeta.mjs mintájára. Tesztadat (src/lib/testData.ts
 * jelölései) listából és részletezőből is kimarad. Kapcsolati adat
 * (telefon/e-mail) sosem kérünk le. Minden dinamikus szöveg HTML-
 * escape-elve kerül ki.
 *
 * Hiba esetén: egy-egy lista lekérdezési hibája csak azt a szakaszt
 * hagyja üresen (a cím/leírás/navigáció akkor is igaz tartalom);
 * váratlan hiba esetén a hívó az eredeti index.html-t adja vissza.
 */
import {
  BASE_URL, DEFAULT_IMAGE, DEFAULT_TITLE,
  buildShareMeta, cleanText, escapeHtml, fetchShareDetail, formatFt,
  isPublicJob, parseSharePath, safeImageUrl,
} from './ogMeta.mjs';

/** Főoldali leírás: az index.html / src/lib/seo.ts DEFAULT_DESC értéke. */
const HOME_DESC =
  'PiacPro – reklámmentes magyar közösségi piactér. Adj el, vegyél, licitálj, keress munkát, találj helyi termelőt, szakembert és közösségi segítséget a közeledben. Ingyenes hirdetésfeladás.';

/**
 * Lista-/statikus oldalak címe és leírása: szó szerint a src/lib/seo.ts
 * SEO_PAGES értékei, hogy a crawler és a látogató ugyanazt lássa.
 * A h1 a látható oldalfejléchez igazodik, ahol az eltér a title-től.
 */
const PAGES = {
  home: { path: '/', h1: 'PiacPro – magyar közösségi piactér', title: null, description: HOME_DESC },
  search: {
    path: '/search', h1: 'Hirdetések', title: 'Hirdetések',
    description: 'Használt és új termékek a közeledben: elektronika, bútor, ruha, autó és sok más, reklám nélkül – PiacPro hirdetések.',
  },
  auctions: {
    path: '/auctions', h1: 'Aukciók', title: 'Aukciók',
    description: 'Online aukciók Magyarországon, reklám nélkül. Licitálj helyi eladók termékeire – PiacPro Aukciók.',
  },
  jobs: {
    path: '/jobs', h1: 'Munka, ami közel van hozzád', title: 'Álláskeresés és álláshirdetések',
    description: 'Keress munkát vagy hirdess meg állásokat Magyarországon. Teljes és részmunkaidős állások, távmunka lehetőségek, fizikai és szellemi munkák – PiacPro Állások.',
  },
  producers: {
    path: '/producers', h1: 'Helyi termelők', title: 'Helyi termelők',
    description: 'Írj közvetlenül a termelőnek! Friss zöldség, tejtermék, méz, tojás – helyi gazdáktól PiacPrón.',
  },
  businesses: {
    path: '/helyi-vallalkozasok', h1: 'Helyi vállalkozások', title: 'Helyi vállalkozások',
    description: 'Fedezz fel helyi szolgáltatókat, kézműveseket és vállalkozásokat a környékeden, és írj nekik üzenetet – PiacPro.',
  },
  how: {
    path: '/hogyan-mukodik', h1: 'Hogyan működik a PiacPro?', title: 'Hogyan működik?',
    description: 'Használati útmutató: hirdetések, aukciók, állások, vállalkozások, termelők és üzenetek — lépésről lépésre.',
  },
  rules: {
    path: '/rules', h1: 'Felhasználási szabályzat', title: 'Felhasználási szabályzat',
    description: 'A PiacPro felhasználási feltételei és közösségi szabályai: hirdetések, aukciók, állások, üzenetek és moderáció.',
  },
  privacy: {
    path: '/adatvedelem', h1: 'Adatvédelem', title: 'Adatvédelem',
    description: 'A PiacPro adatkezelési tájékoztatója: milyen adatokat kezelünk, miért, és milyen jogaid vannak.',
  },
  // A leírás a BusinessHubPage saját useSEO-értéke (a látogató ezt
  // kapja), nem a seo.ts hosszabb businessHub változata.
  businessHub: {
    path: '/uzleti', h1: 'Üzleti központ', title: 'Vállalkozások',
    description: 'Termelői profil vagy helyi vállalkozás — válaszd ki, melyik illik hozzád.',
  },
  ideaWall: {
    path: '/otletfal', h1: 'Ötletfal', title: 'Ötletfal',
    description: 'Mondd el, mit fejlesszünk a PiacPrón – közösségi ötletek és visszajelzések egy helyen.',
  },
  safety: {
    path: '/biztonsag', h1: 'Biztonsági tippek csalás ellen', title: 'Biztonsági tippek',
    description: 'Csalás elleni tippek a PiacPrón: előreutalás, külső link, kód, személyes átvétel, jelentés, képengedély és önéletrajz.',
  },
};

const STATIC_KINDS = {
  '/': 'home',
  '/search': 'search',
  '/auctions': 'auctions',
  '/jobs': 'jobs',
  '/producers': 'producers',
  '/helyi-vallalkozasok': 'businesses',
  '/hogyan-mukodik': 'how',
  '/rules': 'rules',
  '/adatvedelem': 'privacy',
  '/uzleti': 'businessHub',
  '/otletfal': 'ideaWall',
  '/biztonsag': 'safety',
};

const NAV_LINKS = [
  ['/', 'Főoldal'],
  ['/search', 'Hirdetések'],
  ['/auctions', 'Aukciók'],
  ['/jobs', 'Állások'],
  ['/producers', 'Termelők'],
  ['/helyi-vallalkozasok', 'Vállalkozások'],
  ['/otletfal', 'Ötletfal'],
  ['/hogyan-mukodik', 'Hogyan működik?'],
  ['/biztonsag', 'Biztonsági tippek'],
];

/** Prerenderelhető útvonal felismerése; másra null (régi viselkedés). */
export function parsePrerenderPath(pathname) {
  const path = String(pathname || '').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (STATIC_KINDS[path]) return { kind: STATIC_KINDS[path], path };
  const detail = parseSharePath(path);
  if (detail) return { kind: 'detail', detailKind: detail.kind, id: detail.id, path };
  return null;
}

/** Tesztadat-jelölések: a src/lib/testData.ts mintáinak másolata. */
const TEST_MARKERS = [
  /teszt[-_ ]?e2e/i,
  /e2e[-_ ]?teszt/i,
  /\[teszt\]/i,
  /^\s*teszt\s*[:\-–]/i,
  /\btesztadat\b/i,
  /\bteszt\s+(hirdetés|aukció|állás|termelő|vállalkozás|felhasználó)\b/i,
  /\btest\s+(listing|auction|job|data)\b/i,
];

export function isTestDataText(value) {
  if (!value) return false;
  return TEST_MARKERS.some((re) => re.test(String(value)));
}

function isTestDataRecord(row) {
  if (!row) return false;
  return [row.title, row.name, row.company].some(isTestDataText);
}

/* ---------- Supabase REST (anon, csak nyilvános sorok) ---------- */

async function fetchRows(fetchImpl, supabaseUrl, anonKey, query) {
  if (!supabaseUrl || !anonKey) return [];
  try {
    const res = await fetchImpl(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${query}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
    });
    if (!res.ok) return [];
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

const LISTING_SELECT =
  'id,title,description,price,location,settlement,images,status,moderation_status,listing_type,delivery_options,created_at';
// A keresőoldal alapnézete: sima + közösségi hirdetések (aukció külön oldalon).
const SEARCH_TYPES = 'regular,free,swap,help,lost,event,wanted';

function isPublicListListing(row) {
  return row?.status === 'active' && row?.moderation_status === 'active' && !isTestDataRecord(row);
}

async function fetchListings(ctx, { auction = false, limit = 50, q = '' } = {}) {
  const params = [
    `select=${LISTING_SELECT}`,
    'status=eq.active',
    'moderation_status=eq.active',
    auction ? 'listing_type=eq.auction' : `listing_type=in.(${SEARCH_TYPES})`,
  ];
  const term = String(q || '').replace(/[%_,()*\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (term) {
    params.push(`or=${encodeURIComponent(`(title.ilike.*${term}*,description.ilike.*${term}*)`)}`);
  }
  params.push('order=created_at.desc,id.asc', `limit=${limit}`);
  const rows = (await fetchRows(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey, `listings?${params.join('&')}`))
    .filter(isPublicListListing);
  if (!auction || rows.length === 0) return rows;
  // Jelenlegi licitár az auctions táblából; lezárt aukció nem kerül listába
  // (az aukcióoldal alapnézete az aktív fül). Időzítő-szemantika:
  // src/lib/closedVisibility.ts — óra csak az első licittel indul.
  const ids = rows.map((r) => r.id).filter(Boolean);
  const auctions = await fetchRows(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey,
    `auctions?select=id,listing_id,current_price,ends_at,status,bid_count,timer_started&listing_id=in.(${ids.map(encodeURIComponent).join(',')})&limit=${ids.length}`);
  const byListing = new Map(auctions.map((a) => [a.listing_id, a]));
  const now = Date.now();
  return rows
    .map((row) => ({ ...row, auction: byListing.get(row.id) || null }))
    .filter((row) => {
      const a = row.auction;
      if (!a) return true;
      if (['sold', 'ended', 'cancelled'].includes(a.status)) return false;
      if (a.timer_started && a.ends_at && Date.parse(a.ends_at) <= now) return false;
      return true;
    });
}

const JOB_SELECT =
  'id,title,company,description,location,salary_min,salary_max,remote,type,category,status,moderation_status,expires_at,created_at';
const SEEKER_SELECT =
  'id,title,description,location,expected_salary_min,expected_salary_max,remote,type,category,status,moderation_status,expires_at,created_at';

async function fetchJobs(ctx, { seeker = false, limit = 50 } = {}) {
  const nowIso = new Date().toISOString();
  const query = `${seeker ? 'job_seeker_ads' : 'jobs'}?select=${seeker ? SEEKER_SELECT : JOB_SELECT}`
    + `&status=eq.active&moderation_status=eq.active`
    + `&or=${encodeURIComponent(`(expires_at.is.null,expires_at.gt.${nowIso})`)}`
    + `&order=created_at.desc,id.asc&limit=${limit}`;
  const rows = await fetchRows(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey, query);
  // Kliensoldali újraszűrés a kanonikus nyilvános kritériummal
  // (src/lib/publicCounts.ts): aktív + aktív moderálás + nem lejárt.
  return rows.filter((row) => isPublicJob(row) && row.moderation_status === 'active' && !isTestDataRecord(row));
}

async function fetchProducers(ctx, limit = 50) {
  const rows = await fetchRows(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey,
    `producers?select=id,name,slug,bio,location,categories,is_active,created_at&is_active=eq.true&order=created_at.desc,id.asc&limit=${limit}`);
  return rows.filter((row) => row?.is_active !== false && !isTestDataRecord(row));
}

async function fetchBusinesses(ctx, limit = 50) {
  const rows = await fetchRows(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey,
    `local_businesses?select=id,name,slug,tagline,description,location,categories,is_active,is_approved,created_at&is_active=eq.true&is_approved=eq.true&order=created_at.desc,id.asc&limit=${limit}`);
  return rows.filter((row) => row?.is_active !== false && row?.is_approved !== false && !isTestDataRecord(row));
}

/** Mint fetchRows, de hiba esetén null, hogy tartalék lekérdezés jöhessen. */
async function fetchRowsOrNull(fetchImpl, supabaseUrl, anonKey, query) {
  if (!supabaseUrl || !anonKey) return [];
  try {
    const res = await fetchImpl(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${query}`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}

/**
 * Nyilvános ötletek az Ötletfalra. Csak „Tervezve”/„Megvalósult”
 * állapot nyilvános (src/lib/ideaWall.ts PUBLIC_IDEA_STATUSES); az
 * „Új”/„Vizsgáljuk”/elutasított ötletet csak a beküldője látja, ezért
 * crawlernek sem mehet ki. A lekérdezési fokozatok a kliens
 * loadIdeas() tartalékait követik, kliensoldali újraszűréssel.
 */
const PUBLIC_IDEA_STATUSES = ['planned', 'done'];
const IDEA_STATUS_LABEL = { planned: 'Tervezve', done: 'Megvalósult' };

async function fetchIdeas(ctx, limit = 50) {
  const statusFilter = `status=in.(${PUBLIC_IDEA_STATUSES.join(',')})`;
  const tiers = [
    `feedback?select=id,message,status,votes,created_at,merged_into_id,category,type&category=eq.idea&type=eq.idea&${statusFilter}&merged_into_id=is.null&order=votes.desc,created_at.desc&limit=${limit}`,
    `feedback?select=id,message,status,votes,created_at&category=eq.idea&${statusFilter}&order=votes.desc,created_at.desc&limit=${limit}`,
    `feedback?select=id,message,status,created_at&type=eq.idea&${statusFilter}&order=created_at.desc&limit=${limit}`,
  ];
  for (const query of tiers) {
    const rows = await fetchRowsOrNull(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey, query);
    if (rows === null) continue;
    return rows
      .filter((row) => row?.id && row.message
        && PUBLIC_IDEA_STATUSES.includes(row.status)
        && !row.merged_into_id
        && (row.category == null || row.category === 'idea')
        && (row.type == null || row.type === 'idea')
        && !isTestDataText(row.message))
      .sort((a, b) => (Number(b.votes ?? 0) - Number(a.votes ?? 0))
        || (Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0)));
  }
  return [];
}

/* ---------- HTML-építés (minden dinamikus szöveg escape-elve) ---------- */

function navHtml() {
  const links = NAV_LINKS.map(([href, label]) => `<a href="${href}">${escapeHtml(label)}</a>`).join(' · ');
  return `<nav aria-label="Fő navigáció">${links}</nav>`;
}

function pageShell({ h1, intro, sections = [] }) {
  const body = sections.filter(Boolean).join('\n');
  return `<main data-piac-prerender="true" style="font-family:Georgia,serif;max-width:56rem;margin:0 auto;padding:2rem 1rem;color:#211d1a;background:#f7f1e7;box-sizing:border-box">`
    + `<p style="font-size:1.4rem;font-weight:700;margin:0 0 .5rem"><a href="/">PiacPro</a></p>`
    + `${navHtml()}`
    + `<h1>${escapeHtml(h1)}</h1>`
    + (intro ? `<p>${escapeHtml(intro)}</p>` : '')
    + (body ? `\n${body}` : '')
    + `<footer>${navHtml()}<p>PiacPro – reklámmentes magyar közösségi piactér: hirdetések, aukciók, állások, helyi termelők és vállalkozások.</p></footer>`
    + `</main>`;
}

function listSection(heading, itemsHtml) {
  if (!itemsHtml) return '';
  return `<section><h2>${escapeHtml(heading)}</h2><ul>${itemsHtml}</ul></section>`;
}

function itemHtml(href, title, metaParts, description) {
  const meta = metaParts.filter(Boolean).join(' · ');
  const desc = cleanText(description, 180);
  return `<li><a href="${escapeHtml(href)}"><strong>${escapeHtml(cleanText(title, 150))}</strong></a>`
    + (meta ? ` <span>${escapeHtml(meta)}</span>` : '')
    + (desc ? `<p>${escapeHtml(desc)}</p>` : '')
    + `</li>`;
}

function listingPrice(row) {
  if (row.listing_type === 'free') return 'Ingyenes';
  return formatFt(row.auction?.current_price ?? row.price) || 'Ár egyeztetés';
}

function listingItems(rows, auction = false) {
  return rows.map((row) => itemHtml(
    `${auction ? '/auction' : '/listing'}/${encodeURIComponent(row.id)}`,
    row.title,
    [listingPrice(row), row.settlement || row.location],
    row.description,
  )).join('');
}

function salaryRange(min, max) {
  const lo = formatFt(min);
  const hi = formatFt(max);
  if (lo && hi && lo !== hi) return `${lo} – ${hi}`;
  return lo || hi;
}

function jobItems(rows) {
  return rows.map((row) => itemHtml(
    `/jobs/${encodeURIComponent(row.id)}`,
    row.title,
    [row.company, row.location, salaryRange(row.salary_min, row.salary_max), row.remote ? 'Távmunka' : null],
    row.description,
  )).join('');
}

function seekerItems(rows) {
  return rows.map((row) => itemHtml(
    `/jobs/seeker/${encodeURIComponent(row.id)}`,
    row.title,
    [row.location, salaryRange(row.expected_salary_min, row.expected_salary_max), row.remote ? 'Távmunka' : null],
    row.description,
  )).join('');
}

function categoriesText(categories) {
  return Array.isArray(categories) ? categories.filter(Boolean).join(', ') : '';
}

function producerItems(rows) {
  return rows.map((row) => itemHtml(
    `/producers/${encodeURIComponent(row.id)}`,
    row.name,
    [row.location, categoriesText(row.categories)],
    row.bio,
  )).join('');
}

function businessItems(rows) {
  return rows.map((row) => itemHtml(
    `/helyi-vallalkozasok/${encodeURIComponent(row.slug || row.id)}`,
    row.name,
    [row.tagline, row.location, categoriesText(row.categories)],
    row.description,
  )).join('');
}

function staticMeta(page) {
  return {
    title: page.title ? `${page.title} | PiacPro` : DEFAULT_TITLE,
    description: page.description,
    image: DEFAULT_IMAGE,
    imageAlt: 'PiacPro – A magyarok piactere',
    url: `${BASE_URL}${page.path === '/' ? '/' : page.path}`,
    type: 'website',
    price: null,
    jsonLd: null,
  };
}

/* Statikus oldalak látható tartalma. Forrás: src/lib/guideContent.ts
   (útmutató+GYIK) és src/pages/RulesPage.tsx (fejezetcímek). Ha ott
   változik a szöveg, itt is frissíteni kell — különben a crawler
   mást látna, mint a látogató. */
const GUIDE_TOPICS = [
  ['Hirdetés feladása és vásárlás', 'Fotó, ár, üzenet, személyes átvétel. Pénz nem megy át a PiacPrón.', [
    ['Fotózz világosban', 'Tölts fel valódi fotót a tárgyról, hibával együtt. A borítókép legyen az első.'],
    ['Add meg az árat és a települést', 'Válaszd ki a típust és kategóriát. Csak a típushoz tartozó mezőket kell kitöltened.'],
    ['Beszéljetek üzenetben', 'A vevő szándék gombbal is írhat: megnézné, árajánlatot tesz vagy időpontot javasol.'],
    ['Vedd át személyesen', 'Nyilvános helyen találkozzatok, nézd meg a terméket, és csak utána fizess.'],
    ['Zárjátok le és értékeljetek', 'Eladás után jelöld eladottnak. Az értékelés és a rang bizalmat épít.'],
  ]],
  ['Állás és álláskeresés', 'Munkaadó és munkavállaló közvetlenül, kereshető kategóriákkal.', [
    ['Válaszd ki a munkakört', '121 álláskategóriából választhatsz, például targoncavezető vagy raktáros.'],
    ['Írd le őszintén a feltételeket', 'Bér vagy bérsáv nem kötelező, de bizalmat épít. Add meg a műszakot, munkaidőt és települést.'],
    ['Jelentkezz üzenetben önéletrajzzal', 'Önéletrajz csak állásos beszélgetésben csatolható, nem nyilvános.'],
    ['Kövesd az állapotot', 'Látszik, ha a jelentkezést megnézték, válaszoltak, elfogadták vagy nem választottak.'],
    ['Siker után értékelj', 'Az elfogadott jelentkező értékelése számít. A hirdetés több ember felvételekor is maradhat.'],
  ]],
  ['Termelő és rendelés', 'Helyi termelő profilja, termékei, kosár és személyes átadás.', [
    ['Kérj termelői jogot', 'A profil jóváhagyás után jelenik meg, hogy valódi termelők legyenek az oldalon.'],
    ['Töltsd fel a termékeket', 'Ár, készlet, szezon és átvételi idő is megadható, például „tojás pénteken”.'],
    ['A vevő kosárból rendel', 'A rendelés üzenetben érkezik. Elfogadáskor a készlet csökken.'],
    ['Adjátok át személyesen', 'Állapot látszik mindkét oldalon: elküldve, elfogadva, átadva.'],
    ['Oszd meg a profilodat', 'Megosztás és QR kód segít, hogy saját vevőid is megtaláljanak.'],
  ]],
  ['Aukció és licitálás', 'Település és átvételi mód előre látszik, hogy csak arra licitálj, amit át is tudsz venni.', [
    ['Nézd meg, hol van a termék', 'Minden aukción látszik a település és az átvételi mód: személyes átvétel, posta, futár vagy csomagautomata.'],
    ['Szűrj távolságra és átvételre', 'Település, távolság és átvételi mód szerint is szűrhetsz, így nem licitálsz véletlenül távoli, csak személyesen átvehető termékre.'],
    ['Licitálj', 'Az első licit indítja a visszaszámlálást. Maximumot is megadhatsz, a rendszer csak a vezetéshez szükséges lépést teszi meg.'],
    ['Figyeld a lezárást', 'Utolsó percekben érkező licit hosszabbíthatja a határidőt. A lezárult aukciók külön fülön látszanak.'],
    ['Egyeztess a nyertessel', 'Lezárás után üzenetben egyeztetitek az átadást. A pénz nem megy át a PiacPrón.'],
  ]],
  ['Vállalkozás és szakember', 'Helyi szolgáltatók bemutatkozása referenciával, reklám nélkül.', [
    ['Kérj vállalkozói jogot', 'A profil jóváhagyás után jelenik meg, a termelői jogtól külön.'],
    ['Mutasd be a szolgáltatásod', 'Szolgáltatás, referencia, nyitvatartás és weboldal is megadható a profilon.'],
    ['Légy megtalálható helyben', 'A környékbeliek település és kategória szerint kereshetnek szakembert.'],
    ['Beszéljetek üzenetben', 'Az érdeklődő üzenetben kérhet részleteket és egyeztethet veled.'],
    ['Gyűjts értékelést', 'Az elvégzett munka utáni értékelés bizalmat épít a következő ügyfélnek.'],
  ]],
  ['Segítség és csere', 'Ingyen elvihető, csere, keresek és segítség — nem csak adásvétel.', [
    ['Válaszd ki a típust', 'Ingyen elvihető, csere, keresek, segítségkérés, elveszett–talált vagy helyi esemény is feladható.'],
    ['Írd le röviden és őszintén', 'Településsel és valódi fotóval könnyebben találnak rád a környékbeliek.'],
    ['Beszéljetek üzenetben', 'Átvételt és időpontot üzenetben egyeztetitek, személyesen.'],
    ['Zárd le sikerrel', 'Egy gombbal jelezheted: elvitték, elcseréltük, megtaláltam vagy megoldódott.'],
    ['Mondd el az ötleted', 'Az Ötletfalon elmondhatod, mit fejlesszünk, és szavazhatsz a jó ötletekre. Ötleted „Új”/„Vizsgáljuk” állapotban csak te látod, „Tervezve” állapotban lesz nyilvános.'],
  ]],
];

const FAQ_ITEMS = [
  ['Hogyan adok fel hirdetést?', 'Bejelentkezés után a Hirdetés feladása gombbal. Fotó és rövid leírás kell, a típushoz tartozó mezőket töltöd ki.'],
  ['Van online fizetés a PiacPrón?', 'Nincs. Átvételt és fizetést üzenetben egyeztetitek. Ismeretlennek ne utalj előre.'],
  ['Hogyan működik az aukció és az automatikus licit?', 'Megadhatod a maximumodat, a rendszer csak a vezetéshez szükséges lépést teszi meg. A visszaszámlálás az első licittel indul: az első licit határideje az indítástól számított választott időtartam (1, 6, 24, 48 vagy 72 óra), és a lezárás az első licittől számított ugyanennyi idő. Utolsó 2 percben érkező licit a határidőt 2 perccel hosszabbítja, legfeljebb 30 alkalommal.'],
  ['Mi történik az elkelt hirdetéssel?', 'Elkelt jelöléssel 24 óráig látszik, utána a profilod Piszkozatok részéből újra közzéteheted.'],
  ['Hogyan zárok le közösségi hirdetést?', 'A saját hirdetéseden egy gombbal: Elvitték, Elcseréltük, Megtaláltam, Megoldódott, Megkerült vagy Lezajlott. A siker 24 óráig látszik.'],
  ['Hogyan működik a helyi esemény és az Ott leszek?', 'Eseménynél kezdési időt és helyszínt adsz meg. Mások az Ott leszek gombbal jelezhetnek, a résztvevők száma látszik, a nevük nem.'],
  ['Mit jelent a sürgős segítség jelölés?', 'Segítségkérésnél kérheted, moderátor hagyja jóvá, hetente legfeljebb egyszer. Így nem lehet vele visszaélni.'],
  ['Hogyan jelentkezem állásra önéletrajzzal?', 'Az állás oldalán üzenetet indítasz, és az állásos beszélgetésben csatolhatod az önéletrajzodat PDF, DOC vagy DOCX formátumban.'],
  ['Kötelező bért írni az álláshirdetésbe?', 'Nem kötelező, de ajánlott: bér vagy bérsáv megadása bizalmat épít és több jelentkezőt hozhat.'],
  ['Eltűnik az álláshirdetés egy ember felvétele után?', 'Nem. Több embert is fel lehet venni, a hirdetést a munkaadó zárja le, amikor betelt.'],
  ['Mi a különbség termelő és vállalkozás között?', 'Termelő terméket készít vagy termel, kosárral és rendeléssel. Vállalkozás szolgáltatást ad, referenciával, nyitvatartással és weboldallal.'],
  ['Hogyan lesz termelői vagy vállalkozói profilom?', 'Jogot igényelsz az oldalon, jóváhagyás után készítheted el a profilt. Ez a bizalom miatt van.'],
  ['Hogyan rendelek termelőtől?', 'Kosárba teszed a terméket és elküldöd a rendelést. A termelő elfogadja, átadás személyesen történik.'],
  ['Küldhetek képet üzenetben?', 'Csak a partnered engedélyével. Előbb fotóküldési kérést küldesz, egy engedély egy képre szól.'],
  ['Mit tegyek gyanús hirdetésnél?', 'Ne utalj előre, ne kattints külső linkre, és használd a Jelentés gombot. Részletek a Biztonsági tippek oldalon.'],
  ['Hol találom az üzeneteimet?', 'A fejléc Üzenetek pontjában és a lebegő üzenetpanelben ugyanazok a beszélgetések látszanak.'],
  ['Be tudok lépni Google fiókkal?', 'Igen, ha választod. Jelszavadat sosem látjuk, első belépéskor a szabályzatot és a 18 éves korhatárt nálunk is el kell fogadnod.'],
  ['Nem érkezett meg a regisztrációs e-mail, mit tegyek?', 'Nézd meg a spam és Promóciók mappát. A levelet ertesites@piacpro.hu feladóval küldjük.'],
  ['Hogyan törlöm a fiókomat?', 'A Profil oldal Adataid és fiókod részében kezdeményezheted az adatletöltést és a fióktörlést.'],
];

const RULES_SECTIONS = [
  'Regisztráció és fiókhasználat', 'A PiacPro szerepe', 'Hirdetések szabályai', 'Aukciók',
  'Termelők', 'Álláshirdetések és munkakeresők', 'Üzenetküldés és chat',
  'Értékelési és tranzakciós rendszer', 'Rangrendszer és szintek', 'Biztonságos kereskedelem',
  'Tiltott tevékenységek', 'Moderáció és szankciók', 'Adatvédelem és kapcsolat',
];

const PRIVACY_SECTIONS = [
  'Milyen adatokat kezelünk?', 'Miért kezeljük az adatokat?', 'Mi látható mások számára?',
  'Az adatkezelés jogalapja és időtartama', 'Adatfeldolgozók és tárhely',
  'Sütik és helyi tárolás', 'Értesítések (e-mail és push)', 'Jogaid és kapcsolat',
];

function howSections() {
  const topics = GUIDE_TOPICS.map(([title, intro, steps]) =>
    `<section><h2>${escapeHtml(title)}</h2><p>${escapeHtml(intro)}</p><ol>`
    + steps.map(([stepTitle, text]) => `<li><strong>${escapeHtml(stepTitle)}</strong> ${escapeHtml(text)}</li>`).join('')
    + `</ol></section>`).join('\n');
  const faq = `<section><h2>Gyakori kérdések</h2>`
    + FAQ_ITEMS.map(([q, a]) => `<h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p>`).join('')
    + `</section>`;
  return [topics, faq];
}

function legalSections(titles) {
  return [`<nav aria-label="Tartalomjegyzék"><h2>Tartalomjegyzék</h2><ol>`
    + titles.map((title, i) => `<li>${i + 1}. ${escapeHtml(title)}</li>`).join('')
    + `</ol></nav>`];
}

/* Üzleti központ látható tartalma. Forrás: src/pages/BusinessHubPage.tsx
   (alcím, bevezető és BUSINESS_OPTIONS). Ha ott változik, itt is. */
const BUSINESS_HUB_OPTIONS = [
  ['/helyi-vallalkozasok', 'Helyi vállalkozások böngészése',
    'Keresd meg a környékbeli szolgáltatókat és kézműveseket, és írj nekik üzenetet.', 'Vállalkozások megtekintése'],
  ['/producers/apply', 'Termelő vagyok',
    'Friss termék, kosár, rendelés üzenetben — helyi vásárlóknak.', 'Termelői regisztráció'],
  ['/vallalkozas-regisztracio', 'Helyi szolgáltató vagyok',
    'Vállalkozás profil, elérhetőség, üzenetek — a környékeden.', 'Vállalkozás regisztráció'],
];

function businessHubSections() {
  const options = BUSINESS_HUB_OPTIONS.map(([href, title, desc, cta]) =>
    `<li><a href="${href}"><strong>${escapeHtml(title)}</strong></a><p>${escapeHtml(desc)}</p>`
    + `<p><a href="${href}">${escapeHtml(cta)}</a></p></li>`).join('');
  return [
    `<p>Válaszd ki, melyik modell illik hozzád</p>`,
    `<p>Böngéssz helyi vállalkozásokat, vagy regisztrálj termelőként, illetve helyi szolgáltatóként. A kapcsolatfelvétel üzenetben történik, online fizetés nincs a platformon.</p>`,
    `<section><h2>Lehetőségek</h2><ul>${options}</ul></section>`,
  ];
}

/* Biztonsági tippek látható tartalma. Forrás: src/pages/SafetyPage.tsx
   (bevezető és TIPS). Ha ott változik, itt is frissíteni kell. */
const SAFETY_TIPS = [
  ['Ne utalj előre ismeretlennek', 'Ha valaki előreutalást, foglalót, regisztrációs díjat, kriptót vagy ajándékkártyát kér, állj meg. Ez csalás jele lehet.'],
  ['Ne kattints külső linkre', 'Fizetési vagy futár-/szállítási linket a PiacPro nem küld üzenetben, és futárt sem rendel senki helyett. Aki ilyet küld, az nem a PiacPro — a beszélgetés maradjon az oldalon.'],
  ['Kódot soha ne adj meg', 'SMS, e-mail vagy banki kódot, jelszót senkinek ne küldj. A PiacPro ilyet nem kér.'],
  ['Személyes átvétel nyilvános helyen', 'Találkozzatok forgalmas, nyilvános helyen, nézd meg a terméket, és csak utána fizess.'],
  ['Használd a Jelentés gombot', 'Gyanús hirdetést, állást vagy üzenetet jelents. A csalásfigyelő is jelöl, de ember dönt.'],
  ['Kép csak engedéllyel', 'Chatben fotót csak a partnered engedélyével küldhetsz, egy engedély egy képre szól. Ez cserefelajánlásnál is véd.'],
  ['Önéletrajz csak álláschatben', 'Önéletrajzot csak álláshirdetésnél vagy álláskeresésnél indított beszélgetésben csatolj. Nem nyilvános, csak a résztvevők látják.'],
  ['Nézd meg a profilt', 'Értékelés, rang, sikerek és ellenőrzött jelvény segít, de egyik sem garancia. Új fióknál és túl olcsó árnál légy óvatos.'],
];

function safetySections() {
  return [
    `<p>A PiacPrón nincs online fizetés, pénzt nem kezelünk és futárt sem rendelünk: szállításnál az eladó adja fel maga a csomagot. A legbiztonságosabb a személyes átvétel és a beszélgetés az oldalon belül.</p>`,
    `<section><h2>Biztonsági tippek</h2>`
    + SAFETY_TIPS.map(([title, text]) => `<article><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p></article>`).join('')
    + `</section>`,
    `<p><a href="/hogyan-mukodik">Képes útmutató</a> · <a href="/rules">Szabályzat</a> · <a href="/adatvedelem">Adatvédelem</a></p>`,
  ];
}

/* Ötletfal bevezetője. Forrás: src/pages/IdeaWallPage.tsx fejléc. */
function ideaWallIntroSections() {
  return [
    `<p>Van egy ötleted? Szívesen fogadjuk!</p>`,
    `<p>Írd le, mitől lenne könnyebb, szebb vagy hasznosabb a PiacPro. Szavazz mások ötleteire is: egy felhasználó egy ötletre egyszer szavazhat, a szavazat visszavonható. Saját ötletedre nem szavazhatsz.</p>`,
    `<p>Ötleted „Új” vagy „Vizsgáljuk” állapotban csak te látod. Nyilvánosan akkor jelenik meg az Ötletfalon, ha „Tervezve” állapotot kap, később „Megvalósult” lehet.</p>`,
  ];
}

function ideaItems(rows) {
  return rows.map((row) => itemHtml(
    '/otletfal',
    row.message,
    [IDEA_STATUS_LABEL[row.status], `${Number(row.votes ?? 0)} szavazat`],
    '',
  )).join('');
}

/* ---------- Részletező body ---------- */

function paragraphs(text, max = 4000) {
  const clean = String(text ?? '').trim().slice(0, max);
  if (!clean) return '';
  return clean.split(/\n{2,}|\r\n{2,}/)
    .map((part) => `<p>${escapeHtml(part.trim()).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

function factsHtml(pairs) {
  const rows = pairs.filter(([, value]) => value).map(([label, value]) =>
    `<dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd>`).join('');
  return rows ? `<dl>${rows}</dl>` : '';
}

function imageHtml(url, alt) {
  const safe = safeImageUrl(url);
  if (!safe || safe === DEFAULT_IMAGE) return '';
  return `<p><img src="${escapeHtml(safe)}" alt="${escapeHtml(cleanText(alt, 150))}" loading="lazy" /></p>`;
}

function firstImage(images) {
  if (Array.isArray(images)) return images.find((i) => typeof i === 'string' && i.trim());
  return typeof images === 'string' ? images : undefined;
}

const JOB_TYPE_LABELS = {
  teljes: 'Teljes munkaidő', reszmunka: 'Részmunkaidő', szabaduszo: 'Szabadúszó',
  gyakorlat: 'Gyakorlat', diak: 'Diákmunka', nyugdijas: 'Nyugdíjasoknak is',
};

async function detailSections(ctx, detailKind, row, auction) {
  switch (detailKind) {
    case 'listing':
    case 'auction': {
      const closed = row.status === 'sold' ? 'Elkelt' : row.status === 'ended' ? 'Lezárult' : null;
      const price = listingPrice({ ...row, auction });
      return [
        imageHtml(firstImage(row.images), row.title),
        factsHtml([
          [detailKind === 'auction' ? 'Jelenlegi ár' : 'Ár', price],
          ['Település', row.settlement || row.location],
          ['Állapot', closed],
          ['Átvétel', Array.isArray(row.delivery_options) ? row.delivery_options.join(', ') : null],
        ]),
        paragraphs(row.description),
        `<p><a href="${detailKind === 'auction' ? '/auctions' : '/search'}">${detailKind === 'auction' ? 'További aukciók' : 'További hirdetések'}</a></p>`,
      ];
    }
    case 'job':
      return [
        imageHtml(row.cover_url || row.logo_url, row.title),
        factsHtml([
          ['Cég', row.company],
          ['Település', row.location],
          ['Fizetés', salaryRange(row.salary_min, row.salary_max)],
          ['Munkarend', JOB_TYPE_LABELS[row.type] || null],
          ['Távmunka', row.remote ? 'Igen' : null],
          ['Kategória', row.category],
        ]),
        paragraphs(row.description),
        `<p><a href="/jobs">További állások</a></p>`,
      ];
    case 'seeker':
      return [
        imageHtml(row.cover_url || row.photo_url, row.title),
        factsHtml([
          ['Település', row.location],
          ['Várható fizetés', salaryRange(row.expected_salary_min, row.expected_salary_max)],
          ['Munkarend', JOB_TYPE_LABELS[row.type] || null],
          ['Távmunka', row.remote ? 'Igen' : null],
          ['Kategória', row.category],
        ]),
        paragraphs(row.description),
        `<p><a href="/jobs">Állások és álláskeresők</a></p>`,
      ];
    case 'producer': {
      const products = (await fetchRows(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey,
        `producer_products?select=id,name,description,price,unit,is_available,created_at&producer_id=eq.${encodeURIComponent(row.id)}&order=created_at.desc,id.asc&limit=30`))
        .filter((p) => p?.name && !isTestDataText(p.name));
      return [
        imageHtml(row.cover_url || row.avatar_url, row.name),
        factsHtml([
          ['Település', row.location],
          ['Kategóriák', categoriesText(row.categories)],
        ]),
        paragraphs(row.bio),
        listSection('Termékek', products.map((p) => itemHtml(
          `/producers/${encodeURIComponent(row.id)}`,
          p.name,
          [[formatFt(p.price), p.unit].filter(Boolean).join(' / ') || null,
            p.is_available === false ? 'jelenleg nem elérhető' : null],
          p.description,
        )).join('')),
        `<p><a href="/producers">További helyi termelők</a></p>`,
      ];
    }
    case 'business': {
      const items = (await fetchRows(ctx.fetchImpl, ctx.supabaseUrl, ctx.anonKey,
        `local_business_items?select=id,name,description,price,unit,is_available,created_at&business_id=eq.${encodeURIComponent(row.id)}&order=created_at.desc,id.asc&limit=30`))
        .filter((p) => p?.name && !isTestDataText(p.name));
      return [
        imageHtml(row.cover_url || row.logo_url, row.name),
        factsHtml([
          ['Település', row.location],
          ['Kategóriák', categoriesText(row.categories)],
        ]),
        paragraphs(row.description),
        listSection('Szolgáltatások és termékek', items.map((p) => itemHtml(
          `/helyi-vallalkozasok/${encodeURIComponent(row.slug || row.id)}`,
          p.name,
          [[formatFt(p.price), p.unit].filter(Boolean).join(' / ') || null,
            p.is_available === false ? 'jelenleg nem elérhető' : null],
          p.description,
        )).join('')),
        `<p><a href="/helyi-vallalkozasok">További helyi vállalkozások</a></p>`,
      ];
    }
    default:
      return [];
  }
}

function detailH1(detailKind, row) {
  if (detailKind === 'producer' || detailKind === 'business') return row.name;
  if (detailKind === 'job' && row.company) return `${row.title} – ${row.company}`;
  if (detailKind === 'seeker') return `${row.title} – álláskereső`;
  return row.title;
}

/* ---------- Fő belépési pont ---------- */

/**
 * Útvonal -> { meta, bodyHtml, cacheControl } crawlernek, vagy null,
 * ha az útvonal nem nyilvános prerender-útvonal. meta=null esetén a
 * hívó noindex általános előnézetet ad (nem létező/nem nyilvános/
 * teszt részletező), a body pedig tartalom nélküli jelzés — kiszivárgás
 * nélkül, a korábbi og-preview viselkedéssel egyezően.
 */
export async function buildPrerenderPage(pathname, {
  fetchImpl = fetch, supabaseUrl, anonKey, query = {},
} = {}) {
  const parsed = parsePrerenderPath(pathname);
  if (!parsed) return null;
  const ctx = { fetchImpl, supabaseUrl, anonKey };
  const listCache = 'public, s-maxage=120, stale-while-revalidate=600';

  if (parsed.kind === 'detail') {
    const detail = await fetchShareDetail(parsed.path, ctx);
    const row = detail?.row;
    const meta = row && !isTestDataRecord(row)
      ? buildShareMeta(parsed.detailKind, row, parsed.path, { auction: detail.auction })
      : null;
    if (!meta) {
      return {
        meta: null,
        bodyHtml: pageShell({
          h1: 'Ez a tartalom nem található',
          intro: 'A keresett hirdetés, állás, termelő vagy vállalkozás már nem nyilvános, vagy a link hibás. Nézd meg a PiacPro nyilvános oldalait:',
        }),
        cacheControl: 'public, s-maxage=60, stale-while-revalidate=300',
      };
    }
    const sections = await detailSections(ctx, parsed.detailKind, row, detail.auction);
    return {
      meta,
      bodyHtml: pageShell({ h1: detailH1(parsed.detailKind, row), intro: '', sections }),
      cacheControl: listCache,
    };
  }

  const page = PAGES[parsed.kind];
  let sections = [];
  let h1 = page.h1;
  let cacheControl = listCache;

  switch (parsed.kind) {
    case 'home': {
      const [listings, auctions, jobs, producers, businesses] = await Promise.all([
        fetchListings(ctx, { limit: 12 }),
        fetchListings(ctx, { auction: true, limit: 12 }),
        fetchJobs(ctx, { limit: 10 }),
        fetchProducers(ctx, 10),
        fetchBusinesses(ctx, 10),
      ]);
      sections = [
        listSection('Legfrissebb hirdetések', listingItems(listings)),
        listSection('Aukciók', listingItems(auctions, true)),
        listSection('Állások', jobItems(jobs)),
        listSection('Helyi termelők', producerItems(producers)),
        listSection('Helyi vállalkozások', businessItems(businesses)),
      ];
      break;
    }
    case 'search': {
      const q = String(query.q || '').trim();
      if (q) h1 = `Hirdetések: ${cleanText(q, 80)}`;
      const listings = await fetchListings(ctx, { limit: 50, q });
      sections = [listSection(q ? 'Találatok' : 'Legfrissebb hirdetések', listingItems(listings))];
      break;
    }
    case 'auctions': {
      const auctions = await fetchListings(ctx, { auction: true, limit: 50 });
      sections = [listSection('Aktív aukciók', listingItems(auctions, true))];
      break;
    }
    case 'jobs': {
      const [jobs, seekers] = await Promise.all([
        fetchJobs(ctx, { limit: 50 }),
        fetchJobs(ctx, { seeker: true, limit: 20 }),
      ]);
      sections = [
        listSection('Álláshirdetések', jobItems(jobs)),
        listSection('Álláskeresők', seekerItems(seekers)),
      ];
      break;
    }
    case 'producers': {
      const producers = await fetchProducers(ctx, 50);
      sections = [listSection('Helyi termelők', producerItems(producers))];
      break;
    }
    case 'businesses': {
      const businesses = await fetchBusinesses(ctx, 50);
      sections = [listSection('Helyi vállalkozások', businessItems(businesses))];
      break;
    }
    case 'how':
      sections = howSections();
      cacheControl = 'public, s-maxage=3600, stale-while-revalidate=86400';
      break;
    case 'rules':
      sections = legalSections(RULES_SECTIONS);
      cacheControl = 'public, s-maxage=3600, stale-while-revalidate=86400';
      break;
    case 'privacy':
      sections = legalSections(PRIVACY_SECTIONS);
      cacheControl = 'public, s-maxage=3600, stale-while-revalidate=86400';
      break;
    case 'businessHub':
      sections = businessHubSections();
      cacheControl = 'public, s-maxage=3600, stale-while-revalidate=86400';
      break;
    case 'safety':
      sections = safetySections();
      cacheControl = 'public, s-maxage=3600, stale-while-revalidate=86400';
      break;
    case 'ideaWall': {
      const ideas = await fetchIdeas(ctx, 50);
      sections = [
        ...ideaWallIntroSections(),
        listSection('Nyilvános ötletek', ideaItems(ideas)),
      ];
      break;
    }
    default:
      break;
  }

  return {
    meta: staticMeta(page),
    bodyHtml: pageShell({ h1, intro: page.description, sections }),
    cacheControl,
  };
}

/**
 * Prerender body az index.html #root-jába, a boot-szöveg helyére.
 * A script-ek (boot.js, SPA bundle) változatlanok: JS-t futtató
 * crawlernél/böngészőben az SPA ugyanúgy betölt és felülírja a
 * root tartalmát, mint eddig a boot-szöveget.
 */
export function injectPrerenderBody(html, bodyHtml) {
  const source = String(html);
  const bootBlock = /<div id="root">[\s\S]*?(?=<script src="\/boot\.js">)/;
  if (bootBlock.test(source)) {
    return source.replace(bootBlock, `<div id="root">${bodyHtml}</div>\n    `);
  }
  if (source.includes('<div id="root">')) {
    return source.replace('<div id="root">', `<div id="root">${bodyHtml}`);
  }
  if (source.includes('</body>')) {
    return source.replace('</body>', `${bodyHtml}\n  </body>`);
  }
  return `${source}\n${bodyHtml}`;
}
