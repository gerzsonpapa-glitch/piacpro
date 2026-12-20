import { RANK_LEVELS, resolveRank, type RankInfo, type RankProfileLike } from './rank';

/**
 * AI hirdetéskitöltés heti kerete rang szerint (Vörös döntése, 2026-12-19).
 * A régi 90 napos fiókkor-szabály megszűnt.
 *   Újonc: egy ingyen próba az első hirdetésre, utána rangkeret
 *   Megbízható: heti 1 · Profi: heti 10
 *   Kiemelt / Kiemelt PiacPro tag: heti 30 · Admin/tulajdonos: korlátlan
 * A számlálás gördülő 7 napos ablakban történik, szerveroldalon
 * (ai-listing-assistant Edge Function + ai_usage tábla).
 */
export const AI_WEEKLY_QUOTA: Record<number, number> = { 1: 0, 2: 1, 3: 10, 4: 30, 5: 30 };

export interface AiQuotaProfileLike extends RankProfileLike {
  role?: string | null;
  is_admin?: boolean | null;
  is_super_admin?: boolean | null;
}

export interface AiQuotaInfo {
  rank: RankInfo;
  /** Heti keret; null = korlátlan (admin/tulajdonos). */
  quota: number | null;
  eligible: boolean;
  unlimited: boolean;
}

export function aiQuotaForProfile(profile: AiQuotaProfileLike | null | undefined): AiQuotaInfo {
  const rank = resolveRank(profile);
  const unlimited = profile?.role === 'owner' || profile?.role === 'admin'
    || profile?.is_admin === true || profile?.is_super_admin === true;
  if (unlimited) return { rank, quota: null, eligible: true, unlimited: true };
  const quota = AI_WEEKLY_QUOTA[rank.level] ?? 0;
  return { rank, quota, eligible: quota > 0, unlimited: false };
}

/** Rangonkénti keret emberi nyelven, felületi tájékoztatóhoz. */
export function aiQuotaTableText(): string {
  return RANK_LEVELS.map((r) => {
    const q = AI_WEEKLY_QUOTA[r.level];
    return `${r.title}: ${q === 0 ? 'egy ingyen AI próba, utána rangkeret' : `heti ${q}`}`;
  }).join(' · ') + ' · Admin/tulajdonos: korlátlan';
}
