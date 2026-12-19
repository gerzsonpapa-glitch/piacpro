import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Check, X } from 'lucide-react';
import type { Conversation } from '../../lib/types';
import {
  buildIntentDraft, createPickupProposal, decidePickupProposal, fetchPickupProposals,
  intentContextKind, intentsFor, pickupProposalLabel,
  type IntentDef, type IntentFields, type PickupProposal,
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
  refreshKey?: number;
  compact?: boolean;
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
  conversation, userId, otherId, onDraft, showToast, refreshKey, compact,
}: Props) {
  const kind = intentContextKind(conversation);
  const intents = intentsFor(kind);
  const [active, setActive] = useState<IntentDef | null>(null);
  const [fields, setFields] = useState<IntentFields>({});
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState<PickupProposal[]>([]);

  const reloadProposals = useCallback(async () => {
    setProposals(await fetchPickupProposals(conversation.id));
  }, [conversation.id]);

  useEffect(() => { void reloadProposals(); }, [reloadProposals, refreshKey]);

  const latest = proposals[0] ?? null;
  const pendingMine = latest?.status === 'pending' && latest.proposer_id === userId;
  const pendingTheirs = latest?.status === 'pending' && latest.proposer_id !== userId;

  function openIntent(intent: IntentDef) {
    setActive((prev) => (prev?.id === intent.id ? null : intent));
    setFields({});
  }

  async function submitIntent() {
    if (!active || busy) return;
    setBusy(true);
    try {
      if (active.id === 'photo') {
        const { error } = await requestImagePermission({
          conversationId: conversation.id, requesterId: userId, recipientId: otherId,
        });
        if (error) { showToast('error', error); return; }
        window.dispatchEvent(new CustomEvent('piacpro:image-request'));
        showToast('success', 'Fotóküldési kérés elküldve', 'Engedély után csatolhatod a képet.');
      }
      if (active.id === 'schedule' && fields.when && fields.place?.trim()) {
        const { error, unavailable } = await createPickupProposal({
          conversationId: conversation.id,
          place: fields.place,
          startsAt: fields.when,
          note: fields.note,
        });
        if (!error) {
          showToast('success', 'Időpont-javaslat elküldve', 'A partnered elfogadhatja vagy módosíthatja.');
          setActive(null);
          await reloadProposals();
          return;
        }
        if (!unavailable) { showToast('error', error); return; }
        showToast('error', error);
        // SQL előtt szöveges üzenetként megy tovább, nem vész el a szándék.
      }
      onDraft(buildIntentDraft(conversation, active.id, fields));
      setActive(null);
    } finally {
      setBusy(false);
    }
  }

  async function decide(accept: boolean) {
    if (!latest || busy) return;
    setBusy(true);
    const { error } = await decidePickupProposal(latest.id, accept);
    setBusy(false);
    if (error) { showToast('error', error); return; }
    showToast('success', accept ? 'Átvételi időpont elfogadva' : 'Időpont elutasítva, javasolj másikat');
    await reloadProposals();
  }

  function modify() {
    if (!latest) return;
    const schedule = intents.find((i) => i.id === 'schedule') ?? intents[0];
    setActive(schedule);
    setFields({
      when: latest.starts_at.slice(0, 16),
      place: latest.place,
      note: latest.note ?? '',
    });
  }

  const chip = 'flex min-h-[36px] shrink-0 items-center whitespace-nowrap rounded-full border border-[#7a1f2b]/30 bg-[#fffdf8] px-3 py-1.5 text-[13px] font-bold text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2';
  const chipActive = 'bg-[#7a1f2b] text-white border-[#7a1f2b]';
  const input = 'min-h-[44px] w-full rounded-xl border border-[#e3d5bd] bg-white px-3 py-2 text-sm text-[#211d1a] focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]';

  return (
    <div className={compact ? 'mx-3 mb-2 space-y-2' : 'mb-2 space-y-2'}>
      {latest && latest.status !== 'superseded' && (
        <div
          role="status"
          className={`rounded-xl border p-3 text-sm ${
            latest.status === 'accepted'
              ? 'border-[#7a1f2b]/40 bg-[#7a1f2b]/10 text-[#211d1a]'
              : 'border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a]'
          }`}
        >
          <p className="flex items-center gap-2 font-semibold">
            <CalendarClock aria-hidden="true" className="h-4 w-4 shrink-0 text-[#7a1f2b]" />
            {pickupProposalLabel(latest)}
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

      <div className="flex flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Szándék gombok">
        {intents.map((intent) => (
          <button
            key={intent.id}
            type="button"
            aria-expanded={active?.id === intent.id}
            onClick={() => openIntent(intent)}
            className={`${chip} ${active?.id === intent.id ? chipActive : ''}`}
          >
            {intent.label}
          </button>
        ))}
      </div>

      {active && (
        <div className="space-y-2 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-3">
          <p className="text-sm font-bold text-[#211d1a]">{active.label}</p>
          {active.fields.map((field) => (
            <label key={field} className="block text-xs font-semibold text-[#6b5f52]">
              {FIELD_LABELS[field]}
              <input
                type={field === 'when' || field === 'deadline' ? 'datetime-local' : 'text'}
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
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void submitIntent()}
              className="min-h-[44px] flex-1 rounded-xl bg-[#7a1f2b] px-3 text-sm font-bold text-white disabled:opacity-50">
              {active.id === 'schedule' && fields.when && fields.place?.trim()
                ? 'Időpont-javaslat küldése'
                : 'Üzenetbe teszem (átírható)'}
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
