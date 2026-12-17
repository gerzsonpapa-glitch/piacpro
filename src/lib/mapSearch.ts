import { distanceKm, findSettlement, type Settlement } from './settlements';
import { listingPoint, listingSettlementName, nearestSettlement, type GeoPoint } from './community';
import type { Listing } from './types';

/**
 * Térképes keresés tiszta logikája (klaszterezés + felirat-elhelyezés),
 * hogy DOM nélkül tesztelhető legyen. Nincs külső térkép-CDN: a pontok
 * településszintű koordinátákból vetülnek saját SVG-re.
 */

export interface MapCluster {
  key: string;
  name: string;
  /** Ismert település-e (csak ilyenre lehet távolságszűrőt kapcsolni). */
  known: boolean;
  point: GeoPoint;
  km: number;
  listings: Listing[];
}

export interface ClusterResult {
  /** Sugáron belüli, térképen mutatott csoportok. */
  inside: MapCluster[];
  /** Helyhez köthető, de sugáron kívüli hirdetések száma. */
  outsideCount: number;
  /** Helyadat nélküli (térképre nem tehető) hirdetések száma. */
  unmappedCount: number;
}

export function clusterListings(
  listings: Listing[],
  center: Settlement,
  radiusKm: number,
): ClusterResult {
  const byKey = new Map<string, MapCluster>();
  let outsideCount = 0;
  let unmappedCount = 0;
  for (const listing of listings) {
    const storedPoint = listingPoint(listing);
    const rawName = listingSettlementName(listing)
      ?? (storedPoint ? nearestSettlement(storedPoint)?.settlement.name : null)
      ?? 'Környék';
    const knownSettlement = findSettlement(rawName);
    // Ismert településnél a pont mindig a településközpont (távolságban is):
    // sosem pontos cím, és az azonos település hirdetései egy jelvényre esnek.
    const clusterPoint = knownSettlement
      ? { lat: knownSettlement.lat, lng: knownSettlement.lng }
      : storedPoint;
    if (!clusterPoint) { unmappedCount += 1; continue; }
    const km = distanceKm(center, clusterPoint);
    if (!Number.isFinite(km) || km > radiusKm) { outsideCount += 1; continue; }
    const name = knownSettlement?.name ?? rawName;
    const existing = byKey.get(name);
    if (existing) existing.listings.push(listing);
    else {
      byKey.set(name, {
        key: name,
        name,
        known: Boolean(knownSettlement),
        point: clusterPoint,
        km: distanceKm(center, clusterPoint),
        listings: [listing],
      });
    }
  }
  const inside = [...byKey.values()]
    .sort((a, b) => b.listings.length - a.listings.length || a.km - b.km);
  return { inside, outsideCount, unmappedCount };
}

// ── Felirat-ütközés elkerülése ─────────────────────────────────────────────
// Minden felirat befoglaló dobozt kap; jelöltenként több pozíciót próbálunk
// (fölötte/alatta/jobbra/balra/átlósan), és csak ütközésmentes helyre kerül
// név. A jelvények és a középpont dobozai előre foglaltak.

export interface LabelCandidate {
  name: string;
  x: number;
  y: number;
  /** Nagyobb = fontosabb (középpont, hirdetéses település). */
  priority: number;
  fontSize: number;
  /** A pont körüli foglalt sugár (jelvény), amit a felirat nem takarhat. */
  reserveRadius: number;
}

export interface PlacedLabel {
  name: string;
  x: number;
  y: number;
  anchor: 'middle' | 'start' | 'end';
  fontSize: number;
}

interface Box { x1: number; y1: number; x2: number; y2: number }

function overlaps(a: Box, b: Box, gap = 3): boolean {
  return a.x1 < b.x2 + gap && a.x2 > b.x1 - gap && a.y1 < b.y2 + gap && a.y2 > b.y1 - gap;
}

export function placeLabels(
  candidates: LabelCandidate[],
  width: number,
  height: number,
  maxLabels: number,
): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const boxes: Box[] = candidates.map((c) => ({
    x1: c.x - c.reserveRadius, y1: c.y - c.reserveRadius,
    x2: c.x + c.reserveRadius, y2: c.y + c.reserveRadius,
  }));
  const sorted = [...candidates].sort((a, b) => b.priority - a.priority);
  for (const c of sorted) {
    if (placed.length >= maxLabels) break;
    // Serif betűnél ~0,58× betűméret az átlagos karakter-szélesség.
    const w = c.name.length * c.fontSize * 0.58 + 10;
    const h = c.fontSize + 7;
    const r = c.reserveRadius + 5;
    const tries: Array<{ cx: number; cy: number; anchor: PlacedLabel['anchor'] }> = [
      { cx: c.x, cy: c.y - r - h / 2, anchor: 'middle' },
      { cx: c.x, cy: c.y + r + h / 2, anchor: 'middle' },
      { cx: c.x + r + w / 2, cy: c.y, anchor: 'start' },
      { cx: c.x - r - w / 2, cy: c.y, anchor: 'end' },
      { cx: c.x + r * 0.75 + w / 2, cy: c.y - r * 0.75 - h / 2, anchor: 'start' },
      { cx: c.x - r * 0.75 - w / 2, cy: c.y - r * 0.75 - h / 2, anchor: 'end' },
      { cx: c.x + r * 0.75 + w / 2, cy: c.y + r * 0.75 + h / 2, anchor: 'start' },
      { cx: c.x - r * 0.75 - w / 2, cy: c.y + r * 0.75 + h / 2, anchor: 'end' },
    ];
    for (const t of tries) {
      const box: Box = { x1: t.cx - w / 2, y1: t.cy - h / 2, x2: t.cx + w / 2, y2: t.cy + h / 2 };
      if (box.x1 < 4 || box.x2 > width - 4 || box.y1 < 4 || box.y2 > height - 4) continue;
      // A saját pont dobozával való érintkezés megengedett (a felirat a
      // pont mellé simul), minden mással ütközésnek számít.
      const own = boxes[candidates.indexOf(c)];
      if (boxes.some((b) => b !== own && overlaps(box, b))) continue;
      boxes.push(box);
      placed.push({
        name: c.name,
        x: t.anchor === 'middle' ? t.cx : t.anchor === 'start' ? box.x1 + 5 : box.x2 - 5,
        y: t.cy + c.fontSize * 0.36,
        anchor: t.anchor,
        fontSize: c.fontSize,
      });
      break;
    }
  }
  return placed;
}
