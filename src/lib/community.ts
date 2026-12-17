import { SETTLEMENTS, distanceKm, findSettlement, type Settlement } from './settlements';
import { resolveRank, type RankProfileLike } from './rank';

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
};

export function listingTypeLabel(type: string | null | undefined): string {
  if (!type) return 'Hirdetés';
  return communityTypeMeta(type)?.label ?? BASE_TYPE_LABELS[type] ?? 'Hirdetés';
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
  const amount = Number(price ?? 0);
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

// ── Ellenőrzött jelvény ──────────────────────────────────────────────────────

export interface VerifiedProfileLike extends RankProfileLike {
  verified?: boolean | null;
  is_verified?: boolean | null;
  trust_level?: number | null;
  is_producer_approved?: boolean | null;
  is_business_owner?: boolean | null;
}

export interface VerifiedInfo {
  level: 'verified' | 'trusted';
  label: string;
  description: string;
}

/**
 * Jelvény csak valós jel alapján jár: admin által ellenőrzött profil
 * (verified), jóváhagyott termelő, magas trust_level, vagy a rangrendszer
 * (rank.ts) szerint legalább „Megbízható eladó” szint. Új felhasználó
 * nem kap jelvényt — a hiányát nem is tüntetjük fel negatívumként.
 */
export function resolveVerified(profile: VerifiedProfileLike | null | undefined): VerifiedInfo | null {
  if (!profile) return null;
  if (profile.verified || profile.is_verified || profile.is_producer_approved) {
    return {
      level: 'verified',
      label: 'Ellenőrzött',
      description: 'A PiacPro ellenőrizte ezt a profilt.',
    };
  }
  const rank = resolveRank(profile);
  if (Number(profile.trust_level ?? 0) >= 3 || rank.level >= 3) {
    return {
      level: 'verified',
      label: 'Ellenőrzött eladó',
      description: `Sok sikeres eladás és jó értékelések alapján (${rank.title}).`,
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
  const town = settlement?.trim();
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
  lat?: number | null;
  lng?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  settlement?: string | null;
  location?: string | null;
}

/** Hirdetés településszintű pontja: tárolt koordináta, különben településnév. */
export function listingPoint(listing: ListingPointLike): GeoPoint | null {
  const lat = listing.latitude ?? listing.lat;
  const lng = listing.longitude ?? listing.lng;
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  const bySettlement = listing.settlement ? findSettlement(listing.settlement) : undefined;
  if (bySettlement) return { lat: bySettlement.lat, lng: bySettlement.lng };
  if (listing.location) {
    // A location formátuma jellemzően „Település, Megye”.
    const first = listing.location.split(',')[0]?.trim();
    const byLocation = first ? findSettlement(first) : undefined;
    if (byLocation) return { lat: byLocation.lat, lng: byLocation.lng };
  }
  return null;
}

export function listingSettlementName(listing: ListingPointLike): string | null {
  if (listing.settlement?.trim()) return listing.settlement.trim();
  const first = listing.location?.split(',')[0]?.trim();
  return first && findSettlement(first) ? first : null;
}

export function nearestSettlement(point: GeoPoint): { settlement: Settlement; km: number } | null {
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
  return SETTLEMENTS.map((settlement) => ({ settlement, km: distanceKm(center, settlement) }))
    .filter(({ km }) => km <= radiusKm)
    .sort((a, b) => a.km - b.km);
}

export function distanceLabel(km: number): string {
  if (!Number.isFinite(km)) return '';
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
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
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
export const NOTIFICATION_PREFS_EVENT = 'piacpro:notification-prefs-changed';

export function loadNotificationPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      savedSearch: parsed.savedSearch !== false,
      priceDrop: parsed.priceDrop !== false,
      messages: parsed.messages !== false,
      community: parsed.community === true,
      emailDigest: parsed.emailDigest === 'daily' || parsed.emailDigest === 'weekly' ? parsed.emailDigest : 'off',
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    window.dispatchEvent(new CustomEvent(NOTIFICATION_PREFS_EVENT, { detail: prefs }));
  } catch {
    // Privát mód / betelt tároló: a beállítás ilyenkor csak erre a munkamenetre él.
  }
}
