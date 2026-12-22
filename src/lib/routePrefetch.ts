/**
 * Útvonal-chunk előtöltés.
 *
 * Minden oldal külön lazy chunk: előtöltés nélkül lapozáskor a böngésző
 * kattintás után tölti és parse-olja a chunkot, csak utána indul az
 * oldal API-lekérdezése — ez a „lassan töltődnek az oldalak” érzés.
 * Linkre mutatva / fókuszra / érintésre és üresjáratban a fő
 * útvonalakat előre betöltjük, így kattintáskor már csak az adat jön.
 * Adattakarékos módban és 2G-n nem töltünk előre.
 */

import { assertLazyModule } from './chunkError';

type Loader = () => Promise<unknown>;

const loaders = new Map<string, Loader>();
const started = new Set<string>();

export function registerRouteLoader(prefix: string, load: Loader): void {
  loaders.set(prefix, load);
}

function connectionAllowsPrefetch(): boolean {
  try {
    const conn = (navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }).connection;
    if (!conn) return true;
    if (conn.saveData) return false;
    return conn.effectiveType !== 'slow-2g' && conn.effectiveType !== '2g';
  } catch {
    return true;
  }
}

/** A leghosszabb illeszkedő prefix loaderét indítja, egyszer. */
export function prefetchRoute(rawPath: string): void {
  if (!connectionAllowsPrefetch()) return;
  const path = rawPath.split(/[?#]/)[0] || '/';
  let best: string | null = null;
  for (const prefix of loaders.keys()) {
    const matches = prefix === '/' ? path === '/' : path === prefix || path.startsWith(`${prefix}/`);
    if (matches && (!best || prefix.length > best.length)) best = prefix;
  }
  if (!best || started.has(best)) return;
  started.add(best);
  // Hiba esetén a valódi navigáció lazyWithRetry útvonala újrapróbálja.
  loaders.get(best)?.().then((moduleValue) => assertLazyModule(moduleValue)).catch(() => started.delete(best));
}

/** Fő útvonalak üresjáratban, lépcsőzetesen (nem egyszerre terhelve). */
export function prefetchMainRoutesIdle(paths: string[]): void {
  if (!connectionAllowsPrefetch()) return;
  const run = () => {
    paths.forEach((path, i) => {
      window.setTimeout(() => prefetchRoute(path), i * 350);
    });
  };
  const idle = (window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
  }).requestIdleCallback;
  if (idle) {
    idle(run, { timeout: 4000 });
  } else {
    window.setTimeout(run, 1500);
  }
}
