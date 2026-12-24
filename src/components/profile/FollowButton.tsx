import { useEffect, useState } from 'react';
import { BellPlus, BellRing, Heart, Users } from 'lucide-react';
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
  onToggle,
}: {
  targetType: FollowTargetType;
  targetId: string;
  targetUserId: string;
  targetName: string;
  onToggle?: (following: boolean) => void;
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
    onToggle?.(nextFollowing);
    setState({
      ...state,
      following: nextFollowing,
      followerCount: Math.max(0, state.followerCount + (nextFollowing ? 1 : -1)),
    });
    showToast(
      'success',
      targetType === 'profile'
        ? (nextFollowing ? `Mostantól követed: ${targetName}` : `Nem követed tovább: ${targetName}`)
        : (nextFollowing ? `Kedvencekhez adva: ${targetName}` : `Kedvencekből eltávolítva: ${targetName}`),
      nextFollowing
        ? 'Új hirdetésnél vagy terméknél a felületen jelzünk, ha engedélyezted az értesítéseket. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.'
        : undefined,
    );
  }

  if (isSelf) {
    return (
      <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-piac-line bg-piac-paper px-4 py-2 text-sm font-semibold text-piac-muted">
        <Users className="h-4 w-4 text-piac-burgundy" aria-hidden="true" />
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
      aria-label={targetType === 'profile'
        ? (following ? `${targetName} kikövetése` : `${targetName} követése (${followTargetLabel(targetType)})`)
        : (following ? `${targetName} eltávolítása a kedvencekből` : `${targetName} kedvencekhez adása (${followTargetLabel(targetType)})`)}
      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold transition-all disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2 ${
        following
          ? 'bg-piac-burgundy text-white hover:bg-[#5f1620]'
          : 'border border-piac-burgundy/40 bg-piac-paper text-piac-burgundy hover:bg-piac-burgundy/10'
      }`}
    >
      {targetType === 'profile'
        ? (following
          ? <BellRing className="h-4 w-4" aria-hidden="true" />
          : <BellPlus className="h-4 w-4" aria-hidden="true" />)
        : <Heart className={`h-4 w-4 ${following ? 'fill-current' : ''}`} aria-hidden="true" />}
      {busy ? 'Mentés…' : targetType === 'profile'
        ? (following ? 'Követed' : 'Követés')
        : (following ? 'Kedvenc' : 'Kedvencekhez')}
      {state?.available && (
        <span className={following ? 'text-white/80' : 'text-piac-muted'}>
          · {state.followerCount}
        </span>
      )}
    </button>
  );
}
