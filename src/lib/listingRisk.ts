/**
 * Automatikus kamu-/csalásfigyelő hirdetésekhez.
 *
 * Tiszta, hálózat nélküli pontozás, hogy a feladásnál, az admin
 * csalásfigyelőben és a tesztekben ugyanaz a logika fusson. A rendszer
 * sosem töröl és sosem tilt automatikusan: közepes kockázatnál jelzést
 * ad (admin sor), magas kockázatnál a hirdetés moderálásra vár
 * (moderation_status='pending'), és ember dönt róla.
 */

export type RiskLevel = 'ok' | 'watch' | 'hold';

export interface RiskReason {
  code: string;
  label: string;
  points: number;
}

export interface ListingRiskInput {
  title?: string | null;
  description?: string | null;
  price?: number | null;
  listingType?: string | null;
  /** Kép darabszám; 0 kép önmagában nem gyanú, csak erősít. */
  imageCount?: number | null;
  /** Fiók létrehozása ISO dátum; hiányában nem pontozzuk. */
  accountCreatedAt?: string | null;
  accountVerified?: boolean | null;
  accountTotalSales?: number | null;
  accountTotalReviews?: number | null;
  /** Tulajdonos/admin/moderátor hirdetését nem tartjuk vissza. */
  trustedRole?: boolean | null;
  /** A feladó korábbi hirdetései ismétlés/ütem ellenőrzéshez. */
  recentListings?: Array<{
    id?: string;
    title?: string | null;
    description?: string | null;
    price?: number | null;
    created_at?: string | null;
    status?: string | null;
  }>;
  /** Saját, éppen szerkesztett hirdetés kihagyásához. */
  excludeListingId?: string | null;
  now?: number;
}

export interface ListingRisk {
  score: number;
  level: RiskLevel;
  /** true: csak moderálás után jelenhet meg nyilvánosan. */
  holdForReview: boolean;
  reasons: RiskReason[];
}

export const RISK_WATCH_THRESHOLD = 30;
export const RISK_HOLD_THRESHOLD = 60;
/** Új fióknál alacsonyabb küszöbön tartjuk vissza ellenőrzésre. */
export const NEW_ACCOUNT_HOLD_THRESHOLD = 40;
export const NEW_ACCOUNT_DAYS = 7;
/** Új fiók napi korlátja: e fölött minden további hirdetés ellenőrzésre megy. */
export const NEW_ACCOUNT_DAILY_LIMIT = 3;
export const HOURLY_LIMIT = 5;
export const DAILY_LIMIT = 20;

const PHRASES: Array<{ code: string; label: string; points: number; patterns: string[] }> = [
  {
    code: 'advance_payment', label: 'Előre utalást / előre fizetést kér', points: 35,
    patterns: ['elore utal', 'elore fiz', 'elore penz', 'utalj elore', 'fizess elore', 'eloleget utal', 'csak atutalas', 'banki atutalas elore'],
  },
  {
    code: 'crypto_giftcard', label: 'Kripto / ajándékkártyás fizetést kér', points: 35,
    patterns: ['crypto only', 'bitcoin only', 'kriptovaluta', 'bitcoin', 'ethereum', 'ajandekkartya', 'gift card', 'steam kartya', 'western union', 'moneygram'],
  },
  {
    code: 'off_platform', label: 'PiacPrón kívüli kapcsolattartásra terel', points: 25,
    patterns: ['whatsapp', 'telegram', 'viber', 'signalon irj', 'messengeren irj', 'irj emailben', 'hivj fel azonnal'],
  },
  {
    code: 'no_meeting', label: 'Személyes átvételt kizár', points: 20,
    patterns: ['nem talalkozom', 'szemelyes atvetel nincs', 'csak postan', 'postan kuldok', 'futart kuldok erted'],
  },
  {
    code: 'too_good', label: 'Túl szép ígéret / nyeremény jellegű szöveg', points: 25,
    patterns: ['100% biztos', 'garantalt nyeremeny', 'nyeremeny', 'orokseg', 'ingyen penz', 'dupla penz', 'kockazat nelkul'],
  },
  {
    code: 'urgency_pressure', label: 'Sürgető, nyomásgyakorló szöveg', points: 10,
    patterns: ['csak ma', 'azonnal fizess', 'ne gondolkozz', 'utolso esely', 'surgos utalas'],
  },
];

const HIGH_VALUE: Array<{ pattern: RegExp; minPrice: number; label: string }> = [
  { pattern: /\b(iphone|ipad|macbook|playstation|ps5|ps4|xbox|nintendo|rtx|geforce)\b/, minPrice: 20000, label: 'értékes elektronika' },
  { pattern: /\b(auto|szemelyauto|motor|robogo|quad)\b/, minPrice: 50000, label: 'jármű' },
  { pattern: /\b(arany|ezust|rolex|omega|dragaora)\b/, minPrice: 20000, label: 'értékes tárgy' },
];

/** Ékezet-, kisbetű- és trükkös elválasztó-független normalizálás. */
export function normalizeRiskText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[@]/g, 'a')
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsExternalLink(raw: string): boolean {
  const text = raw.toLowerCase();
  if (/(https?:\/\/|www\.)/.test(text)) return true;
  if (/\b(bit\.ly|tinyurl\.com|t\.me|wa\.me|goo\.gl|rb\.gy|shorturl|cutt\.ly)\b/.test(text)) return true;
  // Domain-szerű szöveg link nélkül is (pl. "pelda pont hu" nem, "pelda.hu" igen).
  return /\b[a-z0-9-]+\.(hu|com|net|org|io|xyz|top|shop|online|site|info)\b/.test(text)
    && !/\bpiacpro\.hu\b/.test(text);
}

function containsPhone(raw: string): boolean {
  const digits = raw.replace(/[^\d+]/g, ' ');
  return /(?:\+36|0036|06)\s*(?:20|30|31|50|70)\s*\d{3}\s*\d{4}\b/.test(digits)
    || /\b(?:20|30|70)\s*\d{3}\s*\d{4}\b/.test(digits);
}

function containsEmail(raw: string): boolean {
  return /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(raw)
    || /\b[a-z0-9._%+-]+\s*(?:\(at\)|kukac)\s*[a-z0-9.-]+\s*(?:pont|\.)\s*[a-z]{2,}\b/i.test(raw);
}

function tokenSet(text: string): Set<string> {
  return new Set(normalizeRiskText(text).split(' ').filter((t) => t.length > 2));
}

export function titleSimilarity(a: string, b: string): number {
  const ta = tokenSet(a);
  const tb = tokenSet(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;
  return common / Math.max(ta.size, tb.size);
}

export function accountAgeDays(createdAt: string | null | undefined, now = Date.now()): number | null {
  if (!createdAt) return null;
  const t = new Date(createdAt).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / 86_400_000));
}

export function assessListingRisk(input: ListingRiskInput): ListingRisk {
  const now = input.now ?? Date.now();
  const reasons: RiskReason[] = [];
  const add = (code: string, label: string, points: number) => {
    if (!reasons.some((r) => r.code === code)) reasons.push({ code, label, points });
  };

  const title = input.title ?? '';
  const description = input.description ?? '';
  const raw = `${title}\n${description}`;
  const normalized = normalizeRiskText(raw);
  const type = input.listingType || 'regular';
  const price = typeof input.price === 'number' && Number.isFinite(input.price) ? input.price : null;

  for (const phrase of PHRASES) {
    if (phrase.patterns.some((p) => normalized.includes(p))) add(phrase.code, phrase.label, phrase.points);
  }
  if (containsExternalLink(raw)) add('external_link', 'Külső link a hirdetés szövegében', 30);
  if (containsPhone(raw)) add('phone_in_text', 'Telefonszám a címben/leírásban (elérhetőség mező helyett)', 15);
  if (containsEmail(raw)) add('email_in_text', 'E-mail cím a címben/leírásban', 15);

  // Túl alacsony ár: csak eladó hirdetésnél; ingyen/csere/keresem nem gyanú.
  if (type === 'regular' && price !== null) {
    if (price > 0 && price < 100) add('price_1ft', 'Jelképes, túl alacsony ár (100 Ft alatt)', 25);
    for (const hv of HIGH_VALUE) {
      if (hv.pattern.test(normalized) && price > 0 && price < hv.minPrice) {
        add('price_too_low', `Gyanúsan alacsony ár ${hv.label} esetén`, 30);
        break;
      }
    }
  }

  const ageDays = accountAgeDays(input.accountCreatedAt, now);
  const isNewAccount = ageDays !== null && ageDays < NEW_ACCOUNT_DAYS;
  const trustedSeller = Boolean(input.accountVerified)
    || (input.accountTotalSales ?? 0) >= 5
    || (input.accountTotalReviews ?? 0) >= 5;
  if (ageDays !== null && ageDays < 1 && !trustedSeller) add('account_new_1d', 'Kevesebb mint 1 napos fiók', 20);
  else if (isNewAccount && !trustedSeller) add('account_new_7d', 'Kevesebb mint 7 napos fiók', 10);
  if ((input.imageCount ?? 1) === 0 && type === 'regular') add('no_image', 'Nincs kép a hirdetéshez', 5);

  // Ismétlés és ütem a feladó korábbi hirdetései alapján.
  const recent = (input.recentListings ?? []).filter((l) =>
    l.status !== 'deleted' && (!input.excludeListingId || l.id !== input.excludeListingId));
  let lastHour = 0;
  let lastDay = 0;
  let duplicate = false;
  let similar = false;
  for (const other of recent) {
    const t = other.created_at ? new Date(other.created_at).getTime() : NaN;
    if (Number.isFinite(t)) {
      if (now - t < 3_600_000) lastHour += 1;
      if (now - t < 86_400_000) lastDay += 1;
    }
    if (title && other.title) {
      const sim = titleSimilarity(title, other.title);
      const samePrice = price !== null && other.price === price;
      if (sim >= 0.9 && (samePrice || sim === 1)) duplicate = true;
      else if (sim >= 0.75) similar = true;
    }
  }
  if (duplicate) add('duplicate', 'Ugyanilyen hirdetés már fel van adva (ismétlés)', 35);
  else if (similar) add('similar', 'Nagyon hasonló korábbi hirdetés', 15);
  if (lastHour >= HOURLY_LIMIT) add('rate_hour', `Túl sok hirdetés rövid idő alatt (${lastHour} az elmúlt órában)`, 30);
  if (lastDay >= DAILY_LIMIT) add('rate_day', `Túl sok hirdetés egy nap alatt (${lastDay})`, 30);
  if (isNewAccount && lastDay >= NEW_ACCOUNT_DAILY_LIMIT) {
    add('new_account_limit', `Új fiók napi korlátja elérve (${NEW_ACCOUNT_DAILY_LIMIT} hirdetés/nap az első héten)`, 40);
  }

  let score = reasons.reduce((sum, r) => sum + r.points, 0);
  if (trustedSeller && !input.trustedRole) score = Math.max(0, score - 15);
  score = Math.min(100, score);

  const holdThreshold = isNewAccount && !trustedSeller ? NEW_ACCOUNT_HOLD_THRESHOLD : RISK_HOLD_THRESHOLD;
  const holdForReview = !input.trustedRole && score >= holdThreshold;
  const level: RiskLevel = holdForReview ? 'hold' : score >= RISK_WATCH_THRESHOLD ? 'watch' : 'ok';
  return { score, level, holdForReview, reasons };
}

export function riskLevelLabel(level: RiskLevel): string {
  return level === 'hold' ? 'Ellenőrzésre vár' : level === 'watch' ? 'Figyelendő' : 'Rendben';
}

/** Korábbi hirdetések lekérdezésének időkorlátja a figyelőhöz. */
export const RISK_RECENT_TIMEOUT_MS = 8_000;

export interface SafeListingRisk {
  risk: ListingRisk;
  /** true: a figyelő hibába futott, csak óvatos tartalék értékelés készült. */
  degraded: boolean;
}

/**
 * Hibabiztos értékelés: a figyelő hibája nem akaszthatja meg és nem
 * engedheti át ellenőrzés nélkül a közzétételt. Hiba esetén
 * „figyelendő” (watch) szintet adunk vissza moderálási visszatartás
 * nélkül, a hívó pedig naplózza a hibát adminnak.
 */
export function assessListingRiskSafe(input: ListingRiskInput): SafeListingRisk {
  try {
    return { risk: assessListingRisk(input), degraded: false };
  } catch {
    return {
      degraded: true,
      risk: {
        score: RISK_WATCH_THRESHOLD,
        level: 'watch',
        holdForReview: false,
        reasons: [{ code: 'risk_check_failed', label: 'A figyelőrendszer ellenőrzése nem sikerült', points: RISK_WATCH_THRESHOLD }],
      },
    };
  }
}
