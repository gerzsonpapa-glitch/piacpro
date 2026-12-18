/**
 * Jogi üzemeltetői adatok egyetlen forrása (szabályzat + adatvédelem).
 *
 * Vörös által megadva: név és levelezési cím (2026-12-17), valamint
 * 2026-12-18-án: magánszemély üzemeltető, ügyfélszolgálati e-mail
 * egyelőre nincs, nyilvános személyes telefonszám nincs, a szabályzat
 * és a tájékoztató 2026-12-20-tól hatályos. Kitalált adat (adószám,
 * telefon, nem valós postafiók) nem kerülhet ide. A szolgáltatói
 * [MEGERŐSÍTENDŐ] pontok továbbra is nyitottak.
 */
export interface LegalField {
  label: string;
  value: string;
}

export const LEGAL_PENDING_MARKERS = ['[KITÖLTENDŐ', '[MEGERŐSÍTENDŐ'] as const;

export function isLegalPlaceholder(value: string): boolean {
  return LEGAL_PENDING_MARKERS.some((marker) => value.includes(marker));
}

export const OPERATOR_FIELDS: LegalField[] = [
  { label: 'Üzemeltető neve', value: 'Vörös Gergely' },
  // Csak levelezési címként írjuk ki: székhelyként nincs megerősítve.
  { label: 'Levelezési cím', value: '2517 Kesztölc, Széchenyi István 30' },
  { label: 'Üzemeltető típusa', value: 'Magánszemély' },
  {
    label: 'Kapcsolat',
    value: 'Ügyfélszolgálati e-mail-címünk jelenleg nincs. Kapcsolat a weboldalon keresztül: a „Hiba vagy ötlet?” gombbal, az Ötletfalon, vagy postai úton a levelezési címen.',
  },
  { label: 'Telefon', value: 'Nyilvános telefonszám nincs; személyes számot nem teszünk közzé.' },
  { label: 'Hatálybalépés', value: '2026. december 20.' },
];

/**
 * Adatvédelmi tájékoztatóban megerősítésre váró szolgáltatói pontok.
 * Szövegük egy helyen él, hogy élesítéskor egy ponton lehessen cserélni.
 */
export const LEGAL_CONFIRMATIONS = {
  aiProvider:
    'OpenAI — csak akkor, ha az AI hirdetéssegítőt használod: a feltöltött kép és a rövid leírás kerül át hozzá javaslat (cím, leírás, kategória, ár) készítéséhez. [MEGERŐSÍTENDŐ: élesben ez a szolgáltató van-e beállítva]',
  systemEmailSender:
    '[MEGERŐSÍTENDŐ: a rendszer-e-mailek (regisztráció megerősítése, jelszó-visszaállítás) küldője — a Supabase alapértelmezett küldése vagy külön e-mail-szolgáltató]',
  notificationSender:
    '[MEGERŐSÍTENDŐ: az e-mail/push küldő szolgáltató neve — indulás előtt itt nevesítjük adatfeldolgozóként, és a „jelenleg nem küldünk” mondatot is ekkor cseréljük]',
} as const;

/** Hány jogi pont vár még kitöltésre/megerősítésre (üzemeltető + szolgáltatók). */
export function legalPendingCount(): number {
  const operator = OPERATOR_FIELDS.filter((f) => isLegalPlaceholder(f.value)).length;
  const confirmations = Object.values(LEGAL_CONFIRMATIONS).filter(isLegalPlaceholder).length;
  return operator + confirmations;
}
