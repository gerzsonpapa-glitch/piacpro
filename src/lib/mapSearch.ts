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
