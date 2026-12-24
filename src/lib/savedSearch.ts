import { supabase } from './supabase';
import { formatPrice } from './utils';
import { userStorageKey } from './userStorage';
import { distanceKm, findSettlement } from './settlements';
import { hungarianCategoryLabel } from './categoryLabels';
import {
  isCommunityType, isSavedSearchType, listingPoint, listingTypeLabel,
  type CommunityListingType,
} from './community';

/**
 * Mentett keresések és áralertek.
 *
 * Elsődleges tároló a localStorage fiókonkénti névtérben (vendégként
 * külön névtérben működik, fiókváltáskor nem keveredik), bejelentkezve
 * best-effort szinkron a Supabase `saved_searches` / `price_alerts`
 * táblákba — ha a migráció még nem futott le, a szinkron csendben
 * kimarad, a helyi mentés akkor is érvényes. A `synced` mező jelzi a
 * hívónak, sikerült-e a fiókba is elmenteni; e-mail / push küldés ehhez
 * külön backendet és hozzájárulást igényel, itt csak helyi jelzés van.
 */

export type NotificationFrequency = 'immediate' | 'daily' | 'off';
export const NOTIFICATION_FREQUENCY_LABELS: Record<NotificationFrequency, string> = {
  // Őszinte címkék: e-mail/push küldés még nincs, a jelzés felületi.
  immediate: 'Azonnal (e-mail és push, ha bekapcsoltad)', daily: 'Másnap reggel (e-mail és push, ha bekapcsoltad)', off: 'Ki',
};
export function normalizeFrequency(value: unknown): NotificationFrequency {
  return value === 'daily' || value === 'off' ? value : 'immediate';
}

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
  /** '' = minden típus, 'regular', 'community', vagy közösségi típus. */
  listingType: string;
  notify: boolean;
  paused: boolean;
  frequency: NotificationFrequency;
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
  frequency: NotificationFrequency;
  createdAt: string;
}

export interface SaveResult<T> {
  /** A fiókba (Supabase) is sikerült szinkronizálni. Vendégként false. */
  synced: boolean;
  /** Ugyanilyen mentés már létezett; azt frissítettük, nem duplikáltunk. */
  duplicate: boolean;
  /** Tartósan elmentődött ezen az eszközön (localStorage írható volt). */
  persisted: boolean;
  item: T;
}

const SEARCHES_KEY = 'piacpro:saved-searches:v1';
const ALERTS_KEY = 'piacpro:price-alerts:v1';
const MAX_ITEMS = 30;
export const SAVED_SEARCH_EVENT = 'piacpro:saved-search-changed';

// ── Normalizálás (az adatbázis checkjeivel egyező korlátok) ─────────────────

function cleanText(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, maxLength) : '';
}

/** Ékezet- és kisbetű-független összehasonlításhoz. */
export function foldText(value: string): string {
  return value
    .toLocaleLowerCase('hu-HU')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function cleanPrice(value: unknown): string {
  if (value === '' || value == null) return '';
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? String(Math.round(amount)) : '';
}

function cleanRadius(value: unknown): number {
  if (value == null || value === '') return 25;
  const radius = Number(value);
  return Number.isFinite(radius) && radius > 0 ? Math.min(200, Math.max(1, Math.round(radius))) : 25;
}

function cleanCreatedAt(value: unknown): string {
  const date = typeof value === 'string' ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toISOString() : new Date(0).toISOString();
}

type SavedSearchInput = Omit<SavedSearch, 'id' | 'createdAt' | 'name' | 'paused' | 'frequency'> & Partial<Pick<SavedSearch, 'paused' | 'frequency'>>;

function normalizeSearchInput(input: SavedSearchInput): Required<SavedSearchInput> {
  let minPrice = cleanPrice(input.minPrice);
  let maxPrice = cleanPrice(input.maxPrice);
  // Fordított ársávot felcserélünk, különben sosem lenne találat és a
  // szinkron is elhasalna az adatbázis min <= max checkjén.
  if (minPrice && maxPrice && Number(minPrice) > Number(maxPrice)) {
    [minPrice, maxPrice] = [maxPrice, minPrice];
  }
  return {
    query: cleanText(input.query, 200),
    categorySlug: cleanText(input.categorySlug, 120),
    location: cleanText(input.location, 160),
    nearSettlement: cleanText(input.nearSettlement, 120),
    radiusKm: cleanRadius(input.radiusKm),
    minPrice,
    maxPrice,
    listingType: isSavedSearchType(input.listingType) ? input.listingType : '',
    notify: input.frequency ? input.frequency !== 'off' : input.notify !== false,
    paused: input.paused === true,
    frequency: normalizeFrequency(input.frequency ?? (input.notify === false ? 'off' : 'immediate')),
  };
}

function sanitizeSavedSearch(raw: unknown): SavedSearch | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<SavedSearch>;
  if (typeof row.id !== 'string' || !row.id) return null;
  const input = normalizeSearchInput({
    query: row.query ?? '',
    categorySlug: row.categorySlug ?? '',
    location: row.location ?? '',
    nearSettlement: row.nearSettlement ?? '',
    radiusKm: row.radiusKm ?? 25,
    minPrice: row.minPrice ?? '',
    maxPrice: row.maxPrice ?? '',
    // Régi helyi másolatban az álláskereső-típus elveszhetett (üres lett),
    // így minden hirdetésre találatot jelzett. A névből visszaállítjuk.
    listingType: row.listingType || (cleanText(row.name, 160).startsWith('Álláskereső:') ? 'job_seeker' : ''),
    notify: row.notify !== false,
    paused: row.paused === true,
    frequency: normalizeFrequency(row.frequency ?? (row.notify === false ? 'off' : 'immediate')),
  });
  return {
    ...input,
    id: row.id,
    name: cleanText(row.name, 160) || describeSavedSearch(input),
    createdAt: cleanCreatedAt(row.createdAt),
  };
}

function sanitizePriceAlert(raw: unknown): PriceAlert | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Partial<PriceAlert>;
  if (typeof row.id !== 'string' || !row.id) return null;
  const targetPrice = Number(row.targetPrice);
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) return null;
  const listingId = typeof row.listingId === 'string' && row.listingId ? row.listingId : null;
  const query = cleanText(row.query, 200);
  if (!listingId && !query) return null;
  const lastSeen = Number(row.lastSeenPrice);
  return {
    id: row.id,
    listingId,
    title: cleanText(row.title, 200) || query || 'Árfigyelés',
    query,
    targetPrice: Math.round(targetPrice),
    lastSeenPrice: row.lastSeenPrice != null && Number.isFinite(lastSeen) && lastSeen >= 0
      ? Math.round(lastSeen)
      : null,
    active: row.active !== false,
    frequency: normalizeFrequency(row.frequency),
    createdAt: cleanCreatedAt(row.createdAt),
  };
}

function readList<T>(key: string, sanitize: (raw: unknown) => T | null): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitize).filter((item): item is T => item != null);
  } catch {
    return [];
  }
}

function writeList<T>(key: string, list: T[]): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent(SAVED_SEARCH_EVENT));
    return true;
  } catch {
    // Tároló nem elérhető: a hívó a persisted=false alapján jelezhet.
    return false;
  }
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const byNewest = <T extends { createdAt: string }>(a: T, b: T) =>
  b.createdAt.localeCompare(a.createdAt);

// ── Mentett keresések ────────────────────────────────────────────────────────

export function listSavedSearches(userId?: string | null): SavedSearch[] {
  return readList(userStorageKey(SEARCHES_KEY, userId), sanitizeSavedSearch).sort(byNewest);
}

/** Supabase-sor (snake_case) → SavedSearch; érvénytelen sorból null. */
export function savedSearchFromRow(row: unknown): SavedSearch | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  return sanitizeSavedSearch({
    id: r.id,
    name: r.name,
    query: r.query ?? '',
    categorySlug: r.category_slug ?? '',
    location: r.location ?? '',
    nearSettlement: r.near_settlement ?? '',
    radiusKm: r.radius_km ?? 25,
    minPrice: r.min_price ?? '',
    maxPrice: r.max_price ?? '',
    listingType: r.listing_type ?? '',
    notify: r.notify !== false,
    paused: r.paused === true,
    frequency: normalizeFrequency(r.frequency ?? (r.notify === false ? 'off' : 'immediate')),
    createdAt: r.created_at,
  });
}

/**
 * Helyi és fiókban tárolt mentett keresések egyesítése azonosító alapján.
 * Ugyanannál az azonosítónál a fiókbeli változat az irányadó (másik
 * eszközön módosíthatták); a csak helyben lévő mentés megmarad.
 */
export function mergeSavedSearches(local: SavedSearch[], remote: SavedSearch[]): SavedSearch[] {
  const byId = new Map<string, SavedSearch>();
  for (const search of local) byId.set(search.id, search);
  for (const search of remote) byId.set(search.id, search);
  return [...byId.values()].sort(byNewest).slice(0, MAX_ITEMS);
}

/**
 * Mentett keresések betöltése a profilhoz: helyi lista + fiók (ha van).
 * A fiókbeli tételeket helyben is eltároljuk, hogy a kapcsoló/törlés
 * (amely a helyi listából dolgozik) azokra is működjön. Ha a tábla még
 * nem elérhető, a helyi lista érvényes marad, `synced: false` jelzéssel.
 */
export async function loadSavedSearches(
  userId?: string | null,
): Promise<{ searches: SavedSearch[]; synced: boolean }> {
  const local = listSavedSearches(userId);
  if (!userId) return { searches: local, synced: false };
  try {
    const { data, error } = await supabase
      .from('saved_searches')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(MAX_ITEMS);
    if (error || !Array.isArray(data)) return { searches: local, synced: false };
    const remote = data
      .map(savedSearchFromRow)
      .filter((search): search is SavedSearch => search != null);
    const merged = mergeSavedSearches(local, remote);
    writeList(userStorageKey(SEARCHES_KEY, userId), merged);
    return { searches: merged, synced: true };
  } catch {
    return { searches: local, synced: false };
  }
}

export function describeSavedSearch(search: SavedSearchInput): string {
  const normalized = normalizeSearchInput(search);
  const parts: string[] = [];
  if (normalized.query) parts.push(`„${normalized.query}”`);
  if (normalized.listingType) {
    parts.push(normalized.listingType === 'regular' ? 'Hirdetések' : listingTypeLabel(normalized.listingType));
  }
  if (normalized.categorySlug) {
    const slug = normalized.categorySlug;
    parts.push(hungarianCategoryLabel(slug) !== slug
      ? hungarianCategoryLabel(slug)
      : hungarianCategoryLabel(slug.replace(/[-_]+/g, ' ')));
  }
  if (normalized.nearSettlement) parts.push(`${normalized.nearSettlement} +${normalized.radiusKm} km`);
  else if (normalized.location) parts.push(normalized.location);
  if (normalized.minPrice && normalized.maxPrice) parts.push(`${formatPrice(normalized.minPrice).replace(/ Ft$/, '')}–${formatPrice(normalized.maxPrice)}`);
  else if (normalized.minPrice) parts.push(`${formatPrice(normalized.minPrice)}-tól`);
  else if (normalized.maxPrice) parts.push(`${formatPrice(normalized.maxPrice)} alatt`);
  return parts.length ? parts.join(' · ') : 'Összes hirdetés';
}

function searchRow(search: SavedSearch, userId: string) {
  return {
    id: search.id,
    user_id: userId,
    name: search.name.slice(0, 160),
    query: search.query,
    category_slug: search.categorySlug || null,
    location: search.location || null,
    near_settlement: search.nearSettlement || null,
    radius_km: search.radiusKm,
    min_price: search.minPrice ? Number(search.minPrice) : null,
    max_price: search.maxPrice ? Number(search.maxPrice) : null,
    listing_type: search.listingType || null,
    notify: search.notify && !search.paused && search.frequency !== 'off',
    paused: search.paused,
    frequency: search.frequency,
  };
}

async function syncSavedSearch(search: SavedSearch, userId?: string | null): Promise<boolean> {
  if (!userId) return false;
  // Upsert: vendégként mentett, majd bejelentkezve újra mentett keresés is
  // bekerül a fiókba, és az ismételt mentés sem ütközik kulcsütközésbe.
  const row = searchRow(search, userId);
  const { error } = await supabase.from('saved_searches').upsert(row, { onConflict: 'id' });
  if (!error) return true;
  // SQL előtt a paused/frequency oszlop még hiányozhat: régi sorral próbáljuk.
  const { paused: _paused, frequency: _frequency, ...legacy } = row;
  const retry = await supabase.from('saved_searches').upsert(legacy, { onConflict: 'id' });
  return !retry.error;
}

export async function addSavedSearch(
  input: SavedSearchInput & { name?: string },
  userId?: string | null,
): Promise<{ search: SavedSearch } & Omit<SaveResult<SavedSearch>, 'item'>> {
  const normalized = normalizeSearchInput(input);
  const existing = listSavedSearches(userId);
  // Ugyanaz a keresés ne szerepeljen kétszer (ékezet/kisbetű sem számít).
  const duplicate = existing.find(
    (s) =>
      foldText(s.query) === foldText(normalized.query) &&
      s.categorySlug === normalized.categorySlug &&
      foldText(s.location) === foldText(normalized.location) &&
      foldText(s.nearSettlement) === foldText(normalized.nearSettlement) &&
      s.radiusKm === normalized.radiusKm &&
      s.minPrice === normalized.minPrice &&
      s.maxPrice === normalized.maxPrice &&
      s.listingType === normalized.listingType,
  );
  if (duplicate) {
    // Újramentéskor a jelzést visszakapcsoljuk, ha ki volt kapcsolva.
    const search = normalized.notify && (!duplicate.notify || duplicate.paused || duplicate.frequency === 'off')
      ? { ...duplicate, notify: true, paused: false, frequency: duplicate.frequency === 'off' ? 'immediate' as const : duplicate.frequency }
      : duplicate;
    const persisted = search === duplicate
      ? true
      : writeList(userStorageKey(SEARCHES_KEY, userId), existing.map((s) => (s.id === search.id ? search : s)));
    const synced = await syncSavedSearch(search, userId);
    return { search, synced, duplicate: true, persisted };
  }

  const search: SavedSearch = {
    ...normalized,
    id: newId(),
    name: cleanText(input.name, 160) || describeSavedSearch(normalized),
    createdAt: new Date().toISOString(),
  };
  const persisted = writeList(userStorageKey(SEARCHES_KEY, userId), [search, ...existing].slice(0, MAX_ITEMS));
  const synced = await syncSavedSearch(search, userId);
  return { search, synced, duplicate: false, persisted };
}

export async function toggleSavedSearchNotify(
  id: string,
  notify: boolean,
  userId?: string | null,
): Promise<{ search: SavedSearch | null; synced: boolean; persisted: boolean }> {
  const existing = listSavedSearches(userId);
  const current = existing.find((s) => s.id === id);
  if (!current) return { search: null, synced: false, persisted: false };
  // Visszakapcsoláskor a szünet is feloldódik, különben a DB-ben
  // frequency='off'/paused=true maradna és sosem jönne értesítés.
  const search = {
    ...current, notify,
    paused: notify ? false : current.paused,
    frequency: notify ? (current.frequency === 'off' ? 'immediate' as const : current.frequency) : 'off' as const,
  };
  const persisted = writeList(userStorageKey(SEARCHES_KEY, userId), existing.map((s) => (s.id === id ? search : s)));
  let synced = false;
  if (userId) {
    const { data, error } = await supabase
      .from('saved_searches')
      .update({ notify: search.notify && !search.paused && search.frequency !== 'off', paused: search.paused, frequency: search.frequency })
      .eq('id', id)
      .eq('user_id', userId)
      .select('id');
    // Ha a sor még nincs a fiókban (vendégként mentette), teljes sorral pótoljuk.
    synced = !error && Array.isArray(data) && data.length > 0
      ? true
      : await syncSavedSearch(search, userId);
  }
  return { search, synced, persisted };
}

export async function updateSavedSearch(
  id: string,
  patch: Partial<Omit<SavedSearch, 'id' | 'createdAt'>>,
  userId?: string | null,
): Promise<{ search: SavedSearch | null; synced: boolean; persisted: boolean }> {
  const existing = listSavedSearches(userId);
  const current = existing.find((s) => s.id === id);
  if (!current) return { search: null, synced: false, persisted: false };
  const merged = { ...current, ...patch };
  const normalized = normalizeSearchInput(merged);
  const search: SavedSearch = {
    ...merged, ...normalized,
    name: cleanText(patch.name ?? current.name, 160) || describeSavedSearch(normalized),
  };
  const persisted = writeList(userStorageKey(SEARCHES_KEY, userId), existing.map((s) => (s.id === id ? search : s)));
  const synced = await syncSavedSearch(search, userId);
  return { search, synced, persisted };
}

export async function removeSavedSearch(
  id: string,
  userId?: string | null,
): Promise<{ synced: boolean; persisted: boolean }> {
  const persisted = writeList(userStorageKey(SEARCHES_KEY, userId), listSavedSearches(userId).filter((s) => s.id !== id));
  if (!userId) return { synced: false, persisted };
  const { error } = await supabase
    .from('saved_searches')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  return { synced: !error, persisted };
}

export function savedSearchUrl(search: SavedSearch): string {
  const normalized = normalizeSearchInput(search);
  if (normalized.listingType === 'job_seeker') return '/jobs?tab=seekers';
  const params = new URLSearchParams();
  if (normalized.query) params.set('q', normalized.query);
  if (normalized.categorySlug) params.set('category', normalized.categorySlug);
  if (normalized.location) params.set('location', normalized.location);
  if (normalized.nearSettlement) {
    params.set('near', normalized.nearSettlement);
    params.set('radius', String(normalized.radiusKm));
  }
  if (normalized.minPrice) params.set('minPrice', normalized.minPrice);
  if (normalized.maxPrice) params.set('maxPrice', normalized.maxPrice);
  if (normalized.listingType) params.set('type', normalized.listingType);
  const qs = params.toString();
  return qs ? `/search?${qs}` : '/search';
}

export interface MatchableListing {
  title: string;
  description?: string | null;
  price: number | string;
  listing_type?: string | null;
  location?: string | null;
  settlement?: string | null;
  lat?: number | string | null;
  lng?: number | string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  /** Kategória azonosítók, ha ismertek (slug / szülő slug / név). */
  category_id?: string | null;
  category_slug?: string | null;
  categorySlug?: string | null;
  category_parent_slug?: string | null;
  category?: { slug?: string | null; name?: string | null; parent_slug?: string | null } | null;
}

function categoryMatches(listing: MatchableListing, categorySlug: string): boolean {
  const wanted = foldText(categorySlug);
  const candidates = [
    listing.category_slug,
    listing.categorySlug,
    listing.category_parent_slug,
    listing.category?.slug,
    listing.category?.parent_slug,
    listing.category?.name,
  ]
    .filter((value): value is string => !!value)
    .map((value) => foldText(value));
  if (!candidates.length) return false; // kategória nélkül nem igazolható az egyezés
  const wantedSpaced = wanted.replace(/[-_]+/g, ' ');
  return candidates.some((candidate) => candidate === wanted || candidate === wantedSpaced);
}

/** Helyi egyezésvizsgálat: új találat jelzéséhez, hálózati kérés nélkül. */
export function matchesSavedSearch(listing: MatchableListing, search: SavedSearch): boolean {
  if (search.paused || search.frequency === 'off' || !search.notify) return false;
  const normalized = normalizeSearchInput(search);
  if (normalized.listingType) {
    const wanted = normalized.listingType;
    const actual = listing.listing_type ?? 'regular';
    if (wanted === 'community') {
      if (!isCommunityType(actual)) return false;
    } else if (actual !== wanted) return false;
  }
  if (normalized.categorySlug && !categoryMatches(listing, normalized.categorySlug)) return false;
  const q = foldText(normalized.query);
  if (q) {
    const haystack = foldText(`${listing.title} ${listing.description ?? ''}`);
    if (!q.split(/\s+/).every((word) => haystack.includes(word))) return false;
  }
  if (
    normalized.location &&
    !foldText(listing.location ?? '').includes(foldText(normalized.location))
  ) {
    return false;
  }
  const price = Number(listing.price);
  if (normalized.minPrice || normalized.maxPrice) {
    if (!Number.isFinite(price)) return false;
    if (normalized.minPrice && price < Number(normalized.minPrice)) return false;
    if (normalized.maxPrice && price > Number(normalized.maxPrice)) return false;
  }
  if (normalized.nearSettlement) {
    const center = findSettlement(normalized.nearSettlement);
    const point = listingPoint(listing);
    if (!center || !point) return false;
    if (distanceKm(center, point) > normalized.radiusKm) return false;
  }
  return true;
}

// ── Áralertek ────────────────────────────────────────────────────────────────

export function listPriceAlerts(userId?: string | null): PriceAlert[] {
  return readList(userStorageKey(ALERTS_KEY, userId), sanitizePriceAlert).sort(byNewest);
}

export function findPriceAlertForListing(listingId: string, userId?: string | null): PriceAlert | null {
  return listPriceAlerts(userId).find((alert) => alert.listingId === listingId) ?? null;
}

/** Supabase-sor (snake_case) → PriceAlert; érvénytelen sorból null. */
export function priceAlertFromRow(row: unknown): PriceAlert | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  return sanitizePriceAlert({
    id: r.id,
    listingId: r.listing_id ?? null,
    title: r.title,
    query: r.query ?? '',
    targetPrice: r.target_price,
    lastSeenPrice: r.last_seen_price ?? null,
    active: r.active !== false,
    frequency: normalizeFrequency(r.frequency),
    createdAt: r.created_at,
  });
}

/** Helyi és fiókban tárolt árfigyelések egyesítése; azonos id-nél a fiók nyer. */
export function mergePriceAlerts(local: PriceAlert[], remote: PriceAlert[]): PriceAlert[] {
  const byId = new Map<string, PriceAlert>();
  for (const alert of local) byId.set(alert.id, alert);
  for (const alert of remote) byId.set(alert.id, alert);
  return [...byId.values()].sort(byNewest).slice(0, MAX_ITEMS);
}

/**
 * Árfigyelések betöltése a profilhoz: helyi lista + fiók (ha van).
 * A fiókbeli tételeket helyben is eltároljuk, hogy a szüneteltetés/törlés
 * azokra is működjön; elérhetetlen táblánál a helyi lista marad érvényes.
 */
export async function loadPriceAlerts(
  userId?: string | null,
): Promise<{ alerts: PriceAlert[]; synced: boolean }> {
  const local = listPriceAlerts(userId);
  if (!userId) return { alerts: local, synced: false };
  try {
    const { data, error } = await supabase
      .from('price_alerts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(MAX_ITEMS);
    if (error || !Array.isArray(data)) return { alerts: local, synced: false };
    const remote = data
      .map(priceAlertFromRow)
      .filter((alert): alert is PriceAlert => alert != null);
    const merged = mergePriceAlerts(local, remote);
    writeList(userStorageKey(ALERTS_KEY, userId), merged);
    return { alerts: merged, synced: true };
  } catch {
    return { alerts: local, synced: false };
  }
}

function alertRow(alert: PriceAlert, userId: string) {
  return {
    id: alert.id,
    user_id: userId,
    listing_id: alert.listingId,
    title: alert.title.slice(0, 200),
    query: alert.query || null,
    target_price: alert.targetPrice,
    last_seen_price: alert.lastSeenPrice,
    active: alert.active,
    frequency: alert.frequency,
  };
}

async function syncPriceAlert(alert: PriceAlert, userId?: string | null): Promise<boolean> {
  if (!userId) return false;
  const row = alertRow(alert, userId);
  const { error } = await supabase.from('price_alerts').upsert(row, { onConflict: 'id' });
  if (!error) return true;
  const { frequency: _frequency, ...legacy } = row;
  const retry = await supabase.from('price_alerts').upsert(legacy, { onConflict: 'id' });
  return !retry.error;
}

export async function addPriceAlert(
  input: { listingId?: string | null; title: string; query?: string; targetPrice: number; lastSeenPrice?: number | null; frequency?: NotificationFrequency },
  userId?: string | null,
): Promise<{ alert: PriceAlert } & Omit<SaveResult<PriceAlert>, 'item'>> {
  const targetPrice = Math.round(Number(input.targetPrice));
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
    throw new Error('Adj meg érvényes, nullánál nagyobb célárat.');
  }
  const listingId = typeof input.listingId === 'string' && input.listingId ? input.listingId : null;
  const query = cleanText(input.query, 200);
  if (!listingId && !query) {
    throw new Error('Árfigyeléshez hirdetés vagy keresőszó kell.');
  }
  const lastSeen = Number(input.lastSeenPrice);
  const fields = {
    listingId,
    title: cleanText(input.title, 200) || query || 'Árfigyelés',
    query,
    targetPrice,
    lastSeenPrice: input.lastSeenPrice != null && Number.isFinite(lastSeen) && lastSeen >= 0
      ? Math.round(lastSeen)
      : null,
    active: true,
    frequency: normalizeFrequency(input.frequency),
  };

  const existing = listPriceAlerts(userId);
  // Egy hirdetésre / egy keresőszóra egy figyelés: újramentés frissít és
  // újraaktivál, nem hoz létre duplikátumot.
  const duplicate = existing.find((alert) =>
    listingId
      ? alert.listingId === listingId
      : !alert.listingId && foldText(alert.query) === foldText(query),
  );
  if (duplicate) {
    const alert: PriceAlert = { ...duplicate, ...fields };
    const persisted = writeList(
      userStorageKey(ALERTS_KEY, userId),
      existing.map((a) => (a.id === alert.id ? alert : a)),
    );
    const synced = await syncPriceAlert(alert, userId);
    return { alert, synced, duplicate: true, persisted };
  }

  const alert: PriceAlert = { ...fields, id: newId(), createdAt: new Date().toISOString() };
  const persisted = writeList(userStorageKey(ALERTS_KEY, userId), [alert, ...existing].slice(0, MAX_ITEMS));
  const synced = await syncPriceAlert(alert, userId);
  return { alert, synced, duplicate: false, persisted };
}

export async function togglePriceAlertActive(
  id: string,
  active: boolean,
  userId?: string | null,
): Promise<{ alert: PriceAlert | null; synced: boolean; persisted: boolean }> {
  const existing = listPriceAlerts(userId);
  const current = existing.find((a) => a.id === id);
  if (!current) return { alert: null, synced: false, persisted: false };
  const alert = { ...current, active };
  const persisted = writeList(userStorageKey(ALERTS_KEY, userId), existing.map((a) => (a.id === id ? alert : a)));
  let synced = false;
  if (userId) {
    const { data, error } = await supabase
      .from('price_alerts')
      .update({ active })
      .eq('id', id)
      .eq('user_id', userId)
      .select('id');
    synced = !error && Array.isArray(data) && data.length > 0
      ? true
      : await syncPriceAlert(alert, userId);
  }
  return { alert, synced, persisted };
}

export async function updatePriceAlert(
  id: string,
  patch: Partial<Pick<PriceAlert, 'title' | 'targetPrice' | 'active' | 'frequency'>>,
  userId?: string | null,
): Promise<{ alert: PriceAlert | null; synced: boolean; persisted: boolean }> {
  const existing = listPriceAlerts(userId);
  const current = existing.find((a) => a.id === id);
  if (!current) return { alert: null, synced: false, persisted: false };
  const target = Math.round(Number(patch.targetPrice ?? current.targetPrice));
  if (!Number.isFinite(target) || target <= 0) return { alert: null, synced: false, persisted: false };
  const alert: PriceAlert = {
    ...current, ...patch, targetPrice: target,
    title: cleanText(patch.title ?? current.title, 200) || current.title,
    frequency: normalizeFrequency(patch.frequency ?? current.frequency),
  };
  const persisted = writeList(userStorageKey(ALERTS_KEY, userId), existing.map((a) => (a.id === id ? alert : a)));
  const synced = await syncPriceAlert(alert, userId);
  return { alert, synced, persisted };
}

export async function removePriceAlert(
  id: string,
  userId?: string | null,
): Promise<{ synced: boolean; persisted: boolean }> {
  const persisted = writeList(userStorageKey(ALERTS_KEY, userId), listPriceAlerts(userId).filter((a) => a.id !== id));
  if (!userId) return { synced: false, persisted };
  const { error } = await supabase
    .from('price_alerts')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  return { synced: !error, persisted };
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
  alerts: PriceAlert[] = listPriceAlerts(), /* aktív fiók névtere */
): TriggeredAlert[] {
  const triggered: TriggeredAlert[] = [];
  for (const alert of alerts) {
    if (!alert.active || alert.frequency === 'off' || !Number.isFinite(alert.targetPrice) || alert.targetPrice <= 0) continue;
    const words = foldText(alert.query).split(/\s+/).filter(Boolean);
    let best: TriggeredAlert | null = null;
    for (const listing of listings) {
      const price = Number(listing.price);
      if (!Number.isFinite(price) || price > alert.targetPrice) continue;
      const matches = alert.listingId
        ? listing.id === alert.listingId
        : words.length > 0 &&
          words.every((word) => foldText(`${listing.title} ${listing.description ?? ''}`).includes(word));
      if (matches && (!best || price < best.price)) {
        best = { alert, listingId: listing.id, listingTitle: listing.title, price };
      }
    }
    if (best) triggered.push(best);
  }
  return triggered;
}

export type { CommunityListingType };
