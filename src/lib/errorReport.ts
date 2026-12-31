import { submitFeedback } from './feedback';
import { logSiteError } from './siteErrorLog';
import { isChunkLoadError, reloadOnceForChunkError } from './lazyWithRetry';
import { describeClientError, formatClientErrorDetail } from './errorDetails';

/**
 * Kliensoldali hibajelentés — szándékosan óvatos:
 * - minden hiba bekerül a böngésző helyi tárolójába (max. 20, legrégebbi törlődik),
 * - emellett beküldi az admin „Oldalhibák” naplójába (site_error_log),
 *   ha az SQL még nincs élesítve, tartalékként legfeljebb munkamenetenként
 *   5 alkalommal a `feedback` táblába `bug` típusként,
 * - azonos hiba 10 percen belül nem küldődik újra,
 * - lekérdezési paramétert (query string) nem tárolunk és nem küldünk,
 *   mert abban személyes adat / token is lehet; csak az útvonal megy.
 * A beküldés sikertelensége soha nem dobhat hibát a felület felé.
 */

const STORAGE_KEY = 'piacpro-client-errors';
const MAX_STORED = 20;
const MAX_SENDS_PER_SESSION = 5;
const DEDUPE_WINDOW_MS = 10 * 60 * 1000;

export interface ClientErrorEntry {
  at: string;
  /** Futó build azonosítója (__PIAC_BUILD_ID__), ha elérhető. */
  buildId?: string;
  message: string;
  stack?: string;
  code?: string | null;
  detail?: string;
  path: string;
  source: 'boundary' | 'window' | 'unhandledrejection' | 'manual';
}

let sendsThisSession = 0;
const lastSentAt = new Map<string, number>();
let installed = false;

function currentBuildId(): string | undefined {
  try {
    return typeof __PIAC_BUILD_ID__ === 'string' && __PIAC_BUILD_ID__ ? __PIAC_BUILD_ID__ : undefined;
  } catch {
    return undefined;
  }
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function fingerprint(entry: ClientErrorEntry): string {
  return `${entry.path}::${entry.message.slice(0, 160)}`;
}

function storeLocally(entry: ClientErrorEntry): void {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? (parsed as ClientErrorEntry[]) : [];
    list.push(entry);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX_STORED)));
  } catch {
    // Privát mód / betelt tároló: a hibajelentés nem törheti el az oldalt.
  }
}

/** A helyben tárolt hibák (pl. admin/diagnosztika célra, kézi ellenőrzéshez). */
export function readStoredClientErrors(): ClientErrorEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as ClientErrorEntry[]) : [];
  } catch {
    return [];
  }
}

async function sendToFeedback(entry: ClientErrorEntry): Promise<void> {
  // Hiányzó Supabase-konfigurációnál (pl. Preview env nélkül) ne is próbálkozzunk
  // a placeholder címre — csak a helyi napló marad.
  if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) return;
  if (sendsThisSession >= MAX_SENDS_PER_SESSION) return;

  const key = fingerprint(entry);
  const now = Date.now();
  if (now - (lastSentAt.get(key) ?? 0) < DEDUPE_WINDOW_MS) return;
  lastSentAt.set(key, now);
  sendsThisSession += 1;

  // Elsődleges út: dedikált oldalhiba-napló adminban.
  const logged = await logSiteError({
    source: entry.source === 'manual' ? 'operation' : entry.source,
    message: entry.message,
    errorCode: entry.code ?? null,
    detail: (entry.buildId ? `Build: ${entry.buildId}\n` : '') + (entry.detail || (entry.stack ? `${entry.message}\n${entry.stack}` : entry.message)),
    operation: entry.source === 'manual' ? 'Kézi hibajelentés' : null,
    path: entry.path,
  });
  if (logged) return;

  // Tartalék (SQL még nincs élesítve): feedback bug, mint eddig.
  const message = truncate(
    `[automatikus hibajelentés] ${entry.message}\nÚtvonal: ${entry.path}\nForrás: ${entry.source}` +
      (entry.buildId ? `\nBuild: ${entry.buildId}` : '') +
      (entry.stack ? `\n${entry.stack}` : ''),
    2000,
  );
  try {
    await submitFeedback({ userId: null, type: 'bug', message, pageUrl: entry.path });
  } catch {
    // Csendben elnyeljük: a jelentés hibája nem okozhat újabb hibát.
  }
}

export function reportClientError(
  error: unknown,
  source: ClientErrorEntry['source'] = 'manual',
  componentStack?: string | null,
  options?: { logChunkError?: boolean },
): void {
  try {
    const details = describeClientError(error);
    const err = error instanceof Error ? error : new Error(details.message);
    // Új deploy után a régi fül hiányzó oldalrésze nem összeomlás:
    // egyszer csendben újratöltünk, adminnaplóba sem kerül.
    if (isChunkLoadError(err) && !options?.logChunkError) { reloadOnceForChunkError(); return; }
    const entry: ClientErrorEntry = {
      at: new Date().toISOString(),
      buildId: currentBuildId(),
      message: truncate(`${details.name}: ${details.message}`, 500),
      stack: details.stack ? truncate(details.stack, 1000) : undefined,
      code: details.code,
      detail: truncate(formatClientErrorDetail(details, componentStack), 3000),
      // Csak az útvonal: query/hash nélkül.
      path: window.location.pathname,
      source,
    };
    storeLocally(entry);
    void sendToFeedback(entry);
  } catch {
    // Soha ne dobjunk tovább.
  }
}

/** Globális window-hibák és kezeletlen promise-elutasítások gyűjtése. Egyszer fut. */
export function installClientErrorReporting(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('vite:preloadError', (event) => {
    // preventDefault csak tényleges reloadnál: különben az import
    // undefined-dal oldódna fel és React undefined komponenst kapna.
    if (reloadOnceForChunkError()) event.preventDefault();
  });
  window.addEventListener('error', (event) => {
    // Kép-/erőforrás-betöltési hibák (nincs error objektum) nem JS-hibák.
    if (!event.error && !event.message) return;
    // Cross-origin „Script error.” error objektum és filename nélkül
    // átláthatatlan (böngésző-/bővítményeredetű is lehet), nem
    // diagnosztizálható: nem küldjük nyitott oldalhibaként adminba.
    if (!event.error && !event.filename && /^script error\.?$/i.test(event.message.trim())) return;
    reportClientError(event.error ?? event.message, 'window');
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportClientError(event.reason, 'unhandledrejection');
  });
}
