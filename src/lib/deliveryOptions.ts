/** Átvételi/szállítási módok közös listája (hirdetés + aukció). */

/**
 * Szállítás-tisztázás egy forrásból: a PiacPro nem futárcég és nem rendel
 * futárt senki helyett. A jelölés csak azt mutatja, hogyan juthat el a
 * termék a másikhoz — a feladást mindig az eladó intézi maga, a díjat és
 * a fizetést a két fél egymással egyezteti.
 */
export const DELIVERY_CLARIFICATION =
  'A PiacPro nem rendel futárt és nem szállít: ez csak azt jelöli, hogyan juthat el a termék a másikhoz. Szállításnál az eladó adja fel maga a csomagot (Postán, GLS-nél, futárnál vagy automatában), a díjat és a fizetést egymással egyeztetitek. Szállítási díjat nem írunk ki, mert csomagonként eltérhet: a pontos díjat az eladó mondja meg egyeztetéskor, és az nem a PiacPrónak fizetendő.';

export const DELIVERY_CLARIFICATION_SHORT =
  'A PiacPro nem rendel futárt: szállításnál az eladó adja fel maga a csomagot, a díjat egymással egyeztetitek.';

export const DELIVERY_OPTIONS = [
  { id: 'personal', name: 'Személyes átvétel', short: 'Csak személyes átvétel' },
  { id: 'magyar-posta', name: 'Magyar Posta', short: 'Posta' },
  { id: 'gls', name: 'GLS futár', short: 'GLS' },
  { id: 'courier', name: 'Futár', short: 'Futár' },
  { id: 'parcel-locker', name: 'Csomagautomata', short: 'Csomagautomata' },
] as const;

export type DeliveryOptionId = (typeof DELIVERY_OPTIONS)[number]['id'];

export const DELIVERY_OPTION_IDS: string[] = DELIVERY_OPTIONS.map((o) => o.id);

export function deliveryLabel(id: string): string {
  return DELIVERY_OPTIONS.find((o) => o.id === id)?.name ?? id;
}

/** Kártyára való rövid felirat; csak személyesnél ezt külön kiemeljük. */
export function deliverySummary(options: string[] | null | undefined): string {
  const valid = (options ?? []).filter((id) => DELIVERY_OPTION_IDS.includes(id));
  if (!valid.length) return 'Átvétel: egyeztetés szerint';
  if (valid.length === 1 && valid[0] === 'personal') return 'Csak személyes átvétel';
  return valid
    .map((id) => DELIVERY_OPTIONS.find((o) => o.id === id)?.short ?? id)
    .join(' · ');
}

export function isPersonalOnly(options: string[] | null | undefined): boolean {
  const valid = (options ?? []).filter((id) => DELIVERY_OPTION_IDS.includes(id));
  return valid.length === 1 && valid[0] === 'personal';
}
