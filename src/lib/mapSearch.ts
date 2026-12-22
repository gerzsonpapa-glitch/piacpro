import { distanceKm, type Settlement } from './settlements';
import type { GeoPoint } from './community';
import { settlementForItem } from './contentMap';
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
    // Ugyanaz a településfelismerés és számolás, mint a főoldali globális
    // és az oldalankénti ContentMap térképeken. Korábban a kereső saját
    // logikája „Komárom-Esztergom, Kesztölc” helyadatot máshová számolhatott,
    // ezért térhetett el a Kesztölc-darabszám a főoldaltól.
    const settlement = settlementForItem({
      id: listing.id, kind: 'listing', title: listing.title,
      settlement: listing.settlement, location: listing.location,
      lat: listing.lat, lng: listing.lng,
    });
    if (!settlement) { unmappedCount += 1; continue; }
    const point = { lat: settlement.lat, lng: settlement.lng };
    const km = distanceKm(center, point);
    if (!Number.isFinite(km) || km > radiusKm) { outsideCount += 1; continue; }
    const existing = byKey.get(settlement.name);
    if (existing) existing.listings.push(listing);
    else {
      byKey.set(settlement.name, {
        key: settlement.name,
        name: settlement.name,
        known: true,
        point,
        km,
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
