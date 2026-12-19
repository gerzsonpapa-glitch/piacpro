import { useCallback, useState } from 'react';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { X } from 'lucide-react';
import ModalPortal from './ModalPortal';

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

/** Saját megerősítő modal natív confirm() helyett (mobilon is működik). */
export function useConfirm() {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const askConfirm = useCallback((next: ConfirmRequest) => setRequest(next), []);
  useEscapeClose(() => { if (!busy) setRequest(null); }, !!request);
  const run = useCallback(async () => {
    if (!request || busy) return;
    setBusy(true);
    try { await request.onConfirm(); setRequest(null); }
    finally { setBusy(false); }
  }, [request, busy]);
  const confirmModal = request ? (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-[90] flex items-end justify-center bg-[#211d1a]/60 p-4 backdrop-blur-sm sm:items-center" onClick={() => { if (!busy) setRequest(null); }}>
      <div role="dialog" aria-modal="true" aria-label={request.title} data-testid="confirm-modal"
        className="w-full max-w-sm space-y-4 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-serif text-lg font-bold text-[#211d1a]">{request.title}</h3>
          <button type="button" aria-label="Bezárás" disabled={busy} onClick={() => setRequest(null)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] disabled:opacity-50">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="whitespace-pre-line text-sm leading-relaxed text-[#6b5f52]">{request.description}</p>
        <div className="flex gap-2">
          <button type="button" data-testid="confirm-yes" disabled={busy} onClick={() => void run()}
            className={`min-h-[44px] flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60 ${request.danger ? 'bg-[#7a1f2b]' : 'bg-[#211d1a]'}`}>
            {busy ? 'Folyamatban…' : request.confirmLabel}
          </button>
          <button type="button" data-testid="confirm-cancel" disabled={busy} onClick={() => setRequest(null)}
            className="min-h-[44px] rounded-xl border border-[#e3d5bd] bg-white px-4 py-2.5 text-sm font-semibold text-[#6b5f52] disabled:opacity-50">
            Mégse
          </button>
        </div>
      </div>
    </div></ModalPortal>
  ) : null;
  return { askConfirm, confirmModal };
}
