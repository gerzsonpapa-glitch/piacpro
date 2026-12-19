// Eladott hirdetés és lezárt aukció a lezárástól 24 órán át látszik a
// nyilvános listákban (főoldal, keresés, aukciólista), utána eltűnik.
// Közvetlen link és profil-előzmény nem érintett.
export const CLOSED_VISIBLE_MS = 24 * 60 * 60 * 1000;

export function closedCutoffIso(now = Date.now()): string {
  return new Date(now - CLOSED_VISIBLE_MS).toISOString();
}

type ListingLike = {
  status?: string | null;
  sold_at?: string | null;
  ended_at?: string | null;
  updated_at?: string | null;
};

export function listingClosedAt(l: ListingLike): number | null {
  for (const v of [l.sold_at, l.ended_at, l.updated_at]) {
    const t = v ? Date.parse(v) : NaN;
    if (Number.isFinite(t)) return t;
  }
  return null;
}

/** Nyilvános listában mutatható-e: aktív, vagy 24 órán belül kelt el/zárult. */
export function isPubliclyVisibleListing(l: ListingLike, now = Date.now()): boolean {
  if (!l.status || l.status === 'active') return true;
  if (l.status !== 'sold' && l.status !== 'ended') return false;
  const closedAt = listingClosedAt(l);
  return closedAt !== null && closedAt >= now - CLOSED_VISIBLE_MS;
}

/**
 * PostgREST or-szűrő listings lekérdezéshez, a fenti szabállyal egyezően.
 * sold_at/ended_at hiányában updated_at a lezárási idő.
 */
export function publicListingOrFilter(now = Date.now()): string {
  const c = closedCutoffIso(now);
  return [
    'status.eq.active',
    `and(status.in.(sold,ended),sold_at.gte.${c})`,
    `and(status.in.(sold,ended),sold_at.is.null,ended_at.gte.${c})`,
    `and(status.in.(sold,ended),sold_at.is.null,ended_at.is.null,updated_at.gte.${c})`,
  ].join(',');
}

type AuctionLike = {
  status?: string | null;
  ends_at?: string | null;
  updated_at?: string | null;
  timer_started?: boolean | null;
};

export function auctionClosedAt(a: AuctionLike): number | null {
  for (const v of [a.ends_at, a.updated_at]) {
    const t = v ? Date.parse(v) : NaN;
    if (Number.isFinite(t)) return t;
  }
  return null;
}

export function isAuctionClosed(a: AuctionLike, now = Date.now()): boolean {
  if (a.status === 'ended' || a.status === 'sold') return true;
  return a.status === 'active' && Boolean(a.timer_started)
    && a.ends_at !== null && a.ends_at !== undefined
    && Date.parse(a.ends_at) <= now;
}

/** Lezárt aukció listában: csak a zárástól számított 24 órán belül. */
export function isRecentlyClosedAuction(a: AuctionLike, now = Date.now()): boolean {
  if (!isAuctionClosed(a, now)) return false;
  const closedAt = auctionClosedAt(a);
  return closedAt !== null && closedAt >= now - CLOSED_VISIBLE_MS;
}

/** PostgREST or-szűrő auctions „lezárult” fülhöz (24 órás ablak). */
export function closedAuctionOrFilter(now = Date.now()): string {
  const c = closedCutoffIso(now);
  const nowIso = new Date(now).toISOString();
  return [
    `and(status.in.(ended,sold),ends_at.gte.${c})`,
    `and(status.in.(ended,sold),ends_at.is.null,updated_at.gte.${c})`,
    `and(status.eq.active,timer_started.eq.true,ends_at.lte.${nowIso},ends_at.gte.${c})`,
  ].join(',');
}
