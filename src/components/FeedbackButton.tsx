import { useEffect, useRef, useState } from 'react';
import { Bug, Lightbulb, MessageCircleQuestion, X } from 'lucide-react';
import { submitFeedback } from '../lib/feedback';
import { useAuth } from '../contexts/AuthContext';
import PiacLogo from './PiacLogo';
import ModalPortal from './ModalPortal';

type FeedbackType = 'bug' | 'idea' | 'question';

const TYPES: { id: FeedbackType; label: string; Icon: typeof Bug }[] = [
  { id: 'bug', label: 'Hiba', Icon: Bug },
  { id: 'idea', label: 'Ötlet', Icon: Lightbulb },
  { id: 'question', label: 'Kérdés', Icon: MessageCircleQuestion },
];

export default function FeedbackButton() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<FeedbackType>('idea');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [errorText, setErrorText] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const cooldownActive = cooldown > 0;
  useEffect(() => { if (!cooldownActive) return; const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000); return () => clearInterval(t); }, [cooldownActive]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Más felületek (pl. Ötletfal meghívó gombja) közvetlenül megnyithatják
  // a beküldőt, előre kiválasztott típussal.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: FeedbackType }>).detail;
      if (detail?.type && TYPES.some((t) => t.id === detail.type)) setType(detail.type);
      setOpen(true);
    };
    window.addEventListener('piacpro:open-feedback', onOpen);
    return () => window.removeEventListener('piacpro:open-feedback', onOpen);
  }, []);
  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    setStatus('idle');
    textareaRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      // Fókusz vissza a nyitó gombra, hogy billentyűzettel ne vesszen el a hely.
      trigger?.focus();
    };
  }, [open]);

  async function submit() {
    const text = message.trim();
    if (text.length < 3 || status === 'sending' || cooldown > 0) return;
    if (text.length > 2000) { setErrorText('Az üzenet legfeljebb 2000 karakter lehet.'); setStatus('error'); return; }
    setErrorText('');
    setStatus('sending');
    let error: { message?: string; code?: string } | null = null;
    try {
      ({ error } = await submitFeedback({
        userId: user?.id ?? null,
        type,
        message: text,
        pageUrl: window.location.pathname,
      }));
    } catch {
      error = { message: 'network' };
    }
    if (error) {
      setStatus('error');
      if (/rate|too many|429|spam|duplicate/i.test(error.message || '')) {
        setCooldown(60);
        setErrorText('Túl sok beküldés rövid idő alatt. Várj 60 másodpercet, majd próbáld újra egyszer.');
      } else if (!user && (error.code === '42501' || /row-level security|permission denied/i.test(error.message || ''))) {
        setErrorText('Vendégként most nem sikerült elküldeni. Jelentkezz be, és próbáld újra — az üzeneted megmaradt.');
      } else {
        setErrorText('Nem sikerült elküldeni. Ellenőrizd a kapcsolatot, majd próbáld újra.');
      }
      return;
    }
    window.dispatchEvent(new CustomEvent('piacpro:feedback-submitted', { detail: { type } }));
    setStatus('sent');
    setCooldown(30);
    setMessage('');
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Hiba vagy ötlet küldése" title="Hiba vagy ötlet?" aria-haspopup="dialog" aria-expanded={open} className="piac-floating-feedback fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] right-[max(0.5rem,env(safe-area-inset-right,0px))] z-40 flex h-11 w-11 items-center justify-center rounded-full bg-[#7a1f2b] text-white shadow-xl hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 md:bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:right-[max(1rem,env(safe-area-inset-right,0px))]"
      >
        <Lightbulb aria-hidden="true" className="h-5 w-5" /> <span className="sr-only">Hiba vagy ötlet?</span>
      </button>
      {open && (
        <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-[110] flex items-end justify-center bg-[#211d1a]/45 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] sm:items-center" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="feedback-title" className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-[#211d1a] shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-3"><PiacLogo variant="icon" alt="" loading="lazy" className="h-10 w-10 rounded-xl object-cover border border-[#e3d5bd]" /><h2 id="feedback-title" className="font-serif text-lg font-bold leading-snug">Segíts jobbá tenni a PiacPrót</h2></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Bezárás" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"><X aria-hidden="true" className="h-5 w-5" /></button>
            </div>
            <div className="mb-3 grid grid-cols-3 gap-2">
              {TYPES.map(({ id, label, Icon }) => (
                <button key={id} type="button" aria-pressed={type === id} onClick={() => setType(id)} className={`${type === id ? 'rounded-xl bg-[#7a1f2b] px-3 py-2 font-bold text-white' : 'rounded-xl border border-[#c9b896] bg-white px-3 py-2 text-[#211d1a]'} min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-1`}>
                  <Icon aria-hidden="true" className="mx-auto mb-1 h-4 w-4" />{label}
                </button>
              ))}
            </div>
            {type === 'idea' && (
              <p className="mb-3 rounded-xl border border-[#e3d5bd] bg-[#faf3e6] p-3 text-sm leading-relaxed text-[#5c5145]">
                Örülünk, hogy ötleted van! Írd le bátran, mitől lenne jobb a PiacPro — minden ötletet szívesen fogadunk és elolvasunk.
              </p>
            )}
            <label htmlFor="feedback-message" className="mb-1.5 block text-sm font-semibold">{type === 'idea' ? 'Ötleted' : 'Üzeneted'} <span className="font-normal text-[#6b5f52]">(legalább 3 karakter)</span></label>
            <textarea ref={textareaRef} id="feedback-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000} placeholder={type === 'idea' ? 'Pl. Jó lenne, ha a PiacPrón…' : 'Írd le röviden, mit láttál vagy mit szeretnél…'} aria-describedby="feedback-counter" className="w-full rounded-xl border border-[#c9b896] bg-white p-3 text-sm text-[#211d1a] outline-none focus:border-[#7a1f2b] focus:ring-2 focus:ring-[#7a1f2b]/30" />
            <p id="feedback-counter" className="mt-1 text-right text-xs text-[#5c5145]">{message.length}/2000 karakter</p>
            {status === 'sent' && <p role="status" className="mt-2 text-sm font-semibold text-[#7a1f2b]">Köszönjük, megkaptuk! Ötleted „Új”/„Vizsgáljuk” állapotban csak te látod, „Tervezve” állapotban jelenik meg nyilvánosan az Ötletfalon.</p>}
            {status === 'error' && <p role="alert" className="mt-2 text-sm font-semibold text-[#7a1f2b]">{errorText || 'Nem sikerült elküldeni. Próbáld újra.'}</p>}
            <button type="button" disabled={message.trim().length < 3 || status === 'sending' || cooldown > 0} onClick={submit} className="mt-3 min-h-[44px] w-full rounded-xl bg-[#7a1f2b] px-4 py-3 font-bold text-white hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 disabled:opacity-50">
              {status === 'sending' ? 'Küldés…' : cooldown > 0 ? `Várj ${cooldown} mp-et` : 'Elküldöm'}
            </button>
          </div>
        </div></ModalPortal>
      )}
    </>
  );
}
