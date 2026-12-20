/**
 * Nyilvános koordináták adatvédelmi kerekítése.
 *
 * 3 tizedesjegy ≈ 100 méteres rács: távolságkereséshez és térképes
 * közelítéshez elég, de pontos lakcímet/házszámot nem árul el.
 * A DB-trigger (20261219430000) ugyanezt kényszeríti ki szerveroldalon,
 * a kliensoldali kerekítés azt biztosítja, hogy a pontos érték el se
 * hagyja az eszközt (geokódolás, böngészős helymeghatározás).
 */
export const PUBLIC_COORDINATE_DECIMALS = 3;

export function roundCoordinate(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const factor = 10 ** PUBLIC_COORDINATE_DECIMALS;
  // -0 elkerülése: a -0.000 megjelenítésben és összehasonlításban is zavaró.
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

export interface RoundedPoint {
  lat: number;
  lng: number;
}

/** Érvényes, kerekített pont vagy null (érvénytelen/tartományon kívüli/(0,0)). */
export function roundedPoint(
  lat: number | string | null | undefined,
  lng: number | string | null | undefined,
): RoundedPoint | null {
  if (lat == null || lng == null || lat === '' || lng === '') return null;
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return null;
  if (la === 0 && ln === 0) return null;
  const rLat = roundCoordinate(la);
  const rLng = roundCoordinate(ln);
  if (rLat == null || rLng == null || (rLat === 0 && rLng === 0)) return null;
  return { lat: rLat, lng: rLng };
}
