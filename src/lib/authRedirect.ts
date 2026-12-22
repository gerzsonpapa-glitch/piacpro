/**
 * Bejelentkezés utáni céloldal eldöntése.
 *
 * A Google-belépés önmagában nem jelent új felhasználót: meglévő,
 * elfogadással és alapadataival kész profilnál nem szabad minden
 * alkalommal onboardingra/profilmódosításra dobni. Onboarding csak
 * hiányzó elfogadásnál, vagy valóban hiányos alapprofilnál kell,
 * és kihagyás/mentés után helyben rögzítjük, hogy egyszer már megvolt.
 */
export interface RegistrationAcceptanceState {
  terms_accepted_at?: string | null;
  privacy_acknowledged_at?: string | null;
  age_confirmed_at?: string | null;
}

export interface EssentialProfile {
  username?: string | null;
  full_name?: string | null;
  settlement?: string | null;
}

const filled = (value: string | null | undefined, min = 1) =>
  typeof value === 'string' && value.trim().length >= min;

export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (['/login', '/register', '/reset-password', '/onboarding'].includes(value.split('?')[0])) return null;
  return value;
}

export function hasRegistrationAcceptance(
  state: RegistrationAcceptanceState | null | undefined,
): boolean {
  return Boolean(state?.terms_accepted_at
    && state?.privacy_acknowledged_at
    && state?.age_confirmed_at);
}

/**
 * Alapprofilnak a felhasználónév, név és település számít. A bemutatkozás,
 * profilkép és kapcsolati adat hasznos, de opcionális: ezek hiánya miatt
 * nem szabad minden belépéskor profilvarázslót erőltetni.
 */
export function hasEssentialProfile(profile: EssentialProfile | null | undefined): boolean {
  return filled(profile?.username, 3)
    && filled(profile?.full_name, 2)
    && filled(profile?.settlement);
}

export function needsProfileOnboarding(
  profile: EssentialProfile | null | undefined,
  onboardingDone: boolean,
): boolean {
  if (hasEssentialProfile(profile)) return false;
  return !onboardingDone;
}

export function onboardingPath(nextPath: string | null | undefined): string {
  const safeNext = safeNextPath(nextPath);
  return safeNext
    ? `/onboarding?auth=google&next=${encodeURIComponent(safeNext)}`
    : '/onboarding?auth=google';
}

export function postLoginPath(
  state: RegistrationAcceptanceState | null | undefined,
  profile: EssentialProfile | null | undefined,
  onboardingDone: boolean,
  nextPath: string | null | undefined,
): string {
  if (!hasRegistrationAcceptance(state) || needsProfileOnboarding(profile, onboardingDone)) {
    return onboardingPath(nextPath);
  }
  return safeNextPath(nextPath) ?? '/profile';
}
