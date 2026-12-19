import { supabase } from './supabase';

/**
 * Követés eladóra, termelőre és vállalkozásra.
 * A követők személye nem nyilvános: csak darabszám és a saját
 * követési állapot kérhető le szerveroldali RPC-n keresztül.
 * SQL előtt minden lekérdezés csendben üres állapotot ad, a felület
 * nem törik el; követni ilyenkor még nem lehet.
 */
export type FollowTargetType = 'profile' | 'producer' | 'business';

export interface FollowState {
  followerCount: number;
  following: boolean;
  available: boolean;
}

export interface SuccessTimelineItem {
  id: string;
  kind: 'sold' | 'job' | 'producer_order' | 'rating';
  title: string;
  detail: string | null;
  at: string;
  path: string | null;
}

export interface ListingStat {
  listing_id: string;
  title: string;
  status: string;
  views: number;
  favorites: number;
  messages: number;
}

const UNAVAILABLE: FollowState = { followerCount: 0, following: false, available: false };

export async function loadFollowState(
  targetType: FollowTargetType,
  targetId: string,
): Promise<FollowState> {
  try {
    const { data, error } = await supabase.rpc('get_follow_state', {
      p_target_type: targetType,
      p_target_id: targetId,
    });
    if (error || !data) return UNAVAILABLE;
    const row = (Array.isArray(data) ? data[0] : data) as
      { follower_count?: number; is_following?: boolean } | undefined;
    if (!row) return UNAVAILABLE;
    return {
      followerCount: Number(row.follower_count ?? 0),
      following: Boolean(row.is_following),
      available: true,
    };
  } catch {
    return UNAVAILABLE;
  }
}

export async function setFollowing(
  targetType: FollowTargetType,
  targetId: string,
  targetUserId: string,
  follow: boolean,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data: auth } = await supabase.auth.getUser();
    const followerId = auth.user?.id;
    if (!followerId) return { ok: false, error: 'Ehhez be kell jelentkezned.' };
    if (followerId === targetUserId) {
      return { ok: false, error: 'Saját magadat nem követheted.' };
    }
    if (follow) {
      const { error } = await supabase.from('profile_follows').insert({
        follower_id: followerId,
        target_type: targetType,
        target_id: targetId,
        target_user_id: targetUserId,
      });
      if (error && !/duplicate|unique/i.test(error.message ?? '')) {
        return { ok: false, error: 'A követés most nem sikerült. Próbáld újra később.' };
      }
    } else {
      const { error } = await supabase.from('profile_follows').delete()
        .eq('follower_id', followerId)
        .eq('target_type', targetType)
        .eq('target_id', targetId);
      if (error) return { ok: false, error: 'A kikövetés most nem sikerült. Próbáld újra később.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'A követés most nem sikerült. Próbáld újra később.' };
  }
}

/**
 * Nyilvános sikerek idővonala, személyes adat nélkül: eladott hirdetés,
 * elfogadott állásjelentkezés, teljesített termelői rendelés, értékelés.
 * A szerver csak kategóriát és csillagot ad ki, nevet és elérhetőséget nem.
 */
export async function loadSuccessTimeline(profileId: string): Promise<SuccessTimelineItem[] | null> {
  try {
    const { data, error } = await supabase.rpc('get_public_success_timeline', {
      p_profile_id: profileId,
    });
    if (error || !Array.isArray(data)) return null;
    return (data as Array<Record<string, unknown>>)
      .filter((row) => typeof row.at === 'string')
      .map((row) => ({
        id: String(row.id ?? `${row.kind}-${row.at}`),
        kind: (['sold', 'job', 'producer_order', 'rating'].includes(String(row.kind))
          ? row.kind : 'rating') as SuccessTimelineItem['kind'],
        title: String(row.title ?? 'Siker'),
        detail: row.detail ? String(row.detail) : null,
        at: String(row.at),
        path: row.path ? String(row.path) : null,
      }));
  } catch {
    return null;
  }
}

/**
 * Saját hirdetésstatisztika valós adatból, szerveroldalon számolva:
 * megtekintés, kedvenc és beérkező üzenet hirdetésenként.
 * Csak a tulajdonos kérheti le (auth.uid() alapján), hamisítani nem lehet.
 */
export async function loadMyListingStats(): Promise<ListingStat[] | null> {
  try {
    const { data, error } = await supabase.rpc('get_my_listing_stats');
    if (error || !Array.isArray(data)) return null;
    return (data as Array<Record<string, unknown>>).map((row) => ({
      listing_id: String(row.listing_id),
      title: String(row.title ?? 'Hirdetés'),
      status: String(row.status ?? ''),
      views: Number(row.views ?? 0),
      favorites: Number(row.favorites ?? 0),
      messages: Number(row.messages ?? 0),
    }));
  } catch {
    return null;
  }
}

export function followTargetLabel(targetType: FollowTargetType): string {
  return targetType === 'producer'
    ? 'termelőt'
    : targetType === 'business'
      ? 'vállalkozást'
      : 'eladót';
}
