import { ArrowUpRight, Music2 } from 'lucide-react';

export const PIACPRO_TIKTOK_URL = 'https://www.tiktok.com/@piacpro';
export const PIACPRO_TIKTOK_HANDLE = '@piacpro';

/**
 * A PiacPro hivatalos TikTok-oldala.
 * `card`: közösségi felületre való, széles prémium sáv.
 * `compact`: footerbe való, kisebb változat.
 */
export default function TikTokProfileLink({ variant = 'card' }: { variant?: 'card' | 'compact' }) {
  if (variant === 'compact') {
    return (
      <a
        href={PIACPRO_TIKTOK_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="PiacPro TikTok-oldala, @piacpro (új lapon nyílik)"
        className="group flex min-h-[56px] lg:min-h-[48px] w-full lg:max-w-[300px] items-center gap-3 lg:gap-2.5 rounded-2xl lg:rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3.5 py-2.5 shadow-[0_10px_30px_rgba(33,29,26,0.06)] transition hover:-translate-y-0.5 hover:border-[#7a1f2b]/40 hover:shadow-[0_14px_34px_rgba(122,31,43,0.13)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
      >
        <span className="relative flex h-10 w-10 lg:h-9 lg:w-9 shrink-0 items-center justify-center rounded-xl lg:rounded-lg bg-[#211d1a] text-white">
          <Music2 className="h-5 w-5" aria-hidden="true" />
          <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rotate-45 border border-[#fffdf8] bg-[#7a1f2b]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-[#7a1f2b]">TikTok</span>
          <span className="block truncate text-sm font-bold text-[#211d1a]">{PIACPRO_TIKTOK_HANDLE}</span>
        </span>
        <ArrowUpRight className="h-4 w-4 shrink-0 text-[#7a1f2b] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
      </a>
    );
  }

  return (
    <a
      href={PIACPRO_TIKTOK_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Kövesd a PiacPrót TikTokon, @piacpro (új lapon nyílik)"
      className="group relative mt-4 flex min-h-[88px] w-full flex-col gap-4 overflow-hidden rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 shadow-[0_16px_42px_rgba(33,29,26,0.07)] transition hover:-translate-y-0.5 hover:border-[#7a1f2b]/40 hover:shadow-[0_20px_48px_rgba(122,31,43,0.14)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 sm:flex-row sm:items-center sm:p-6"
    >
      <span className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rotate-45 border border-[#7a1f2b]/15" aria-hidden="true" />
      <span className="pointer-events-none absolute -right-2 -top-4 h-20 w-20 rotate-45 border border-[#e3d5bd]" aria-hidden="true" />
      <span className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#211d1a] text-white shadow-[0_12px_28px_rgba(33,29,26,0.22)]">
        <Music2 className="h-7 w-7" aria-hidden="true" />
        <span className="absolute -right-1.5 -top-1.5 h-3.5 w-3.5 rotate-45 border-2 border-[#fffdf8] bg-[#7a1f2b]" aria-hidden="true" />
      </span>
      <span className="relative min-w-0 flex-1">
        <span className="block text-[11px] font-bold uppercase tracking-[0.18em] text-[#7a1f2b]">PiacPro TikTokon</span>
        <span className="mt-1 block text-xl font-semibold leading-tight text-[#211d1a]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
          Kövesd a közösséget: {PIACPRO_TIKTOK_HANDLE}
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-[#6b5f52]">
          Rövid videók a PiacPro funkcióiról, helyi termelőkről, állásokról és a közösségről.
        </span>
      </span>
      <span className="relative inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 self-start rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white transition group-hover:bg-[#5f1620] sm:self-center">
        Megnézem
        <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
      </span>
    </a>
  );
}
