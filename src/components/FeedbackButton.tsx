import { useEffect, useRef, useState } from 'react';
import { Bug, Lightbulb, MessageCircleQuestion, X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import PiacLogo from './PiacLogo';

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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!open) return;
    setStatus('idle');
    textareaRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function submit() {
    if (message.trim().length < 3) return;
    setStatus('sending');
    const text = message.trim();
    const { error } = await supabase.from('feedback').insert({
      user_id: user?.id ?? null,
      category: type,
      title: text.slice(0, 120),
      message: text,
      page_url: window.location.pathname + window.location.search,
      status: 'new',
      votes: 0,
    });
    if (error) {
      setStatus('error');
      return;
    }
    setStatus('sent');
    setMessage('');
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Hiba vagy ötlet küldése" aria-haspopup="dialog" aria-expanded={open} className="fixed bottom-[5.5rem] left-3 z-40 flex items-center gap-2 rounded-full bg-[#7a1f2b] px-3 py-2 text-xs font-bold text-white shadow-xl sm:bottom-5 sm:left-5"
      >
        <Lightbulb className="h-4 w-4" /> <span className="hidden min-[420px]:inline">Hiba vagy ötlet?</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="feedback-title" className="w-full max-w-md rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-[#211d1a] shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-3"><PiacLogo variant="icon" alt="" className="h-10 w-10 rounded-xl object-cover border border-[#e3d5bd]" /><h2 id="feedback-title" className="font-serif text-lg font-bold">Segíts jobbá tenni a PiacPrót</h2></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Bezárás"><X className="h-5 w-5" /></button>
            </div>
            <div className="mb-3 grid grid-cols-3 gap-2">
              {TYPES.map(({ id, label, Icon }) => (
                <button key={id} type="button" aria-pressed={type === id} onClick={() => setType(id)} className={type === id ? 'rounded-xl bg-[#7a1f2b] px-3 py-2 font-bold text-white' : 'rounded-xl border border-[#e3d5bd] bg-white px-3 py-2'}>
                  <Icon className="mx-auto mb-1 h-4 w-4" />{label}
                </button>
              ))}
            </div>
            <label htmlFor="feedback-message" className="mb-1.5 block text-sm font-semibold">Üzeneted <span className="font-normal text-[#6b5f52]">(legalább 3 karakter)</span></label>
            <textarea ref={textareaRef} id="feedback-message" value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000} placeholder="Írd le röviden, mit láttál vagy mit szeretnél…" className="w-full rounded-xl border border-[#e3d5bd] bg-white p-3 text-sm text-[#211d1a] outline-none focus:border-[#7a1f2b]" />
            <p className="mt-1 text-right text-xs text-[#6b5f52]" aria-hidden="true">{message.length}/2000</p>
            {status === 'sent' && <p role="status" className="mt-2 text-sm font-semibold text-[#7a1f2b]">Köszönjük, megkaptuk! Az ötletek jóváhagyás után jelennek meg az Ötletfalon.</p>}
            {status === 'error' && <p role="alert" className="mt-2 text-sm font-semibold text-[#7a1f2b]">Nem sikerült elküldeni. Ellenőrizd a kapcsolatot, majd próbáld újra.</p>}
            <button type="button" disabled={message.trim().length < 3 || status === 'sending'} onClick={submit} className="mt-3 w-full rounded-xl bg-[#7a1f2b] px-4 py-3 font-bold text-white disabled:opacity-50">
              {status === 'sending' ? 'Küldés…' : 'Elküldöm'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
