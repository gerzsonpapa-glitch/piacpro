import { lazy, type ComponentType } from 'react';
import { importWithRetry } from './chunkError';
export { isChunkLoadError } from './chunkError';

const RELOAD_KEY = 'piacpro-chunk-reload-at';
const RELOAD_WINDOW_MS = 5 * 60_000;

export function reloadOnceForChunkError(now = Date.now()): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || 0);
    if (now - last < RELOAD_WINDOW_MS) return false;
    window.sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch { /* tároló nélkül is próbáljuk */ }
  window.location.reload();
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- bármilyen propsú oldal lazy betöltése
export function clearChunkReloadMark(): void {
  try { window.sessionStorage.removeItem(RELOAD_KEY); } catch { /* nincs tároló */ }
}

export function lazyWithRetry<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    const loaded = await importWithRetry(load, 3, reloadOnceForChunkError);
    clearChunkReloadMark();
    return loaded;
  });
}
