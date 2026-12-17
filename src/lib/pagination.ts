/**
 * Szerveroldali lapozás tiszta segédfüggvényei (PostgREST range + exact count).
 *
 * A listaoldalak (Aukciók, Állások, Termelők, Helyi vállalkozások, Boltok)
 * oldalanként csak PAGE_SIZE sort kérnek le; a szűrés/rendezés a szerveren
 * történik, a "További …" gomb a következő oldalt fűzi hozzá. Korábban
 * ezek az oldalak range()-chunkonként a teljes halmazt letöltötték, ami
 * növekvő felhasználószámnál felesleges sávszélesség.
 */

/** range(from, to) határok egy oldalhoz; negatív/tört bemenetet levág. */
export function pageRange(offset: number, pageSize: number): { from: number; to: number } {
  const size = Math.max(1, Math.floor(pageSize) || 1);
  const from = Math.max(0, Math.floor(offset) || 0);
  return { from, to: from + size - 1 };
}

/** Van-e még betöltetlen sor az exact count alapján. */
export function hasMorePages(loadedCount: number, totalCount: number): boolean {
  return loadedCount < totalCount;
}

/** Hátralévő sorok száma a "További … (N maradt)" felirathoz. */
export function remainingCount(loadedCount: number, totalCount: number): number {
  return Math.max(0, totalCount - loadedCount);
}

/**
 * Következő oldal hozzáfűzése id alapján duplikátum nélkül — lapozás közben
 * beszúrt/törölt soroknál sem jelenik meg kétszer ugyanaz a kártya.
 */
export function appendUniqueById<T extends { id: string }>(prev: T[], next: T[]): T[] {
  const seen = new Set(prev.map((row) => row.id));
  const fresh: T[] = [];
  for (const row of next) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    fresh.push(row);
  }
  return fresh.length ? [...prev, ...fresh] : prev;
}

/**
 * Keresőszöveg tisztítása PostgREST or(...ilike...) szűrőhöz: a
 * szintaxist törő karaktereket (% _ , ( ) { } * \ és idézőjel) szóközre
 * cseréli, így a felhasználói bemenet nem tud szűrőt injektálni.
 * A { } a categories.cs.{…} contains-szűrő miatt is tiltott.
 */
export function sanitizeSearchTerm(term: string): string {
  return term.replace(/[%_,()*{}\\"]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * or() szűrőszöveg több oszlop ilike kereséséhez, pl.
 * ilikeOrFilter(['title', 'location'], 'méz') -> 'title.ilike.%méz%,location.ilike.%méz%'
 * Üres/tisztítás után üres keresésnél '' (ilyenkor nem kell szűrni).
 */
export function ilikeOrFilter(columns: string[], term: string): string {
  const safe = sanitizeSearchTerm(term);
  if (!safe || columns.length === 0) return '';
  return columns.map((col) => `${col}.ilike.%${safe}%`).join(',');
}

/**
 * Földrajzi befoglaló téglalap (bounding box) egy sugárhoz — a közeli
 * termelők lekérdezése ezzel szűr szerveroldalon lat/lng tartományra,
 * a pontos távolságot utána kliens számolja a korlátozott halmazon.
 */
export function boundingBox(
  lat: number,
  lng: number,
  radiusKm: number,
): { minLat: number; maxLat: number; minLng: number; maxLng: number } {
  const latDelta = radiusKm / 111.32;
  const lngDelta = radiusKm / (111.32 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return {
    minLat: Math.max(-90, lat - latDelta),
    maxLat: Math.min(90, lat + latDelta),
    minLng: Math.max(-180, lng - lngDelta),
    maxLng: Math.min(180, lng + lngDelta),
  };
}
