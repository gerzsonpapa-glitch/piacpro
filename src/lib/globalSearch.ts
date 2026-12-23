import { supabase } from './supabase';
import { COMMUNITY_TYPES } from './community';
import { CATEGORY_TREE, producerCategoryLabel } from './categoryTree';
import { JOB_CATEGORIES } from './utils';
import { publicListingOrFilter } from './closedVisibility';
import { applyPublicJobCriteria } from './publicCounts';

/**
 * Globális kereső (2026-12-19, Vörös kérése):
 * egy szó elég — „festő” → festő vállalkozók, állások, hirdetések;
 * „autó” → eladó autók, autószerelők, autós állások.
 * Ékezet nélkül és félig beírt szóval is működik, szinonima- és
 * kategória-egyezéssel, találatok csoportosítva.
 */

export type GlobalSearchGroup =
  | 'keyword' | 'listing' | 'community' | 'producer' | 'product'
  | 'business' | 'job' | 'seeker';

export interface GlobalSearchItem {
  id: string;
  group: GlobalSearchGroup;
  title: string;
  subtitle: string;
  href: string;
}

export const GLOBAL_SEARCH_GROUP_LABELS: Record<GlobalSearchGroup, string> = {
  keyword: 'Kulcsszavak és kategóriák',
  listing: 'Hirdetések',
  community: 'Közösségi',
  producer: 'Termelők',
  product: 'Termelői termékek',
  business: 'Vállalkozások és szakemberek',
  job: 'Állások',
  seeker: 'Álláskeresők',
};

export const GLOBAL_SEARCH_GROUP_ORDER: GlobalSearchGroup[] = [
  'keyword', 'business', 'listing', 'producer', 'product', 'job', 'seeker', 'community',
];

/** Ékezet- és kisbetű-érzéketlen normalizálás: „Festő” → „festo”. */
export function normalizeHu(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Szinonimacsoportok ékezetes alakokkal. A keresett szó (ékezet nélkül
 * is) az egész csoportot behúzza, így a „festő” a szobafestőt, az
 * „autó” az autószerelőt és a jármű kategóriát is megtalálja.
 */
const SYNONYM_GROUPS: string[][] = [
  ['festő', 'szobafestő', 'mázoló', 'festés', 'tapétázó'],
  ['autó', 'autószerelő', 'jármű', 'gépjármű', 'személyautó', 'kocsi', 'autóvillamosság'],
  ['villanyszerelő', 'villany', 'elektromos'],
  ['vízvezeték', 'vízszerelő', 'fűtésszerelő', 'gázszerelő'],
  ['kőműves', 'építőipar', 'burkoló', 'ács', 'tetőfedő'],
  ['asztalos', 'bútorasztalos', 'bútor'],
  ['takarító', 'takarítás', 'tisztasági'],
  ['fodrász', 'hajvágás', 'borbély'],
  ['méz', 'méhész', 'akácméz'],
  ['tojás', 'tyúktojás'],
  ['zöldség', 'gyümölcs', 'termelő', 'őstermelő'],
  ['állás', 'munka', 'munkalehetőség'],
  ['raktáros', 'raktár', 'targoncavezető', 'targonca', 'komissiózó'],
  ['futár', 'kézbesítő', 'szállítás'],
  ['telefon', 'mobiltelefon', 'okostelefon'],
  ['számítógép', 'laptop', 'pc', 'notebook'],
  ['kanapé', 'ülőgarnitúra', 'fotel'],
  ['gyerek', 'baba', 'gyermek'],
  ['kutya', 'macska', 'háziállat', 'állat'],
  ['ingyen', 'ingyenes', 'elvihető'],
  ['csere', 'cserélném'],
  ['kert', 'kertész', 'kertészet', 'palánta'],
  ['pincér', 'felszolgáló', 'vendéglátás'],
  ['szakács', 'konyha', 'étterem'],
  ['ápoló', 'gondozó', 'idősgondozó', 'egészségügy'],
  ['eladó', 'kereskedelem', 'bolti'],
  ['sofőr', 'kamionsofőr', 'buszsofőr'],
];

/**
 * A keresőszó kibővítése szinonimákkal. Félig beírt szó is bővül:
 * „fes” → festő-csoport, „aut” → autó-csoport.
 * Visszaadja az ékezetes alakokat is, hogy az adatbázis ilike
 * keresése ékezet nélküli bevitelnél is találjon.
 */
const ACCENT_VARIANTS: Record<string, string[]> = {
  a: ['a', 'á'], e: ['e', 'é'], i: ['i', 'í'],
  o: ['o', 'ó', 'ö', 'ő'], u: ['u', 'ú', 'ü', 'ű'],
};

/** Ékezet nélküli bevitel ékezetes alakjai, kevés ékezettel elöl:
 *  „kanape” → kanape, kánape, kanapé, kánapé; „logarlec” → logarléc is.
 *  Így az adatbázis ilike keresése szinonima nélküli szónál is talál. */
export function accentVariants(query: string, limit = 16): string[] {
  const norm = normalizeHu(query);
  if (!norm) return [];
  let variants: { text: string; accents: number }[] = [{ text: '', accents: 0 }];
  for (const ch of norm) {
    const options = ACCENT_VARIANTS[ch] ?? [ch];
    const next: { text: string; accents: number }[] = [];
    for (const variant of variants) {
      for (const option of options) {
        next.push({ text: variant.text + option, accents: variant.accents + (option === ch ? 0 : 1) });
      }
    }
    // Korlátozott számú alak marad, a legkevesebb ékezetesek elöl —
    // a valódi magyar alak jellemzően ezek között van.
    variants = next.sort((a, b) => a.accents - b.accents).slice(0, 64);
  }
  return variants.sort((a, b) => a.accents - b.accents).slice(0, limit).map((v) => v.text);
}

export function expandSearchTerms(query: string): string[] {
  const raw = query.trim();
  if (!raw) return [];
  const norm = normalizeHu(raw);
  const terms = new Set<string>([raw, ...accentVariants(raw)]);
  for (const group of SYNONYM_GROUPS) {
    const hit = group.some((word) => {
      const w = normalizeHu(word);
      return w === norm || (norm.length >= 3 && w.startsWith(norm)) || (w.length >= 4 && norm.startsWith(w));
    });
    if (hit) for (const word of group) terms.add(word);
  }
  return [...terms].slice(0, 24);
}

/** Egyezik-e a szöveg a kereséssel (ékezet nélkül, részszóval is)? */
export function matchesSearch(text: string, query: string): boolean {
  const normText = normalizeHu(text);
  return expandSearchTerms(query).some((term) => normText.includes(normalizeHu(term)));
}

/** Kulcsszó/kategória javaslatok félig beírt szóra, helyi listából. */
export function keywordSuggestions(query: string, limit = 6): GlobalSearchItem[] {
  const norm = normalizeHu(query);
  if (norm.length < 2) return [];
  const out: GlobalSearchItem[] = [];
  const seen = new Set<string>();
  const push = (title: string, subtitle: string, href: string) => {
    const key = normalizeHu(title);
    if (seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push({ id: `kw-${key}`, group: 'keyword', title, subtitle, href });
  };
  for (const group of SYNONYM_GROUPS) {
    for (const word of group) {
      if (normalizeHu(word).startsWith(norm)) {
        push(word, 'Keresés mindenhol', `/search?q=${encodeURIComponent(word)}`);
      }
    }
  }
  for (const parent of CATEGORY_TREE) {
    for (const node of [parent, ...(parent.children ?? [])]) {
      if (normalizeHu(node.name).includes(norm)) {
        push(node.name, 'Hirdetés kategória', `/search?category=${encodeURIComponent(node.slug)}`);
      }
    }
  }
  for (const cat of JOB_CATEGORIES) {
    if (normalizeHu(cat).includes(norm)) {
      push(cat, 'Állás kategória', `/jobs?q=${encodeURIComponent(cat)}`);
    }
  }
  return out;
}

function orIlike(columns: string[], terms: string[]): string {
  const parts: string[] = [];
  for (const term of terms) {
    const safe = term.replace(/[%_,()*\\]/g, ' ').trim();
    if (!safe) continue;
    for (const col of columns) parts.push(`${col}.ilike.%${safe}%`);
  }
  return parts.join(',');
}

type Row = Record<string, unknown>;
const str = (row: Row, key: string): string => (typeof row[key] === 'string' ? (row[key] as string) : '');

/**
 * Élő globális keresés minden tartalomtípusra, csoportosítva.
 * Egy tábla hibája nem dönti el a többit.
 */
// Rövid életű memória-cache: ugyanaz a keresés 60 mp-en belül nem fut
// újra 6 Supabase-lekérdezéssel (gépelés közbeni oda-vissza törlésnél
// ez volt a felesleges terhelés). Csak nyilvános találatok kerülnek bele.
const searchCache = new Map<string, { at: number; items: GlobalSearchItem[] }>();
const SEARCH_CACHE_MS = 60_000;

export async function fetchGlobalSearch(query: string, perGroup = 6): Promise<GlobalSearchItem[]> {
  const cacheKey = `${normalizeHu(query)}|${perGroup}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_MS) return cached.items;
  const terms = expandSearchTerms(query);
  if (terms.length === 0) return [];
  const communityTypes: string[] = COMMUNITY_TYPES.map((t) => t.type);
  const nowIso = new Date().toISOString();

  const listingsQ = supabase.from('listings')
    .select('id,title,description,location,price,listing_type')
    .or(publicListingOrFilter())
    .in('listing_type', ['regular', ...communityTypes])
    .or(orIlike(['title', 'description', 'location'], terms))
    .order('created_at', { ascending: false }).limit(perGroup * 2);
  // Termelő/vállalkozás: kategória és szolgáltatás tömb/JSON mezőben van,
  // ezért korlátozott listát kliensoldalon szűrünk ékezet nélkül is.
  const producersQ = supabase.from('producers')
    .select('id,name,slug,bio,location,categories')
    .eq('is_active', true)
    .limit(200);
  const productsQ = supabase.from('producer_products')
    .select('id,producer_id,name,description,price,unit,category_tag')
    .eq('is_available', true)
    .or(orIlike(['name', 'description', 'category_tag'], terms))
    .limit(perGroup);
  const businessesQ = supabase.from('local_businesses')
    .select('id,name,slug,tagline,description,location,business_type,categories,services')
    .eq('is_active', true)
    .limit(200);
  const jobsQ = applyPublicJobCriteria(supabase.from('jobs')
    .select('id,title,company,location,category'), nowIso)
    .or(orIlike(['title', 'company', 'description', 'location', 'category'], terms))
    .order('created_at', { ascending: false }).limit(perGroup);
  const seekersQ = applyPublicJobCriteria(supabase.from('job_seeker_ads')
    .select('id,title,location,category'), nowIso)
    .or(orIlike(['title', 'description', 'location', 'category'], terms))
    .order('created_at', { ascending: false }).limit(perGroup);

  const [listings, producers, products, businesses, jobs, seekers] = await Promise.allSettled([
    listingsQ, producersQ, productsQ, businessesQ, jobsQ, seekersQ,
  ]);
  const rows = (r: PromiseSettledResult<{ data: unknown; error: unknown }>): Row[] =>
    r.status === 'fulfilled' && !r.value.error && Array.isArray(r.value.data)
      ? (r.value.data as Row[]) : [];

  const items: GlobalSearchItem[] = [...keywordSuggestions(query)];

  const rowText = (row: Row) => JSON.stringify(row);
  for (const row of rows(businesses).filter((r) => matchesSearch(rowText(r), query)).slice(0, perGroup)) {
    items.push({
      id: `biz-${str(row, 'id')}`, group: 'business',
      title: str(row, 'name'),
      subtitle: [str(row, 'tagline') || str(row, 'business_type'), str(row, 'location')].filter(Boolean).join(' · '),
      href: `/helyi-vallalkozasok/${str(row, 'slug') || str(row, 'id')}`,
    });
  }
  let listingCount = 0; let communityCount = 0;
  for (const row of rows(listings)) {
    const isCommunity = communityTypes.includes(str(row, 'listing_type'));
    if (isCommunity && communityCount >= perGroup) continue;
    if (!isCommunity && listingCount >= perGroup) continue;
    if (isCommunity) communityCount += 1; else listingCount += 1;
    const price = typeof row.price === 'number' ? row.price : Number(row.price);
    items.push({
      id: `listing-${str(row, 'id')}`, group: isCommunity ? 'community' : 'listing',
      title: str(row, 'title'),
      subtitle: [Number.isFinite(price) && price > 0 ? `${price.toLocaleString('hu-HU')} Ft` : '', str(row, 'location')].filter(Boolean).join(' · '),
      href: `/listing/${str(row, 'id')}`,
    });
  }
  for (const row of rows(producers).filter((r) => matchesSearch(rowText(r), query)).slice(0, perGroup)) {
    items.push({
      id: `producer-${str(row, 'id')}`, group: 'producer',
      title: str(row, 'name'),
      subtitle: [str(row, 'location'), str(row, 'bio').slice(0, 60)].filter(Boolean).join(' · '),
      href: `/producers/${str(row, 'slug') || str(row, 'id')}`,
    });
  }
  for (const row of rows(products)) {
    const price = typeof row.price === 'number' ? row.price : Number(row.price);
    items.push({
      id: `product-${str(row, 'id')}`, group: 'product',
      title: str(row, 'name'),
      subtitle: [Number.isFinite(price) && price > 0 ? `${price.toLocaleString('hu-HU')} Ft${str(row, 'unit') ? ` / ${str(row, 'unit')}` : ''}` : '', producerCategoryLabel(str(row, 'category_tag'))].filter(Boolean).join(' · '),
      href: `/producers/${str(row, 'producer_id')}`,
    });
  }
  for (const row of rows(jobs)) {
    items.push({
      id: `job-${str(row, 'id')}`, group: 'job',
      title: str(row, 'title'),
      subtitle: [str(row, 'company'), str(row, 'location'), str(row, 'category')].filter(Boolean).join(' · '),
      href: `/jobs/${str(row, 'id')}`,
    });
  }
  for (const row of rows(seekers)) {
    items.push({
      id: `seeker-${str(row, 'id')}`, group: 'seeker',
      title: str(row, 'title'),
      subtitle: [str(row, 'category'), str(row, 'location')].filter(Boolean).join(' · '),
      href: `/jobs/seeker/${str(row, 'id')}`,
    });
  }
  searchCache.set(cacheKey, { at: Date.now(), items });
  return items;
}

/** Csoportosítás megjelenítéshez, üres csoport nélkül. */
export function groupGlobalSearchItems(items: GlobalSearchItem[]): { group: GlobalSearchGroup; label: string; items: GlobalSearchItem[] }[] {
  return GLOBAL_SEARCH_GROUP_ORDER
    .map((group) => ({ group, label: GLOBAL_SEARCH_GROUP_LABELS[group], items: items.filter((i) => i.group === group) }))
    .filter((g) => g.items.length > 0);
}
