import type { Auction, Listing } from './types';

// Supabase returns numeric columns as strings and reverse-FK joins as arrays.
// This normalizes a listing's auction field to a proper single object with numbers.
export function normalizeListingAuction(listing: Listing): Listing {
  let auction = listing.auction;
  if (!auction) return listing;
  if (Array.isArray(auction)) auction = (auction as unknown[])[0] as typeof auction ?? undefined;
  if (!auction) return { ...listing, auction: undefined };
  return {
    ...listing,
    auction: {
      ...auction,
      current_price: Number(auction.current_price),
      starting_price: Number(auction.starting_price),
      min_bid_increment: Number(auction.min_bid_increment),
      bid_count: Number(auction.bid_count ?? 0),
      extension_count: Number(auction.extension_count ?? 0),
      duration_hours: ([1, 6, 24, 48, 72].includes(Number(auction.duration_hours)) ? Number(auction.duration_hours) : 24) as Auction['duration_hours'],
      has_reserve: auction.has_reserve === true,
      reserve_met: auction.reserve_met !== false,
      fulfillment_status: auction.fulfillment_status ?? 'not_applicable',
    },
  };
}

/**
 * Áthidaló aukció-objektum a nyilvános hirdetésből, ha az auctions sor
 * a kliens számára nem olvasható (pl. hiányzó SELECT policy: a lista
 * üres, a részletező „nem található”, miközben adminban látszik).
 * Az id üres: licitálni ezzel nem lehet (a felület letiltja), csak a
 * hirdetés és a kikiáltási ár jelenik meg — kitalált licitadat nélkül.
 */
export function auctionFromListing(listing: Listing): Listing {
  if (listing.auction) return normalizeListingAuction(listing);
  const price = Number(listing.price) || 0;
  return {
    ...listing,
    auction: {
      id: '',
      listing_id: listing.id,
      seller_id: listing.seller_id,
      starting_price: price,
      current_price: price,
      min_bid_increment: 500,
      duration_hours: 24,
      ends_at: listing.created_at,
      ended_at: listing.ended_at ?? listing.sold_at ?? null,
      timer_started: false,
      timer_started_at: null,
      extension_count: 0,
      status: listing.status === 'sold' ? 'sold' : listing.status === 'ended' ? 'ended' : 'active',
      winner_id: null,
      bid_count: 0,
      has_reserve: false,
      reserve_met: true,
      fulfillment_status: 'not_applicable',
      created_at: listing.created_at,
      updated_at: listing.updated_at,
    },
  };
}

/**
 * Egységes árformázás minden felületen: egész forint, magyar ezres
 * tagolás, „Ft” utótag. Szövegként érkező (numeric oszlop) és
 * tizedes értéket is elfogad; érvénytelen érték nem „NaN Ft” lesz.
 */
export function formatPrice(price: number | string | null | undefined): string {
  const value = typeof price === 'string' ? Number(price.replace(/\s/g, '').replace(',', '.')) : price;
  if (value === null || value === undefined || !Number.isFinite(value)) return '— Ft';
  return `${new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 }).format(Math.round(value))} Ft`;
}

/**
 * Galériaképek normalizálása megjelenítéshez: tömb, JSON-szöveg vagy
 * egyetlen URL is jöhet; üres/whitespace/null elem és duplikátum nem
 * maradhat, különben üres képhely és hibás darabszám jelenik meg.
 * Tárolt adatot nem módosít, csak a megjelenített listát tisztítja.
 */
export function normalizeGalleryImages(raw: unknown): string[] {
  let values: unknown[] = [];
  if (Array.isArray(raw)) values = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      values = Array.isArray(parsed) ? parsed : [raw];
    } catch { values = [raw]; }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const url = value.trim();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

/** Első használható galériakép, vagy null (üres első elem átugorva). */
export function firstGalleryImage(raw: unknown): string | null {
  return normalizeGalleryImages(raw)[0] ?? null;
}

export function formatRelativeTime(date: string): string {
  const now = new Date();
  const then = new Date(date);
  if (Number.isNaN(then.getTime())) return 'Ismeretlen időpont';
  const diffMs = now.getTime() - then.getTime();
  // Jövőbeli időpont (óraeltérés / hibás adat) ne „Most”-ként jelenjen meg
  // korlátlanul: egy napnál távolabbi jövő a dátumot mutatja.
  if (diffMs < -24 * 3600000) return then.toLocaleDateString('hu-HU');
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Most';
  if (diffMins < 60) return `${diffMins} perce`;
  if (diffHours < 24) return `${diffHours} órája`;
  if (diffDays < 7) return `${diffDays} napja`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} hete`;
  return then.toLocaleDateString('hu-HU');
}

export function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

/**
 * Appends Supabase image transform params for width-limited delivery.
 * Only applies to Supabase storage URLs; passes through all other URLs unchanged.
 */
export function getOptimizedImageUrl(url: string | null | undefined, width: number): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    if (u.hostname.endsWith('.supabase.co') && u.pathname.includes('/storage/')) {
      // A transform CSAK a render végponton működik. Az object/public URL-re
      // tett width paramétert a Supabase figyelmen kívül hagyja, ezért a
      // kártya eddig a több MB-os eredetit töltötte (akadás, placeholder).
      u.pathname = u.pathname
        .replace('/storage/v1/object/public/', '/storage/v1/render/image/public/')
        .replace('/storage/v1/object/sign/', '/storage/v1/render/image/sign/');
      u.searchParams.delete('t');
      u.searchParams.set('width', String(width));
      u.searchParams.set('quality', '80');
      u.searchParams.set('format', 'webp');
      return u.toString();
    }
  } catch {
    // not a valid URL, return as-is
  }
  return url;
}

export function getImageSrcSet(url: string | null | undefined, widths: number[]): string | undefined {
  if (!url) return undefined;
  const entries = widths.map((w) => `${getOptimizedImageUrl(url, w)} ${w}w`);
  return entries.join(', ');
}

export type OnlineStatus = 'online' | 'recently' | 'offline';

export function getOnlineStatus(lastSeen: string | null | undefined): OnlineStatus {
  if (!lastSeen) return 'offline';
  const seenAt = new Date(lastSeen).getTime();
  if (Number.isNaN(seenAt)) return 'offline';
  const diffMs = Date.now() - seenAt;
  if (diffMs < -5 * 60 * 1000) return 'offline';
  if (diffMs < 3 * 60 * 1000) return 'online';
  if (diffMs < 30 * 60 * 1000) return 'recently';
  return 'offline';
}

export function getOnlineLabel(lastSeen: string | null | undefined): string {
  if (!lastSeen) return 'Utoljára látva: ismeretlen';
  const status = getOnlineStatus(lastSeen);
  if (status === 'online') return 'Aktív';
  if (status === 'recently') return `Aktív volt ${formatRelativeTime(lastSeen)}`;
  return `Utoljára látva: ${formatRelativeTime(lastSeen)}`;
}

// 12 főcsoport, alkategóriákkal. Az alkategória-nevek változatlanok:
// a meglévő állás/álláskereső sorok category értéke továbbra is érvényes,
// csak a felület mutat főcsoportot először a 120+ lapos lista helyett.
export const JOB_CATEGORY_GROUPS = [
  { label: 'Raktár, logisztika, szállítás', categories: ['Targoncavezető', 'Raktáros', 'Komissiózó', 'Csomagoló / Szortírozó', 'Rakodó / Áruátvevő', 'Logisztika / Készletgazdálkodás', 'Sofőr / Fuvarozó', 'Kamionsofőr', 'Buszsofőr', 'Taxisofőr', 'Futár / Kézbesítő', 'Postás / Levélkézbesítő', 'Költöztető'] },
  { label: 'Kereskedelem, bolt', categories: ['Bolti eladó', 'Pénztáros', 'Árufeltöltő', 'Üzletvezető / Üzletasszisztens', 'Kereskedelmi képviselő', 'Értékesítő', 'Nagykereskedelmi ügyintéző', 'Benzinkutas', 'Ingatlanértékesítő', 'Biztosítási ügynök'] },
  { label: 'Vendéglátás, turizmus', categories: ['Pincér / Felszolgáló', 'Szakács / Séf', 'Cukrász / Pék', 'Konyhai kisegítő', 'Mosogató', 'Barista / Bárpultos', 'Éttermi vezető / Menedzser', 'Szobaasszony', 'Recepciós', 'Idegenvezető'] },
  { label: 'Építőipar, szakmunka', categories: ['Kőműves / Építőipari munkás', 'Segédmunkás', 'Villanyszerelő', 'Vízvezetékszerelő / Gázszerelő', 'Festő / Tapétázó', 'Burkoló', 'Ács / Tetőfedő', 'Asztalos', 'Lakatos', 'Bádogos', 'Üveges', 'Darus / Gépkezelő', 'Klíma- / Fűtésszerelő', 'Épületgépész'] },
  { label: 'Gyártás, ipar, javítás', categories: ['Gyári munkás / Összeszerelő', 'Hegesztő', 'Gépi forgácsoló / CNC-kezelő', 'Autószerelő', 'Karbantartó', 'Elektroműszerész', 'Minőségellenőr', 'Műszakvezető / Termelésvezető', 'Nyomdai munkás', 'Varrónő / Textilipari munkás', 'Élelmiszeripari munkás / Hentes'] },
  { label: 'Mezőgazdaság, kert, állat', categories: ['Mezőgazdasági munkás', 'Traktoros / Mezőgazdasági gépkezelő', 'Állattenyésztő / Állatgondozó', 'Kertész / Parkfenntartó', 'Erdészeti munkás', 'Szőlész / Borász', 'Állatorvos'] },
  { label: 'Szolgáltatás, takarítás, szépség', categories: ['Takarító / Tisztasági', 'Háztartási segítő', 'Gyermekfelügyelő', 'Idősgondozó', 'Hulladékkezelő / Közterület-fenntartó', 'Fodrász / Kozmetikus', 'Masszőr / Testápoló', 'Manikűrös / Pedikűrös', 'Tetováló', 'Sminkes', 'Biztonsági őr / Portás', 'Tűzoltó / Mentős'] },
  { label: 'Iroda, pénzügy, IT', categories: ['Irodai adminisztrátor', 'Ügyfélszolgálatos', 'Titkár / Asszisztens', 'Adatrögzítő', 'Könyvelő / Pénzügyi ügyintéző', 'Banki ügyintéző', 'HR / Személyzeti ügyintéző', 'Jogász / Jogi asszisztens', 'Mérnök', 'Projektmenedzser', 'Beszerző', 'Szoftverfejlesztő / Programozó', 'Rendszergazda / IT-üzemeltető', 'Webfejlesztő', 'IT-ügyfélszolgálat / Helpdesk', 'Adatelemző / BI-fejlesztő', 'Szoftvertesztelő', 'UX / UI designer'] },
  { label: 'Egészség, oktatás, szociális', categories: ['Ápoló / Gondozó', 'Orvos / Egészségügyi szakember', 'Szociális munkás / Segítő', 'Gyógytornász / Fizikoterapeuta', 'Gyógyszerész', 'Fogorvos / Asszisztens', 'Pszichológus / Logopédus', 'Tanár / Oktató', 'Óvónő / Gondozó', 'Nevelő / Pedagógiai asszisztens', 'Edző / Sportszakember', 'Nyelvtanár / Fordító'] },
  { label: 'Média, kreatív', categories: ['Grafikus / Designer', 'Fotós / Videós', 'Marketing / Social media', 'Copywriter / Tartalom-előállító', 'Újságíró / Szerkesztő', 'Rendezvényszervező'] },
  { label: 'Diák, alkalmi, külföldi', categories: ['Diákmunka / Nyári munka', 'Alkalmi munka / Részmunkaidő', 'Otthoni / távmunka', 'Azonnali kezdés', 'Nyugdíjas munka', 'Külföldi munka – EU', 'Külföldi munka – Egyéb'] },
  { label: 'Egyéb', categories: ['Egyéb'] },
] as const;

export const JOB_CATEGORIES = [
  'Összes',
  ...JOB_CATEGORY_GROUPS.flatMap((g) => g.categories),
] as const;

export function jobCategoryGroupOf(category: string | null | undefined): string {
  if (!category || category === 'Összes') return '';
  return JOB_CATEGORY_GROUPS.find((g) => (g.categories as readonly string[]).includes(category))?.label ?? '';
}

export function jobCategoriesOfGroup(groupLabel: string | null | undefined): readonly string[] {
  return JOB_CATEGORY_GROUPS.find((g) => g.label === groupLabel)?.categories ?? [];
}

export type JobCategory = (typeof JOB_CATEGORIES)[number];

export const HUNGARIAN_COUNTIES = [
  'Bács-Kiskun megye',
  'Baranya megye',
  'Békés megye',
  'Borsod-Abaúj-Zemplén megye',
  'Csongrád-Csanád megye',
  'Fejér megye',
  'Győr-Moson-Sopron megye',
  'Hajdú-Bihar megye',
  'Heves megye',
  'Jász-Nagykun-Szolnok megye',
  'Komárom-Esztergom megye',
  'Nógrád megye',
  'Pest megye',
  'Somogy megye',
  'Szabolcs-Szatmár-Bereg megye',
  'Tolna megye',
  'Vas megye',
  'Veszprém megye',
  'Zala megye',
  'Budapest',
] as const;

export type HungarianCounty = (typeof HUNGARIAN_COUNTIES)[number];

export { RANK_CONFIG, RANK_LEVELS, resolveRank, deriveRankLevel, nextRankHint } from './rank';

/**
 * Felhasználó által megadott külső link biztonságos alakja.
 * Csak http(s) URL-t enged át (javascript:/data: stb. -> null), a
 * séma nélküli címet https:// előtaggal egészíti ki. Így egy közvetlenül
 * az adatbázisba írt veszélyes séma sem kerülhet href-be.
 */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}
