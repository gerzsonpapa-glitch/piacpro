export interface Settlement {
  name: string;
  county: string;
  lat: number;
  lng: number;
}

/** Indulási településlista Esztergom–Dorog–Kesztölc térségére.
 * Később országos településadatbázisra cserélhető. */
export const SETTLEMENTS: Settlement[] = [
  { name: 'Esztergom', county: 'Komárom-Esztergom', lat: 47.7856, lng: 18.7403 },
  { name: 'Dorog', county: 'Komárom-Esztergom', lat: 47.7194, lng: 18.7317 },
  { name: 'Kesztölc', county: 'Komárom-Esztergom', lat: 47.7120, lng: 18.7969 },
  { name: 'Tokod', county: 'Komárom-Esztergom', lat: 47.7253, lng: 18.6889 },
  { name: 'Tokodaltáró', county: 'Komárom-Esztergom', lat: 47.7056, lng: 18.7000 },
  { name: 'Tát', county: 'Komárom-Esztergom', lat: 47.7333, lng: 18.6500 },
  { name: 'Nyergesújfalu', county: 'Komárom-Esztergom', lat: 47.7667, lng: 18.5500 },
  { name: 'Lábatlan', county: 'Komárom-Esztergom', lat: 47.7500, lng: 18.5000 },
  { name: 'Süttő', county: 'Komárom-Esztergom', lat: 47.7500, lng: 18.4500 },
  { name: 'Bajót', county: 'Komárom-Esztergom', lat: 47.7333, lng: 18.6000 },
  { name: 'Nagysáp', county: 'Komárom-Esztergom', lat: 47.6833, lng: 18.5667 },
  { name: 'Bajna', county: 'Komárom-Esztergom', lat: 47.6500, lng: 18.5667 },
  { name: 'Epöl', county: 'Komárom-Esztergom', lat: 47.6833, lng: 18.6667 },
  { name: 'Máriahalom', county: 'Komárom-Esztergom', lat: 47.6667, lng: 18.7000 },
  { name: 'Úny', county: 'Komárom-Esztergom', lat: 47.6333, lng: 18.6833 },
  { name: 'Dág', county: 'Komárom-Esztergom', lat: 47.6500, lng: 18.7333 },
  { name: 'Csolnok', county: 'Komárom-Esztergom', lat: 47.6833, lng: 18.7500 },
  { name: 'Annavölgy', county: 'Komárom-Esztergom', lat: 47.7000, lng: 18.7333 },
  { name: 'Sárisáp', county: 'Komárom-Esztergom', lat: 47.6833, lng: 18.7833 },
  { name: 'Piliscsév', county: 'Komárom-Esztergom', lat: 47.6833, lng: 18.8333 },
  { name: 'Leányvár', county: 'Komárom-Esztergom', lat: 47.6833, lng: 18.8000 },
  { name: 'Pilismarót', county: 'Komárom-Esztergom', lat: 47.7667, lng: 18.8667 },
  { name: 'Dömös', county: 'Komárom-Esztergom', lat: 47.7667, lng: 18.9167 },
  { name: 'Visegrád', county: 'Pest', lat: 47.7833, lng: 18.9667 },
  { name: 'Pilisszentlélek', county: 'Komárom-Esztergom', lat: 47.7167, lng: 18.8500 },
  { name: 'Budapest', county: 'Budapest', lat: 47.4979, lng: 19.0402 },
  { name: 'Tatabánya', county: 'Komárom-Esztergom', lat: 47.5692, lng: 18.4048 },
  { name: 'Komárom', county: 'Komárom-Esztergom', lat: 47.7390, lng: 18.1220 },
  { name: 'Győr', county: 'Győr-Moson-Sopron', lat: 47.6875, lng: 17.6504 },
  { name: 'Székesfehérvár', county: 'Fejér', lat: 47.1860, lng: 18.4221 },
  { name: 'Veszprém', county: 'Veszprém', lat: 47.0930, lng: 17.9110 },
  { name: 'Pécs', county: 'Baranya', lat: 46.0727, lng: 18.2323 },
  { name: 'Szeged', county: 'Csongrád-Csanád', lat: 46.2530, lng: 20.1414 },
  { name: 'Debrecen', county: 'Hajdú-Bihar', lat: 47.5316, lng: 21.6273 },
  { name: 'Miskolc', county: 'Borsod-Abaúj-Zemplén', lat: 48.1035, lng: 20.7784 },
  { name: 'Salgótarján', county: 'Nógrád', lat: 48.0985, lng: 19.7993 },
];

function foldName(value: string): string {
  return value.trim().toLocaleLowerCase('hu-HU').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Gyakori elírások térképes normalizálása. Csak a térképi elhelyezést
 * javítja: a kártyán/listaoldalon megjelenő eredeti helyadatot nem írjuk át.
 * Kulcs: ékezet nélküli, kisbetűs elírt alak; érték: kanonikus településnév.
 */
export const SETTLEMENT_ALIASES: Record<string, string> = {
  salgottarjan: 'Salgótarján',
};

function collapseRepeatedLetters(value: string): string {
  return value.replace(/(.)\1+/g, '$1');
}

export function findSettlement(name: string): Settlement | undefined {
  if (!name?.trim()) return undefined;
  const normalized = foldName(name).replace(/\s+/g, ' ');
  const exact = SETTLEMENTS.find((s) => foldName(s.name) === normalized);
  if (exact) return exact;
  const alias = SETTLEMENT_ALIASES[normalized];
  if (alias) return SETTLEMENTS.find((s) => s.name === alias);
  // Dupla betűs elírás (pl. Salgóttarján) csak akkor javítható, ha az
  // összevont alak egyértelműen egyetlen ismert településre mutat.
  const collapsed = collapseRepeatedLetters(normalized);
  const matches = SETTLEMENTS.filter(
    (s) => collapseRepeatedLetters(foldName(s.name)) === collapsed,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

const COUNTY_NAMES = new Set([
  'komarom-esztergom', 'gyor-moson-sopron', 'csongrad-csanad',
  'borsod-abauj-zemplen', 'szabolcs-szatmar-bereg', 'jasz-nagykun-szolnok',
]);

/**
 * Település kinyerése szabad szövegből, minden térképnél ugyanúgy.
 * „Komárom-Esztergom, Kesztölc” esetén Kesztölc a találat, nem Komárom:
 * a megyenév nem település, a vessző utáni konkrét hely az irányadó.
 */
export function findSettlementInText(value?: string | null): Settlement | undefined {
  if (!value?.trim()) return undefined;
  if (COUNTY_NAMES.has(foldName(value.trim()))) return undefined;
  const direct = findSettlement(value.trim());
  if (direct) return direct;
  const parts = value.split(/[,;/|]/).map((part) => part.trim()).filter(Boolean);
  // Konkrétabb (későbbi) rész előbb: megye, település sorrend gyakori.
  for (const part of [...parts].reverse()) {
    if (COUNTY_NAMES.has(foldName(part))) continue;
    const cleaned = part.replace(/\s+(környéke|környékén|város)$/i, '');
    const found = findSettlement(cleaned);
    if (found) return found;
  }
  let foldedText = foldName(value);
  for (const county of COUNTY_NAMES) foldedText = foldedText.split(county).join(' ');
  const folded = ` ${foldedText.replace(/[^a-z0-9]+/g, ' ')} `;
  const candidates = [
    ...SETTLEMENTS.map((settlement) => ({ settlement, key: foldName(settlement.name) })),
    ...Object.entries(SETTLEMENT_ALIASES).flatMap(([alias, canonical]) => {
      const settlement = SETTLEMENTS.find((s) => s.name === canonical);
      return settlement ? [{ settlement, key: alias }] : [];
    }),
  ].sort((a, b) => b.key.length - a.key.length);
  return candidates.find(({ key }) => folded.includes(` ${key} `))?.settlement;
}

/** Ékezet- és kisbetű-független településkeresés; a név eleji találat előbb. */
export function searchSettlements(query: string, limit = 12): Settlement[] {
  const q = foldName(query ?? '');
  if (!q) return SETTLEMENTS.slice(0, limit);
  const aliasTarget = SETTLEMENT_ALIASES[q];
  const collapsedQ = collapseRepeatedLetters(q);
  return SETTLEMENTS
    .map((settlement) => ({ settlement, folded: foldName(settlement.name) }))
    .filter(({ settlement, folded }) => folded.includes(q)
      || settlement.name === aliasTarget
      || collapseRepeatedLetters(folded) === collapsedQ)
    .sort((a, b) => Number(!a.folded.startsWith(q)) - Number(!b.folded.startsWith(q))
      || a.settlement.name.localeCompare(b.settlement.name, 'hu-HU'))
    .slice(0, limit)
    .map(({ settlement }) => settlement);
}

export function distanceKm(a: Pick<Settlement, 'lat' | 'lng'>, b: Pick<Settlement, 'lat' | 'lng'>): number {
  if (![a.lat, a.lng, b.lat, b.lng].every(Number.isFinite)) return Number.NaN;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthKm = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return earthKm * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
