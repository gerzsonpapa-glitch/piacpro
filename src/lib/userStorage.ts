/**
 * Fiókhoz kötött helyi tárolás névtérrel.
 *
 * Közös eszközön (családi gép, munkahelyi böngésző) a személyes helyi
 * adatok — mentett keresés, árfigyelés, értesítési beállítás, kosár,
 * onboarding — nem keveredhetnek fiókok között: minden kulcs a
 * bejelentkezett felhasználó azonosítóját (vendégként a „guest”
 * névteret) hordozza. Fiókváltáskor az új fiók csak a saját névterét
 * látja, kijelentkezés után pedig csak a vendég-névtér érhető el.
 *
 * A régi, névtér nélküli kulcsokat szándékosan NEM vesszük át egyik
 * fiókba sem: nem tudható, kié voltak, átvételük pont a kiszivárgást
 * okozná. Első használatkor töröljük őket; a fiókba szinkronizált
 * adatok (mentett keresés, árfigyelés, beállítás) a szerverről
 * töltődnek vissza a tulajdonosuknak.
 */

export const ACTIVE_USER_STORAGE_EVENT = 'piacpro:active-user-changed';

/** Régi, névtér nélküli személyes kulcsok — törlendő maradványok. */
const LEGACY_PERSONAL_KEYS = [
  'piacpro:notification-prefs:v1',
  'piacpro:saved-searches:v1',
  'piacpro:price-alerts:v1',
  'piacpro_onboarding',
  'piacpro_home_tour_done',
  'recently_viewed_listings',
] as const;

let activeUserId: string | null = null;
let legacyCleaned = false;

function cleanLegacyKeys(): void {
  if (legacyCleaned) return;
  legacyCleaned = true;
  try {
    for (const key of LEGACY_PERSONAL_KEYS) localStorage.removeItem(key);
    // Régi kosárkulcsok: piacpro_producer_cart_<termelő> és
    // piacpro_shop_cart_<bolt> névtér nélkül. Az új kulcsokban a
    // névtér a kulcs végén áll („:u:<id>” / „:guest”), ezért a
    // kettőspont nélküli régi kulcsok biztonságosan felismerhetők.
    const stale: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key) continue;
      if ((key.startsWith('piacpro_producer_cart_') || key.startsWith('piacpro_shop_cart_'))
        && !key.includes(':')) stale.push(key);
    }
    for (const key of stale) localStorage.removeItem(key);
  } catch { /* tároló nem elérhető: nincs teendő */ }
}

/**
 * Az aktív fiók beállítása (AuthContext hívja minden munkamenet-
 * változáskor). Változáskor eseményt küld, hogy a nyitott panelek
 * az új fiók névteréből olvassanak újra.
 */
export function setActiveStorageUser(userId: string | null): void {
  cleanLegacyKeys();
  if (activeUserId === userId) return;
  activeUserId = userId;
  try {
    window.dispatchEvent(new CustomEvent(ACTIVE_USER_STORAGE_EVENT, { detail: { userId } }));
  } catch { /* nincs window (teszt/SSR): az állapot akkor is frissült */ }
}

export function getActiveStorageUser(): string | null {
  return activeUserId;
}

/**
 * Névtérrel ellátott kulcs. Explicit userId esetén az a fiók,
 * egyébként az aktív fiók, bejelentkezés nélkül a vendég-névtér.
 * Az azonosítót nem hasheljük: UUID, önmagában nem személyes adat,
 * és a kulcs így ellenőrizhető marad.
 */
export function userStorageKey(base: string, userId?: string | null): string {
  cleanLegacyKeys();
  const owner = userId !== undefined ? userId : activeUserId;
  return owner ? `${base}:u:${owner}` : `${base}:guest`;
}
