import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, Check, X } from 'lucide-react';
import type { Conversation } from '../../lib/types';
import {
  buildIntentDraft, createPickupProposal, decidePickupProposal, fetchPickupProposals,
  intentContextKind, intentsFor, pickupProposalLabel, parseOfferAmount, toLocalDateTimeInput,
  fetchPriceOffers, createPriceOffer, decidePriceOffer, priceOfferLabel,
  type IntentDef, type IntentFields, type PickupProposal, type PriceOffer,
} from '../../lib/messageIntents';
import { requestImagePermission } from '../../lib/messageAttachments';

interface Props {
  conversation: Conversation;
  userId: string;
  otherId: string;
  /** Személyes, átírható szöveg a küldőmezőbe. */
  onDraft: (text: string) => void;
  showToast: (type: 'success' | 'error', title: string, description?: string) => void;
  /** Üzenetlista változásakor a javaslatok újratöltődnek. */
  refreshKey?: number | string;
  compact?: boolean;
  onEnsureConversation?: () => Promise<Conversation | null>;
  onStructuredChange?: () => void;
}

const FIELD_LABELS: Record<string, string> = {
  amount: 'Összeg (pl. 45 000 Ft)',
  deadline: 'Meddig tegye félre?',
  when: 'Nap és óra',
  place: 'Átvételi hely',
  what: 'Mit szeretnél?',
  where: 'Hol?',
  byWhen: 'Mikorra?',
  note: 'Megjegyzés (opcionális)',
};

/**
 * Szándék gombok az Üzenetek oldalon és a lebegő chatben is ugyanúgy.
 * Nem sablonszöveg: a gomb a szándékot jelzi, a mezőkből és a
 * hirdetés/állás/termék adataiból személyes üzenet készül, küldés
 * előtt átírható. Az időpont-javaslat strukturáltan mentődik, a
 * partner elfogadhatja, elutasíthatja vagy módosíthatja.
 */
export default function MessageIntentBar({
  conversation, userId, otherId, onDraft, showToast, refreshKey, compact, onEnsureConversation, onStructuredChange,
}: Props) {
  const kind = intentContextKind(conversation);
  const intents = intentsFor(kind);
  const [active, setActive] = useState<IntentDef | null>(null);
  const [fields, setFields] = useState<IntentFields>({});
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<PickupProposal[]>([]);
  const [offers, setOffers] = useState<PriceOffer[]>([]);
  const [loadError, setLoadError] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const reloadProposals = useCallback(async (conversationId = conversation.id) => {
    const [nextProposals, nextOffers] = await Promise.all([fetchPickupProposals(conversationId), fetchPriceOffers(conversationId)]);
    setProposals(nextProposals.items); setOffers(nextOffers.items);
    setLoadError(nextProposals.error || nextOffers.error);
  }, [conversation.id]);

  useEffect(() => { void reloadProposals(); }, [reloadProposals, refreshKey]);
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      // Csak a chat üzenetlistáját görgetjük, ne az egész oldalt:
      // telefonon a scrollIntoView a külső oldalt is elmozdíthatja,
      // amitől a panel elválik az üzenetektől.
      let scroller: HTMLElement | null = panel.parentElement;
      while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) {
        scroller = scroller.parentElement;
      }
      if (!scroller) return;
      const panelRect = panel.getBoundingClientRect();
      const scrollerRect = scroller.getBoundingClientRect();
      const target = scroller.scrollTop + (panelRect.bottom - scrollerRect.bottom) + 8;
      scroller.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  useEffect(() => {
    const onFocus = () => { void reloadProposals(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [reloadProposals]);

  const latest = proposals[0] ?? null;
  const pendingMine = latest?.status === 'pending' && latest.proposer_id === userId;
  const pendingTheirs = latest?.status === 'pending' && latest.proposer_id !== userId;
  const latestOffer = offers[0] ?? null;
  const offerMine = latestOffer?.status === 'pending' && latestOffer.proposer_id === userId;
  const offerTheirs = latestOffer?.status === 'pending' && latestOffer.proposer_id !== userId;

  function openIntent(intent: IntentDef) {
    setActive((prev) => (prev?.id === intent.id ? null : intent));
    setFields({});
  }

  async function submitIntent() {
    if (!active || busy) return;
    const structuredKind = kind !== 'job';
    if (active.id === 'schedule' && structuredKind && (!fields.when || !fields.place?.trim())) {
      showToast('error', 'Add meg az átvétel napját, óráját és helyét.'); return;
    }
    if (active.id === 'schedule' && structuredKind && new Date(fields.when!).getTime() < Date.now() - 3600_000) {
      showToast('error', 'Adj meg jövőbeli időpontot.'); return;
    }
    const offerAmount = active.id === 'offer' && kind !== 'job' ? parseOfferAmount(fields.amount) : null;
    if (active.id === 'offer' && kind !== 'job' && !offerAmount) {
      showToast('error', 'Adj meg érvényes, egész forintösszeget (pl. 45 000 Ft).'); return;
    }
    setBusy(true);
    try {
      let effective = conversation;
      if ((active.id === 'photo' || (active.id === 'schedule' && structuredKind) || (active.id === 'offer' && offerAmount)) && conversation.id.startsWith('draft:')) {
        const ensured = onEnsureConversation ? await onEnsureConversation() : null;
        if (!ensured) { showToast('error', 'A beszélgetés létrehozása sikertelen. Próbáld újra.'); return; }
        effective = ensured;
      }
      if (active.id === 'photo') {
        const { error } = await requestImagePermission({ conversationId: effective.id, requesterId: userId, recipientId: otherId });
        if (error) { showToast('error', error); return; }
        window.dispatchEvent(new CustomEvent('piacpro:image-request'));
        showToast('success', 'Fotóküldési kérés elküldve', 'Engedély után csatolhatod a képet.');
      }
      if (active.id === 'offer' && offerAmount) {
        const { error, unavailable } = await createPriceOffer(effective.id, offerAmount, fields.note);
        if (!error) {
          showToast('success', 'Árajánlat elküldve', 'A partnered elfogadhatja, elutasíthatja vagy ellenajánlatot tehet.');
          setActive(null); await reloadProposals(effective.id); onStructuredChange?.(); return;
        }
        if (!unavailable) { showToast('error', error); return; }
        showToast('error', 'Az árajánlat nem strukturáltan mentődik', 'A szöveges üzenetben nem lesz Elfogadom gomb.');
      }
      if (active.id === 'schedule' && structuredKind) {
        const { error, unavailable } = await createPickupProposal({ conversationId: effective.id, place: fields.place!, startsAt: fields.when!, note: fields.note });
        if (!error) {
          showToast('success', 'Időpont-javaslat elküldve', 'A partnered elfogadhatja vagy módosíthatja.');
          setActive(null); await reloadProposals(effective.id); onStructuredChange?.(); return;
        }
        if (!unavailable) { showToast('error', error); return; }
        showToast('error', 'Az időpont nem strukturáltan mentődik', 'A szöveges üzenetben nem lesz Elfogadom gomb.');
      }
      onDraft(buildIntentDraft(effective, active.id, fields));
      setActive(null);
    } finally { setBusy(false); }
  }

  async function decide(accept: boolean) {
    if (!latest || busy) return;
    setBusy(true);
    const { error } = await decidePickupProposal(latest.id, accept);
    setBusy(false);
    if (error) { showToast('error', error); return; }
    showToast('success', accept ? 'Átvételi időpont elfogadva' : 'Időpont elutasítva, javasolj másikat');
    await reloadProposals(); onStructuredChange?.();
  }
  async function decideOffer(accept: boolean) {
    if (!latestOffer || busy) return; setBusy(true);
    const { error } = await decidePriceOffer(latestOffer.id, accept); setBusy(false);
    if (error) { showToast('error', error); return; }
    showToast('success', accept ? 'Árajánlat elfogadva' : 'Árajánlat elutasítva');
    await reloadProposals(); onStructuredChange?.();
  }
  function counterOffer() {
    if (!latestOffer) return;
    setActive(intents.find((i) => i.id === 'offer') ?? intents[0]);
    setFields({ amount: String(latestOffer.amount_ft), note: '' });
  }

  function modify() {
    if (!latest) return;
    const schedule = intents.find((i) => i.id === 'schedule') ?? intents[0];
    setActive(schedule);
    setFields({
      when: toLocalDateTimeInput(latest.starts_at),
      place: latest.place,
      note: latest.note ?? '',
    });
  }

  // Az aktív/inaktív színek kizáró osztályok: ha a világos háttér és a
  // bordó háttér egyszerre szerepel, a CSS-sorrend dönt, és fehér szöveg
  // maradhat világos alapon (olvashatatlan aktív gomb telefonon).
  const chip = 'flex min-h-[44px] max-w-full shrink items-center justify-center whitespace-normal break-words rounded-full border px-3 py-1.5 text-center text-[13px] font-bold leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2';
  const chipInactive = 'border-[#7a1f2b]/30 bg-[#fffdf8] text-[#7a1f2b]';
  const chipActive = 'border-[#7a1f2b] bg-[#7a1f2b] text-white';
  const input = 'block min-h-[44px] w-full min-w-0 max-w-full box-border appearance-none rounded-xl border border-[#e3d5bd] bg-white px-3 py-2 text-base sm:text-sm text-[#211d1a] focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]';

  return (
    <div data-compact={compact || undefined} className="min-w-0 max-w-full space-y-2">
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <span className="min-w-0 flex-1 break-words">Az árajánlat/átvételi kártya most nem töltődött be, ezért az elfogadógombok sem látszanak.</span>
          <button type="button" onClick={() => void reloadProposals()} className="min-h-[44px] rounded-xl border border-amber-400 px-3 font-bold">Újrapróbálom</button>
        </div>
      )}
      {latest && latest.status !== 'superseded' && (
        <div
          role="status"
          className={`rounded-xl border p-3 text-sm ${
            latest.status === 'accepted'
              ? 'border-[#7a1f2b]/40 bg-[#7a1f2b]/10 text-[#211d1a]'
              : 'border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a]'
          }`}
        >
          <p className="flex items-start gap-2 font-semibold">
            <CalendarClock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#7a1f2b]" />
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">{pickupProposalLabel(latest)}</span>
          </p>
          {latest.note && <p className="mt-1 text-xs text-[#6b5f52]">{latest.note}</p>}
          {pendingMine && (
            <p className="mt-1 text-xs text-[#6b5f52]">Válaszra vár a partnered részéről. Módosíthatod új javaslattal.</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {pendingTheirs && (
              <>
                <button type="button" disabled={busy} onClick={() => void decide(true)}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#7a1f2b] px-3 text-sm font-bold text-white disabled:opacity-50">
                  <Check aria-hidden="true" className="h-4 w-4" /> Elfogadom
                </button>
                <button type="button" disabled={busy} onClick={() => void decide(false)}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#e3d5bd] px-3 text-sm font-semibold disabled:opacity-50">
                  <X aria-hidden="true" className="h-4 w-4" /> Nem jó
                </button>
              </>
            )}
            {(pendingMine || pendingTheirs || latest.status === 'declined') && (
              <button type="button" disabled={busy} onClick={modify}
                className="min-h-[44px] flex-1 rounded-xl border border-[#7a1f2b]/30 px-3 text-sm font-bold text-[#7a1f2b] disabled:opacity-50">
                Módosítom
              </button>
            )}
          </div>
        </div>
      )}

      {latestOffer && latestOffer.status !== 'superseded' && (
        <div role="status" className="rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-3 text-sm text-[#211d1a]">
          <p className="min-w-0 break-words [overflow-wrap:anywhere] font-semibold">{priceOfferLabel(latestOffer)}</p>
          {latestOffer.note && <p className="mt-1 text-xs text-[#6b5f52]">{latestOffer.note}</p>}
          {offerMine && <p className="mt-1 text-xs text-[#6b5f52]">Válaszra vár a partnered részéről.</p>}
          <div className="mt-2 grid grid-cols-2 gap-2">
            {offerTheirs && <>
              <button type="button" disabled={busy} onClick={() => void decideOffer(true)} className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-3 text-sm font-bold text-white disabled:opacity-50">Elfogadom</button>
              <button type="button" disabled={busy} onClick={() => void decideOffer(false)} className="min-h-[44px] rounded-xl border border-[#e3d5bd] px-3 text-sm font-semibold disabled:opacity-50">Nem jó</button>
              <button type="button" disabled={busy} onClick={counterOffer} className="col-span-2 min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-3 text-sm font-bold text-[#7a1f2b] disabled:opacity-50">Ellenajánlatot teszek</button>
            </>}
            {offerMine && <button type="button" disabled={busy} onClick={counterOffer} className="col-span-2 min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-3 text-sm font-bold text-[#7a1f2b] disabled:opacity-50">Ajánlat módosítása</button>}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5 pb-0.5" role="group" aria-label="Szándék gombok">
        {intents.map((intent) => (
          <button
            key={intent.id}
            type="button"
            aria-expanded={active?.id === intent.id}
            aria-pressed={active?.id === intent.id}
            onClick={() => openIntent(intent)}
            className={`${chip} ${active?.id === intent.id ? chipActive : chipInactive}`}
          >
            {intent.label}
          </button>
        ))}
      </div>

      {active && (
        <div ref={panelRef} className="min-w-0 max-w-full scroll-mb-2 space-y-2 overflow-x-hidden rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-3">
          <p className="text-sm font-bold text-[#211d1a]">{active.label}</p>
          {active.fields.map((field) => (
            <label key={field} className="block min-w-0 max-w-full text-xs font-semibold text-[#6b5f52]">
              {FIELD_LABELS[field]}
              <input
                type={field === 'when' || field === 'deadline' ? 'datetime-local' : 'text'}
                inputMode={field === 'amount' ? 'numeric' : undefined}
                min={field === 'when' || field === 'deadline' ? toLocalDateTimeInput(new Date().toISOString()) : undefined}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submitIntent(); } }}
                value={fields[field] ?? ''}
                onChange={(e) => setFields((prev) => ({ ...prev, [field]: e.target.value }))}
                className={`${input} mt-1`}
                maxLength={field === 'note' ? 500 : 200}
              />
            </label>
          ))}
          {active.id === 'apply_cv' && (
            <p className="text-xs text-[#6b5f52]">Az önéletrajzot a lenti „Önéletrajz csatolása” gombbal add hozzá, csak álláschatben érhető el.</p>
          )}
          {active.id === 'photo' && (
            <p className="text-xs text-[#6b5f52]">Kép csak a partnered engedélyével küldhető: a kérés elküldése után engedélyre várunk.</p>
          )}
          <div className="flex min-w-0 flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void submitIntent()}
              className="min-h-[44px] min-w-0 flex-1 basis-44 whitespace-normal break-words rounded-xl bg-[#7a1f2b] px-3 py-2 text-sm font-bold leading-tight text-white disabled:opacity-50">
              {active.id === 'schedule' && kind !== 'job' ? 'Időpont-javaslat küldése' : active.id === 'offer' && kind !== 'job' ? 'Árajánlat küldése' : 'Üzenetbe teszem (átírható)'}
            </button>
            <button type="button" disabled={busy} onClick={() => setActive(null)}
              className="min-h-[44px] rounded-xl border border-[#e3d5bd] px-3 text-sm font-semibold disabled:opacity-50">
              Mégse
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
