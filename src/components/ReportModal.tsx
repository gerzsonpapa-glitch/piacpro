import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { Flag, X, AlertCircle, CheckCircle } from 'lucide-react';
import ModalPortal from './ModalPortal';

interface ReportModalProps {
  listingId?: string;
  userId?: string;
  initialDescription?: string;
  onClose: () => void;
}

const REASONS = [
  { value: 'spam', label: 'Kéretlen tartalom / spam' },
  { value: 'scam', label: 'Átverés / Csalás' },
  { value: 'inappropriate', label: 'Nem megfelelő tartalom' },
  { value: 'duplicate', label: 'Duplikált hirdetés' },
  { value: 'offensive', label: 'Sértő tartalom' },
  { value: 'other', label: 'Egyéb' },
];

export default function ReportModal({ listingId, userId, initialDescription, onClose }: ReportModalProps) {
  const { user } = useAuth();
  const { navigate } = useRouter();
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState(initialDescription ?? '');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || success) return;
    if (!user) { navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`); return; }
    if (!listingId && !userId) { setError('A bejelentés célja hiányzik. Frissítsd az oldalt, és próbáld újra.'); return; }
    if (userId && userId === user.id) { setError('Saját magadat nem jelentheted be.'); return; }
    if (!reason) { setError('Válassz okot.'); return; }
    if (description.trim().length > 1000) { setError('A részletek legfeljebb 1000 karakter hosszúak lehetnek.'); return; }
    setLoading(true);
    setError('');

    let err: { message?: string } | null = null;
    try {
      ({ error: err } = await supabase.rpc('submit_report', {
        p_listing_id: listingId || null,
        p_user_id: userId || null,
        p_reason: reason,
        p_description: description.trim(),
      }));
    } catch {
      err = { message: 'network' };
    }

    if (err) {
      setError(/duplicate|unique|already/i.test(err.message || '')
        ? 'Ezt már bejelentetted korábban.'
        : /rate|too many|spam/i.test(err.message || '')
          ? 'Túl sok bejelentés rövid idő alatt. Várj egy kicsit, majd próbáld újra.'
          : /[áéíóöőüű]/i.test(err.message || '') ? err.message! : 'Hiba a bejelentés küldésekor. Kérjük, próbáld újra.'); console.error('[submit_report]', err);
    } else {
      setSuccess(true);
      setTimeout(onClose, 2000);
    }
    setLoading(false);
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-[100] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom,0px))] pt-[max(1rem,env(safe-area-inset-top,0px))]">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="report-title" className="relative max-h-full w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6 text-[#211d1a] shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#7a1f2b]/10 border border-[#7a1f2b]/30 rounded-xl flex items-center justify-center">
              <Flag className="w-4 h-4 text-[#7a1f2b]" />
            </div>
            <h2 id="report-title" className="font-serif font-bold text-lg">Bejelentés</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Bezárás" className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#e3d5bd] bg-white text-[#6b5f52] transition-colors hover:text-[#7a1f2b]">
            <X className="w-4 h-4" />
          </button>
        </div>

        {success ? (
          <div role="status" className="text-center py-6">
            <CheckCircle className="w-12 h-12 text-[#7a1f2b] mx-auto mb-3" />
            <p className="font-semibold text-[#211d1a]">Bejelentés elküldve</p>
            <p className="text-sm text-[#6b5f52] mt-1">A bejelentést rögzítettük, moderáció során átnézzük.</p>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <fieldset><legend className="mb-2 block text-sm font-medium text-[#211d1a]">Ok</legend>
              <div className="space-y-2">
                {REASONS.map((r) => (
                  <label key={r.value} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all focus-within:ring-2 focus-within:ring-[#7a1f2b]/50 ${reason === r.value ? 'border-[#7a1f2b] bg-[#7a1f2b]/10' : 'border-[#e3d5bd] bg-white hover:bg-[#f7f1e7]'}`}>
                    <input type="radio" name="reason" value={r.value} checked={reason === r.value}
                      onChange={() => setReason(r.value)} className="sr-only" />
                    <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${reason === r.value ? 'border-[#7a1f2b] bg-[#7a1f2b]' : 'border-[#6b5f52]'}`}>
                      {reason === r.value && <div className="w-2 h-2 rounded-full bg-white" />}
                    </div>
                    <span className={`text-sm ${reason === r.value ? 'font-semibold text-[#7a1f2b]' : 'text-[#211d1a]'}`}>{r.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="report-description" className="block text-sm font-medium text-[#211d1a] mb-1.5">
                Részletek <span className="text-[#6b5f52]">(opcionális)</span>
              </label>
              <textarea id="report-description" maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)}
                rows={3} placeholder="Írd le röviden, mi a probléma…"
                className="w-full px-4 py-3 rounded-xl border border-[#e3d5bd] bg-white text-[#211d1a] placeholder-[#6b5f52] focus:border-[#7a1f2b] focus:outline-none resize-none transition-all text-sm" />
            </div>

            {error && (
              <div role="alert" className="flex items-center gap-2 bg-[#7a1f2b]/10 border border-[#7a1f2b]/30 text-[#7a1f2b] text-sm px-3 py-2.5 rounded-xl">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />{error}
              </div>
            )}

            <div className="flex gap-3">
              <button type="button" onClick={onClose}
                className="flex-1 py-3 border border-[#e3d5bd] bg-white text-[#6b5f52] rounded-xl hover:text-[#7a1f2b] font-medium text-sm transition-colors">
                Mégse
              </button>
              <button type="submit" disabled={loading || !reason}
                className="flex-1 py-3 bg-[#7a1f2b] border border-[#7a1f2b] text-white rounded-xl font-semibold text-sm transition-all hover:scale-[1.01] disabled:opacity-50">
                {loading ? 'Küldés…' : 'Bejelentés küldése'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div></ModalPortal>
  );
}
