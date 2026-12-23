// Admin „Láttam” jelölés információs tételekre (mai regisztráció,
// regisztrációs hiba), amiknek nincs lezárható státuszuk. A jelölés
// adminonként, ezen az eszközön tárolódik; a fejléc-jelvény és az Admin
// oldal ugyanebből számol, ezért a szám azonnal csökken.
export type AdminSeenType = 'registration' | 'auth_failure';

export const ADMIN_SEEN_EVENT = 'piac:admin-seen';

function storageKey(userId: string): string {
  return `piacpro:admin-seen:${userId}`;
}

export function readAdminSeen(userId: string | null | undefined): Set<string> {
  if (!userId || typeof localStorage === 'undefined') return new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(userId)) || '[]');
    return new Set(Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function isAdminSeen(seen: Set<string>, type: AdminSeenType, id: string): boolean {
  return seen.has(`${type}:${id}`);
}

export function markAdminSeen(userId: string, type: AdminSeenType, id: string): Set<string> {
  const seen = readAdminSeen(userId);
  seen.add(`${type}:${id}`);
  try {
    // Csak a legutóbbi 2000 jelölés marad, hogy ne nőjön korlátlanul.
    localStorage.setItem(storageKey(userId), JSON.stringify([...seen].slice(-2000)));
  } catch { /* tároló nélkül is jelezzük a felületnek */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ADMIN_SEEN_EVENT));
  return seen;
}

/** Hány tétel maradt láthatatlanul (jelvénybe számítva) az azonosítók közül. */
export function unseenCount(seen: Set<string>, type: AdminSeenType, ids: string[]): number {
  return ids.filter((id) => !isAdminSeen(seen, type, id)).length;
}
