// Eladott hirdetés és lezárt aukció a lezárástól 24 órán át látszik a
// nyilvános listákban (főoldal, keresés, aukciólista), utána eltűnik.
// Közvetlen link és profil-előzmény nem érintett.
export const CLOSED_VISIBLE_MS = 24 * 60 * 60 * 1000;

export function closedCutoffIso(now = Date.now()): string {
  return new Date(now - CLOSED_VISIBLE_MS).toISOString();
}

type ListingLike = {
  status?: string | null;
  moderation_status?: string | null;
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
  // Moderáció: függő/rejtett/elutasított hirdetés sosem nyilvános, akkor
  // sem, ha az RLS tulajdonosnak/adminnak visszaadja a listalekérdezésben.
  // Enélkül a vendég függő hirdetése megjelent a nyilvános listában, a
  // részletezője viszont másnak/vendégnek „nem található” volt.
  if (l.moderation_status && l.moderation_status !== 'active') return false;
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
  const moderation = 'or(moderation_status.is.null,moderation_status.eq.active)';
  return [
    `and(${moderation},status.eq.active)`,
    `and(${moderation},status.in.(sold,ended),sold_at.gte.${c})`,
    `and(${moderation},status.in.(sold,ended),sold_at.is.null,ended_at.gte.${c})`,
    `and(${moderation},status.in.(sold,ended),sold_at.is.null,ended_at.is.null,updated_at.gte.${c})`,
  ].join(',');
}

type AuctionLike = {
  status?: string | null;
  ends_at?: string | null;
  ended_at?: string | null;
  updated_at?: string | null;
  timer_started?: boolean | null;
};

/**
 * Időzítő-szemantika egy helyen: az óra csak az első licittel indul.
 * timer_started=false/null esetén az ends_at csak helykitöltő (létrehozáskor
 * beírt jövőbeli időpont), lejáratot nem jelent — az aukció aktív és
 * licitálható, akárhány nap telt el. Lejárt csak elindult időzítővel lehet.
 */
export function isAuctionTimerExpired(a: AuctionLike, now = Date.now()): boolean {
  return Boolean(a.timer_started)
    && a.ends_at !== null && a.ends_at !== undefined
    && Date.parse(a.ends_at) <= now;
}

export function isActiveAuction(a: AuctionLike, now = Date.now()): boolean {
  return a.status === 'active' && !isAuctionTimerExpired(a, now);
}

export function auctionClosedAt(a: AuctionLike): number | null {
  // Valódi zárási idő: ended_at; elindult időzítőnél az ends_at a lejárat.
  // El nem indult időzítőnél az ends_at helykitöltő, nem zárási idő —
  // ilyenkor az updated_at (a lezáráskor frissül) az irányadó.
  const candidates = [a.ended_at, a.timer_started ? a.ends_at : null, a.updated_at];
  for (const v of candidates) {
    const t = v ? Date.parse(v) : NaN;
    if (Number.isFinite(t)) return t;
  }
  return null;
}

export function isAuctionClosed(a: AuctionLike, now = Date.now()): boolean {
  if (a.status === 'ended' || a.status === 'sold') return true;
  return a.status === 'active' && isAuctionTimerExpired(a, now);
}

/** Lezárt aukció listában: csak a zárástól számított 24 órán belül. */
export function isRecentlyClosedAuction(a: AuctionLike, now = Date.now()): boolean {
  if (!isAuctionClosed(a, now)) return false;
  const closedAt = auctionClosedAt(a);
  return closedAt !== null && closedAt >= now - CLOSED_VISIBLE_MS;
}

/** PostgREST or-szűrő auctions „aktív” fülhöz (időzítő-szemantikával). */
export function activeAuctionOrFilter(now = Date.now()): string {
  const nowIso = new Date(now).toISOString();
  return [
    'and(status.eq.active,timer_started.eq.false)',
    'and(status.eq.active,timer_started.is.null)',
    'and(status.eq.active,ends_at.is.null)',
    `and(status.eq.active,timer_started.eq.true,ends_at.gt.${nowIso})`,
  ].join(',');
}

/** PostgREST or-szűrő auctions „lezárult” fülhöz (24 órás ablak). */
export function closedAuctionOrFilter(now = Date.now()): string {
  const c = closedCutoffIso(now);
  const nowIso = new Date(now).toISOString();
  return [
    `and(status.in.(ended,sold),ended_at.gte.${c})`,
    `and(status.in.(ended,sold),ended_at.is.null,timer_started.eq.true,ends_at.gte.${c})`,
    `and(status.in.(ended,sold),ended_at.is.null,timer_started.eq.false,updated_at.gte.${c})`,
    `and(status.in.(ended,sold),ended_at.is.null,timer_started.is.null,updated_at.gte.${c})`,
    `and(status.in.(ended,sold),ended_at.is.null,ends_at.is.null,updated_at.gte.${c})`,
    `and(status.eq.active,timer_started.eq.true,ends_at.lte.${nowIso},ends_at.gte.${c})`,
  ].join(',');
}
