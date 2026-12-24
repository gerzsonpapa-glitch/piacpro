/**
 * Tesztadat megjelenítésből rejtése — adat törlése nélkül.
 *
 * A fejlesztési/ellenőrzési sorok (TESZT-E2E jelölés) éles felületen
 * nem jelenhetnek meg nyilvános listában, keresőben és számlálóban,
 * de az adatbázisban megmaradnak: tulajdonos a saját profilján és
 * admin továbbra is láthatja/kezelheti. Csak egyértelmű jelölést
 * szűrünk, valódi tartalmat (pl. „tesztelt laptop”) nem rejtünk el.
 */

const TEST_MARKERS: RegExp[] = [
  /teszt[-_ ]?e2e/i,
  /e2e[-_ ]?teszt/i,
  /\[teszt\]/i,
  /^\s*teszt\s*[:\-–]/i,
  /\btesztadat\b/i,
  /\bteszt\s+(hirdetés|aukció|állás|termelő|vállalkozás|felhasználó)\b/i,
  /\btest\s+(listing|auction|job|data)\b/i,
];

/** Egy szövegmező egyértelműen tesztjelölésű-e. */
export function isTestDataText(value: string | null | undefined): boolean {
  if (!value) return false;
  return TEST_MARKERS.some((re) => re.test(value));
}

export interface TestDataLike {
  title?: string | null;
  name?: string | null;
  company?: string | null;
  username?: string | null;
  seller_id?: string | null;
  user_id?: string | null;
  owner_id?: string | null;
  poster_id?: string | null;
}

/** Sor tesztadat-e a megjelenített azonosító mezők alapján. */
export function isTestDataRecord(row: TestDataLike | null | undefined): boolean {
  if (!row) return false;
  return [row.title, row.name, row.company, row.username].some(isTestDataText);
}

function ownerIdOf(row: TestDataLike): string | null {
  return row.seller_id ?? row.user_id ?? row.owner_id ?? row.poster_id ?? null;
}

/**
 * Nyilvános megjelenítésre szűrt lista: tesztadat kiesik, kivéve a
 * saját sor (a tulajdonos ne higgye töröltnek a sajátját).
 * A számlálót ugyanebből a listából kell képezni, hogy a szám és a
 * megjelenített sorok egyezzenek.
 */
export function hideTestData<T extends TestDataLike>(
  rows: readonly T[],
  viewerId?: string | null,
): T[] {
  return rows.filter(
    (row) => !isTestDataRecord(row) || (!!viewerId && ownerIdOf(row) === viewerId),
  );
}

/** PostgREST szűrő nyilvános számlálóhoz: TESZT-E2E cím nem számít bele. */
export const TEST_DATA_TITLE_EXCLUDE = '%TESZT-E2E%';
