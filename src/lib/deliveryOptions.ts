/** Átvételi/szállítási módok közös listája (hirdetés + aukció). */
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
