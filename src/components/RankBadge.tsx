import { Award, Scale, Shield } from 'lucide-react';
import type { RankInfo } from '../lib/rank';

function HungarianTulip({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path d="M12 3c1.2 2.1 1.2 4.4 0 6.5C10.8 7.4 10.8 5.1 12 3Z" fill="#f2c94c" />
      <path d="M6.5 5.2c2.2.7 3.7 2.2 4.4 4.5-2.3-.7-3.8-2.2-4.4-4.5Z" fill="#fff7df" />
      <path d="M17.5 5.2c-.6 2.3-2.1 3.8-4.4 4.5.7-2.3 2.2-3.8 4.4-4.5Z" fill="#fff7df" />
      <path d="M12 10v8" stroke="#f2c94c" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M12 15c-2.5.1-4.2-1-5-3.2 2.4-.1 4.1 1 5 3.2Zm0 0c2.5.1 4.2-1 5-3.2-2.4-.1-4.1 1-5 3.2Z" fill="#d9b45b" />
    </svg>
  );
}

export default function RankBadge({ rank, size = 'sm', className = '' }: { rank: RankInfo; size?: 'xs' | 'sm'; className?: string }) {
  const owner = Boolean(rank.isOwner);
  const staff = Boolean(rank.staffRole);
  return (
    <span
      title={owner ? 'Egyedi tulajdonosi jelvény magyar mintával' : staff ? 'Hivatalos szerepkör — csak a tulajdonos adhatja, rangponttal nem szerezhető' : 'Rang a sikeres eladások és értékelések alapján'}
      className={`inline-flex max-w-full items-center gap-1.5 border font-semibold ${size === 'xs' ? 'rounded-md px-1.5 py-0.5 text-[10px]' : 'rounded-lg px-2.5 py-1 text-xs'} ${rank.bg} ${rank.border} ${rank.color} ${owner ? 'shadow-[inset_0_0_0_1px_rgba(242,201,76,0.45)]' : ''} ${className}`}
    >
      {owner ? <HungarianTulip className={size === 'xs' ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} /> : rank.staffRole === 'admin' ? <Shield className={size === 'xs' ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} aria-hidden="true" /> : rank.staffRole === 'moderator' ? <Scale className={size === 'xs' ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} aria-hidden="true" /> : <Award className={size === 'xs' ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} aria-hidden="true" />}
      <span className="truncate">{rank.badgeLabel}</span>
      {owner && <HungarianTulip className={size === 'xs' ? 'h-3.5 w-3.5 shrink-0 -scale-x-100' : 'h-4 w-4 shrink-0 -scale-x-100'} />}
    </span>
  );
}
