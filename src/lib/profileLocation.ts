import { findSettlement } from './settlements';

/**
 * Profilhelyszín: kizárólag településnév + megye.
 *
 * Pontos cím (utca, házszám, irányítószám, emelet/ajtó) szándékosan nem
 * menthető: a validáció kliensoldalon itt, adatbázisoldalon a
 * 20261217190000_profile_settlement_visibility migráció triggerében él.
 * A település csak akkor nyilvános, ha a tulajdonos bekapcsolja a
 * láthatóságot; a megye (profiles.location) továbbra is nyilvános mező.
 */

export interface ProfileLocationLike {
  /** Megye, pl. „Komárom-Esztergom megye” vagy „Budapest”. */
  location?: string | null;
  /** Településnév; nyilvános profilnál csak látható beállításnál érkezik. */
  settlement?: string | null;
  /** Csak a saját profilban ismert; nyilvános válasznál hiányzik. */
  settlement_visible?: boolean | null;
}

const STREET_WORDS = [
  'utca', 'u.', 'út', 'ut', 'köz', 'koz', 'sor', 'tér', 'ter', 'körút', 'korut',
  'sétány', 'setany', 'dűlő', 'dulo', 'házszám', 'hazszam', 'hrsz', 'emelet',
  'ajtó', 'ajto', 'lépcsőház', 'lepcsohaz', 'irányítószám', 'iranyitoszam',
];

/** Szóközök normalizálása; üres értékből null. */
export function normalizeSettlement(value: string | null | undefined): string | null {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  // Ismert településnél a kanonikus írásmód az irányadó (ékezetekkel).
  return findSettlement(cleaned)?.name ?? cleaned;
}

/**
 * Településnév ellenőrzése. Visszatérés: magyar hibaüzenet vagy null.
 * Üres érték megengedett (nincs megadva település).
 */
export function validateSettlement(value: string | null | undefined): string | null {
  const cleaned = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  if (cleaned.length < 2 || cleaned.length > 80) {
    return 'A településnév 2–80 karakter legyen.';
  }
  if (/\d/.test(cleaned) || /[,/#]/.test(cleaned)) {
    return 'Csak a település nevét add meg — pontos címet, irányítószámot vagy házszámot soha.';
  }
  if (!/^[\p{L}][\p{L} .'-]*$/u.test(cleaned)) {
    return 'Csak a település nevét add meg, betűkkel (pl. Kesztölc).';
  }
  const words = cleaned.toLocaleLowerCase('hu-HU').split(/[\s-]+/);
  if (words.some((word) => STREET_WORDS.includes(word))) {
    return 'Csak a település nevét add meg — utcát vagy pontos címet soha.';
  }
  return null;
}

/** Ismert település megyéje a profiles.location formátumában, vagy null. */
export function countyForSettlement(value: string | null | undefined): string | null {
  const settlement = value ? findSettlement(value) : undefined;
  if (!settlement) return null;
  return settlement.county === 'Budapest' ? 'Budapest' : `${settlement.county} megye`;
}

/**
 * Amit mások láthatnak a helyszínből. A település csak látható
 * beállításnál szerepel; egyébként legfeljebb a megye.
 */
export function publicLocationLabel(profile: ProfileLocationLike): string | null {
  const settlement = normalizeSettlement(profile.settlement);
  const county = profile.location?.replace(/\s+/g, ' ').trim() || null;
  if (settlement && profile.settlement_visible !== false) {
    // Nyilvános RPC-válaszban nincs settlement_visible: ott a település
    // megléte maga jelenti, hogy a tulajdonos láthatóvá tette.
    return county && county !== settlement ? `${settlement} · ${county}` : settlement;
  }
  return county;
}

/** Előnézet a szerkesztőben: pontosan ez jelenik meg másoknak. */
export function locationVisibilityPreview(
  settlement: string | null | undefined,
  county: string | null | undefined,
  visible: boolean,
): string {
  const label = publicLocationLabel({
    settlement: visible ? settlement : null,
    settlement_visible: visible,
    location: county,
  });
  return label ?? 'Nem jelenik meg helyszín a profilodon.';
}
