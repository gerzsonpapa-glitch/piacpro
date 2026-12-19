import { useEffect, useRef } from 'react';

/**
 * Szűrőállapot megosztható linkben: a szűrők az URL lekérdezésébe
 * kerülnek replaceState-tel, görgetés és előzmény-szemét nélkül.
 * Így egy szűrt lista linkje Facebookra is küldhető, és megnyitva
 * ugyanazt a szűrést állítja vissza (az oldalak a paramétereket
 * betöltéskor olvassák).
 */
export function buildFilterUrl(
  path: string,
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '' || value === false) continue;
    search.set(key, value === true ? '1' : String(value));
  }
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export function useUrlFilterSync(
  path: string,
  params: Record<string, string | number | boolean | null | undefined>,
  enabled = true,
) {
  const serialized = buildFilterUrl(path, params);
  const firstRef = useRef(true);
  useEffect(() => {
    if (!enabled) return;
    // Első rendereléskor nem írjuk felül a beérkező linket, amíg az
    // oldal a paramétereket be nem olvasta a saját állapotába.
    if (firstRef.current) {
      firstRef.current = false;
      return;
    }
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== serialized) {
      // A router history-állapotát (mélység, scroll) megőrizzük.
      const prev = (window.history.state ?? {}) as Record<string, unknown>;
      window.history.replaceState({ ...prev }, '', serialized);
    }
  }, [serialized, enabled]);
}

export function readUrlParams(search: string): URLSearchParams {
  return new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
}

/** Aktuális böngésző-URL paraméterei az állapot szinkron inicializálásához. */
export function initialUrlParams(): URLSearchParams {
  return typeof window === 'undefined'
    ? new URLSearchParams()
    : new URLSearchParams(window.location.search);
}
