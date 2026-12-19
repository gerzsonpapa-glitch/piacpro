/**
 * Hirdetésfeladás kötelező mezői — egyetlen forrás a feladás, a
 * szerkesztés, az aukcióindítás és a szabályzat számára.
 *
 * Korábban a szabályzat árat írt elő kötelezőként, a feladás viszont
 * ár és kép nélkül is engedett közzétenni (üres ár csendben 0 Ft lett),
 * a kategória pedig hirdetésnél kötelező, aukciónál opcionális volt,
 * a szabályzat meg egyiket sem részletezte. Ez a mátrix rögzíti a
 * közös, típusonkénti szabályt:
 *
 * - regular (eladó):  fotó + 0 Ft-nál nagyobb ár + kategória kötelező.
 *   Ingyenes átadáshoz az „Ingyen elvihető” típus való, nem a 0 Ft.
 * - free (ingyenes):  fotó + kategória kötelező, az ár mindig 0 Ft.
 * - swap (csere):     fotó + kategória kötelező, ár csak tájékoztató.
 * - wanted (keresem): kategória kötelező; fotó és keret opcionális
 *   (a keresett tárgyról nem feltétlenül van saját fotó).
 * - help/lost/event:  fotó, ár és kategória is opcionális (segítség,
 *   elveszett–talált, esemény; ár = jutalom/belépő, ha van).
 * - auction:          fotó + kikiáltási ár (>0) + kategória kötelező.
 */
export type ListingRequirementType =
  | 'regular' | 'free' | 'swap' | 'wanted' | 'help' | 'lost' | 'event' | 'auction';

export interface ListingRequirements {
  photoRequired: boolean;
  /** 'positive' = 0-nál nagyobb ár kell; 'zero' = ár mindig 0; 'optional' = üres/0 is lehet. */
  price: 'positive' | 'zero' | 'optional';
  categoryRequired: boolean;
  /** Típushoz tartozó mezők: eseménynél/segítségnél nincs használt–új állapot,
   *  alkuképes ár, szállítás és termékkategória. */
  showPrice: boolean;
  priceLabel: string;
  showCondition: boolean;
  showNegotiable: boolean;
  showDelivery: boolean;
  showCategory: boolean;
}

export const LISTING_REQUIREMENTS: Record<ListingRequirementType, ListingRequirements> = {
  regular: { photoRequired: true, price: 'positive', categoryRequired: true, showPrice: true, priceLabel: 'Ár', showCondition: true, showNegotiable: true, showDelivery: true, showCategory: true },
  free: { photoRequired: true, price: 'zero', categoryRequired: true, showPrice: false, priceLabel: 'Ár', showCondition: true, showNegotiable: false, showDelivery: true, showCategory: true },
  swap: { photoRequired: true, price: 'optional', categoryRequired: true, showPrice: true, priceLabel: 'Tájékoztató érték', showCondition: true, showNegotiable: false, showDelivery: true, showCategory: true },
  wanted: { photoRequired: false, price: 'optional', categoryRequired: true, showPrice: true, priceLabel: 'Keret', showCondition: false, showNegotiable: false, showDelivery: false, showCategory: true },
  help: { photoRequired: false, price: 'optional', categoryRequired: false, showPrice: true, priceLabel: 'Díj', showCondition: false, showNegotiable: false, showDelivery: false, showCategory: false },
  lost: { photoRequired: false, price: 'optional', categoryRequired: false, showPrice: true, priceLabel: 'Jutalom', showCondition: false, showNegotiable: false, showDelivery: false, showCategory: false },
  event: { photoRequired: false, price: 'optional', categoryRequired: false, showPrice: true, priceLabel: 'Belépő', showCondition: false, showNegotiable: false, showDelivery: false, showCategory: false },
  auction: { photoRequired: true, price: 'positive', categoryRequired: true, showPrice: true, priceLabel: 'Kikiáltási ár', showCondition: true, showNegotiable: false, showDelivery: false, showCategory: true },
};

export function listingRequirements(type: string | null | undefined): ListingRequirements {
  return LISTING_REQUIREMENTS[(type ?? 'regular') as ListingRequirementType]
    ?? LISTING_REQUIREMENTS.regular;
}

export interface ListingRequirementInput {
  type: string | null | undefined;
  /** Nyers ármező; üres string = nincs megadva. */
  price: string | number | null | undefined;
  imageCount: number;
  categoryId: string | null | undefined;
}

/** Hiányzó kötelező mezők magyar nevei; üres tömb = közzétehető. */
export function missingListingRequirements(input: ListingRequirementInput): string[] {
  const req = listingRequirements(input.type);
  const missing: string[] = [];
  if (req.photoRequired && input.imageCount < 1) missing.push('legalább egy fotó');
  const priceText = input.price == null ? '' : String(input.price).trim();
  const amount = priceText === '' ? null : Number(priceText);
  if (req.price === 'positive' && (amount == null || !Number.isFinite(amount) || amount <= 0)) {
    missing.push(input.type === 'auction' ? 'kikiáltási ár (0 Ft-nál nagyobb)' : 'ár (0 Ft-nál nagyobb; ingyenes átadáshoz válaszd az „Ingyen elvihető” típust)');
  }
  if (req.categoryRequired && !input.categoryId) missing.push('kategória');
  return missing;
}
