import { useEffect, useState } from 'react';
import { BellPlus, BellRing, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useNotification } from '../../contexts/NotificationContext';
import { useRouter } from '../../lib/router';
import {
  followTargetLabel, loadFollowState, setFollowing,
  type FollowState, type FollowTargetType,
} from '../../lib/profileFollow';

/**
 * Követés gomb eladó profilra, termelőre és vállalkozásra.
 * Követők darabszáma látszik, a követők személye nem.
 * Saját magát senki nem követheti; vendég bejelentkezésre megy.
 * SQL előtt a gomb nem törik el: jelzi, hogy hamarosan elérhető.
 */
export default function FollowButton({
  targetType,
  targetId,
  targetUserId,
  targetName,
}: {
  targetType: FollowTargetType;
  targetId: string;
  targetUserId: string;
  targetName: string;
}) {
  const { user } = useAuth();
  const { showToast } = useNotification();
  const { navigate } = useRouter();
  const [state, setState] = useState<FollowState | null>(null);
  const [busy, setBusy] = useState(false);
  const isSelf = Boolean(user && user.id === targetUserId);

  useEffect(() => {
    let alive = true;
    void loadFollowState(targetType, targetId).then((next) => {
      if (alive) setState(next);
    });
    return () => { alive = false; };
  }, [targetType, targetId, user?.id]);

  async function toggle() {
    if (busy || isSelf) return;
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (!state?.available) {
      showToast('info', 'A követés hamarosan elérhető', 'Még egy adatbázis-frissítés kell hozzá.');
      return;
    }
    const nextFollowing = !state.following;
    setBusy(true);
    const result = await setFollowing(targetType, targetId, targetUserId, nextFollowing);
    setBusy(false);
    if (!result.ok) {
      showToast('error', result.error ?? 'A követés nem sikerült');
      return;
    }
    setState({
      ...state,
      following: nextFollowing,
      followerCount: Math.max(0, state.followerCount + (nextFollowing ? 1 : -1)),
    });
    showToast(
      'success',
      nextFollowing ? `Mostantól követed: ${targetName}` : `Nem követed tovább: ${targetName}`,
      nextFollowing
        ? 'Új hirdetésnél vagy terméknél a felületen jelzünk, ha engedélyezted az értesítéseket. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.'
        : undefined,
    );
  }

  if (isSelf) {
    return (
      <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-4 py-2 text-sm font-semibold text-[#6b5f52]">
        <Users className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />
        {state?.available ? `${state.followerCount} követő` : 'Követők'}
      </span>
    );
  }

  const following = Boolean(state?.following);
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={following}
      aria-label={following
        ? `${targetName} kikövetése`
        : `${targetName} követése (${followTargetLabel(targetType)})`}
      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 ${
        following
          ? 'bg-[#7a1f2b] text-white hover:bg-[#5f1620]'
          : 'border border-[#7a1f2b]/40 bg-[#fffdf8] text-[#7a1f2b] hover:bg-[#7a1f2b]/10'
      }`}
    >
      {following
        ? <BellRing className="h-4 w-4" aria-hidden="true" />
        : <BellPlus className="h-4 w-4" aria-hidden="true" />}
      {busy ? 'Mentés…' : following ? 'Követed' : 'Követés'}
      {state?.available && (
        <span className={following ? 'text-white/80' : 'text-[#6b5f52]'}>
          · {state.followerCount}
        </span>
      )}
    </button>
  );
}
