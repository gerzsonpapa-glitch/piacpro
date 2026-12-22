import { findSettlementInText, type Settlement } from './settlements';
import { nearestSettlement } from './community';

/**
 * Közös térkép-adat minden tartalmi oldalhoz.
 * Adatvédelem: jelölő csak ismert település központján állhat.
 * Pontos címből/koordinátából sem mutatunk pontos pontot: ha csak
 * koordináta van, a legközelebbi ismert település központjára tesszük.
 */
export type ContentMapKind =
  | 'listing' | 'auction' | 'job' | 'seeker' | 'producer' | 'business' | 'favorite';

export const CONTENT_MAP_KIND_LABELS: Record<ContentMapKind, string> = {
  listing: 'Hirdetés',
  auction: 'Aukció',
  job: 'Állás',
  seeker: 'Munkát kereső',
  producer: 'Termelő',
  business: 'Vállalkozás',
  favorite: 'Kedvenc hirdetés',
};

export interface ContentMapItem {
  id: string;
  kind: ContentMapKind;
  title: string;
  subtitle?: string;
  settlement?: string | null;
  location?: string | null;
  lat?: number | null;
  lng?: number | null;
  href?: string;
  imageUrl?: string | null;
}

export interface ContentMapCluster {
  key: string;
  settlement: Settlement;
  items: ContentMapItem[];
}

/** Település kinyerése szabad szövegből, pontos cím megőrzése nélkül.
 * Ugyanaz a normalizálás minden térképen (főoldal, kereső, oldalankénti):
 * megyenév nem számít településnek, ismert elírás (Salgóttarján) a
 * kanonikus település központjára kerül, az eredeti adat átírása nélkül. */
export function settlementFromText(value?: string | null): Settlement | undefined {
  return findSettlementInText(value);
}

export function settlementForItem(item: ContentMapItem): Settlement | undefined {
  return settlementFromText(item.settlement)
    ?? settlementFromText(item.location)
    ?? (item.lat != null && item.lng != null && Number.isFinite(item.lat) && Number.isFinite(item.lng)
      ? nearestSettlement({ lat: item.lat, lng: item.lng })?.settlement
      : undefined);
}

export function clusterContentMapItems(items: ContentMapItem[]): {
  clusters: ContentMapCluster[];
  mappedCount: number;
  unmappedCount: number;
} {
  const byName = new Map<string, ContentMapCluster>();
  let unmappedCount = 0;
  for (const item of items) {
    const settlement = settlementForItem(item);
    if (!settlement) { unmappedCount += 1; continue; }
    const existing = byName.get(settlement.name);
    if (existing) existing.items.push(item);
    else byName.set(settlement.name, { key: settlement.name, settlement, items: [item] });
  }
  const clusters = [...byName.values()]
    .sort((a, b) => b.items.length - a.items.length || a.settlement.name.localeCompare(b.settlement.name, 'hu-HU'));
  return { clusters, mappedCount: items.length - unmappedCount, unmappedCount };
}
