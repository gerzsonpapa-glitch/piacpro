/** Regisztrációs segédek: jelszóerősség, e-mail elírás, Google hiba. */

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  hint: string;
}

export function passwordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: 'Még nincs jelszó', hint: 'Legalább 10 karakter kell.' };
  let points = 0;
  if (password.length >= 10) points += 1;
  if (password.length >= 14) points += 1;
  if (/[a-záéíóöőúüű]/i.test(password) && /[A-ZÁÉÍÓÖŐÚÜŰ]/.test(password)) points += 1;
  if (/\d/.test(password) && /[^A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű0-9]/.test(password)) points += 1;
  if (password.length < 10) {
    return { score: 1, label: 'Túl rövid', hint: `Még ${10 - password.length} karakter kell a minimumhoz.` };
  }
  const score = Math.max(1, Math.min(4, points)) as PasswordStrength['score'];
  const labels = ['', 'Gyenge', 'Közepes', 'Erős', 'Nagyon erős'];
  const hints = [
    '',
    'Adj hozzá számot, jelet vagy hosszabb mondatot.',
    'Jó irány; hosszabb jelszómondattal még erősebb.',
    'Ez már jól védi a fiókodat.',
    'Kiváló, ezt nehéz kitalálni.',
  ];
  return { score, label: labels[score], hint: hints[score] };
}

const DOMAIN_FIXES: Record<string, string> = {
  'gmial.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gmail.hu': 'gmail.com',
  'gmail.co': 'gmail.com',
  'googlemail.hu': 'gmail.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'outlok.com': 'outlook.com',
  'outlook.hu': 'outlook.com',
  'yaho.com': 'yahoo.com',
  'yahoo.hu': 'yahoo.com',
  'freemail.hu': 'freemail.hu',
  'citromail.hu': 'citromail.hu',
};

/** Gyakori domain-elírásra javaslat; nem blokkol, csak kérdez. */
export function emailSuggestion(email: string): string | null {
  const value = email.trim().toLowerCase();
  const at = value.lastIndexOf('@');
  if (at < 1) return null;
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const fixed = DOMAIN_FIXES[domain];
  if (!fixed || fixed === domain) return null;
  return `${local}@${fixed}`;
}

export function googleSignInErrorMessage(message: string | null | undefined): string {
  const text = (message || '').toLowerCase();
  if (/provider.*not enabled|unsupported provider|validation_failed|oauth/.test(text)) {
    return 'A Google belépés még nincs bekapcsolva. Jelentkezz be e-mail címmel, vagy próbáld újra később.';
  }
  if (/redirect/.test(text)) {
    return 'A Google belépés visszairányítása még nincs beállítva. Jelentkezz be e-mail címmel.';
  }
  return 'A Google belépés most nem sikerült. Jelentkezz be e-mail címmel, vagy próbáld újra.';
}

export const WELCOME_EMAIL = {
  title: 'Üdvözöl a PiacPro!',
  body:
    'Köszönjük, hogy csatlakoztál a reklámmentes magyar piactérhez. Első lépések: ' +
    '1) egészítsd ki a profilodat településsel és képpel, ' +
    '2) keresd meg, ami érdekel, vagy add fel az első hirdetésed, ' +
    '3) üzenetben egyeztess, és személyesen vedd át, amit megbeszéltetek. ' +
    'Állást, termelőt és helyi vállalkozást is találsz egy helyen.',
  urlPath: '/onboarding',
} as const;
