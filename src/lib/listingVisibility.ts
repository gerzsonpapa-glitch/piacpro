/**
 * Lezárt (elkelt / véget ért) hirdetések láthatósága és akciói.
 *
 * A 20261217210000 migráció óta a sold/ended hirdetés (aktív moderálással)
 * nyilvánosan olvasható, hogy a régi link ne üres „nem található” oldalt
 * adjon, hanem egyértelmű Elkelt/Lezárult állapotot. A kapcsolattartási
 * adatok viszont lezárt hirdetésnél nem tartoznak a nyilvánosságra:
 * a felület nem mutatja őket (csak a tulajdonos látja a sajátját), és
 * üzenet/vásárlás/licit/kedvenc-hozzáadás sem lehetséges.
 *
 * Tiszta függvények, hogy a scripts/test-core.mjs hálózat nélkül
 * ellenőrizhesse őket.
 */

export type ListingStatusLike = string | null | undefined;

/** Elkelt vagy lezárult (de nem törölt) hirdetés. */
export function isClosedListingStatus(status: ListingStatusLike): boolean {
  return status === 'sold' || status === 'ended';
}

export function isActiveListingStatus(status: ListingStatusLike): boolean {
  return status === 'active';
}

/**
 * Banner-szöveg lezárt hirdetésre, null ha nem lezárt.
 * Aukciónál az aukció státusza is számít (sold/ended/cancelled).
 */
export function closedListingBanner(
  listingStatus: ListingStatusLike,
  auctionStatus?: ListingStatusLike,
  canMessageWinner = false,
): string | null {
  if (listingStatus === 'sold' || auctionStatus === 'sold') {
    return canMessageWinner ? 'Ez a termék már elkelt. Licit már nem lehetséges; a nyertes és az eladó üzenhet egymásnak.' : 'Ez a termék már elkelt. Üzenet, vásárlás és licit már nem lehetséges.';
  }
  if (listingStatus === 'ended' || auctionStatus === 'ended') {
    return canMessageWinner ? 'Ez az aukció lezárult. Licit már nem lehetséges; a nyertes és az eladó üzenhet egymásnak.' : 'Ez a hirdetés lezárult. Üzenet, vásárlás és licit már nem lehetséges.';
  }
  if (auctionStatus === 'cancelled') {
    return 'Ez az aukció visszavonásra került. Licit már nem lehetséges.';
  }
  return null;
}

/** Üzenet / vásárlás / licit csak aktív hirdetésnél, nem sajátra. */
export function canInteractWithListing(
  status: ListingStatusLike,
  isOwner: boolean,
): boolean {
  return isActiveListingStatus(status) && !isOwner;
}

/**
 * Kedvenc: aktív hirdetés hozzáadható; lezártnál csak a meglévő
 * kedvenc távolítható el (új mentésnek nincs értelme).
 */
export function canToggleFavorite(
  status: ListingStatusLike,
  isOwner: boolean,
  isFavorited: boolean,
): boolean {
  if (isOwner) return false;
  if (isActiveListingStatus(status)) return true;
  return isClosedListingStatus(status) && isFavorited;
}

/** Elérhetőség (telefon/e-mail) csak aktív hirdetésnél vagy tulajdonosnak. */
export function shouldShowListingContact(
  status: ListingStatusLike,
  isOwner: boolean,
): boolean {
  return isOwner || isActiveListingStatus(status);
}

/**
 * Védelmi másolat: lezárt hirdetésnél nem-tulajdonos néző esetén a
 * kapcsolattartási mezőket üresre cseréljük, hogy akkor se kerüljenek
 * a felületre (vagy megosztásba), ha a lekérdezés visszaadta őket.
 */
export function sanitizeListingContact<T extends {
  status?: ListingStatusLike;
  seller_id?: string | null;
  phone?: string | null;
  contact_email?: string | null;
}>(listing: T, viewerId: string | null | undefined): T {
  const isOwner = !!viewerId && !!listing.seller_id && viewerId === listing.seller_id;
  if (shouldShowListingContact(listing.status, isOwner)) return listing;
  if (!listing.phone && !listing.contact_email) return listing;
  return { ...listing, phone: '', contact_email: '' };
}
