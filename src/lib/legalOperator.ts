/**
 * Jogi üzemeltetői adatok egyetlen forrása (szabályzat + adatvédelem).
 *
 * Vörös által megadva 2026-12-17-én: név és levelezési cím.
 * A még hiányzó sorok szándékosan, jól láthatóan kitöltendőként
 * szerepelnek — kitalált adat (adószám, telefon, dátum, nem valós
 * postafiók) nem kerülhet ide. Amíg egy értékben [KITÖLTENDŐ] vagy
 * [MEGERŐSÍTENDŐ] jelölés van, az adat nincs véglegesítve, és a
 * promóció előtti jogi zárás nem teljes.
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
  { label: 'Adószám', value: '[KITÖLTENDŐ; cég esetén a cégjegyzékszám is]' },
  {
    label: 'Ügyfélszolgálat',
    value: '[KITÖLTENDŐ: működő, rendszeresen olvasott postafiók — jelenleg nincs ilyen cím, ezért nem írunk ki e-mail-címet]',
  },
  { label: 'Telefon', value: '[KITÖLTENDŐ, vagy törlendő, ha nincs nyilvános telefonszám]' },
  { label: 'Hatálybalépés', value: '[KITÖLTENDŐ: a szabályzat és a tájékoztató hatálybalépésének dátuma]' },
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
