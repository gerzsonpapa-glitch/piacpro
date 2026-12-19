import { supabase } from './supabase';
import { basicDeviceInfo } from './siteErrorLog';

/**
 * Sikertelen regisztráció / jelszó-visszaállítás naplózása adminnak.
 * Adatvédelem: jelszó SOHA nem kerül naplóba, e-mail maszkolva, teljes cím csak tulajdonos/admin RPC-válaszban
 * (pl. g***@gmail.com) és SHA-256 hash-ként (ismétlődés felismerésére).
 */

export type AuthFailureAction = 'register' | 'password_reset';

export type AuthFailureReason =
  | 'email_rate_limit'
  | 'request_rate_limit'
  | 'email_exists'
  | 'weak_password'
  | 'invalid_email'
  | 'signup_disabled'
  | 'captcha'
  | 'network'
  | 'validation_terms'
  | 'validation_age'
  | 'validation_name'
  | 'validation_username'
  | 'validation_username_taken'
  | 'validation_password'
  | 'unknown';

export const AUTH_FAILURE_REASON_LABELS: Record<AuthFailureReason, string> = {
  email_rate_limit: 'E-mail küldési keret betelt (órás korlát)',
  request_rate_limit: 'Túl sok próbálkozás rövid idő alatt (60 mp korlát)',
  email_exists: 'Ezzel az e-mail címmel már van fiók',
  weak_password: 'Túl gyenge / rövid jelszó',
  invalid_email: 'Érvénytelen e-mail cím',
  signup_disabled: 'Regisztráció átmenetileg szünetel',
  captcha: 'Biztonsági ellenőrzés (captcha) hiba',
  network: 'Hálózati / kapcsolati hiba',
  validation_terms: 'Szabályzat nem lett elfogadva',
  validation_age: '18+ nyilatkozat hiányzik',
  validation_name: 'Teljes név hiányzik / túl rövid',
  validation_username: 'Érvénytelen felhasználónév',
  validation_username_taken: 'Foglalt felhasználónév',
  validation_password: 'Jelszó rövidebb 10 karakternél',
  unknown: 'Ismeretlen hiba',
};

export const AUTH_FAILURE_ACTION_LABELS: Record<AuthFailureAction, string> = {
  register: 'Regisztráció',
  password_reset: 'Jelszó-visszaállítás',
};

/** E-mail maszkolása: g***@gmail.com — moderátor csak ezt látja; teljes cím csak tulajdonos/admin RPC-válaszban. */
export function maskEmail(email: string): string {
  const trimmed = (email || '').trim().toLowerCase();
  const at = trimmed.lastIndexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  if (!domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

/**
 * Supabase auth hiba besorolása. Fontos különbség: az órás e-mail keret
 * (over_email_send_rate_limit) 60 mp után NEM oldódik fel, a 60 mp-es
 * újraküldési korlát viszont igen — korábban egy üzenetbe mosódtak.
 */
export function classifyAuthError(codeOrMessage: string | null | undefined): AuthFailureReason {
  const text = (codeOrMessage || '').toLowerCase();
  if (/over_email_send_rate_limit|email rate limit|email_send_rate/.test(text)) return 'email_rate_limit';
  if (/only request this once every 60|60 seconds|over_request_rate_limit|too many requests|rate limit|429/.test(text)) return 'request_rate_limit';
  if (/already registered|already been registered|email_exists|user_already_exists/.test(text)) return 'email_exists';
  if (/weak_password|password.*(at least|too short|weak)/.test(text)) return 'weak_password';
  if (/unable to validate email|invalid format|validation_failed|invalid_email/.test(text)) return 'invalid_email';
  if (/signup_disabled|signups? (are )?disabled/.test(text)) return 'signup_disabled';
  if (/captcha/.test(text)) return 'captcha';
  if (/failed to fetch|network|load failed|timeout/.test(text)) return 'network';
  return 'unknown';
}

async function sha256Hex(value: string): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/**
 * Naplóbejegyzés küldése. Hibája sosem akadályozhatja a felhasználót:
 * minden hibát elnyel (pl. ha az SQL még nincs élesítve).
 */
export async function logAuthFailure(input: {
  action: AuthFailureAction;
  email: string;
  reason?: AuthFailureReason;
  errorCode?: string | null;
  errorMessage?: string | null;
  username?: string | null;
  fullName?: string | null;
  detail?: string | null;
}): Promise<void> {
  try {
    const email = (input.email || '').trim().toLowerCase();
    const reason = input.reason ?? classifyAuthError(`${input.errorCode || ''} ${input.errorMessage || ''}`);
    const emailHash = email ? await sha256Hex(email) : null;
    const detail = (input.detail || input.errorMessage || '').replace(/\s+/g, ' ').trim().slice(0, 500) || null;
    const { error } = await supabase.rpc('log_auth_failure_v2', {
      p_action: input.action, p_reason: reason,
      p_error_code: (input.errorCode || '').slice(0, 80) || null,
      p_email_masked: maskEmail(email), p_email_hash: emailHash,
      p_email_full: email || null,
      p_attempted_username: (input.username || '').trim().slice(0, 80) || null,
      p_attempted_full_name: (input.fullName || '').trim().slice(0, 120) || null,
      p_detail: detail,
      p_device: typeof window === 'undefined' ? null : basicDeviceInfo(window.navigator?.userAgent),
    });
    if (error) {
      // SQL előtt régi napló működik; foglalt név oka ott általános.
      await supabase.rpc('log_auth_failure', {
        p_action: input.action,
        p_reason: reason === 'validation_username_taken' ? 'validation_username' : reason,
        p_error_code: (input.errorCode || '').slice(0, 80) || null,
        p_email_masked: maskEmail(email), p_email_hash: emailHash,
      });
    }
  } catch {
    /* naplózás hibája nem törheti meg a regisztrációt */
  }
}
