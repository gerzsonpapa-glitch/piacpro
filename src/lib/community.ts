import { SETTLEMENTS, distanceKm, findSettlement, type Settlement } from './settlements';
import { resolveRank, type RankProfileLike } from './rank';
import { userStorageKey } from './userStorage';
import { roundedPoint } from './coordinates';

/**
 * Közösségi bővítések közös logikája: hirdetéstípusok, ellenőrzött jelvény,
 * biztonságos találkozás, településszintű helymeghatározás, értesítési
 * beállítások. Pontos lakcímet / GPS-koordinátát sehol nem tárolunk:
 * a böngészős helymeghatározás eredményéből csak a legközelebbi település
 * neve marad meg a felületen.
 */

// ── Közösségi hirdetéstípusok ────────────────────────────────────────────────

export type CommunityListingType = 'free' | 'swap' | 'help' | 'lost' | 'event' | 'wanted';

export interface CommunityTypeMeta {
  type: CommunityListingType;
  label: string;
  shortLabel: string;
  description: string;
  /** Mit jelent az ármező ennél a típusnál (üres = nincs ár). */
  priceHint: string;
  titlePlaceholder: string;
  descriptionPlaceholder: string;
}

export const COMMUNITY_TYPES: CommunityTypeMeta[] = [
  {
    type: 'free',
    label: 'Ingyen elvihető',
    shortLabel: 'Ingyenes',
    description: 'Add oda ingyen, amire már nincs szükséged — valakinek még jól jöhet.',
    priceHint: 'Ingyenes hirdetésnél az ár mindig 0 Ft.',
    titlePlaceholder: 'pl. Ingyen elvihető kanapé, csak el kell szállítani',
    descriptionPlaceholder: 'Írd le az állapotát, mikor és hol vehető át…',
  },
  {
    type: 'swap',
    label: 'Csere',
    shortLabel: 'Csere',
    description: 'Cseréld el, amid van, arra, amire szükséged van — pénz nélkül.',
    priceHint: 'Az ár tájékoztató érték lehet, vagy hagyd üresen.',
    titlePlaceholder: 'pl. Biciklit cserélnék gyerekülésre',
    descriptionPlaceholder: 'Mit adsz, és mit szeretnél érte cserébe?…',
  },
  {
    type: 'help',
    label: 'Segítségkérés / felajánlás',
    shortLabel: 'Segítség',
    description: 'Kérj segítséget a környékbeliektől, vagy ajánld fel a sajátodat.',
    priceHint: 'Hagyd üresen, ha ingyenes segítségről van szó.',
    titlePlaceholder: 'pl. Segítség kell költözéshez szombaton',
    descriptionPlaceholder: 'Miben kell segítség, mikor és hol?…',
  },
  {
    type: 'lost',
    label: 'Elveszett / talált',
    shortLabel: 'Elveszett–talált',
    description: 'Elveszett kedvenc, kulcs vagy irat — és a megtalált tárgyak is ide kerülnek.',
    priceHint: 'Jutalom esetén írd be az összeget, különben hagyd üresen.',
    titlePlaceholder: 'pl. Elveszett fekete macska a Fő utca környékén',
    descriptionPlaceholder: 'Mikor és hol tűnt el / találtad, milyen ismertetőjelei vannak?…',
  },
  {
    type: 'event',
    label: 'Helyi esemény',
    shortLabel: 'Esemény',
    description: 'Börze, vásár, közösségi program a településeden.',
    priceHint: 'Belépő esetén írd be az árat, ingyenes programnál hagyd üresen.',
    titlePlaceholder: 'pl. Bababörze a művelődési házban',
    descriptionPlaceholder: 'Mikor kezdődik, hol lesz, mit érdemes tudni róla?…',
  },
  {
    type: 'wanted',
    label: 'Keresem',
    shortLabel: 'Keresem',
    description: 'Írd ki, mit keresel — hátha valakinél ott porosodik a padláson.',
    priceHint: 'Írd be, legfeljebb mennyit szánnál rá (keret).',
    titlePlaceholder: 'pl. Keresek használt gyerekbiciklit 20 colos méretben',
    descriptionPlaceholder: 'Milyen állapotban, milyen áron keresed?…',
  },
];

const COMMUNITY_TYPE_SET = new Set<string>(COMMUNITY_TYPES.map((t) => t.type));

export function isCommunityType(value: string | null | undefined): value is CommunityListingType {
  return !!value && COMMUNITY_TYPE_SET.has(value);
}

export function communityTypeMeta(type: string | null | undefined): CommunityTypeMeta | null {
  return COMMUNITY_TYPES.find((t) => t.type === type) ?? null;
}

const BASE_TYPE_LABELS: Record<string, string> = {
  regular: 'Hirdetés',
  auction: 'Aukció',
  job: 'Állás',
  donation: 'Adomány',
  shop: 'Bolt',
  producer: 'Termelő',
  service: 'Szolgáltatás',
  job_seeker: 'Álláskereső',
};

/** Az adatbázis listing_type checkjével egyező teljes értékkészlet. */
export const LISTING_TYPES = [
  ...Object.keys(BASE_TYPE_LABELS),
  ...COMMUNITY_TYPES.map((t) => t.type),
] as const;
export type ListingTypeValue = (typeof LISTING_TYPES)[number];

const LISTING_TYPE_SET = new Set<string>(LISTING_TYPES);

export function isListingType(value: string | null | undefined): value is ListingTypeValue {
  return !!value && LISTING_TYPE_SET.has(value);
}

/** Mentett keresésben szűrőként használható típusok ('community' = minden közösségi). */
export function isSavedSearchType(value: string | null | undefined): boolean {
  return value === '' || value === 'regular' || value === 'community' || value === 'job_seeker' || isCommunityType(value);
}

/** Ismeretlen / hiányzó típusból biztonságos alapérték (sima hirdetés). */
export function normalizeListingType(value: string | null | undefined): ListingTypeValue {
  return isListingType(value) ? value : 'regular';
}

export function listingTypeLabel(type: string | null | undefined): string {
  if (!type) return 'Hirdetés';
  if (type === 'community') return 'Közösségi hirdetések';
  // Ismeretlen (pl. régi) típust nem mutatunk sima hirdetésként.
  return communityTypeMeta(type)?.label ?? BASE_TYPE_LABELS[type] ?? 'Ismeretlen típus';
}

/** Típushoz igazított ár: ingyenesnél mindig 0, érvénytelen összegből 0. */
export function normalizeCommunityPrice(
  type: string | null | undefined,
  price: number | string | null | undefined,
): number {
  if (type === 'free') return 0;
  const amount = Number(price ?? 0);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0;
}

/**
 * Közösségi hirdetés típus–ár ellenőrzése. Magyar hibaüzenetet ad vissza,
 * vagy null-t, ha rendben van. (Az adatbázis free esetén price = 0-t kér.)
 */
export function validateCommunityListing(
  type: string | null | undefined,
  price: number | string | null | undefined,
): string | null {
  if (!isListingType(type)) return 'Válassz hirdetéstípust.';
  const amount = Number(price ?? 0);
  if (!Number.isFinite(amount) || amount < 0 || !Number.isInteger(amount)) return 'Az ár egész forintösszeg legyen, és nem lehet negatív.';
  if (type === 'free' && amount !== 0) return 'Ingyen elvihető hirdetésnél az ár mindig 0 Ft.';
  return null;
}

/**
 * Ár megjelenítése típus szerint. Közösségi típusoknál a 0 Ft nem „0 Ft”,
 * hanem a típus jelentése (Ingyenes, Csere, …); pozitív összegnél a
 * jelentést is jelezzük (keret, jutalom, belépő).
 */
export function communityPriceLabel(
  type: string | null | undefined,
  price: number | null | undefined,
  formatPrice: (n: number) => string,
): string {
  const amount = normalizeCommunityPrice(type, price);
  switch (type) {
    case 'free':
      return 'Ingyenes';
    case 'swap':
      return amount > 0 ? `Csere · kb. ${formatPrice(amount)}` : 'Csere';
    case 'help':
      return amount > 0 ? formatPrice(amount) : 'Segítség';
    case 'lost':
      return amount > 0 ? `Jutalom: ${formatPrice(amount)}` : 'Elveszett–talált';
    case 'event':
      return amount > 0 ? `Belépő: ${formatPrice(amount)}` : 'Ingyenes esemény';
    case 'wanted':
      return amount > 0 ? `Keret: ${formatPrice(amount)}` : 'Keresem';
    default:
      return formatPrice(amount);
  }
}

// ── Közösségi zárás, esemény és sürgősség ───────────────────────────────────

export type CommunityResolution = 'taken' | 'swapped' | 'found' | 'resolved' | 'completed';
export type HelpUrgencyStatus = 'none' | 'pending' | 'approved' | 'rejected';

export interface CommunityListingLike {
  listing_type?: string | null;
  status?: string | null;
  community_resolution?: string | null;
  community_resolved_at?: string | null;
  ended_at?: string | null;
  event_starts_at?: string | null;
  event_ends_at?: string | null;
  event_place?: string | null;
  help_urgency_requested?: boolean | null;
  help_urgency_status?: string | null;
  created_at?: string | null;
}

const RESOLUTION_BY_TYPE: Record<CommunityListingType, { value: CommunityResolution; button: string; label: string }> = {
  free: { value: 'taken', button: 'Elvitték', label: 'Elvitték' },
  swap: { value: 'swapped', button: 'Elcseréltük', label: 'Elcserélték' },
  wanted: { value: 'found', button: 'Megtaláltam', label: 'Megtalálta' },
  help: { value: 'resolved', button: 'Megoldódott', label: 'Megoldódott' },
  lost: { value: 'found', button: 'Megkerült', label: 'Megkerült' },
  event: { value: 'completed', button: 'Lezajlott', label: 'Lezajlott' },
};

export function communityCloseAction(type: string | null | undefined) {
  return isCommunityType(type) ? RESOLUTION_BY_TYPE[type] : null;
}

export function isCommunityResolved(listing: CommunityListingLike | null | undefined): boolean {
  return !!listing && isCommunityType(listing.listing_type)
    && (listing.status === 'ended' || listing.status === 'sold')
    && Boolean(listing.community_resolution || listing.community_resolved_at);
}

export function communityResolutionLabel(listing: CommunityListingLike | null | undefined): string | null {
  if (!listing || !isCommunityType(listing.listing_type)) return null;
  if (listing.community_resolution) {
    const known = Object.values(RESOLUTION_BY_TYPE).find((x) => x.value === listing.community_resolution);
    if (known) return known.label;
  }
  return isCommunityResolved(listing) ? RESOLUTION_BY_TYPE[listing.listing_type].label : null;
}

export function isApprovedUrgentHelp(listing: CommunityListingLike | null | undefined): boolean {
  return listing?.listing_type === 'help' && listing.help_urgency_status === 'approved';
}

export function helpUrgencyLabel(listing: CommunityListingLike | null | undefined): string | null {
  if (listing?.listing_type !== 'help') return null;
  if (listing.help_urgency_status === 'approved') return 'Sürgős segítség';
  if (listing.help_urgency_status === 'pending') return 'Sürgősség ellenőrzésre vár';
  return null;
}

export function validateEventFields(startsAt: string, endsAt: string, place: string): string | null {
  if (!startsAt) return 'Add meg az esemény kezdési időpontját.';
  const start = new Date(startsAt);
  if (Number.isNaN(start.getTime())) return 'Az esemény kezdési időpontja érvénytelen.';
  if (start.getTime() < Date.now() - 60 * 60 * 1000) return 'Az esemény kezdése nem lehet a múltban.';
  if (endsAt) {
    const end = new Date(endsAt);
    if (Number.isNaN(end.getTime()) || end <= start) return 'Az esemény vége a kezdés után legyen.';
    if (end.getTime() - start.getTime() > 31 * 24 * 60 * 60 * 1000) return 'Az esemény legfeljebb 31 napig tarthat.';
  }
  if (place.trim().length > 160) return 'Az esemény helye legfeljebb 160 karakter lehet.';
  return null;
}

export function eventDateLabel(listing: CommunityListingLike | null | undefined): string | null {
  if (!listing?.event_starts_at) return null;
  const start = new Date(listing.event_starts_at);
  if (Number.isNaN(start.getTime())) return null;
  const date = new Intl.DateTimeFormat('hu-HU', {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'long',
    hour: '2-digit', minute: '2-digit',
  }).format(start);
  const end = listing.event_ends_at ? new Date(listing.event_ends_at) : null;
  if (!end || Number.isNaN(end.getTime())) return date;
  const sameDay = start.toDateString() === end.toDateString();
  const endLabel = new Intl.DateTimeFormat('hu-HU', sameDay
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(end);
  return `${date} – ${endLabel}`;
}

/**
 * Főoldali közösségi sorrend: jóváhagyott sürgős segítség és közeli
 * esemény elöl, utána friss aktív, végül a 24 órás sikerek. A lezárt
 * siker nem szorítja ki az aktív segítséget, de látható marad.
 */
export function sortCommunityHome<T extends CommunityListingLike>(rows: T[], now = Date.now()): T[] {
  const score = (row: T) => {
    if (isApprovedUrgentHelp(row) && row.status === 'active') return 0;
    if (row.listing_type === 'event' && row.status === 'active' && row.event_starts_at) {
      const start = new Date(row.event_starts_at).getTime();
      if (Number.isFinite(start) && start >= now - 60 * 60 * 1000 && start <= now + 14 * 86400000) return 1;
    }
    if (row.listing_type === 'lost' && row.status === 'active') return 2;
    if (row.status === 'active') return 3;
    if (isCommunityResolved(row)) return 4;
    return 5;
  };
  return [...rows].sort((a, b) => score(a) - score(b)
    || new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime());
}

// ── Ellenőrzött jelvény ──────────────────────────────────────────────────────

export interface VerifiedProfileLike extends RankProfileLike {
  verified?: boolean | null;
  is_verified?: boolean | null;
  trust_level?: number | null;
  is_producer_approved?: boolean | null;
  is_business_owner?: boolean | null;
}

export interface VerifiedInfo {
  level: 'verified' | 'approved' | 'trusted';
  label: string;
  description: string;
}

/**
 * A jelvények jelentése szétválik, nem mosódik össze:
 * - „Ellenőrzött” csak admin által beállított jelre jár (verified /
 *   is_verified) — ez az egyetlen, amit a PiacPro tényleg ellenőrzött.
 * - „Jóváhagyott termelő” a termelői kérelem jóváhagyását jelenti,
 *   nem személyazonosság-ellenőrzést.
 * - „Megbízható (eladó)” aktivitásból számolódik (trust_level / rang),
 *   ezért nem kaphatja az „Ellenőrzött” nevet.
 * Új felhasználó nem kap jelvényt — a hiányát nem tüntetjük fel
 * negatívumként.
 */
export function resolveVerified(profile: VerifiedProfileLike | null | undefined): VerifiedInfo | null {
  if (!profile) return null;
  if (profile.verified || profile.is_verified) {
    return {
      level: 'verified',
      label: 'Ellenőrzött',
      description: 'A PiacPro adminisztrátora ellenőrizte ezt a profilt. Ez sem garancia: személyes átvételnél helyben ellenőrizz.',
    };
  }
  if (profile.is_producer_approved) {
    return {
      level: 'approved',
      label: 'Jóváhagyott termelő',
      description: 'A PiacPro jóváhagyta a termelői kérelmét. Ez nem személyazonosság-ellenőrzés.',
    };
  }
  const rank = resolveRank(profile);
  if (Number(profile.trust_level ?? 0) >= 3 || rank.level >= 3) {
    return {
      level: 'trusted',
      label: 'Megbízható eladó',
      description: `Sok sikeres eladás és jó értékelések alapján (${rank.title}). Nem admin-ellenőrzés.`,
    };
  }
  if (Number(profile.trust_level ?? 0) >= 2 || rank.level >= 2) {
    return {
      level: 'trusted',
      label: 'Megbízható',
      description: `Több sikeres eladáson és értékelésen van túl (${rank.title}).`,
    };
  }
  return null;
}

// ── Biztonságos találkozás ───────────────────────────────────────────────────

export const SAFE_MEETING_TIPS: string[] = [
  'Találkozzatok nyilvános, forgalmas helyen, lehetőleg nappal.',
  'Ne add meg előre a pontos lakcímedet; település szintjén egyeztessetek.',
  'Értékesebb tárgynál vigyél magaddal valakit, és helyben ellenőrizd a terméket.',
  'Előre utalást ismeretlennek ne küldj — fizess átvételkor, személyesen.',
  'Ha valami gyanús, jelezd a hirdetésnél a jelentés gombbal.',
];

/** Általános, településhez kötött találkozási hely-javaslatok (nem konkrét címek). */
export function safeMeetingPlaces(settlement?: string | null): string[] {
  const town = settlement?.replace(/\s+/g, ' ').trim().slice(0, 80);
  const prefix = town ? `${town} — ` : '';
  return [
    `${prefix}rendőrőrs vagy önkormányzat előtti nyilvános tér`,
    `${prefix}posta, könyvtár vagy művelődési ház bejárata`,
    `${prefix}forgalmas bolt vagy benzinkút parkolója, nappal`,
  ];
}

// ── Település / helymeghatározás ─────────────────────────────────────────────

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ListingPointLike {
  lat?: number | string | null;
  lng?: number | string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  settlement?: string | null;
  location?: string | null;
}

function validPoint(lat: unknown, lng: unknown): GeoPoint | null {
  // Tárolt koordináta is csak kerekítve használható (régi, pontos soroknál is).
  return roundedPoint(lat as number | string | null, lng as number | string | null);
}

/** Hirdetés településszintű pontja: tárolt koordináta, különben településnév. */
export function listingPoint(listing: ListingPointLike): GeoPoint | null {
  const stored = validPoint(listing.latitude ?? listing.lat, listing.longitude ?? listing.lng);
  if (stored) return stored;
  const settlementName = listingSettlementName(listing);
  const bySettlement = settlementName ? findSettlement(settlementName) : undefined;
  if (bySettlement) return { lat: bySettlement.lat, lng: bySettlement.lng };
  return null;
}

export function listingSettlementName(listing: ListingPointLike): string | null {
  if (listing.settlement?.trim()) {
    const known = findSettlement(listing.settlement.trim());
    if (known) return known.name;
  }
  const location = listing.location?.trim();
  if (!location) return listing.settlement?.trim() || null;
  // „Komárom-Esztergom, Esztergom”, „Esztergom környéke” stb. is
  // településhez köthető; korábban csak az első vessző előtti rész számított.
  const parts = location.split(/[,;/|]/).map((x) => x.trim()).filter(Boolean);
  for (const part of parts) {
    const known = findSettlement(part.replace(/\s+(környéke|környékén|város)$/i, ''));
    if (known) return known.name;
  }
  const lower = location.toLocaleLowerCase('hu-HU').replace(/komárom-esztergom/g, '');
  const contained = SETTLEMENTS.find((settlement) =>
    lower.includes(settlement.name.toLocaleLowerCase('hu-HU')));
  return contained?.name ?? listing.settlement?.trim() ?? null;
}

export function nearestSettlement(point: GeoPoint): { settlement: Settlement; km: number } | null {
  if (!validPoint(point?.lat, point?.lng)) return null;
  let best: { settlement: Settlement; km: number } | null = null;
  for (const settlement of SETTLEMENTS) {
    const km = distanceKm(point, settlement);
    if (!best || km < best.km) best = { settlement, km };
  }
  return best;
}

export function settlementsWithin(
  center: GeoPoint,
  radiusKm: number,
): Array<{ settlement: Settlement; km: number }> {
  if (!validPoint(center?.lat, center?.lng) || !Number.isFinite(radiusKm) || radiusKm < 0) return [];
  return SETTLEMENTS.map((settlement) => ({ settlement, km: distanceKm(center, settlement) }))
    .filter(({ km }) => km <= radiusKm)
    .sort((a, b) => a.km - b.km);
}

export function distanceLabel(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) return 'helyben';
  return `kb. ${Math.round(km)} km`;
}

/**
 * Böngészős helymeghatározás, csak felhasználói kattintásra.
 * A pontos koordinátát a hívó ne tárolja — csak a legközelebbi települést.
 */
export function requestGeolocation(): Promise<GeoPoint> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('Ez a böngésző nem támogatja a helymeghatározást. Válassz települést a listából.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => { const p = roundedPoint(pos.coords.latitude, pos.coords.longitude); if (p) resolve(p); else reject(new Error('Nem sikerült meghatározni a helyzetedet. Válassz települést a listából.')); },
      (err) => {
        const message =
          err.code === err.PERMISSION_DENIED
            ? 'Nem engedélyezted a helymeghatározást. Válassz települést a listából — úgy is működik.'
            : 'Most nem sikerült meghatározni a helyzetedet. Válassz települést a listából.';
        reject(new Error(message));
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 5 * 60 * 1000 },
    );
  });
}

// ── Értesítési beállítások (localStorage, később Supabase) ───────────────────

export interface NotificationPrefs {
  savedSearch: boolean;
  priceDrop: boolean;
  messages: boolean;
  community: boolean;
  emailDigest: 'off' | 'daily' | 'weekly';
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  savedSearch: true,
  priceDrop: true,
  messages: true,
  community: false,
  emailDigest: 'off',
};

const PREFS_KEY = 'piacpro:notification-prefs:v1';

/**
 * Őszinte kézbesítési állapot minden értesítési felületen (2026-12-21
 * élesítve, tulajdonosi e-mail és push próbával igazolva): értesítési
 * e-mailt/összefoglalót és push értesítést csak külön hozzájárulással
 * küldünk; a jelzés a PiacPro felületén is megjelenik.
 */
export const NOTIFICATION_DELIVERY_NOTICE =
  'Értesítési e-mailt (összefoglalót) és push értesítést csak akkor küldünk, ha itt külön bekapcsolod; hozzájárulásodat bármikor visszavonhatod. A jelzés a PiacPro felületén is megjelenik. Regisztrációs és jelszó-visszaállító e-mailt továbbra is küldünk. Reklámot sosem küldünk.';
export const NOTIFICATION_PREFS_EVENT = 'piacpro:notification-prefs-changed';

/** Sérült / részleges tárolt beállításból is biztonságos értékkészlet. */
export function normalizeNotificationPrefs(input: unknown): NotificationPrefs {
  const parsed = (input && typeof input === 'object' ? input : {}) as Partial<NotificationPrefs>;
  return {
    savedSearch: parsed.savedSearch !== false,
    priceDrop: parsed.priceDrop !== false,
    messages: parsed.messages !== false,
    community: parsed.community === true,
    emailDigest: parsed.emailDigest === 'daily' || parsed.emailDigest === 'weekly' ? parsed.emailDigest : 'off',
  };
}

export function loadNotificationPrefs(userId?: string | null): NotificationPrefs {
  try {
    const raw = localStorage.getItem(userStorageKey(PREFS_KEY, userId));
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    return normalizeNotificationPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

/** Visszaadja, sikerült-e tartósan elmenteni (privát módban nem feltétlenül). */
export function saveNotificationPrefs(prefs: NotificationPrefs, userId?: string | null): boolean {
  const normalized = normalizeNotificationPrefs(prefs);
  try {
    localStorage.setItem(userStorageKey(PREFS_KEY, userId), JSON.stringify(normalized));
    window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFS_EVENT, { detail: normalized }));
    return true;
  } catch {
    // Privát mód / betelt tároló: a beállítás ilyenkor csak erre a munkamenetre él.
    return false;
  }
}
