import { supabase } from './supabase';
import { withTimeout, QUERY_TIMEOUT_MS } from './resilientQuery';

export type IdeaStatus = 'new' | 'reviewed' | 'reviewing' | 'planned' | 'done' | 'rejected';
export type IdeaSort = 'votes' | 'newest';

export interface Idea {
  id: string;
  message: string;
  status: string;
  votes: number;
  created_at: string;
  user_id?: string | null;
  merged_into_id?: string | null;
  category?: string | null;
  type?: string | null;
}

export const IDEA_LIST_LIMIT = 100;
export const OWN_IDEA_LIMIT = 50;
export const IDEA_COMMENTS_LIMIT = 500;

const timeoutError = () => ({ message: 'timeout', details: '', hint: '', code: 'timeout', name: 'PostgrestError' });

/** Minden ötletfal-lekérdezés időkorlátos: elakadt hálózatnál nem ragad be a felület. */
function timed<T>(query: PromiseLike<T>, fallback: T): Promise<T> {
  return withTimeout(query, QUERY_TIMEOUT_MS, fallback);
}

export const IDEA_STATUS_LABEL: Record<string, string> = {
  new: 'Új',
  reviewed: 'Vizsgáljuk',
  reviewing: 'Vizsgáljuk',
  planned: 'Tervezve',
  done: 'Megvalósult',
  rejected: 'Elutasítva',
};

// Csak tervezett/megvalósult ötlet nyilvános; vizsgálat alatt álló, új és elutasított csak a beküldőnek látszik.
export const PUBLIC_IDEA_STATUSES = ['planned', 'done'];

export function sortIdeas(ideas: Idea[], sort: IdeaSort): Idea[] {
  return [...ideas].sort((a, b) => sort === 'votes'
    ? b.votes - a.votes || +new Date(b.created_at) - +new Date(a.created_at)
    : +new Date(b.created_at) - +new Date(a.created_at) || b.votes - a.votes);
}

/** Havi legjobb: az aktuális hónapban beküldött, legtöbb szavazatú nyilvános ötlet. */
export function monthlyBestIdea(ideas: Idea[], now = new Date()): Idea | null {
  const month = ideas.filter((idea) => {
    const created = new Date(idea.created_at);
    return idea.votes > 0 && !idea.merged_into_id
      && PUBLIC_IDEA_STATUSES.includes(idea.status)
      && created.getFullYear() === now.getFullYear()
      && created.getMonth() === now.getMonth();
  });
  return sortIdeas(month, 'votes')[0] ?? null;
}

function mapRows(data: unknown): Idea[] {
  return ((data ?? []) as Array<Partial<Idea>>)
    .filter((row) => row.id && !row.merged_into_id)
    .map((row) => ({
      id: String(row.id),
      message: String(row.message ?? ''),
      status: String(row.status ?? 'new'),
      votes: Number(row.votes ?? 0),
      created_at: String(row.created_at ?? ''),
      user_id: row.user_id ?? null,
      merged_into_id: row.merged_into_id ?? null,
      category: row.category ?? null,
      type: row.type ?? null,
    }));
}

/**
 * SQL előtt is működik: ha az új oszlopok/tábla még hiányoznak, a régi
 * lekérdezésre esik vissza, szavazni ilyenkor nem lehet, de a fal látszik.
 */
export async function loadIdeas(userId: string | null): Promise<{ ideas: Idea[]; myVotes: Set<string>; votingReady: boolean; ownLoadFailed: boolean; truncated: boolean; ownTruncated: boolean }> {
  const tiers = [
    () => supabase.from('feedback')
      .select('id,message,status,votes,created_at,user_id,merged_into_id,category,type')
      .eq('category', 'idea').eq('type', 'idea')
      .is('merged_into_id', null)
      .order('votes', { ascending: false }).order('created_at', { ascending: false }).limit(IDEA_LIST_LIMIT),
    () => supabase.from('feedback')
      .select('id,message,status,votes,created_at')
      .eq('category', 'idea').in('status', PUBLIC_IDEA_STATUSES)
      .order('votes', { ascending: false }).order('created_at', { ascending: false }).limit(IDEA_LIST_LIMIT),
    () => supabase.from('feedback')
      .select('id,message,status,created_at')
      .eq('type', 'idea').in('status', PUBLIC_IDEA_STATUSES)
      .order('created_at', { ascending: false }).limit(IDEA_LIST_LIMIT),
  ];
  let ideas: Idea[] = [];
  let votingReady = false;
  let truncated = false;
  for (let i = 0; i < tiers.length; i += 1) {
    try {
      const { data, error } = await withTimeout(tiers[i](), QUERY_TIMEOUT_MS,
        { data: null, error: { message: 'timeout', details: '', hint: '', code: 'timeout', name: 'PostgrestError' }, count: null, status: 0, statusText: 'timeout' });
      if (error) continue;
      truncated = Array.isArray(data) && data.length >= IDEA_LIST_LIMIT;
      ideas = mapRows(data).filter((idea) =>
        // Régi félig besorolt sor (bug/idea) sajátként sem ötlet.
        (i > 0 || (idea.category === 'idea' && idea.type === 'idea'))
        && (PUBLIC_IDEA_STATUSES.includes(idea.status)
          || (userId && idea.user_id === userId)));
      votingReady = i === 0;
      break;
    } catch { /* következő fokozat */ }
  }
  let ownLoadFailed = false;
  let ownTruncated = false;
  if (userId) {
    const { data: own, error: ownError } = await timed(supabase.from('feedback')
      .select('id,message,status,votes,created_at,user_id,merged_into_id,category,type')
      .eq('user_id', userId).eq('category', 'idea').eq('type', 'idea')
      .is('merged_into_id', null).order('created_at', { ascending: false }).limit(OWN_IDEA_LIMIT),
      { data: null, error: timeoutError(), count: null, status: 0, statusText: 'timeout' } as never);
    ownLoadFailed = Boolean(ownError);
    ownTruncated = Array.isArray(own) && own.length >= OWN_IDEA_LIMIT;
    const seen = new Set(ideas.map((i) => i.id));
    ideas = [...mapRows(own).filter((i) => !seen.has(i.id)), ...ideas];
  }
  const myVotes = new Set<string>();
  if (userId && votingReady) {
    const { data, error } = await timed(supabase.from('idea_votes')
      .select('feedback_id').eq('user_id', userId),
      { data: null, error: timeoutError(), count: null, status: 0, statusText: 'timeout' } as never);
    if (!error) (data ?? []).forEach((row: { feedback_id: string }) => myVotes.add(row.feedback_id));
    else votingReady = false;
  }
  return { ideas, myVotes, votingReady, ownLoadFailed, truncated, ownTruncated };
}

export async function toggleIdeaVote(ideaId: string): Promise<{ votes: number; voted: boolean }> {
  const { data, error } = await timed(supabase.rpc('toggle_idea_vote', { p_feedback_id: ideaId }),
    { data: null, error: timeoutError(), count: null, status: 0, statusText: 'timeout' } as never);
  if (error) throw new Error(error.message || 'A szavazás nem sikerült.');
  const row = Array.isArray(data) ? data[0] : data;
  return { votes: Number(row?.votes ?? 0), voted: Boolean(row?.voted) };
}

/** Törölhet-e: tulajdonos/admin bármely ötletet, szerző a sajátját. */
export function canDeleteIdea(
  idea: Pick<Idea, 'user_id'>,
  userId: string | null | undefined,
  role: string | null | undefined,
): boolean {
  if (!userId) return false;
  return role === 'owner' || role === 'admin' || idea.user_id === userId;
}

export async function deleteIdea(ideaId: string): Promise<void> {
  const { data, error } = await timed(supabase.rpc('delete_idea', { p_feedback_id: ideaId }),
    { data: null, error: timeoutError(), count: null, status: 0, statusText: 'timeout' } as never);
  if (error) throw new Error(error.message || 'Az ötlet törlése nem sikerült.');
  if (Number(data ?? 0) !== 1) throw new Error('Az ötlet törlése nem igazolható.');
}

export async function updateOwnIdea(id: string, message: string): Promise<void> {
  const { error } = await timed(supabase.rpc('update_own_idea', { p_feedback_id: id, p_message: message.trim() }),
    { data: null, error: timeoutError(), count: null, status: 0, statusText: 'timeout' } as never);
  if (error) throw new Error(error.message === 'timeout' ? 'timeout' : error.message || 'Az ötlet módosítása nem sikerült.');
}

export interface IdeaComment { id:string; feedback_id:string; user_id:string; message:string; created_at:string; author?:{full_name?:string|null;username?:string|null}|null }
export async function loadIdeaComments(): Promise<IdeaComment[]> {
  // A legutóbbi hozzászólások látszanak (nem a legrégebbi 500):
  // csökkenő sorrendben kérjük, megjelenítéshez visszafordítjuk.
  const { data, error } = await timed(supabase.from('idea_comments')
    .select('id,feedback_id,user_id,message,created_at,author:profiles(full_name,username)')
    .order('created_at',{ascending:false}).limit(IDEA_COMMENTS_LIMIT),
    { data: null, error: timeoutError(), count: null, status: 0, statusText: 'timeout' } as never);
  if (error) return [];
  return ((data ?? []) as unknown as IdeaComment[]).reverse();
}
export async function addIdeaComment(feedbackId:string,message:string): Promise<void> {
  const { data:{user} } = await timed(supabase.auth.getUser(),
    { data: { user: null }, error: timeoutError() } as never);
  if (!user) throw new Error('Hozzászóláshoz jelentkezz be.');
  const { error } = await timed(supabase.from('idea_comments').insert({feedback_id:feedbackId,user_id:user.id,message:message.trim()}),
    { data: null, error: timeoutError(), count: null, status: 0, statusText: 'timeout' } as never);
  if (error) throw new Error(error.message === 'timeout' ? 'timeout' : /[áéíóöőüű]/i.test(error.message)?error.message:'A hozzászólás nem mentődött el. Próbáld újra.');
}
