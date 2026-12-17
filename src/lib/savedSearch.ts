import { supabase } from './supabase';
import { distanceKm, findSettlement } from './settlements';
import { isCommunityType, listingPoint, type CommunityListingType } from './community';

/**
 * Mentett keresések és áralertek.
 *
 * Elsődleges tároló a localStorage (vendégként is működik), bejelentkezve
 * best-effort szinkron a Supabase `saved_searches` / `price_alerts`
 * táblákba — ha a migráció még nem futott le, a szinkron csendben
 * kimarad, a helyi mentés akkor is érvényes.
 */

export interface SavedSearch {
  id: string;
  name: string;
  query: string;
  categorySlug: string;
  location: string;
  nearSettlement: string;
  radiusKm: number;
  minPrice: string;
  maxPrice: string;
  /** '' = minden típus, 'regular', vagy közösségi típus. */
  listingType: string;
  notify: boolean;
  createdAt: string;
}

export interface PriceAlert {
  id: string;
  listingId: string | null;
  title: string;
  query: string;
  targetPrice: number;
  /** Utoljára látott ár, ha ismert. */
  lastSeenPrice: number | null;
  active: boolean;
  createdAt: string;
}

const SEARCHES_KEY = 'piacpro:saved-searches:v1';
const ALERTS_KEY = 'piacpro:price-alerts:v1';
export const SAVED_SEARCH_EVENT = 'piacpro:saved-search-changed';

function readList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeList<T>(key: string, list: T[]): void {
  try {
    localStorage.setItem(key, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent(SAVED_SEARCH_EVENT));
  } catch {
    // Tároló nem elérhető: a felület állapota ettől még frissül.
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// ── Mentett keresések ────────────────────────────────────────────────────────

export function listSavedSearches(): SavedSearch[] {
  return readList<SavedSearch>(SEARCHES_KEY).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function describeSavedSearch(search: Omit<SavedSearch, 'id' | 'createdAt' | 'name'>): string {
  const parts: string[] = [];
  if (search.query.trim()) parts.push(`„${search.query.trim()}”`);
  if (search.listingType) parts.push(search.listingType === 'regular' ? 'hirdetések' : search.listingType);
  if (search.nearSettlement) parts.push(`${search.nearSettlement} +${search.radiusKm} km`);
  else if (search.location) parts.push(search.location);
  if (search.maxPrice) parts.push(`${Number(search.maxPrice).toLocaleString('hu-HU')} Ft alatt`);
  return parts.length ? parts.join(' · ') : 'Összes hirdetés';
}

export async function addSavedSearch(
  input: Omit<SavedSearch, 'id' | 'createdAt' | 'name'> & { name?: string },
  userId?: string | null,
): Promise<{ search: SavedSearch; synced: boolean }> {
  const search: SavedSearch = {
    ...input,
    id: newId(),
    name: input.name?.trim() || describeSavedSearch(input),
    createdAt: new Date().toISOString(),
  };
  const existing = listSavedSearches();
  // Ugyanaz a keresés ne szerepeljen kétszer.
  const duplicate = existing.find(
    (s) =>
      s.query === search.query &&
      s.categorySlug === search.categorySlug &&
      s.location === search.location &&
      s.nearSettlement === search.nearSettlement &&
      s.radiusKm === search.radiusKm &&
      s.minPrice === search.minPrice &&
      s.maxPrice === search.maxPrice &&
      s.listingType === search.listingType,
  );
  if (duplicate) return { search: duplicate, synced: false };
  writeList(SEARCHES_KEY, [search, ...existing].slice(0, 30));

  let synced = false;
  if (userId) {
    const { error } = await supabase.from('saved_searches').insert({
      id: search.id,
      user_id: userId,
      name: search.name,
      query: search.query,
      category_slug: search.categorySlug || null,
      location: search.location || null,
      near_settlement: search.nearSettlement || null,
      radius_km: search.radiusKm,
      min_price: search.minPrice ? Number(search.minPrice) : null,
      max_price: search.maxPrice ? Number(search.maxPrice) : null,
      listing_type: search.listingType || null,
      notify: search.notify,
    });
    synced = !error;
  }
  return { search, synced };
}

export async function removeSavedSearch(id: string, userId?: string | null): Promise<void> {
  writeList(SEARCHES_KEY, listSavedSearches().filter((s) => s.id !== id));
  if (userId) {
    await supabase.from('saved_searches').delete().eq('id', id).eq('user_id', userId);
  }
}

export function savedSearchUrl(search: SavedSearch): string {
  const params = new URLSearchParams();
  if (search.query) params.set('q', search.query);
  if (search.categorySlug) params.set('category', search.categorySlug);
  if (search.location) params.set('location', search.location);
  if (search.nearSettlement) {
    params.set('near', search.nearSettlement);
    params.set('radius', String(search.radiusKm));
  }
  if (search.listingType) params.set('type', search.listingType);
  const qs = params.toString();
  return qs ? `/search?${qs}` : '/search';
}

export interface MatchableListing {
  title: string;
  description?: string | null;
  price: number;
  listing_type?: string | null;
  location?: string | null;
  settlement?: string | null;
  lat?: number | null;
  lng?: number | null;
  latitude?: number | null;
  longitude?: number | null;
}

/** Helyi egyezésvizsgálat: új találat jelzéséhez, hálózati kérés nélkül. */
export function matchesSavedSearch(listing: MatchableListing, search: SavedSearch): boolean {
  if (search.listingType) {
    const wanted = search.listingType;
    const actual = listing.listing_type ?? 'regular';
    if (wanted === 'community') {
      if (!isCommunityType(actual)) return false;
    } else if (actual !== wanted) return false;
  }
  const q = search.query.trim().toLocaleLowerCase('hu-HU');
  if (q) {
    const haystack = `${listing.title} ${listing.description ?? ''}`.toLocaleLowerCase('hu-HU');
    if (!q.split(/\s+/).every((word) => haystack.includes(word))) return false;
  }
  if (search.location && !(listing.location ?? '').toLocaleLowerCase('hu-HU').includes(search.location.toLocaleLowerCase('hu-HU'))) {
    return false;
  }
  const min = search.minPrice ? Number(search.minPrice) : null;
  const max = search.maxPrice ? Number(search.maxPrice) : null;
  if (min != null && Number.isFinite(min) && listing.price < min) return false;
  if (max != null && Number.isFinite(max) && listing.price > max) return false;
  if (search.nearSettlement) {
    const center = findSettlement(search.nearSettlement);
    const point = listingPoint(listing);
    if (!center || !point) return false;
    if (distanceKm(center, point) > search.radiusKm) return false;
  }
  return true;
}

// ── Áralertek ────────────────────────────────────────────────────────────────

export function listPriceAlerts(): PriceAlert[] {
  return readList<PriceAlert>(ALERTS_KEY).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function addPriceAlert(
  input: { listingId?: string | null; title: string; query?: string; targetPrice: number; lastSeenPrice?: number | null },
  userId?: string | null,
): Promise<{ alert: PriceAlert; synced: boolean }> {
  const alert: PriceAlert = {
    id: newId(),
    listingId: input.listingId ?? null,
    title: input.title.trim() || input.query?.trim() || 'Árfigyelés',
    query: input.query?.trim() ?? '',
    targetPrice: Math.max(0, Math.round(input.targetPrice)),
    lastSeenPrice: input.lastSeenPrice ?? null,
    active: true,
    createdAt: new Date().toISOString(),
  };
  writeList(ALERTS_KEY, [alert, ...listPriceAlerts()].slice(0, 30));

  let synced = false;
  if (userId) {
    const { error } = await supabase.from('price_alerts').insert({
      id: alert.id,
      user_id: userId,
      listing_id: alert.listingId,
      title: alert.title,
      query: alert.query || null,
      target_price: alert.targetPrice,
      last_seen_price: alert.lastSeenPrice,
      active: true,
    });
    synced = !error;
  }
  return { alert, synced };
}

export async function removePriceAlert(id: string, userId?: string | null): Promise<void> {
  writeList(ALERTS_KEY, listPriceAlerts().filter((a) => a.id !== id));
  if (userId) {
    await supabase.from('price_alerts').delete().eq('id', id).eq('user_id', userId);
  }
}

export interface TriggeredAlert {
  alert: PriceAlert;
  listingId: string;
  listingTitle: string;
  price: number;
}

/** Melyik áralert teljesül a megadott (frissen betöltött) hirdetések alapján. */
export function checkPriceAlerts(
  listings: Array<MatchableListing & { id: string }>,
  alerts: PriceAlert[] = listPriceAlerts(),
): TriggeredAlert[] {
  const triggered: TriggeredAlert[] = [];
  for (const alert of alerts) {
    if (!alert.active) continue;
    const hit = listings.find((listing) => {
      if (listing.price > alert.targetPrice) return false;
      if (alert.listingId) return listing.id === alert.listingId;
      const q = alert.query.toLocaleLowerCase('hu-HU');
      return q ? listing.title.toLocaleLowerCase('hu-HU').includes(q) : false;
    });
    if (hit) triggered.push({ alert, listingId: hit.id, listingTitle: hit.title, price: hit.price });
  }
  return triggered;
}

export type { CommunityListingType };
