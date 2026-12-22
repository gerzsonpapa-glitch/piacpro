import { Info } from 'lucide-react';

const FLOW_MESSAGES: Record<string, { title: string; text: string }> = {
  listing: {
    title: 'Hogyan működik?',
    text: 'Nincs online fizetés — üzenetben egyeztethettek az eladóval az átvételről vagy szállításról.',
  },
  checkout: {
    title: 'Következő lépés',
    text: 'Az üzenetedet elküldjük az eladónak. Ott egyeztethettek az átvételről vagy szállításról.',
  },
  shop: {
    title: 'Hogyan működik?',
    text: 'Érdeklődés üzenetben → egyeztetés a vállalkozással → átvétel vagy szállítás.',
  },
  producer: {
    title: 'Hogyan működik?',
    text: 'Kosárba teszed a termékeket → megrendelés üzenetben → a termelő visszajelez.',
  },
  job: {
    title: 'Hogyan működik?',
    text: 'A jelentkezés üzenet a munkáltatónak — ott folytatjátok az egyeztetést.',
  },
};

export type FlowInfoVariant = keyof typeof FLOW_MESSAGES;

export default function FlowInfoBar({ variant }: { variant: FlowInfoVariant }) {
  const msg = FLOW_MESSAGES[variant];
  return (
    <div
      className="flex items-start gap-3 rounded-2xl px-4 py-3 mb-5 border border-[#7a1f2b]/20 bg-[#7a1f2b]/5"
      role="note"
    >
      <Info className="w-4 h-4 text-[#35a37c] flex-shrink-0 mt-0.5" aria-hidden />
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[#d4af37]">{msg.title}</p>
        <p className="text-xs text-[#6b5f52] leading-relaxed mt-0.5">{msg.text}</p>
      </div>
    </div>
  );
}
