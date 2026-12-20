import { supabase } from './supabase';

/**
 * Hirdetés-megtekintés számolása dedupe-pal (20261217210000 migráció).
 *
 * Két réteg védi a számlálót a felfújástól:
 * 1. Kliens: ugyanaz a hirdetés ugyanabban a böngésző-munkamenetben
 *    (sessionStorage) és ugyanazon a napon csak egyszer számolódik.
 * 2. Szerver: az increment_listing_views RPC nézőnként és naponta
 *    egyszer számol. Bejelentkezve az auth uid a kulcs; anon látogatónál
 *    egy véletlen, személyes adatot nem tartalmazó böngésző-token
 *    (localStorage), amelynek a szerver csak a hash-ét tárolja.
 *    IP-címet nem tárolunk.
 *
 * A migráció futtatása előtt a tokenes RPC-hívás hibázik; ilyenkor a
 * régi, token nélküli hívással próbálkozunk újra, hogy a számlálás a
 * köztes időszakban is működjön. Minden hiba csendes (tűz-és-felejtsd).
 */

export const VIEWER_TOKEN_KEY = 'piacpro_viewer_token';
const VIEWED_PREFIX = 'piacpro_viewed_';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function safeStorage(kind: 'localStorage' | 'sessionStorage'): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window[kind] : null;
  } catch {
    return null;
  }
}

/** Véletlen anon néző-token; nem tartalmaz személyes adatot. */
export function generateViewerToken(random: () => string = defaultRandom): string {
  return random();
}

function defaultRandom(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through
  }
  return `anon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export function isValidViewerToken(token: unknown): token is string {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

/** Stabil anon token ezen a böngészőn (localStorage), hibánál egyszeri token. */
export function getOrCreateViewerToken(
  storage: StorageLike | null = safeStorage('localStorage'),
): string {
  try {
    const existing = storage?.getItem(VIEWER_TOKEN_KEY);
    if (isValidViewerToken(existing)) return existing;
    const token = generateViewerToken();
    storage?.setItem(VIEWER_TOKEN_KEY, token);
    return token;
  } catch {
    return generateViewerToken();
  }
}

/** Helyi naptári nap kulcsa (YYYY-MM-DD) a kliens oldali dedupe-hoz. */
export function viewDayKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Igaz, ha ezt a hirdetést ebben a munkamenetben/napon még nem számoltuk.
 * A jelölést a hívó végzi markViewCounted-del, csak tényleges híváskor.
 */
export function shouldCountView(
  listingId: string,
  viewerKey = 'anon',
  storage: StorageLike | null = safeStorage('sessionStorage'),
  now: Date = new Date(),
): boolean {
  if (!listingId) return false;
  try {
    return storage?.getItem(`${VIEWED_PREFIX}${viewerKey}:${listingId}`) !== viewDayKey(now);
  } catch {
    return true;
  }
}

export function markViewCounted(
  listingId: string,
  viewerKey = 'anon',
  storage: StorageLike | null = safeStorage('sessionStorage'),
  now: Date = new Date(),
): void {
  try {
    storage?.setItem(`${VIEWED_PREFIX}${viewerKey}:${listingId}`, viewDayKey(now));
  } catch {
    // Tárhely nélkül a szerver oldali dedupe még véd.
  }
}

type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data?: unknown; error: unknown }>;
};

/**
 * Megtekintés számolása egyszer / hirdetés / munkamenet / nap.
 * Visszatérés: történt-e RPC-hívás (tesztelhetőséghez).
 */
export async function countListingView(
  listingId: string,
  viewerKey = 'anon',
  client: RpcClient = supabase as unknown as RpcClient,
  session: StorageLike | null = safeStorage('sessionStorage'),
  local: StorageLike | null = safeStorage('localStorage'),
): Promise<number | null> {
  if (!shouldCountView(listingId, viewerKey, session)) return null;
  markViewCounted(listingId, viewerKey, session);
  try {
    const token = getOrCreateViewerToken(local);
    const { data, error } = await client.rpc('increment_listing_views', {
      p_listing_id: listingId,
      p_viewer_token: token,
    });
    if (error) {
      // Migráció előtti állapot: a régi RPC nem ismeri a token paramétert.
      const retry = await client.rpc('increment_listing_views', { p_listing_id: listingId });
      return typeof retry.data === 'number' ? retry.data : null;
    }
    return typeof data === 'number' ? data : null;
  } catch {
    // Tűz-és-felejtsd: a megtekintésszám tájékoztató jellegű.
  }
  return null;
}
