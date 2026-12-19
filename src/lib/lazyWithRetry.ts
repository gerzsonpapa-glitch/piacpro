import { lazy, type ComponentType } from 'react';
import { importWithRetry } from './chunkError';
export { isChunkLoadError } from './chunkError';

const RELOAD_KEY = 'piacpro-recovery-reload-at';
const RELOAD_WINDOW_MS = 5 * 60_000;

let reloading = false;

/**
 * Cache-ürítő újratöltés chunk/CSS verzióhiba után.
 *
 * A hash-elt /assets/* fájlok immutable cache-t kapnak: ha egy asset
 * deploy közben egyszer hibás választ (404/HTML) kapott, a böngésző
 * azt minden sima újratöltésnél újra felhasználja, a ?friss=
 * paraméter csak a dokumentumot bustolja. Ezért előbb Cache
 * Storage-t ürítünk, és cache:'reload' lekéréssel írjuk felül a
 * dokumentum + ismert assetek HTTP-cache bejegyzéseit, csak utána
 * töltünk újra: HTML+CSS+JS egy verzióként, atomikusan vált.
 */
export async function reloadFresh(now = Date.now()): Promise<void> {
  if (reloading) return;
  reloading = true;
  const urls = new Set<string>([window.location.href]);
  document
    .querySelectorAll('link[rel="stylesheet"][href*="/assets/"], script[src*="/assets/"]')
    .forEach((node) => {
      const el = node as HTMLLinkElement | HTMLScriptElement;
      const url = 'href' in el ? el.href : el.src;
      if (url) urls.add(url);
    });
  try {
    for (const entry of performance.getEntriesByType('resource')) {
      if (entry.name.startsWith(`${window.location.origin}/assets/`)) urls.add(entry.name);
    }
  } catch { /* performance API nélkül is megy a recovery */ }

  const jobs: Promise<unknown>[] = [];
  if ('caches' in window) {
    jobs.push(
      window.caches.keys()
        .then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))))
        .catch(() => null),
    );
  }
  for (const url of urls) {
    jobs.push(fetch(url, { cache: 'reload', credentials: 'same-origin' }).catch(() => null));
  }
  await Promise.race([
    Promise.all(jobs),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);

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
  void reloadFresh(now);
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
