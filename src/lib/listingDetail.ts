import { distanceKm, findSettlement } from './settlements';

/** Részletező tiszta logika: lapozás, ártörténet, válaszidő, biztonságos átvétel. */

export function swipeDirection(dx: number, dy: number): 'next' | 'prev' | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy) * 1.4) return null;
  return dx < 0 ? 'next' : 'prev';
}

export function clampZoom(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(3, Math.max(1, scale));
}

export interface PricePoint { price: number; created_at: string }
export interface PriceHistorySummary {
  points: PricePoint[];
  originalPrice: number;
  currentPrice: number;
  dropAmount: number;
  dropPercent: number;
  isDrop: boolean;
}

export function summarizePriceHistory(rows: unknown, currentPrice: number): PriceHistorySummary | null {
  if (!Array.isArray(rows) || !Number.isFinite(currentPrice) || currentPrice <= 0) return null;
  const points = rows.flatMap((row) => {
    if (!row || typeof row !== 'object') return [];
    const r = row as Record<string, unknown>;
    const price = Number(r.price);
    const created = typeof r.created_at === 'string' ? r.created_at : '';
    return Number.isFinite(price) && price > 0 && created ? [{ price, created_at: created }] : [];
  }).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (points.length < 2) return null;
  const originalPrice = points[0].price;
  const dropAmount = originalPrice - currentPrice;
  return {
    points, originalPrice, currentPrice,
    dropAmount: Math.max(0, dropAmount),
    dropPercent: dropAmount > 0 ? Math.round((dropAmount / originalPrice) * 100) : 0,
    isDrop: dropAmount > 0,
  };
}

export function responseTimeLabel(medianMinutes: unknown, speed?: string | null): string {
  const minutes = Number(medianMinutes);
  if (Number.isFinite(minutes) && minutes > 0) {
    if (minutes < 60) return `Általában ${Math.max(1, Math.round(minutes))} percen belül válaszol`;
    if (minutes < 60 * 24) return `Általában ${Math.round(minutes / 60)} órán belül válaszol`;
    return `Általában ${Math.round(minutes / (60 * 24))} napon belül válaszol`;
  }
  if (speed === 'fast') return 'Gyorsan válaszol';
  if (speed === 'medium') return 'Általában egy napon belül válaszol';
  if (speed === 'slow') return 'Lassan válaszol';
  return 'Válaszidő még nincs mérve';
}

export interface SafePickup {
  settlement: string;
  county: string | null;
  distanceKm: number | null;
  distanceLabel: string | null;
}

/**
 * Csak települést ad vissza. Utca/házszám jellegű location sosem jelenik meg:
 * ismert településnév kell a settlement mezőből vagy a location első részéből.
 */
export function safePickup(
  listing: { settlement?: string | null; location?: string | null },
  viewerSettlement?: string | null,
): SafePickup | null {
  const candidates = [listing.settlement, listing.location?.split(',')[0]]
    .map((v) => v?.trim()).filter(Boolean) as string[];
  for (const candidate of candidates) {
    const found = findSettlement(candidate);
    if (!found) continue;
    const viewer = viewerSettlement ? findSettlement(viewerSettlement) : undefined;
    const km = viewer ? distanceKm(viewer, found) : null;
    return {
      settlement: found.name,
      county: found.county,
      distanceKm: km,
      distanceLabel: km == null ? null : km < 1 ? 'helyben' : `kb. ${Math.round(km)} km tőled`,
    };
  }
  return null;
}
