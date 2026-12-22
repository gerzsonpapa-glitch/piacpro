import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { Camera, CheckCircle, Clock, MapPin, MessageCircle, X } from 'lucide-react';
import type { LocalBusiness } from '../../lib/types';
import {
  BUSINESS_QUOTE_STATUS_LABELS,
  createBusinessQuote,
  decideBusinessQuote,
  fetchBusinessQuotes,
  validateBusinessQuote,
  type BusinessQuoteInput,
  type BusinessQuoteRequest,
  type BusinessQuoteStatus,
} from '../../lib/businessQuotes';
import ModalPortal from '../ModalPortal';

const WHEN_OPTIONS = ['Minél előbb', 'Ezen a héten', '1–2 héten belül', 'Egy hónapon belül', 'Rugalmas vagyok'];

export function BusinessQuoteModal({ business, userId, onClose, onSent, showToast, navigate, preview = false }: {
  business: LocalBusiness;
  userId: string;
  onClose: () => void;
  onSent: () => void;
  showToast: (type: 'success' | 'error', title: string, message: string) => void;
  navigate: (path: string) => void;
  preview?: boolean;
}) {
  useEscapeClose(onClose);
  const serviceOptions = useMemo(() => {
    const names = [
      ...(business.services ?? []).map((s) => s.name),
      ...(business.categories ?? []),
    ].map((s) => s.trim()).filter(Boolean);
    return [...new Set(names)].slice(0, 40);
  }, [business.services, business.categories]);
  const [input, setInput] = useState<BusinessQuoteInput>({
    serviceName: serviceOptions[0] ?? '',
    what: '',
    whereText: '',
    whenText: WHEN_OPTIONS[0],
    wantsPhotos: false,
  });
  const [customService, setCustomService] = useState(serviceOptions.length === 0);
  const [sending, setSending] = useState(false);
  const validation = validateBusinessQuote(input);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (preview) { showToast('error','Előnézet','Saját vállalkozásodra nem küldhetsz árajánlatkérést. Teszteléshez másik fiókkal nyisd meg ezt a profilt.'); return; }
    if (validation || sending) return;
    setSending(true);
    const result = await createBusinessQuote({
      businessId: business.id,
      businessName: business.name,
      ownerId: business.owner_id,
      requesterId: userId,
      input,
    });
    setSending(false);
    if (result.error) {
      showToast('error', 'Hiba', result.error);
      return;
    }
    showToast(
      'success',
      'Árajánlatkérés elküldve',
      result.tracked
        ? 'A vállalkozó üzenetet kap a PiacPrón, az állapotot ezen a profilon követheted. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.'
        : 'Az üzenet elküldve, a vállalkozó az üzenetek között válaszolhat.',
    );
    onSent();
    onClose();
    if (result.conversationId) navigate(`/chat/${result.conversationId}`);
  }

  const fieldClass = 'w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm';
  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex overflow-y-auto overscroll-contain p-0 sm:p-4 bg-black/70 backdrop-blur-sm">
      <div className="m-auto piac-card rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg">
        <div className="sticky top-0 piac-card px-6 py-4 flex items-center justify-between border-b border-white/5">
          <h3 className="font-bold text-[#211d1a]">Árajánlatot kérek</h3>
          <button type="button" aria-label="Bezárás" onClick={onClose} className="w-11 h-11 piac-pill rounded-xl flex items-center justify-center text-[#6b5f52] hover:text-[#211d1a]"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={submit} className="p-6 space-y-4">
          <div className="piac-bubble rounded-2xl p-3">
            <p className="text-sm font-medium text-[#211d1a]">{business.name}</p>
            <p className="text-xs text-[#6b5f52] mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {business.is_available_today && <span>Elérhetőnek jelölve</span>}
              {business.service_area && <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />Kiszállási terület: {business.service_area}</span>}
              {business.availability_note && <span>{business.availability_note}</span>}
            </p>
          </div>

          <div>
            <label htmlFor="quote-service" className="block text-xs text-[#6b5f52] mb-1.5">Milyen szolgáltatásra? *</label>
            {!customService && serviceOptions.length > 0 ? (
              <select id="quote-service" value={input.serviceName} onChange={(e) => {
                if (e.target.value === '__other') { setCustomService(true); setInput({ ...input, serviceName: '' }); }
                else setInput({ ...input, serviceName: e.target.value });
              }} className={fieldClass}>
                {serviceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                <option value="__other">Egyéb…</option>
              </select>
            ) : (
              <input id="quote-service" value={input.serviceName} maxLength={120} onChange={(e) => setInput({ ...input, serviceName: e.target.value })}
                placeholder="pl. Szobafestés" className={fieldClass} />
            )}
          </div>

          <div>
            <label htmlFor="quote-what" className="block text-xs text-[#6b5f52] mb-1.5">Mit kell elvégezni? *</label>
            <textarea id="quote-what" value={input.what} rows={4} maxLength={1000}
              onChange={(e) => setInput({ ...input, what: e.target.value })}
              placeholder="Írd le röviden a munkát…" className={`${fieldClass} resize-none`} />
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="quote-where" className="block text-xs text-[#6b5f52] mb-1.5">Hol? *</label>
              <input id="quote-where" value={input.whereText} maxLength={200}
                onChange={(e) => setInput({ ...input, whereText: e.target.value })}
                placeholder="Település, városrész" className={fieldClass} />
              <p className="text-[11px] text-[#5c5145] mt-1">Pontos címet csak válasz után, üzenetben adj meg.</p>
            </div>
            <div>
              <label htmlFor="quote-when" className="block text-xs text-[#6b5f52] mb-1.5">Mikorra? *</label>
              <select id="quote-when" value={input.whenText} onChange={(e) => setInput({ ...input, whenText: e.target.value })} className={fieldClass}>
                {WHEN_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </div>
          </div>

          <label className="flex min-h-[44px] items-start gap-3 rounded-2xl piac-bubble p-3 cursor-pointer">
            <input type="checkbox" checked={input.wantsPhotos}
              onChange={(e) => setInput({ ...input, wantsPhotos: e.target.checked })}
              className="mt-1 h-5 w-5 accent-[#7a1f2b]" />
            <span className="text-sm text-[#211d1a]">
              <span className="font-medium inline-flex items-center gap-1.5"><Camera className="w-4 h-4" />Fotót is szeretnék küldeni</span>
              <span className="block text-xs text-[#6b5f52] mt-1">Kép csak a vállalkozó engedélye után küldhető az üzenetekben, egy engedély egy képre szól.</span>
            </span>
          </label>

          {validation && input.what.length > 0 && <p role="alert" className="text-xs text-red-700">{validation}</p>}
          <div className="piac-modal-footer sticky bottom-0 -mx-6 -mb-6 flex gap-2 border-t border-[#e3d5bd] bg-[#fffdf8] px-6 py-4">
            <button type="submit" disabled={Boolean(validation) || sending}
              className="flex-1 min-h-[44px] py-3 piac-pill-active text-white rounded-xl font-medium text-sm disabled:opacity-40 flex items-center justify-center gap-2">
              <MessageCircle className="w-4 h-4" />{preview ? 'Előnézet – saját vállalkozás' : sending ? 'Küldés…' : 'Árajánlatkérés küldése'}
            </button>
            <button type="button" onClick={onClose} className="min-h-[44px] px-5 py-3 piac-pill text-[#6b5f52] rounded-xl font-medium text-sm hover:text-[#211d1a]">Mégse</button>
          </div>
        </form>
      </div>
    </div></ModalPortal>
  );
}

export function BusinessQuoteList({ business, userId, refreshKey, showToast, navigate }: {
  business: LocalBusiness;
  userId: string | null;
  refreshKey: number;
  showToast: (type: 'success' | 'error', title: string, message: string) => void;
  navigate: (path: string) => void;
}) {
  const [quotes, setQuotes] = useState<BusinessQuoteRequest[]>([]);
  const [response, setResponse] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const isOwner = Boolean(userId && userId === business.owner_id);

  const load = useCallback(async () => {
    if (!userId) { setQuotes([]); return; }
    setQuotes(await fetchBusinessQuotes(business.id));
  }, [business.id, userId]);
  useEffect(() => { void load(); }, [load, refreshKey]);

  if (!userId || quotes.length === 0) return null;

  async function decide(quote: BusinessQuoteRequest, status: BusinessQuoteStatus) {
    if (busyId) return;
    setBusyId(quote.id);
    const result = await decideBusinessQuote(quote.id, status, response[quote.id] ?? '');
    setBusyId(null);
    if (result.error) { showToast('error', 'Hiba', result.error); return; }
    showToast('success', 'Állapot frissítve', BUSINESS_QUOTE_STATUS_LABELS[status]);
    await load();
  }

  return (
    <section className="piac-card rounded-3xl p-5 space-y-4">
      <h2 className="font-semibold text-[#211d1a] flex items-center gap-2">
        <Clock className="w-5 h-5 text-[#7a1f2b]" />
        {isOwner ? 'Beérkezett árajánlatkérések' : 'Árajánlatkéréseim'}
      </h2>
      {quotes.map((quote) => (
        <article key={quote.id} className="rounded-2xl piac-bubble p-4 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="font-semibold text-[#211d1a]">{quote.service_name}</p>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[#7a1f2b]/10 text-[#7a1f2b] border border-[#7a1f2b]/20">
              {BUSINESS_QUOTE_STATUS_LABELS[quote.status]}
            </span>
          </div>
          <p className="text-sm text-[#6b5f52] whitespace-pre-wrap">{quote.what}</p>
          <p className="text-xs text-[#6b5f52]">Hol: {quote.where_text} · Mikorra: {quote.when_text} · {new Date(quote.created_at).toLocaleString('hu-HU')}</p>
          {quote.wants_photos && <p className="text-xs text-[#6b5f52] inline-flex items-center gap-1"><Camera className="w-3.5 h-3.5" />Fotóküldési engedélyt kért az üzenetekben.</p>}
          {quote.response_note && <p className="text-sm rounded-xl bg-white/40 p-3"><CheckCircle className="inline w-4 h-4 mr-1 text-[#7a1f2b]" />{quote.response_note}</p>}

          {isOwner && !['accepted', 'declined', 'cancelled'].includes(quote.status) && (
            <div className="space-y-2 pt-1">
              <input value={response[quote.id] ?? ''} maxLength={500}
                onChange={(e) => setResponse({ ...response, [quote.id]: e.target.value })}
                placeholder="Válasz / árajánlat röviden (opcionális)" aria-label="Válasz az árajánlatkérésre"
                className="w-full px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
              <div className="flex flex-wrap gap-2">
                {quote.status === 'pending' && <button type="button" disabled={busyId === quote.id} onClick={() => decide(quote, 'viewed')} className="min-h-[44px] px-3 piac-pill rounded-xl text-xs font-medium">Megtekintve</button>}
                <button type="button" disabled={busyId === quote.id} onClick={() => decide(quote, 'replied')} className="min-h-[44px] px-3 piac-pill rounded-xl text-xs font-medium">Válaszoltam</button>
                <button type="button" disabled={busyId === quote.id} onClick={() => decide(quote, 'accepted')} className="min-h-[44px] px-3 piac-pill-active text-white rounded-xl text-xs font-medium">Elfogadom</button>
                <button type="button" disabled={busyId === quote.id} onClick={() => decide(quote, 'declined')} className="min-h-[44px] px-3 piac-pill rounded-xl text-xs font-medium text-[#b42318]">Elutasítom</button>
              </div>
            </div>
          )}
          {!isOwner && ['pending', 'viewed'].includes(quote.status) && (
            <button type="button" disabled={busyId === quote.id} onClick={() => decide(quote, 'cancelled')}
              className="min-h-[44px] px-3 piac-pill rounded-xl text-xs font-medium text-[#b42318]">Kérés visszavonása</button>
          )}
          {quote.conversation_id && (
            <button type="button" onClick={() => navigate(`/chat/${quote.conversation_id}`)}
              className="min-h-[44px] px-3 piac-pill rounded-xl text-xs font-medium inline-flex items-center gap-1.5">
              <MessageCircle className="w-4 h-4" />Beszélgetés megnyitása
            </button>
          )}
        </article>
      ))}
    </section>
  );
}
