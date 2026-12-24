import { Award, Scale } from 'lucide-react';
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
  // Vörös jelvényszettje (2026-12-24): hosszú elefántcsont jelvény arany kerettel,
  // bal oldalt kör embléma — Tulajdonos bordó tulipán, Admin grafit pajzs pipával,
  // Moderátor mélyzöld mérleg. Kifinomult méret: sm 30px, xs 22px magas.
  if (staff) {
    const admin = rank.staffRole === 'admin';
    const moderator = rank.staffRole === 'moderator';
    const emblem = owner
      ? 'radial-gradient(circle at 35% 30%, #9c2b3c, #5f1620 72%)'
      : admin
        ? 'radial-gradient(circle at 35% 30%, #45454a, #1d1d20 72%)'
        : 'radial-gradient(circle at 35% 30%, #1f5c3d, #0e3524 72%)';
    const labelColor = owner ? '#6d1420' : admin ? '#26262a' : '#12402a';
    return (
      <span
        title={owner ? 'Egyedi tulajdonosi jelvény magyar tulipánnal' : 'Hivatalos szerepkör — csak a tulajdonos adhatja, rangponttal nem szerezhető'}
        className={`inline-flex max-w-full items-center rounded-full border border-[#c9a227] bg-[linear-gradient(180deg,#fffdf8,#f7efdd)] font-semibold shadow-[inset_0_0_0_1px_#fffdf8,inset_0_0_0_2px_rgba(201,162,39,0.45),0_2px_8px_rgba(90,60,30,0.12)] ${size === 'xs' ? 'h-[22px] gap-1.5 pl-[3px] pr-2.5 text-[10px]' : 'h-[30px] gap-2 pl-1 pr-3.5 text-[13px]'} ${className}`}
      >
        <span
          aria-hidden="true"
          className={`flex shrink-0 items-center justify-center rounded-full border border-[#e6c96a] shadow-[inset_0_0_0_1px_rgba(255,247,223,0.55)] ${size === 'xs' ? 'h-4 w-4' : 'h-[22px] w-[22px]'}`}
          style={{ background: emblem }}
        >
          {owner ? (
            <HungarianTulip className={size === 'xs' ? 'h-3 w-3' : 'h-4 w-4'} />
          ) : admin ? (
            <svg viewBox="0 0 24 24" className={size === 'xs' ? 'h-3 w-3' : 'h-4 w-4'} fill="none" stroke="#e6c96a" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l7 2.5v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10v-5L12 3Z" />
              <path d="m9 11.5 2.2 2.2L15.5 9" strokeLinecap="round" />
            </svg>
          ) : (
            <Scale className={`${size === 'xs' ? 'h-3 w-3' : 'h-4 w-4'} text-[#e6c96a]`} aria-hidden="true" />
          )}
        </span>
        <span aria-hidden="true" className={`w-px shrink-0 bg-[#c9a227]/60 ${size === 'xs' ? 'h-3' : 'h-4'}`} />
        <span className="truncate tracking-[0.01em]" style={{ fontFamily: "Georgia, 'Times New Roman', serif", color: labelColor }}>{rank.badgeLabel}</span>
        <span aria-hidden="true" className="h-1 w-1 shrink-0 rotate-45 bg-[#c9a227]/80" />
      </span>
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
