/** Regisztrációs segédek: jelszóerősség, e-mail elírás, Google hiba. */

/** ILIKE minta escape: a _ és % ne wildcardként működjön (pl. a_c != abc). */
export function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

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


export interface UsernameProblem { code: 'empty'|'too_short'|'too_long'|'space'|'accent'|'invalid_char'|'taken'|'reserved'|'edge_punctuation'; message: string; suggestion: string | null; }

const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'moderator', 'piacpro', 'support', 'ugyfelszolgalat',
  'rendszer', 'system', 'tulajdonos', 'owner', 'hivatalos', 'official',
]);

/** E-mail helyi részéből érvényes felhasználónév: ékezet és tiltott jel nélkül. */
function usernameFromEmailLocal(local: string): string {
  const cleaned = local.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\+/g, '.')
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_.-]/g, '_')
    .replace(/([._-])[._-]+/g, '$1')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 30)
    .replace(/[._-]+$/g, '');
  if (cleaned.length >= 3) return cleaned;
  return cleaned ? `${cleaned}${'123'.slice(0, 3 - cleaned.length)}` : '';
}

/**
 * Ha a felhasználónév mezőbe e-mail-cím került, az abból képzett
 * felhasználónév; egyébként null. Vezető @ megengedett:
 * "pelda.nev78@gmail.com" és "@pelda.nev78@gmail.com" -> "pelda.nev78".
 */
export function usernameFromEmailInput(value: string): string | null {
  const trimmed = value.trim().replace(/^@+/, '').trim();
  const at = trimmed.indexOf('@');
  if (at < 1) return null;
  const local = trimmed.slice(0, at).trim();
  const domain = trimmed.slice(at + 1).trim();
  if (!local || !domain) return null;
  return usernameFromEmailLocal(local) || null;
}

/**
 * Beírt felhasználónév normalizálása: vezető @ és szélső szóköz nem hiba,
 * e-mail alakú beírásból pedig automatikusan a @ előtti részből lesz név.
 */
export function normalizeUsernameInput(value: string): string {
  return usernameFromEmailInput(value) ?? value.trim().replace(/^@+/, '').trim();
}

export function suggestUsername(value: string): string | null {
  const cleaned = normalizeUsernameInput(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '').replace(/^[._-]+|[._-]+$/g, '').slice(0, 30)
    .replace(/[._-]+$/g, '');
  if (cleaned.length >= 3) return cleaned;
  return cleaned ? `${cleaned}${'123'.slice(0, 3 - cleaned.length)}` : null;
}

/** Foglalt/fenntartott név helyett javaslat, 30 karakteren belül maradva. */
export function suggestAlternativeUsername(value: string): string | null {
  const base = suggestUsername(value);
  if (!base) return null;
  for (let n = 1; n < 100; n += 1) {
    const suffix = String(n);
    const stem: string = base.slice(0, 30 - suffix.length).replace(/[._-]+$/g, '');
    const candidate: string = `${stem}${suffix}`;
    if (candidate !== base && !RESERVED_USERNAMES.has(candidate.toLowerCase())) return candidate;
  }
  return null;
}

/** Pontos, magyar felhasználónév-hiba és javítási javaslat. */
export function usernameProblem(value: string): UsernameProblem | null {
  const username = normalizeUsernameInput(value);
  const suggestion = suggestUsername(username);
  if (!username) return { code: 'empty', message: 'Adj meg felhasználónevet.', suggestion };
  if (username.length < 3) return { code: 'too_short', message: `Túl rövid: legalább 3 karakter kell, most ${username.length} van.`, suggestion };
  if (username.length > 30) return { code: 'too_long', message: `Túl hosszú: legfeljebb 30 karakter lehet, most ${username.length} van.`, suggestion };
  if (/\s/.test(username)) return { code: 'space', message: 'Szóköz nem lehet benne; használj aláhúzást vagy pontot.', suggestion };
  if (/[áéíóöőúüűÁÉÍÓÖŐÚÜŰ]/.test(username)) return { code: 'accent', message: 'Ékezetes betű nem lehet benne; ékezet nélkül írd.', suggestion };
  const invalid = [...new Set([...username].filter((c) => !/[a-zA-Z0-9_.-]/.test(c)))];
  if (invalid.length) return { code: 'invalid_char', message: `Tiltott karakter: ${invalid.join(' ')}. Csak betű, szám, pont, kötőjel és aláhúzás lehet.`, suggestion };
  if (/^[._-]|[._-]$/.test(username) || /[._-]{2,}/.test(username)) {
    return { code: 'edge_punctuation', message: 'Pont, kötőjel vagy aláhúzás nem lehet az elején, a végén, és egymás után sem.', suggestion };
  }
  if (RESERVED_USERNAMES.has(username.toLowerCase())) {
    return { code: 'reserved', message: 'Ez a felhasználónév foglalt a PiacPro számára, válassz másikat.', suggestion: suggestAlternativeUsername(username) };
  }
  return null;
}
