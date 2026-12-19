import { lazy, type ComponentType } from 'react';
import { importWithRetry } from './chunkError';
export { isChunkLoadError } from './chunkError';

const RELOAD_KEY = 'piacpro-recovery-reload-at';
const RELOAD_WINDOW_MS = 5 * 60_000;

export function reloadFresh(now = Date.now()): void {
  const url = new URL(window.location.href);
  url.searchParams.set('friss', String(now));
  window.location.replace(url.toString());
}

export function reloadOnceForChunkError(now = Date.now()): boolean {
  // Tároló nélkül az URL 'friss' paramétere a loop-védelem: ha már
  // recovery-reload után vagyunk, nem reloadolunk újra.
  const alreadyFresh = new URLSearchParams(window.location.search).has('friss');
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_KEY) || 0);
    if (now - last < RELOAD_WINDOW_MS) return false;
    window.sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    if (alreadyFresh) return false;
  }
  reloadFresh(now);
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
    // Sikeres chunk nem törli a reload-jelölést: különben váltakozó
    // siker/hiba végtelen reload-ciklust adna. Csak az időablak jár le.
    return importWithRetry(load, 3, reloadOnceForChunkError);
  });
}
