/**
 * Profilaktivitás valós, már betöltött adatokból — külön aktivitástábla
 * nélkül. Nyilvános profilnál csak nyilvános esemény (hirdetés, kapott
 * értékelés) kerülhet bele; a kedvenc/mentett keresés/árfigyelés kizárólag
 * a saját profilban jelenik meg, ezért azokat a hívó csak saját profilnál
 * adja át.
 */

export type ProfileActivityKind =
  | 'listing'
  | 'sold'
  | 'rating'
  | 'favorite'
  | 'saved-search'
  | 'price-alert'
  | 'joined';

export interface ProfileActivityItem {
  id: string;
  kind: ProfileActivityKind;
  title: string;
  detail?: string;
  at: string;
  /** Belső útvonal, ha az esemény megnyitható. */
  path?: string;
}

interface ListingLike {
  id: string;
  title: string;
  status: string;
  listing_type?: string | null;
  created_at: string;
  sold_at?: string | null;
}

interface RatingLike {
  id: string;
  score: number;
  created_at: string;
  rater?: { full_name?: string | null; username?: string | null } | null;
}

export interface ProfileActivityInput {
  listings: ListingLike[];
  ratings: RatingLike[];
  joinedAt?: string | null;
  /** Csak saját profilnál. */
  favorites?: Array<{ listing: ListingLike; favoritedAt?: string | null }>;
  /** Csak saját profilnál. */
  savedSearches?: Array<{ id: string; name: string; createdAt: string; path: string }>;
  /** Csak saját profilnál. */
  priceAlerts?: Array<{ id: string; title: string; createdAt: string; path: string }>;
  limit?: number;
}

function validDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function buildProfileActivity(input: ProfileActivityInput): ProfileActivityItem[] {
  const items: ProfileActivityItem[] = [];

  for (const listing of input.listings) {
    const created = validDate(listing.created_at);
    if (created) {
      items.push({
        id: `listing-${listing.id}`,
        kind: 'listing',
        title: listing.listing_type === 'auction' ? 'Aukció indítva' : 'Hirdetés feladva',
        detail: listing.title,
        at: created,
        path: listing.listing_type === 'auction' ? `/auction/${listing.id}` : `/listing/${listing.id}`,
      });
    }
    const sold = listing.status === 'sold' ? validDate(listing.sold_at) : null;
    if (sold) {
      items.push({
        id: `sold-${listing.id}`,
        kind: 'sold',
        title: 'Sikeres eladás',
        detail: listing.title,
        at: sold,
        path: `/listing/${listing.id}`,
      });
    }
  }

  for (const rating of input.ratings) {
    const at = validDate(rating.created_at);
    if (!at) continue;
    const score = Number(rating.score);
    items.push({
      id: `rating-${rating.id}`,
      kind: 'rating',
      title: 'Új értékelés',
      detail: [
        Number.isFinite(score) ? `${score.toFixed(0)} csillag` : null,
        rating.rater?.full_name || rating.rater?.username || null,
      ].filter(Boolean).join(' · ') || undefined,
      at,
    });
  }

  for (const favorite of input.favorites ?? []) {
    const at = validDate(favorite.favoritedAt);
    if (!at) continue;
    items.push({
      id: `favorite-${favorite.listing.id}`,
      kind: 'favorite',
      title: 'Kedvencnek jelölve',
      detail: favorite.listing.title,
      at,
      path: `/listing/${favorite.listing.id}`,
    });
  }

  for (const search of input.savedSearches ?? []) {
    const at = validDate(search.createdAt);
    if (!at) continue;
    items.push({
      id: `saved-search-${search.id}`,
      kind: 'saved-search',
      title: 'Mentett keresés',
      detail: search.name,
      at,
      path: search.path,
    });
  }

  for (const alert of input.priceAlerts ?? []) {
    const at = validDate(alert.createdAt);
    if (!at) continue;
    items.push({
      id: `price-alert-${alert.id}`,
      kind: 'price-alert',
      title: 'Árfigyelés beállítva',
      detail: alert.title,
      at,
      path: alert.path,
    });
  }

  const joined = validDate(input.joinedAt);
  if (joined) {
    items.push({ id: 'joined', kind: 'joined', title: 'Csatlakozott a PiacPro közösségéhez', at: joined });
  }

  const limit = Math.min(30, Math.max(1, Math.round(input.limit ?? 8) || 8));
  return items
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}
