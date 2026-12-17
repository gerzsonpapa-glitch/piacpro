import {
  BadgeCheck, ShieldCheck, Gift, Repeat, HandHeart, SearchX, CalendarDays, Search,
  type LucideIcon,
} from 'lucide-react';
import {
  communityTypeMeta, listingTypeLabel, resolveVerified, safeMeetingPlaces,
  SAFE_MEETING_TIPS, type CommunityListingType, type VerifiedProfileLike,
} from '../lib/community';

const BURGUNDY = '#7a1f2b';
const LINE = '#e3d5bd';
const CREAM = '#f7f1e7';
const SERIF = "Georgia, 'Times New Roman', serif";

/**
 * Ellenőrzött / megbízható jelvény. Csak valós jel alapján jelenik meg
 * (lásd resolveVerified) — jelvény nélkül semmit nem renderel, hogy az
 * új felhasználó ne tűnjön gyanúsnak.
 */
export default function VerifiedBadge({
  profile,
  showLabel = true,
  className = '',
}: {
  profile: VerifiedProfileLike | null | undefined;
  showLabel?: boolean;
  className?: string;
}) {
  const info = resolveVerified(profile);
  if (!info) return null;
  const Icon = info.level === 'verified' ? BadgeCheck : ShieldCheck;
  return (
    <span
      title={info.description}
      aria-label={`${info.label}: ${info.description}`}
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}
      style={
        info.level === 'verified'
          ? { background: BURGUNDY, borderColor: BURGUNDY, color: '#fff' }
          : { background: '#f3e7cf', borderColor: LINE, color: '#5f1620' }
      }
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {showLabel && info.label}
    </span>
  );
}

const COMMUNITY_ICONS: Record<CommunityListingType, LucideIcon> = {
  free: Gift,
  swap: Repeat,
  help: HandHeart,
  lost: SearchX,
  event: CalendarDays,
  wanted: Search,
};

/** Közösségi hirdetéstípus jelvénye (ingyenes, csere, segítség, …). */
export function ListingTypeBadge({
  type,
  className = '',
}: {
  type: string | null | undefined;
  className?: string;
}) {
  const meta = communityTypeMeta(type);
  if (!meta) return null;
  const Icon = COMMUNITY_ICONS[meta.type];
  return (
    <span
      title={meta.description}
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}
      style={{ background: CREAM, borderColor: LINE, color: '#5f1620' }}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {meta.shortLabel}
    </span>
  );
}

export { listingTypeLabel };

/** Biztonságos találkozás kártya hirdetéshez / közösségi poszthoz. */
export function SafeMeetingCard({ settlement }: { settlement?: string | null }) {
  return (
    <section
      aria-label="Biztonságos találkozás"
      className="rounded-3xl p-5"
      style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}
    >
      <h3 className="flex items-center gap-2 text-lg" style={{ fontFamily: SERIF, color: '#211d1a' }}>
        <ShieldCheck className="h-5 w-5" style={{ color: BURGUNDY }} aria-hidden="true" />
        Biztonságos találkozás
      </h3>
      <ul className="mt-3 space-y-1.5 text-sm" style={{ color: '#4a4238' }}>
        {SAFE_MEETING_TIPS.map((tip) => (
          <li key={tip} className="flex gap-2">
            <span aria-hidden="true" style={{ color: BURGUNDY }}>•</span>
            <span>{tip}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs font-bold uppercase tracking-wide" style={{ color: '#6b5f52' }}>
        Javasolt találkozási helyek
      </p>
      <ul className="mt-1.5 space-y-1 text-sm" style={{ color: '#4a4238' }}>
        {safeMeetingPlaces(settlement).map((place) => (
          <li key={place}>{place}</li>
        ))}
      </ul>
    </section>
  );
}
