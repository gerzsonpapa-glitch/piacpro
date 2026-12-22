/**
 * Kanonikus PiacPro rangrendszer — egyetlen forrás minden felülethez.
 *
 * A küszöbök pontosan az adatbázis triggereit követik
 * (supabase/migrations/20260516173804_add_transactions_reviews_rank_system.sql):
 *   5: legalább 50 sikeres eladás és legalább 90% pozitív értékelés
 *   4: legalább 50 sikeres eladás
 *   3: legalább 25 sikeres eladás
 *   2: legalább 5 sikeres eladás és legalább 5 értékelés
 *   1: mindenki más
 *
 * A `level` / `level_title` admin által kézzel állítható mező, NEM rang:
 * felületen nem jelenítjük meg rang-ként, hogy ne legyen két ellentmondó jelvény.
 * A `trust_level` belső jogosultsági szint (pl. álláshirdetés moderációja),
 * szintén nem nyilvános rang.
 */
export interface RankInfo {
  level: 1 | 2 | 3 | 4 | 5;
  title: string;
  color: string;
  bg: string;
  border: string;
  desc: string;
  req: string;
  isOwner?: boolean;
  staffRole?: 'owner' | 'admin' | 'moderator';
  badgeLabel: string;
}

export const RANK_LEVELS: RankInfo[] = [
  {
    level: 1, title: 'Újonc', badgeLabel: '1. rang · Újonc',
    color: 'text-[#6b5f52]', bg: 'bg-[#f7f1e7]', border: 'border-[#e3d5bd]',
    desc: 'Új tag a piactéren. Az első sikeres eladások és értékelések alapozzák meg a rangot.',
    req: 'Regisztráció után automatikusan',
  },
  {
    level: 2, title: 'Aktív PiacPro tag', badgeLabel: '2. rang · Aktív PiacPro tag',
    color: 'text-[#7a1f2b]', bg: 'bg-[#7a1f2b]/10', border: 'border-[#7a1f2b]/25',
    desc: 'Már több sikeres eladáson és értékelésen van túl.',
    req: 'Legalább 5 sikeres eladás és 5 értékelés',
  },
  {
    level: 3, title: 'Megbízható PiacPro tag', badgeLabel: '3. rang · Megbízható PiacPro tag',
    color: 'text-[#7a1f2b]', bg: 'bg-[#7a1f2b]/10', border: 'border-[#7a1f2b]/25',
    desc: 'Tapasztalt, rendszeresen eladó tag.',
    req: 'Legalább 25 sikeres eladás',
  },
  {
    level: 4, title: 'Profi PiacPro tag', badgeLabel: '4. rang · Profi PiacPro tag',
    color: 'text-[#5f1620]', bg: 'bg-[#7a1f2b]/15', border: 'border-[#7a1f2b]/35',
    desc: 'Kiemelkedően aktív eladó a közösségben.',
    req: 'Legalább 50 sikeres eladás',
  },
  {
    level: 5, title: 'Kiemelt PiacPro tag', badgeLabel: '5. rang · Kiemelt PiacPro tag',
    color: 'text-white', bg: 'bg-[#7a1f2b]', border: 'border-[#5f1620]',
    desc: 'A legmegbízhatóbb eladók: sok sikeres eladás, szinte csak pozitív értékeléssel.',
    req: 'Legalább 50 sikeres eladás és 90% pozitív értékelés',
  },
];

export const RANK_CONFIG: Record<number, RankInfo> = Object.fromEntries(
  RANK_LEVELS.map((r) => [r.level, r]),
);

export function clampRankLevel(value: number | null | undefined): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(Number(value ?? 1));
  if (!Number.isFinite(n) || n < 1) return 1;
  if (n > 5) return 5;
  return n as 1 | 2 | 3 | 4 | 5;
}

/** Rang kiszámítása valós statisztikából, az adatbázis-trigger küszöbeivel. */
export function deriveRankLevel(stats: {
  total_sales?: number | null;
  total_reviews?: number | null;
  positive_ratio?: number | null;
}): 1 | 2 | 3 | 4 | 5 {
  const num = (v: number | null | undefined) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };
  const sales = Math.floor(num(stats.total_sales));
  const reviews = Math.floor(num(stats.total_reviews));
  const positive = Math.min(100, num(stats.positive_ratio));
  if (sales >= 50 && positive >= 90) return 5;
  if (sales >= 50) return 4;
  if (sales >= 25) return 3;
  if (sales >= 5 && reviews >= 5) return 2;
  return 1;
}

export interface RankProfileLike {
  role?: string | null;
  is_super_admin?: boolean | null;
  is_piacpro_owner?: boolean | null;
  public_badge_role?: string | null;
  is_admin?: boolean | null;
  rank_level?: number | null;
  total_sales?: number | null;
  total_reviews?: number | null;
  positive_ratio?: number | null;
}

/**
 * A megjelenítendő rang: a statisztikából számolt érték az irányadó, ha van
 * statisztika; különben a tárolt rank_level. Így elavult rank_title / level_title
 * sosem okoz ellentmondó jelvényt (pl. „Újonc” + „Szint 5 · VIP”).
 */
export function resolveRank(profile: RankProfileLike | null | undefined): RankInfo {
  if (!profile) return RANK_CONFIG[1];
  const hasStats =
    profile.total_sales != null || profile.total_reviews != null || profile.positive_ratio != null;
  const level = hasStats ? deriveRankLevel(profile) : clampRankLevel(profile.rank_level);
  const base = RANK_CONFIG[level];
  const staffRole = profile.role === 'owner' || profile.is_super_admin || profile.is_piacpro_owner || profile.public_badge_role === 'owner'
    ? 'owner'
    : profile.role === 'admin' || profile.public_badge_role === 'admin' || profile.is_admin
      ? 'admin'
      : profile.role === 'moderator' || profile.public_badge_role === 'moderator'
        ? 'moderator'
        : null;
  if (staffRole === 'owner') {
    return {
      ...base,
      title: 'PiacPro Tulajdonos',
      badgeLabel: 'PiacPro Tulajdonos',
      isOwner: true,
      staffRole,
      color: 'text-[#fff7df]',
      bg: 'bg-[#7a1f2b]',
      border: 'border-[#c9a227]',
      desc: 'Egyedi tulajdonosi jelvény magyar mintával. A PiacPro tulajdonosa nem Újonc rangot visel.',
      req: 'Csak a PiacPro tulajdonosának',
    };
  }
  if (staffRole) {
    const admin = staffRole === 'admin';
    return {
      ...base,
      title: admin ? 'PiacPro Admin' : 'PiacPro Moderátor',
      badgeLabel: admin ? 'PiacPro Admin' : 'PiacPro Moderátor',
      staffRole,
      color: 'text-[#f3d27a]',
      bg: admin ? 'bg-[#2b2b2e]' : 'bg-[#17452f]',
      border: 'border-[#c9a227]',
      desc: admin
        ? 'Hivatalos admin jelvény pajzzsal. Szerepkört csak a PiacPro Tulajdonos adhat, rangponttal nem szerezhető.'
        : 'Hivatalos moderátor jelvény mérleggel. Szerepkört csak a PiacPro Tulajdonos adhat, rangponttal nem szerezhető.',
      req: 'Csak tulajdonos által adott szerepkörrel',
    };
  }
  return base;
}

/** Következő rang feltétele emberi nyelven, vagy null, ha már a legmagasabb. */
export function nextRankHint(profile: RankProfileLike | null | undefined): string | null {
  const resolved = resolveRank(profile);
  if (resolved.staffRole) return null;
  const current = resolved.level;
  if (current >= 5) return null;
  const num = (v: number | null | undefined) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };
  const sales = Math.floor(num(profile?.total_sales));
  const reviews = Math.floor(num(profile?.total_reviews));
  const positive = Math.min(100, num(profile?.positive_ratio));
  const next = RANK_CONFIG[current + 1];
  if (current === 1) {
    const missing: string[] = [];
    if (sales < 5) missing.push(`még ${5 - sales} sikeres eladás`);
    if (reviews < 5) missing.push(`még ${5 - reviews} értékelés`);
    return `A „${next.title}” ranghoz ${missing.join(' és ')} kell.`;
  }
  if (current === 2) return `A „${next.title}” ranghoz még ${Math.max(0, 25 - sales)} sikeres eladás kell.`;
  if (current === 3) return `A „${next.title}” ranghoz még ${Math.max(0, 50 - sales)} sikeres eladás kell.`;
  return positive >= 90
    ? `A „${next.title}” rang feltétele teljesül, a rang az értékelések frissülésekor lép életbe.`
    : `A „${next.title}” ranghoz legalább 90% pozitív értékelés kell (jelenleg ${Math.round(positive)}%).`;
}
