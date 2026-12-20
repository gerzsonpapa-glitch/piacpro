import { supabase } from './supabase';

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
    .eq('listing.moderation_status', 'active');
  return error ? null : count ?? 0;
}

export async function countPublicJobs(nowIso = new Date().toISOString()): Promise<number | null> {
  const { count, error } = await supabase.from('jobs')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'active').eq('moderation_status', 'active')
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`);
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
  const { count, error } = await supabase.from('job_seeker_ads')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'active').eq('moderation_status', 'active')
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`);
  return error ? null : count ?? 0;
}
