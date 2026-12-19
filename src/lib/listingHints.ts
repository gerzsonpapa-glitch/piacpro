/** Ár- és címsegítség AI nélkül, egyszerű szabályokkal és valós adatokkal. */

export function titleTips(title: string): string[] {
  const t = title.trim();
  const tips: string[] = [];
  if (!t) return ['Írj konkrét címet márkával és típussal, például: „iPhone 13 128 GB, karcmentes”.'];
  if (t.length < 12) tips.push('A cím rövid: add hozzá a márkát, típust vagy méretet, így könnyebb megtalálni kereséssel.');
  if (t.length > 80) tips.push('A cím hosszú: a lényeg legyen elöl, a részletek mehetnek a leírásba.');
  if (t === t.toUpperCase() && /[A-ZÁÉÍÓÖŐÚÜŰ]/.test(t)) tips.push('Ne írj csupa nagybetűvel, nehezebb olvasni és bizalmatlanul hat.');
  if (/(!{2,}|\?{2,})/.test(t)) tips.push('Elég egy felkiáltójel, a túlzás riasztja a vevőt.');
  if (!/\d/.test(t)) tips.push('Ha van mérete, évjárata vagy típusszáma, írd a címbe: erre keresnek az emberek.');
  if (tips.length === 0) tips.push('Jó cím: konkrét és kereshető.');
  return tips.slice(0, 3);
}

export function formatHuf(value: number): string {
  return `${new Intl.NumberFormat('hu-HU').format(Math.round(value))} Ft`;
}

export interface PriceBand { count: number; min: number; median: number; max: number }

/** Hasonló hirdetések ársávja valós árakból; kevés adatnál null, nincs hamis ígéret. */
export function priceBand(prices: number[]): PriceBand | null {
  const clean = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  if (clean.length < 3) return null;
  const mid = Math.floor(clean.length / 2);
  const median = clean.length % 2 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  return { count: clean.length, min: clean[0], median, max: clean[clean.length - 1] };
}

export function priceTip(priceText: string, band: PriceBand | null): string | null {
  const price = Number(priceText.replace(/\s/g, ''));
  if (!band) return null;
  const base = `Hasonló hirdetések ára a PiacPrón (${band.count} db): ${formatHuf(band.min)} – ${formatHuf(band.max)}, középérték ${formatHuf(band.median)}. Ez csak tájékoztatás, az árat te döntöd el.`;
  if (!Number.isFinite(price) || price <= 0) return base;
  if (price > band.max * 1.5) return `${base} A te árad jóval a sáv fölött van, így lassabban kelhet el.`;
  if (price < band.min * 0.5) return `${base} A te árad jóval a sáv alatt van: ellenőrizd, nem hiányzik-e egy nulla.`;
  return base;
}
