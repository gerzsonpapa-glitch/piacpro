/**
 * Tartós kijelentkezés-őr.
 *
 * A Supabase session localStorage-ban él, és késői tokenfrissítés,
 * másik fül auto-refresh-e vagy késve érkező auth-esemény a
 * kijelentkezés után is visszaírhat egy sessiont. Ilyenkor a felület
 * vendég nézetből magától „visszajelentkezett” Admin/Profilom
 * állapotba. Ezért a kifejezett kijelentkezést tartósan jelöljük:
 * amíg a jelölés él, semmilyen érkező session nem fogadható el.
 * A jelölést kizárólag kifejezett bejelentkezés/regisztráció törli
 * (e-mail/jelszó, Google GIS, Google OAuth, jelszó-visszaállítási
 * vagy e-mail-megerősítő link).
 */
export const EXPLICIT_SIGN_OUT_KEY = 'piacpro-explicit-sign-out-v1';

export interface ExplicitSignOutMark {
  at: number;
  userId: string | null;
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function markExplicitSignOut(userId?: string | null): void {
  try {
    storage()?.setItem(
      EXPLICIT_SIGN_OUT_KEY,
      JSON.stringify({ at: Date.now(), userId: userId ?? null } satisfies ExplicitSignOutMark),
    );
  } catch { /* tároló nélkül a memóriabeli állapot még véd */ }
}

export function clearExplicitSignOut(): void {
  try {
    storage()?.removeItem(EXPLICIT_SIGN_OUT_KEY);
  } catch { /* best effort */ }
}

export function readExplicitSignOut(): ExplicitSignOutMark | null {
  try {
    const raw = storage()?.getItem(EXPLICIT_SIGN_OUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExplicitSignOutMark>;
    if (typeof parsed.at !== 'number') return { at: 0, userId: null };
    return { at: parsed.at, userId: typeof parsed.userId === 'string' ? parsed.userId : null };
  } catch {
    // Sérült jelölés is jelölés: fail-closed, vendég maradunk.
    return { at: 0, userId: null };
  }
}

export function hasExplicitSignOut(): boolean {
  return readExplicitSignOut() !== null;
}

/**
 * E-mailes explicit link (jelszó-visszaállítás, megerősítés, meghívó)
 * kifejezett belépési szándék: ilyenkor a jelölés törölhető.
 */
export function clearExplicitSignOutForAuthLink(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash || '';
  const search = window.location.search || '';
  const isAuthLink =
    /type=(recovery|signup|magiclink|invite|email_change)/.test(hash + search) ||
    (window.location.pathname.startsWith('/reset-password') && hash.includes('access_token'));
  if (isAuthLink) clearExplicitSignOut();
  return isAuthLink;
}

/** Késői session visszaírásának takarítása: Supabase auth kulcsok törlése. */
export function purgeStoredSupabaseSession(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && (/^sb-.+-auth-token$/.test(key) || key === 'supabase.auth.token')) keys.push(key);
    }
    keys.forEach((key) => store.removeItem(key));
  } catch { /* best effort */ }
}
