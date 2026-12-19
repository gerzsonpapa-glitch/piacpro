export type ProducerAdminErrorLike = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
} | null | undefined;

export type ProducerDeleteResult = {
  deleted?: boolean;
  producer_id?: string;
  user_id?: string;
  products_deleted?: number;
  orders_preserved?: number;
  confirmations_preserved?: number;
  reviews_deleted?: number;
  image_urls?: string[];
};

/** Csak a producer-images bucket saját útvonalait adja vissza törléshez. */
export function producerImagePaths(urls: readonly (string | null | undefined)[]): string[] {
  const paths = new Set<string>();
  for (const value of urls) {
    if (!value) continue;
    const marker = '/producer-images/';
    const at = value.indexOf(marker);
    if (at < 0) continue;
    const raw = value.slice(at + marker.length).split(/[?#]/)[0];
    if (!raw) continue;
    try {
      paths.add(decodeURIComponent(raw));
    } catch {
      paths.add(raw);
    }
  }
  return [...paths];
}

/**
 * Pontos magyar hiba a termelői admin műveletekhez. A szerver magyar
 * üzenetét megőrizzük; hiányzó SQL, jogosultság és kapcsolódó rekord
 * külön, érthető okot kap a korábbi általános üzenet helyett.
 */
export function describeProducerAdminError(
  error: ProducerAdminErrorLike,
  action: 'jogvisszavonás' | 'törlés' | 'jogadás',
): string {
  const code = error?.code ?? '';
  const message = error?.message ?? '';
  const detail = error?.details ?? '';
  const all = `${code} ${message} ${detail}`;

  if (/PGRST202|42883|could not find the function|function .* does not exist/i.test(all)) {
    return `A termelői ${action} adatbázis-függvénye még nincs élesítve. Futtatni kell a 20261219290000_producer_admin_revoke_delete.sql fájlt; a művelet nem történt meg.`;
  }
  if (code === '23503' || /foreign key constraint/i.test(all)) {
    const constraint = /constraint "([^"]+)"/i.exec(message)?.[1];
    const table = (() => { const matches = [...message.matchAll(/on table "([^"]+)"/gi)]; return matches[matches.length - 1]?.[1]; })()
      ?? /from table "([^"]+)"/i.exec(detail)?.[1];
    return `A termelői profil törlését kapcsolódó rekord akadályozza${table ? ` a(z) ${table} táblában` : ''}${constraint ? ` (${constraint})` : ''}. A profil nem törlődött; ezt a kapcsolatot kell előbb biztonságosan leválasztani.`;
  }
  if (code === '42501' || /permission denied|row-level security/i.test(all)) {
    return `Nincs adatbázis-jogosultság a termelői ${action} végrehajtásához (42501). Csak PiacPro Tulajdonos vagy Admin végezheti el, a javító SQL élesítése után.`;
  }
  if (/csak.*tulajdonos|csak.*admin|nem található|már nem|bejelentkezés szükséges/i.test(message)) {
    return message;
  }
  if (/network|failed to fetch/i.test(all)) {
    return `Hálózati hiba miatt a termelői ${action} eredménye nem igazolható. Frissítsd a listát, mielőtt újra próbálod.`;
  }
  const technical = [code, message, detail].filter(Boolean).join(': ').slice(0, 260);
  return technical
    ? `A termelői ${action} nem történt meg. Pontos ok: ${technical}`
    : `A termelői ${action} nem történt meg, a szerver nem adott részletes okot.`;
}

export function producerDeleteSummary(result: ProducerDeleteResult | null | undefined): string {
  const products = result?.products_deleted ?? 0;
  const orders = result?.orders_preserved ?? 0;
  return `Termelői profil és jog törölve. Termék törölve: ${products} db. Rendelési előzmény anonimizálva megőrizve: ${orders} db.`;
}
