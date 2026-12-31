import { Award } from 'lucide-react';
import { STAFF_BADGE_IMAGES } from '../lib/badgeImages';
import type { RankInfo } from '../lib/rank';

export default function RankBadge({ rank, size = 'sm', className = '' }: { rank: RankInfo; size?: 'xs' | 'sm'; className?: string }) {
  const owner = Boolean(rank.isOwner);
  const staff = Boolean(rank.staffRole);
  // Vörös jelvényszettje (2026-12-24): a küldött kép szó szerinti kivágása
  // képként jelenik meg, nem újrarajzolva. Egységes méret minden felületen:
  // sm 34px, xs 24px magas, aránytartó szélességgel.
  if (staff && rank.staffRole) {
    return (
      <img
        src={STAFF_BADGE_IMAGES[rank.staffRole]}
        alt={rank.badgeLabel}
        title={owner ? 'Egyedi tulajdonosi jelvény magyar tulipánnal' : 'Hivatalos szerepkör — csak a tulajdonos adhatja, rangponttal nem szerezhető'}
        draggable={false}
        loading="lazy"
        decoding="async"
        className={`inline-block max-w-full shrink-0 select-none object-contain ${size === 'xs' ? 'h-6 w-auto' : 'h-[34px] w-auto'} ${className}`}
      />
    );
  }
  return (
    <span
      title="Rang a sikeres eladások és értékelések alapján"
      className={`inline-flex max-w-full items-center gap-1.5 border font-semibold ${size === 'xs' ? 'rounded-md px-1.5 py-0.5 text-[10px]' : 'rounded-lg px-2.5 py-1 text-xs'} ${rank.bg} ${rank.border} ${rank.color} ${className}`}
    >
      <Award className={size === 'xs' ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} aria-hidden="true" />
      <span className="truncate">{rank.badgeLabel}</span>
    </span>
  );
}
