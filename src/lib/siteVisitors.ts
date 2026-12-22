import { supabase } from './supabase';
import { getOrCreateViewerToken, viewDayKey } from './listingViews';

/**
 * Saját, adatvédelem-barát látogatószám adminnak.
 *
 * Nem külső követőkód: nincs Google Analytics/Meta-pixel, nem küldünk
 * IP-címet, böngészőazonosítót, hivatkozót, keresőszót vagy teljes URL-t.
 * A kliens csak egy oldalcsoportot (pl. „hirdetesek”) és a már meglévő,
 * véletlen anon böngésző-tokent küldi. A szerver a tokenből naponta
 * változó lenyomatot képez, ezért a napok közötti látogató nem köthető
 * össze. Egy böngésző egy napon egyszer számít látogatónak; ugyanaz az
 * ember két eszközön két látogatónak látszik, közös böngészőben több
 * ember egynek. Az admin ezért közelítő, őszintén jelölt számot mutat.
 */

export const SITE_VISITOR_PATH_GROUPS = [
  'fooldal',
  'hirdetesek',
  'hirdetes',
  'aukciok',
  'allasok',
  'termelok',
  'vallalkozasok',
  'otletfal',
  'profil',
  'uzenetek',
  'kedvencek',
  'hirdetes-feladas',
  'belepes',
  'utmutato',
  'admin',
  'egyeb',
] as const;

export type SiteVisitorPathGroup = (typeof SITE_VISITOR_PATH_GROUPS)[number];

export const SITE_VISITOR_PATH_LABELS: Record<SiteVisitorPathGroup, string> = {
  fooldal: 'Főoldal',
  hirdetesek: 'Hirdetések',
  hirdetes: 'Hirdetés részletei',
  aukciok: 'Aukciók',
  allasok: 'Állások',
  termelok: 'Termelők',
  vallalkozasok: 'Helyi vállalkozások',
  otletfal: 'Ötletfal',
  profil: 'Profil',
  uzenetek: 'Üzenetek',
  kedvencek: 'Kedvencek',
  'hirdetes-feladas': 'Hirdetés feladása',
  belepes: 'Belépés / regisztráció',
  utmutato: 'Útmutató / szabályok',
  admin: 'Admin',
  egyeb: 'Egyéb oldal',
};

/**
 * Útvonal -> oldalcsoport. Azonosító, keresőszó és lekérdezési paraméter
 * sosem marad benne. Az admin felület külön „admin” csoportként mérődik:
 * így a tulajdonos az admin megnyitásakor is látja, hogy a mérés él,
 * és a legnézettebb oldalaknál külön látszik a saját adminhasználat.
 */
export function siteVisitorPathGroup(pathname: string): SiteVisitorPathGroup | null {
  const path = (pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (path === '/admin' || path.startsWith('/admin/')) return 'admin';
  if (path === '/') return 'fooldal';
  if (path === '/search' || path === '/discover' || path === '/kozosseg' || path === '/offers') return 'hirdetesek';
  if (path.startsWith('/listing/') || path === '/listing') return 'hirdetes';
  if (path === '/auctions' || path.startsWith('/auction/') || path === '/auction' || path === '/create-auction') return 'aukciok';
  if (path === '/jobs' || path.startsWith('/jobs/') || path.startsWith('/job/') || path === '/job' || path === '/create-job') return 'allasok';
  if (path === '/producers' || path.startsWith('/producers/')) return 'termelok';
  if (
    path === '/helyi-vallalkozasok' || path.startsWith('/helyi-vallalkozasok/')
    || path === '/shops' || path.startsWith('/shops/') || path === '/my-shop'
    || path === '/vallalkozas-regisztracio' || path === '/vallalkozasom' || path === '/uzleti'
  ) return 'vallalkozasok';
  if (path === '/otletfal' || path === '/forum' || path.startsWith('/forum/')) return 'otletfal';
  if (path === '/profile' || path.startsWith('/profile/')) return 'profil';
  if (path === '/messages' || path === '/chat' || path.startsWith('/chat/')) return 'uzenetek';
  if (path === '/favorites') return 'kedvencek';
  if (path === '/create' || path.startsWith('/edit-listing/') || path.startsWith('/checkout/')) return 'hirdetes-feladas';
  if (path === '/login' || path === '/register' || path === '/reset-password' || path === '/onboarding') return 'belepes';
  if (
    path === '/hogyan-mukodik' || path === '/biztonsag' || path === '/rules'
    || path === '/adatvedelem' || path === '/aszf' || path === '/szabalyzat'
    || path === '/adatvedelmi-tajekoztato'
  ) return 'utmutato';
  return 'egyeb';
}

export interface SiteVisitorDay {
  day: string;
  visitors: number;
  pageviews: number;
}

export interface SiteVisitorTopPage {
  path_group: SiteVisitorPathGroup;
  visitors: number;
  pageviews: number;
}

export interface SiteVisitorStats {
  today_visitors: number;
  yesterday_visitors: number;
  last_7_days_visitors: number;
  last_30_days_visitors: number;
  today_pageviews: number;
  yesterday_pageviews: number;
  last_7_days_pageviews: number;
  last_30_days_pageviews: number;
  measurement_started_on: string | null;
  daily: SiteVisitorDay[];
  top_pages: SiteVisitorTopPage[];
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;
type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data?: unknown; error: unknown }>;
};

function safeSessionStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

const COUNTED_PREFIX = 'piacpro_site_visit_';
const inFlightVisits = new Set<string>();

/**
 * Oldalnézés rögzítése tűz-és-felejtsd módon. Ugyanazt a pontos útvonalat
 * ugyanabban a böngésző-munkamenetben és napon csak egyszer küldjük el,
 * így a frissítés és a React újrarenderelése nem fújja fel a számot.
 * A pontos útvonal csak a helyi dedupe-kulcshoz kell, nem megy ki.
 */
export async function recordSiteVisit(
  pathname: string,
  client: RpcClient = supabase as unknown as RpcClient,
  session: StorageLike | null = safeSessionStorage(),
  now: Date = new Date(),
): Promise<boolean> {
  const group = siteVisitorPathGroup(pathname);
  if (!group) return false;
  const cleanPath = (pathname || '/').split(/[?#]/)[0] || '/';
  const key = `${COUNTED_PREFIX}${viewDayKey(now)}:${cleanPath}`;
  try {
    if (session?.getItem(key) === '1') return false;
  } catch {
    // Tárhely nélkül a szerver napi látogató-dedupe-ja még véd.
  }
  if (inFlightVisits.has(key)) return false;
  inFlightVisits.add(key);
  try {
    const { data, error } = await client.rpc('record_site_visit', {
      p_visitor_token: getOrCreateViewerToken(),
      p_path_group: group,
    });
    if (error || data === false) return false;
    // Csak sikeres rögzítés után jelöljük számoltnak. Ha a migráció még
    // nem futott vagy a hívás elhasalt, ugyanaz a munkamenet később
    // újrapróbálhat, nem ragad be hamis „már mérve” állapotba.
    try {
      session?.setItem(key, '1');
    } catch {
      // Tárhely nélkül a szerver napi látogató-dedupe-ja még véd.
    }
    return true;
  } catch {
    // A mérés sosem akadályozhatja az oldal használatát. Migráció előtt
    // csendben nem történik semmi; az admin ilyenkor hiányt jelez, nem 0-t.
    return false;
  } finally {
    inFlightVisits.delete(key);
  }
}

function asNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function asGroup(value: unknown): SiteVisitorPathGroup {
  return (SITE_VISITOR_PATH_GROUPS as readonly string[]).includes(String(value))
    ? (value as SiteVisitorPathGroup)
    : 'egyeb';
}

/** Admin RPC válaszának biztonságos normalizálása (hiányzó mező = 0). */
export function normalizeSiteVisitorStats(raw: unknown): SiteVisitorStats | null {
  const row = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null | undefined;
  if (!row || typeof row !== 'object') return null;
  const dailyRaw = Array.isArray(row.daily) ? row.daily : [];
  const topRaw = Array.isArray(row.top_pages) ? row.top_pages : [];
  return {
    today_visitors: asNumber(row.today_visitors),
    yesterday_visitors: asNumber(row.yesterday_visitors),
    last_7_days_visitors: asNumber(row.last_7_days_visitors),
    last_30_days_visitors: asNumber(row.last_30_days_visitors),
    today_pageviews: asNumber(row.today_pageviews),
    yesterday_pageviews: asNumber(row.yesterday_pageviews),
    last_7_days_pageviews: asNumber(row.last_7_days_pageviews),
    last_30_days_pageviews: asNumber(row.last_30_days_pageviews),
    measurement_started_on: typeof row.measurement_started_on === 'string'
      ? row.measurement_started_on
      : null,
    daily: dailyRaw
      .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
      .map((d) => ({
        day: typeof d.day === 'string' ? d.day : '',
        visitors: asNumber(d.visitors),
        pageviews: asNumber(d.pageviews),
      }))
      .filter((d) => d.day),
    top_pages: topRaw
      .filter((d): d is Record<string, unknown> => Boolean(d) && typeof d === 'object')
      .map((d) => ({
        path_group: asGroup(d.path_group),
        visitors: asNumber(d.visitors),
        pageviews: asNumber(d.pageviews),
      })),
  };
}
