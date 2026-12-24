import { supabase } from './supabase';
import { TEST_DATA_TITLE_EXCLUDE } from './testData';

/**
 * Kanonikus nyilvános számlálók: minden felület (admin kártya, fejlesztői
 * sáv, élő stat, oldalfejléc) ugyanazt a halmazt számolja, explicit
 * szűrőkkel, nem RLS-re hagyatkozva (admin/anon így sem tér el).
 * Hiba esetén null = „nem tudjuk”, sosem tágított szűrőjű tartalék szám.
 */
export async function countPublicAuctions(nowIso = new Date().toISOString()): Promise<number | null> {
  const { count, error } = await supabase.from('auctions')
    .select('id, listing:listings!inner(id)', { count: 'exact', head: true })
    .eq('status', 'active')
    .or(`timer_started.eq.false,timer_started.is.null,ends_at.is.null,and(timer_started.eq.true,ends_at.gt.${nowIso})`)
    .eq('listing.status', 'active')
    .eq('listing.moderation_status', 'active')
    .not('listing.title', 'ilike', TEST_DATA_TITLE_EXCLUDE);
  return error ? null : count ?? 0;
}

/**
 * Nyilvános állás/álláskereső láthatóság egyetlen kanonikus kritériuma.
 * A valós mezők: status='active' ÉS moderation_status='active' ÉS
 * (expires_at IS NULL VAGY jövőbeli). A lista, fejléc, admin aktív
 * számláló, kereső és élő stat mind ezt használja; a tartalék
 * (core/minimal) lekérdezés sem tágíthatja (különben a tulajdonos/admin
 * RLS-kivételével a függő moderációjú saját sor is nyilvánosnak látszik,
 * miközben a számláló helyesen 0-t mutat).
 */
export const PUBLIC_JOB_CRITERIA = {
  status: 'active',
  moderationStatus: 'active',
} as const;

export function publicJobExpiryOrFilter(nowIso = new Date().toISOString()): string {
  return `expires_at.is.null,expires_at.gt.${nowIso}`;
}

/** Supabase query builderre alkalmazza a kanonikus nyilvános szűrőt. */
export function applyPublicJobCriteria<T>(query: T, nowIso = new Date().toISOString()): T {
  // Supabase builder generikus típusa láncoláskor túl mélyre instanciálódik;
  // a hívási helyek típusa megmarad, belül szűk strukturális nézetet használunk.
  const builder = query as {
    eq: (column: string, value: string) => typeof builder;
    or: (filters: string) => typeof builder;
  };
  return builder
    .eq('status', PUBLIC_JOB_CRITERIA.status)
    .eq('moderation_status', PUBLIC_JOB_CRITERIA.moderationStatus)
    .or(publicJobExpiryOrFilter(nowIso)) as T;
}

export interface PublicJobVisibilityRow {
  status?: string | null;
  moderation_status?: string | null;
  expires_at?: string | null;
}

/** Kliensoldali második védelmi vonal tartalék lekérdezés eredményére. */
export function isPublicJobRow(row: PublicJobVisibilityRow, now = Date.now()): boolean {
  if (row.status !== PUBLIC_JOB_CRITERIA.status) return false;
  if (row.moderation_status !== PUBLIC_JOB_CRITERIA.moderationStatus) return false;
  if (!row.expires_at) return true;
  const expiry = Date.parse(row.expires_at);
  return Number.isFinite(expiry) && expiry > now;
}

export async function countPublicJobs(nowIso = new Date().toISOString()): Promise<number | null> {
  const { count, error } = await applyPublicJobCriteria(
    supabase.from('jobs').select('id', { count: 'exact', head: true }).not('title', 'ilike', TEST_DATA_TITLE_EXCLUDE), nowIso,
  );
  return error ? null : count ?? 0;
}

export async function countPublicBusinesses(): Promise<number | null> {
  const { count, error } = await supabase.from('local_businesses')
    .select('id', { count: 'exact', head: true })
    .eq('is_active', true).eq('is_approved', true);
  return error ? null : count ?? 0;
}

export async function countPublicProducers(): Promise<number | null> {
  const { count, error } = await supabase.from('producers')
    .select('id', { count: 'exact', head: true })
    .eq('is_active', true);
  return error ? null : count ?? 0;
}

export async function countPublicJobSeekers(nowIso = new Date().toISOString()): Promise<number | null> {
  const { count, error } = await applyPublicJobCriteria(
    supabase.from('job_seeker_ads').select('id', { count: 'exact', head: true }), nowIso,
  );
  return error ? null : count ?? 0;
}
