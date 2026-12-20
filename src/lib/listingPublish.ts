import { supabase } from './supabase';
import { roundCoordinate } from './coordinates';

export interface ListingPublishError {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}

export interface ListingPublishInput {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  price: number;
  categoryId: string | null;
  condition: string;
  location: string;
  settlement: string | null;
  lat: number | null;
  lng: number | null;
  phone: string;
  contactEmail: string;
  images: string[];
  videoUrl: string;
  negotiable: boolean;
  deliveryOptions: string[];
  listingType: string;
  eventStartsAt?: string | null;
  eventEndsAt?: string | null;
  eventPlace?: string | null;
  helpUrgencyRequested?: boolean;
  /** Automatikus figyelő döntése: 'pending' = moderálásig nem nyilvános. */
  moderationStatus?: 'active' | 'pending';
}

type Payload = Record<string, unknown>;
type InsertClient = {
  from: (table: string) => {
    insert: (payload: Payload) => Promise<{ error: ListingPublishError | null }>;
  };
};

const OPTIONAL_COLUMNS = new Set([
  'settlement', 'lat', 'lng', 'latitude', 'longitude', 'status',
  'moderation_status', 'currency', 'condition', 'phone', 'contact_email',
  'video_url', 'negotiable', 'delivery_options', 'listing_type',
  'event_starts_at', 'event_ends_at', 'event_place', 'help_urgency_requested',
]);

const NOT_NULL_DEFAULTS: Record<string, unknown> = {
  description: '',
  condition: 'used',
  location: '',
  phone: '',
  contact_email: '',
  images: [],
  video_url: '',
  negotiable: false,
  delivery_options: ['personal'],
  listing_type: 'regular',
  status: 'active',
  moderation_status: 'active',
  currency: 'HUF',
  settlement: '',
};

const FIELD_LABELS: Record<string, string> = {
  seller_id: 'eladó fiókja',
  category_id: 'kategória',
  title: 'cím',
  description: 'leírás',
  price: 'ár',
  condition: 'állapot',
  location: 'helyszín',
  settlement: 'település',
  phone: 'telefonszám',
  contact_email: 'kapcsolattartási e-mail',
  images: 'képek',
  video_url: 'videó',
  negotiable: 'alkuképesség',
  delivery_options: 'szállítási mód',
  listing_type: 'hirdetéstípus',
  status: 'hirdetés állapota',
  moderation_status: 'moderációs állapot',
};

/**
 * A felhasználó szövegében kifejezetten megadott forintár (pl. „1100 Ft”,
 * „1 100 forint”, „ár: 1100”). Az AI által javasolt ár ezt sosem írhatja
 * felül: az AI becslése (pl. 1086) nem jutalék/átszámítás, csak tipp —
 * a megadott ár az irányadó. Csak Ft/forint/ár környezetben értelmezünk
 * számot, hogy méret/darabszám ne legyen árrá.
 */
export function parseExplicitHufPrice(text: string): number | null {
  const normalized = text.replace(/\u00a0/g, ' ');
  const patterns = [
    /(\d{1,3}(?:[ .]\d{3})+|\d+)\s*(?:ft|forint)\b/i,
    /(?:ár|ara|áron|kikiáltási ár)\s*[:=]?\s*(\d{1,3}(?:[ .]\d{3})+|\d+)/i,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;
    const value = Number(match[1].replace(/[ .]/g, ''));
    if (Number.isInteger(value) && value > 0 && value <= 100_000_000) return value;
  }
  return null;
}

export function newListingId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function basePayload(input: ListingPublishInput): Payload {
  return {
    id: input.id,
    seller_id: input.sellerId,
    title: input.title.trim(),
    description: input.description.trim(),
    price: input.price,
    category_id: input.categoryId,
    condition: input.condition,
    location: input.location,
    // Üres szöveg, nem null: az élő sémában ezek NOT NULL DEFAULT '' oszlopok
    // lehetnek, null-lal az egész közzététel elhasalt üres elérhetőségnél.
    phone: input.phone.trim(),
    contact_email: input.contactEmail.trim(),
    images: input.images,
    video_url: input.videoUrl,
    negotiable: input.negotiable,
    delivery_options: input.deliveryOptions,
    listing_type: input.listingType,
    status: 'active',
    moderation_status: input.moderationStatus ?? 'active',
    currency: 'HUF',
  };
}

/**
 * Az élő listings séma eltérhet a repótól (lat/lng helyett kézzel készült
 * latitude/longitude, hiányzó opcionális oszlopok). Egyetlen felesleges
 * oszlop eddig az egész közzétételt eldobta generikus hibával, ezért
 * séma-hibánál változatokat próbálunk — a lényegi mezőket sosem hagyjuk el.
 */
export function listingPayloadVariants(input: ListingPublishInput): Payload[] {
  const base = basePayload(input);
  const communityFields: Payload = {};
  if (input.listingType === 'event') {
    communityFields.event_starts_at = input.eventStartsAt || null;
    communityFields.event_ends_at = input.eventEndsAt || null;
    communityFields.event_place = input.eventPlace?.trim() || null;
  }
  if (input.listingType === 'help') {
    communityFields.help_urgency_requested = input.helpUrgencyRequested === true;
  }
  const withCoords = {
    ...base,
    ...communityFields,
    settlement: input.settlement,
    lat: roundCoordinate(input.lat),
    lng: roundCoordinate(input.lng),
  };
  const withLatitude = {
    ...base,
    settlement: input.settlement,
    latitude: roundCoordinate(input.lat),
    longitude: roundCoordinate(input.lng),
  };
  const minimal: Payload = { ...base };
  delete minimal.status;
  // Visszatartott (pending) hirdetésnél a moderation_status sosem
  // hagyható el, különben az adatbázis alapértéke nyilvánossá tenné.
  if (input.moderationStatus !== 'pending') delete minimal.moderation_status;
  delete minimal.currency;
  return [withCoords, withLatitude, base, minimal];
}

export function errorColumn(error: ListingPublishError): string | null {
  const text = `${error.message || ''} ${error.details || ''}`;
  const patterns = [
    /'([a-z_]+)' column/i,
    /column "?([a-z_]+)"? of relation/i,
    /column (?:public\.)?listings\.([a-z_]+)/i,
    /null value in column "([a-z_]+)"/i,
    /Key \(([a-z_]+)\)=/i,
    // Check-constraint neve hordozza a mezőt, pl.
    // listings_moderation_status_check, listings_price_check.
    /constraint "listings_([a-z_]+)_check"/i,
    // Enum típusú oszlop kézzel készült sémán, pl.
    // invalid input value for enum listing_condition: "like-new"
    /enum [a-z_.]*?(moderation_status|listing_type|delivery_options|condition|status|currency)/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

function isSchemaError(error: ListingPublishError): boolean {
  const code = error.code || '';
  if (['42703', '42P01', 'PGRST204', 'PGRST205'].includes(code)) return true;
  return /column|schema cache|does not exist/i.test(error.message || '');
}

/** Pontos, magyar, mezőszintű hibaüzenet a Supabase hibából. */
export function describeListingPublishError(error: ListingPublishError): string {
  const code = error.code || '';
  const message = error.message || '';
  const column = errorColumn(error);
  const field = column ? (FIELD_LABELS[column] || column) : null;
  let reason: string;
  if (code === '42501' || /row-level security|permission denied/i.test(message)) {
    reason = 'Nincs jogosultság a közzétételhez: jelentkezz be újra a saját fiókoddal. Ha a fiókod tiltott, hirdetés nem adható fel.';
  } else if (code === '23503' || /foreign key/i.test(message)) {
    reason = column === 'category_id'
      ? 'A kiválasztott kategória már nem létezik. Frissítsd az oldalt, és válassz kategóriát újra.'
      : 'Az eladó profilja nem található az adatbázisban. Jelentkezz ki és be újra, majd próbáld megint.';
  } else if (code === '23502' || /null value/i.test(message)) {
    reason = field
      ? `A(z) ${field} mező kötelező az adatbázisban, de üres maradt. Töltsd ki, és próbáld újra.`
      : 'Egy kötelező mező üres maradt. Ellenőrizd a címet, kategóriát, árat és helyszínt.';
  } else if (code === '23514' || /check constraint/i.test(message)) {
    reason = /listing_type/i.test(message)
      ? 'Ez a hirdetéstípus még nem aktív az adatbázisban. Add fel sima eladó hirdetésként, vagy próbáld újra később.'
      : `Az egyik érték nem felel meg az adatbázis szabályának${field ? ` (${field})` : ''}. Ellenőrizd az árat, állapotot és hirdetéstípust.`;
  } else if (code === '22P02' || /invalid input syntax/i.test(message)) {
    reason = field
      ? `A(z) ${field} értéke érvénytelen formátumú. Válaszd ki újra, és próbáld megint.`
      : 'Az egyik mező értéke érvénytelen formátumú. Ellenőrizd a kategóriát és az árat.';
  } else if (isSchemaError(error)) {
    reason = `Az adatbázis sémája eltér a felülettől${column ? ` (hiányzó oszlop: ${column})` : ''}. Ez nem a te hibád — jelezd a „Hiba vagy ötlet?” gombbal, a hirdetés adatai megmaradtak az űrlapon.`;
  } else if (/fetch|network|failed to fetch/i.test(message)) {
    reason = 'Hálózati hiba történt közzététel közben. Ellenőrizd a kapcsolatot, és próbáld újra — az űrlap adatai megmaradtak.';
  } else {
    reason = message
      ? `Az adatbázis ezt a hibát adta: ${message}`
      : 'Ismeretlen hiba történt közzététel közben. Próbáld újra; ha ismétlődik, jelezd a „Hiba vagy ötlet?” gombbal.';
  }
  return code ? `${reason} (Hibakód: ${code})` : reason;
}

/**
 * Közzététel visszatérő sor olvasása nélkül: az azonosítót a kliens adja,
 * így az INSERT utáni SELECT RLS/grant hibája nem dobhatja el a sikeres
 * mentést, és újraküldésnél ugyanaz az id nem hoz létre duplikátumot
 * (23505 = már létrejött ezzel az id-vel, az sikernek számít).
 */
export async function publishListing(
  input: ListingPublishInput,
  client: InsertClient = supabase as unknown as InsertClient,
): Promise<{ id: string; error: ListingPublishError | null; droppedCommunityFields?: boolean }> {
  let lastError: ListingPublishError | null = null;
  let droppedCommunityFields = false;
  const communityColumns = new Set(['event_starts_at', 'event_ends_at', 'event_place', 'help_urgency_requested']);
  for (const variant of listingPayloadVariants(input)) {
    const payload: Payload = { ...variant };
    // Egy változaton belül séma-/NOT NULL hibánál mezőnként alkalmazkodunk.
    for (let attempt = 0; attempt < 12; attempt += 1) {
      let error: ListingPublishError | null;
      try {
        ({ error } = await client.from('listings').insert(payload));
      } catch (thrown) {
        error = {
          message: thrown instanceof Error ? thrown.message : 'network error',
        };
      }
      if (!error) return { id: input.id, error: null, droppedCommunityFields };
      if (error.code === '23505') return { id: input.id, error: null, droppedCommunityFields };
      lastError = error;
      const column = errorColumn(error);
      if (isSchemaError(error) && column && column in payload && OPTIONAL_COLUMNS.has(column)) {
        // Visszatartott hirdetést nem teszünk közzé moderációs mező nélkül.
        if (column === 'moderation_status' && input.moderationStatus === 'pending') return { id: input.id, error };
        if (communityColumns.has(column)) droppedCommunityFields = true;
        delete payload[column];
        continue;
      }
      if ((error.code === '23502' || /null value/i.test(error.message || ''))
        && column && column in NOT_NULL_DEFAULTS && payload[column] == null) {
        payload[column] = NOT_NULL_DEFAULTS[column];
        continue;
      }
      if (error.code === '23514' || error.code === '22P02'
        || /check constraint|invalid input value for enum/i.test(error.message || '')) {
        // Élő check/enum értékkészlet eltérhet (pl. moderation_status csak
        // 'pending'-et fogad, condition enumban nincs 'like-new'): az
        // opcionális mezőt elhagyva az adatbázis alapértéke lép életbe,
        // a hirdetés lényegi adatai nem vesznek el.
        if (column === 'condition' && payload.condition !== 'used') {
          payload.condition = 'used';
          continue;
        }
        if (column && OPTIONAL_COLUMNS.has(column) && column in payload) {
          if (column === 'moderation_status' && input.moderationStatus === 'pending') return { id: input.id, error };
          if (communityColumns.has(column)) droppedCommunityFields = true;
          delete payload[column];
          continue;
        }
        if (/listing_type/i.test(error.message || '') && input.listingType === 'regular' && 'listing_type' in payload) {
          delete payload.listing_type;
          continue;
        }
      }
      // Nem séma jellegű hiba (RLS, FK, jogosultság): nem próbáljuk újra
      // más változattal, pontos üzenettel adjuk vissza.
      if (!isSchemaError(error) && error.code !== '23502') {
        return { id: input.id, error };
      }
      break;
    }
  }
  return { id: input.id, error: lastError };
}
