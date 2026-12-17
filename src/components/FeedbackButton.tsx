import { useState } from 'react';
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

  async function submit() {
    if (!message.trim()) return;
    setStatus('sending');
    const { error } = await supabase.from('feedback').insert({
      user_id: user?.id ?? null,
      type,
      message: message.trim(),
      page_path: window.location.pathname + window.location.search,
      user_agent: navigator.userAgent,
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
        aria-label="Hiba vagy ötlet küldése" className="fixed bottom-[5.5rem] left-3 z-40 flex items-center gap-2 rounded-full bg-[#7a1f2b] px-3 py-2 text-xs font-bold text-white shadow-xl sm:bottom-5 sm:left-5"
      >
        <Lightbulb className="h-4 w-4" /> <span className="hidden min-[420px]:inline">Hiba vagy ötlet?</span>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-[#211d1a] shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-3"><PiacLogo variant="icon" alt="" className="h-10 w-10 rounded-xl object-cover border border-[#e3d5bd]" /><h2 className="text-lg font-bold">Segíts jobbá tenni a PiacPrót</h2></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Bezárás"><X className="h-5 w-5" /></button>
            </div>
            <div className="mb-3 grid grid-cols-3 gap-2">
              {TYPES.map(({ id, label, Icon }) => (
                <button key={id} type="button" onClick={() => setType(id)} className={type === id ? 'rounded-xl bg-[#7a1f2b] px-3 py-2 font-bold text-white' : 'rounded-xl border border-[#e3d5bd] bg-white px-3 py-2'}>
                  <Icon className="mx-auto mb-1 h-4 w-4" />{label}
                </button>
              ))}
            </div>
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000} placeholder="Írd le röviden, mit láttál vagy mit szeretnél…" className="w-full rounded-xl border border-[#e3d5bd] bg-white p-3 text-sm text-[#211d1a] outline-none focus:border-[#7a1f2b]" />
            {status === 'sent' && <p className="mt-2 text-sm text-[#7a1f2b]">Köszönjük, megkaptuk!</p>}
            {status === 'error' && <p className="mt-2 text-sm text-red-700">Nem sikerült elküldeni. Próbáld újra később.</p>}
            <button type="button" disabled={!message.trim() || status === 'sending'} onClick={submit} className="mt-3 w-full rounded-xl bg-[#7a1f2b] px-4 py-3 font-bold text-white disabled:opacity-50">
              {status === 'sending' ? 'Küldés…' : 'Elküldöm'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
