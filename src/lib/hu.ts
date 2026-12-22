/** Felhasználónak megjelenő szövegek magyarítása (auth, API, státuszok). */

const AUTH_ERRORS: Record<string, string> = {
  'Invalid login credentials': 'Hibás e-mail cím vagy jelszó',
  'User already registered': 'Ez az e-mail cím már regisztrálva van',
  'Email not confirmed': 'Az e-mail cím még nincs megerősítve',
  'Signup requires a valid password': 'Érvényes jelszót adj meg',
  'Password should be at least 6 characters': 'A jelszónak legalább 10 karakter hosszúnak kell lennie',
  'Unable to validate email address: invalid format': 'Érvénytelen e-mail cím formátum',
  'User not found': 'Nem található felhasználó ezzel az e-mail címmel',
  'Email rate limit exceeded': 'Az e-mail küldési keret átmenetileg betelt, ezért most nem tudunk megerősítő levelet küldeni. Próbáld újra később.',
  'For security purposes, you can only request this once every 60 seconds':
    'Biztonsági okokból csak 60 másodpercenként kérhető újra.',
};

const PARTIAL_PATTERNS: [RegExp, string][] = [
  [/invalid login credentials|invalid_credentials/i, 'Hibás e-mail-cím vagy jelszó. Ellenőrizd az adatokat, vagy kérj jelszó-visszaállítást.'],
  [/email not confirmed|email_not_confirmed/i, 'Az e-mail-címed még nincs megerősítve. Kattints a regisztrációkor kapott levél linkjére (a levélszemét-mappát is nézd meg).'],
  [/user already registered|already been registered|email_exists/i, 'Ezzel az e-mail-címmel már van fiók. Jelentkezz be, vagy kérj jelszó-visszaállítást.'],
  [/username.*(taken|exists|duplicate)|duplicate.*username/i, 'Ez a felhasználónév már foglalt. Válassz másikat.'],
  [/password.*(at least|too short|weak)|weak_password/i, 'A jelszó túl rövid vagy túl gyenge. Legalább 10 karakter legyen, betűkkel és számokkal.'],
  [/same password|new password should be different/i, 'Az új jelszó nem egyezhet a régivel. Válassz másikat.'],
  [/over_email_send_rate_limit|email rate limit/i, 'Az e-mail küldési keret átmenetileg betelt, ezért most nem tudunk megerősítő levelet küldeni. Ez nem 60 másodperces korlát: próbáld újra később.'],
  [/only request this once every 60|60 seconds/i, 'Biztonsági okokból csak 60 másodpercenként kérhető újra. Várj egy percet, majd próbáld újra egyszer.'],
  [/over_request_rate_limit|rate limit|too many requests|429/i, 'Túl sok kísérlet rövid idő alatt. Várj legalább 60 másodpercet, majd próbáld újra egyszer.'],
  [/captcha/i, 'A biztonsági ellenőrzés nem sikerült. Frissítsd az oldalt, és próbáld újra.'],
  [/error sending (recovery|confirmation|magic link|email)|smtp|mail.*(failed|error)|email.*send.*fail/i, 'A levél küldése most nem sikerült a levelezőrendszer hibája miatt. Próbáld újra később; ha továbbra sem megy, jelezd az üzemeltetőnek a weboldalon.'],
  [/redirect.*(not allowed|invalid)|invalid.*redirect/i, 'A visszaállító link címe nincs engedélyezve a rendszerben. Jelezd az üzemeltetőnek a weboldalon.'],
  [/signups? (are )?disabled|signup_disabled/i, 'A regisztráció átmenetileg szünetel. Próbáld újra később.'],
  [/user.*banned|banned/i, 'Ez a fiók le van tiltva. Ha szerinted tévedés, vedd fel a kapcsolatot az üzemeltetővel.'],
  [/otp.*(expired|invalid)|token.*(expired|invalid)|link.*(expired|invalid)|invalid.*link/i, 'A link lejárt vagy érvénytelen. Kérj új linket a bejelentkezés oldalon.'],
  [/session.*(missing|expired|not found)|auth session missing/i, 'A munkamenet lejárt. Jelentkezz be újra, vagy kérj új visszaállító linket.'],
  [/unable to validate email|invalid format|validation_failed/i, 'Adj meg érvényes e-mail-címet.'],
  [/duplicate key/i, 'Ez az adat már létezik a rendszerben.'],
  [/violates foreign key/i, 'A művelet nem hajtható végre (kapcsolódó adatok miatt).'],
  [/violates row-level security/i, 'Nincs jogosultságod ehhez a művelethez.'],
  [/JWT expired/i, 'A munkamenet lejárt. Jelentkezz be újra.'],
  [/not found/i, 'A kért elem nem található.'],
  [/network/i, 'Hálózati hiba. Ellenőrizd az internetkapcsolatot.'],
  [/timeout/i, 'Időtúllépés. Próbáld újra.'],
  [/permission denied/i, 'Nincs jogosultságod ehhez a művelethez.'],
  [/failed to fetch|load failed/i, 'Nem érjük el a szervert. Ellenőrizd az internetkapcsolatot, majd próbáld újra.'],
];

const STATUS_LABELS: Record<string, string> = {
  active: 'Aktív',
  new: 'Új',
  reviewing: 'Vizsgáljuk',
  pending: 'Függőben',
  approved: 'Jóváhagyva',
  rejected: 'Elutasítva',
  claimed: 'Igényelt',
  fulfilled: 'Teljesített',
  ended: 'Lezárult',
  sold: 'Elkelt',
  cancelled: 'Visszavont',
  deleted: 'Törölve',
  hidden: 'Rejtett',
  open: 'Nyitott',
  closed: 'Lezárva',
  resolved: 'Megoldva',
  dismissed: 'Elutasítva',
  reviewed: 'Átnézve',
  in_progress: 'Folyamatban',
  duplicate: 'Duplikált',
  expired: 'Lejárt',
  draft: 'Piszkozat',
  paused: 'Szünetel',
  archived: 'Archivált',
  planned: 'Tervezve',
  done: 'Elkészült',
  reported: 'Bejelentve',
  under_review: 'Vizsgálat alatt',
};

/** Auth és API hibaüzenetek magyarítása. */
export function translateMessage(message: string | null | undefined): string {
  if (!message?.trim()) return 'Ismeretlen hiba történt.';

  const trimmed = message.trim();
  if (AUTH_ERRORS[trimmed]) return AUTH_ERRORS[trimmed];

  const lower = trimmed.toLowerCase();
  for (const [key, hu] of Object.entries(AUTH_ERRORS)) {
    if (lower === key.toLowerCase()) return hu;
  }

  for (const [pattern, hu] of PARTIAL_PATTERNS) {
    if (pattern.test(trimmed)) return hu;
  }

  // Már magyar (ékezetes betű vagy tipikus magyar szó)
  if (/[áéíóöőúüűÁÉÍÓÖŐÚÜŰ]/.test(trimmed)) return trimmed;
  if (/\b(nem|hiba|sikertelen|kötelező|jelentkezz|próbáld)\b/i.test(trimmed)) return trimmed;

  return 'Hiba történt. Próbáld újra később.';
}

/** Belső státuszkódok megjelenítése (ha nincs dedikált címke). */
export function translateStatus(status: string): string {
  // Ismeretlen belső kód ne angolul szivárogjon a felületre.
  return STATUS_LABELS[status] ?? 'Ismeretlen státusz';
}

export const REMOTE_BADGE = 'Távmunka';
export const REMOTE_BADGE_SEEKER = 'Távmunkát vállal';
export const REMOTE_FILTER = 'Csak távmunkában végezhető állások';
export const REMOTE_TOGGLE_JOB = 'Távmunka / otthoni munkavégzés';
export const REMOTE_TOGGLE_JOB_CREATE = 'Távmunka / otthoni munkavégzés lehetséges';
export const REMOTE_TOGGLE_SEEKER = 'Távmunkát is vállalok';
