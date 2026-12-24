import { supabase } from './supabase';
import { isChunkLoadError } from './chunkError';

/**
 * Oldalhiba-napló adminnak: kliensoldali hibák és sikertelen műveletek.
 * Adatvédelem: jelszó/token/e-mail/telefon nem kerül naplóba — az üzenet
 * tisztítva megy, útvonal csak query/hash nélkül, eszköz csak alapszinten
 * (mobil/tablet/PC + böngészőcsalád, teljes user-agent nélkül).
 */

export type SiteErrorSource = 'boundary' | 'window' | 'unhandledrejection' | 'operation';

export type SiteErrorReason =
  | 'network'
  | 'permission'
  | 'not_found'
  | 'validation'
  | 'rate_limit'
  | 'chunk_load'
  | 'unknown';

export const SITE_ERROR_SOURCE_LABELS: Record<SiteErrorSource, string> = {
  boundary: 'Oldal összeomlott (hibahatár)',
  window: 'Böngészőhiba',
  unhandledrejection: 'Kezeletlen aszinkron hiba',
  operation: 'Sikertelen művelet',
};

export const SITE_ERROR_REASON_LABELS: Record<SiteErrorReason, string> = {
  network: 'Hálózati / kapcsolati hiba',
  permission: 'Jogosultsági hiba',
  not_found: 'Nem található (tábla/függvény/adat)',
  validation: 'Érvénytelen adat',
  rate_limit: 'Korlát betelt (rate limit)',
  chunk_load: 'Oldalrész betöltési hiba (régi verzió?)',
  unknown: 'Ismeretlen hiba',
};

export function classifySiteError(codeOrMessage: string | null | undefined): SiteErrorReason {
  const text = (codeOrMessage || '').toLowerCase();
  if (isChunkLoadError(text)) return 'chunk_load';
  if (/failed to fetch|network|load failed|timeout|err_internet|err_connection/.test(text)) return 'network';
  if (/42501|permission denied|row-level security|rls|not authorized|unauthorized|forbidden|403/.test(text)) return 'permission';
  if (/pgrst202|42p01|42883|does not exist|could not find|not found|404/.test(text)) return 'not_found';
  if (/rate limit|too many requests|429|over_.*_rate/.test(text)) return 'rate_limit';
  if (/23514|23502|22p02|invalid|validation|check constraint|violates/.test(text)) return 'validation';
  return 'unknown';
}

/**
 * Személyes adat kiszűrése a hibaüzenetből: e-mail, telefonszerű szám,
 * JWT/hosszú hex token, URL query része nem mehet naplóba.
 */
export function sanitizeErrorMessage(message: string | null | undefined, max = 500): string {
  let text = (message || 'Ismeretlen hiba').slice(0, Math.max(1000, max));
  text = text.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, '[e-mail]');
  text = text.replace(/eyJ[a-zA-Z0-9_-]{10,}(\.[a-zA-Z0-9_-]+){1,2}/g, '[token]');
  text = text.replace(/\b[0-9a-f]{32,}\b/gi, '[token]');
  text = text.replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/g, '$1');
  text = text.replace(/(\+36|06)[\s-]?\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}/g, '[telefon]');
  text = text.replace(/[^\S\n]+/g, ' ').trim();
  return (text || 'Ismeretlen hiba').slice(0, max);
}

/** Csak útvonal, query/hash és azonosító-szerű szegmens nélkül. */
export function sanitizeErrorPath(path: string | null | undefined): string {
  const raw = (path || '/').split(/[?#]/)[0] || '/';
  const cleaned = raw
    .split('/')
    .map((seg) => (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(seg) || /^\d+$/.test(seg) ? ':id' : seg))
    .join('/');
  return (cleaned.startsWith('/') ? cleaned : `/${cleaned}`).slice(0, 200);
}

/** Eszköz alapszinten: mobil/tablet/PC + böngészőcsalád. */
export function basicDeviceInfo(userAgent: string | null | undefined): string {
  const ua = userAgent || '';
  const device = /ipad|tablet/i.test(ua) ? 'tablet' : /mobi|iphone|android/i.test(ua) ? 'mobil' : 'PC';
  const browser = /edg\//i.test(ua) ? 'Edge'
    : /opr\/|opera/i.test(ua) ? 'Opera'
    : /firefox/i.test(ua) ? 'Firefox'
    : /chrome|crios/i.test(ua) ? 'Chrome'
    : /safari/i.test(ua) ? 'Safari'
    : 'egyéb böngésző';
  return `${device} · ${browser}`;
}

const MAX_SENDS_PER_SESSION = 10;
const DEDUPE_WINDOW_MS = 10 * 60 * 1000;
let sendsThisSession = 0;
const lastSentAt = new Map<string, number>();

/**
 * Naplóbejegyzés küldése a korlátozott RPC-n keresztül.
 * Visszatérés: true, ha a szerver elfogadta (SQL élesítve van);
 * false esetén a hívó tartalék útra (feedback) mehet.
 * Hibája sosem akadályozhatja a felhasználót.
 */
export async function logSiteError(input: {
  source: SiteErrorSource;
  message: string;
  errorCode?: string | null;
  path?: string | null;
  detail?: string | null;
  operation?: string | null;
}): Promise<boolean> {
  try {
    if (typeof window === 'undefined') return false;
    if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) return false;
    const message = sanitizeErrorMessage(input.message);
    const path = sanitizeErrorPath(input.path ?? window.location.pathname);
    const fingerprint = `${input.source}::${path}::${input.errorCode || ''}::${message.slice(0, 160)}`;
    const now = Date.now();
    if (now - (lastSentAt.get(fingerprint) ?? 0) < DEDUPE_WINDOW_MS) return true;
    if (sendsThisSession >= MAX_SENDS_PER_SESSION) return true;

    let isAuthenticated = false;
    try {
      const { data } = await supabase.auth.getSession();
      isAuthenticated = Boolean(data.session);
    } catch {
      isAuthenticated = false;
    }

    const payload = {
      p_source: input.source,
      p_reason: classifySiteError(`${input.errorCode || ''} ${message}`),
      p_error_code: (input.errorCode || '').slice(0, 80) || null,
      p_message: message, p_path: path,
      p_is_authenticated: isAuthenticated,
      p_device: basicDeviceInfo(window.navigator?.userAgent),
    };
    let { error } = await supabase.rpc('log_site_error_v2', {
      ...payload,
      p_detail: sanitizeErrorMessage(input.detail || input.message, 3000),
      p_operation: (input.operation || '').trim().slice(0, 120) || null,
    });
    if (error) {
      // Régi RPC nem ismer detail/operation mezőt: a pontos ok első
      // része az üzenetbe kerül, hogy adminban ne csak címke maradjon.
      const detail = sanitizeErrorMessage(input.detail || '', 500);
      const fallbackMessage = detail && !message.includes(detail.slice(0, 80))
        ? sanitizeErrorMessage(`${message}\n${detail}`)
        : message;
      ({ error } = await supabase.rpc('log_site_error', { ...payload, p_message: fallbackMessage }));
    }
    if (error) return false;
    lastSentAt.set(fingerprint, now);
    sendsThisSession += 1;
    return true;
  } catch {
    return false;
  }
}

/**
 * Sikertelen művelet naplózása (pl. hirdetés közzététele, üzenetküldés).
 * A művelet neve kerül az üzenet elejére, személyes adat nélkül.
 */
export function logFailedOperation(
  operation: string,
  error: { code?: string | null; message?: string | null } | Error | string | null | undefined,
): void {
  const code = error && typeof error === 'object' && 'code' in error ? error.code ?? null : null;
  const message = typeof error === 'string'
    ? error
    : error instanceof Error
      ? error.message
      : error?.message || 'Ismeretlen hiba';
  void logSiteError({
    source: 'operation', operation,
    message: `${operation}: ${message}`,
    detail: error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : message,
    errorCode: code,
  });
}

export interface SiteErrorRowLike {
  id: string;
  created_at: string;
  source: string;
  reason: string;
  error_code?: string | null;
  message: string;
  path: string;
  operation?: string | null;
  status?: string | null;
}

export interface SiteErrorGroup<T extends SiteErrorRowLike = SiteErrorRowLike> {
  key: string;
  /** Legfrissebb sor a csoportból (ez jelenik meg). */
  latest: T;
  items: T[];
  count: number;
  firstAt: string;
  lastAt: string;
  paths: string[];
}

/**
 * Hibaüzenet normalizálása csoportosításhoz: azonosítók, számok és
 * időpontok nem hoznak létre külön csoportot ugyanarra a hibára.
 */
export function normalizeSiteErrorMessage(message: string | null | undefined): string {
  return (message || '')
    .toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/g, ':id')
    .replace(/\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}(:\d{2})?/g, ':time')
    .replace(/\b\d+\b/g, ':n')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

export function siteErrorFingerprint(row: SiteErrorRowLike): string {
  return [
    row.status || 'open',
    row.source,
    row.reason,
    row.error_code || '',
    row.operation || '',
    normalizeSiteErrorMessage(row.message),
  ].join('|');
}

/**
 * Oldalhibák duplikációinak összevonása megjelenítéshez: azonos hiba
 * egy sorban, előfordulásszámmal és első/utolsó időponttal.
 * Adatot nem töröl és nem módosít; a csoport minden eredeti sort őriz.
 */
export function groupSiteErrors<T extends SiteErrorRowLike>(rows: readonly T[]): SiteErrorGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = siteErrorFingerprint(row);
    const existing = groups.get(key);
    if (existing) existing.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()]
    .map(([key, items]) => {
      const sorted = [...items].sort((a, b) => b.created_at.localeCompare(a.created_at));
      return {
        key,
        latest: sorted[0],
        items: sorted,
        count: sorted.length,
        firstAt: sorted[sorted.length - 1].created_at,
        lastAt: sorted[0].created_at,
        paths: [...new Set(sorted.map((r) => r.path))],
      };
    })
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
