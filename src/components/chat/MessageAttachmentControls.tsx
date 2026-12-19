import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, ImagePlus, X } from 'lucide-react';
import { IMAGE_ACCEPT, IMAGE_INPUT_MAX_BYTES, validateImageFile } from '../../lib/uploadValidation';
import {
  CV_ACCEPT, canAttachCv, canSendImageNow, cvDownloadUrl, decideImageRequest,
  fetchImageRequests, formatFileSize, latestRequest, requestImagePermission,
  validateCvFile, type ImageSendRequest,
} from '../../lib/messageAttachments';
import type { Conversation } from '../../lib/types';

interface Props {
  conversation: Conversation;
  userId: string;
  otherId: string;
  sending: boolean;
  pendingImage: File | null;
  pendingImageUrl: string;
  onPendingImage: (file: File | null, url: string) => void;
  pendingCv: File | null;
  onPendingCv: (file: File | null) => void;
  showToast: (type: 'success' | 'error', title: string, description?: string) => void;
  compact?: boolean;
}

/**
 * Képengedély-kérés + önéletrajz-csatolás egy helyen, az Üzenetek oldalon
 * és a lebegő chatben is. Kép alapból nem küldhető: kérés -> címzett
 * engedélye -> egy kép. Önéletrajz csak állás-kontextusú chatben.
 */
export default function MessageAttachmentControls({
  conversation, userId, otherId, sending,
  pendingImage, pendingImageUrl, onPendingImage,
  pendingCv, onPendingCv, showToast, compact,
}: Props) {
  const [requests, setRequests] = useState<ImageSendRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const cvInputRef = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    setRequests(await fetchImageRequests(conversation.id));
  }, [conversation.id]);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => {
    const onRequest = () => { void reload(); };
    window.addEventListener('piacpro:image-request', onRequest);
    return () => window.removeEventListener('piacpro:image-request', onRequest);
  }, [reload]);

  const outgoing = latestRequest(requests, userId, otherId);
  const incoming = latestRequest(requests, otherId, userId);
  const imageAllowed = canSendImageNow(outgoing);
  const cvAllowed = canAttachCv(conversation);

  async function sendRequest() {
    if (busy) return;
    setBusy(true);
    const { error } = await requestImagePermission({
      conversationId: conversation.id, requesterId: userId, recipientId: otherId,
    });
    setBusy(false);
    if (error) { showToast('error', error); return; }
    showToast('success', 'Fotóküldési kérés elküldve', 'Ha a partnered engedélyezi, küldhetsz egy fotót.');
    await reload();
  }

  async function decide(approve: boolean) {
    if (!incoming || busy) return;
    setBusy(true);
    const { error } = await decideImageRequest(incoming.id, approve);
    setBusy(false);
    if (error) { showToast('error', error); return; }
    showToast('success', approve ? 'Fotóküldés engedélyezve' : 'Fotóküldési kérés elutasítva');
    await reload();
  }

  function chooseImage(file: File | undefined) {
    if (!file) return;
    if (!imageAllowed) {
      showToast('error', 'Kép csak engedély után küldhető', 'Előbb küldj fotóküldési kérést, és várd meg a partnered engedélyét.');
      return;
    }
    const error = validateImageFile(file, { maxSizeBytes: IMAGE_INPUT_MAX_BYTES });
    if (error) { showToast('error', 'Kép nem küldhető', error); return; }
    onPendingImage(file, URL.createObjectURL(file));
  }

  function chooseCv(file: File | undefined) {
    if (!file) return;
    if (!cvAllowed) {
      showToast('error', 'Önéletrajz csak álláschatben csatolható');
      return;
    }
    const error = validateCvFile(file);
    if (error) { showToast('error', 'Önéletrajz nem csatolható', error); return; }
    onPendingCv(file);
  }

  const btn = 'flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#7a1f2b]/30 bg-[#7a1f2b]/10 px-3 py-1.5 text-[13px] font-bold text-[#7a1f2b] disabled:opacity-50';

  return (
    <div className={compact ? 'mx-3 mb-2 space-y-2' : 'mb-2 space-y-2'}>
      {incoming?.status === 'pending' && (
        <div role="alert" className="rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-3 text-sm text-[#211d1a]">
          <p className="font-semibold">A partnered fotót szeretne küldeni cserefelajánlás érdekében.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} onClick={() => void decide(true)}
              className="min-h-[44px] flex-1 rounded-xl bg-[#7a1f2b] px-3 text-sm font-bold text-white disabled:opacity-50">
              Engedélyezem
            </button>
            <button type="button" disabled={busy} onClick={() => void decide(false)}
              className="min-h-[44px] flex-1 rounded-xl border border-[#e3d5bd] px-3 text-sm font-semibold disabled:opacity-50">
              Elutasítom
            </button>
          </div>
        </div>
      )}
      {incoming?.status === 'approved' && (
        <p className="text-xs text-[#6b5f52]">Engedélyezted a partnered fotóküldését (egy kép).</p>
      )}
      {incoming?.status === 'rejected' && (
        <p className="text-xs text-[#6b5f52]">A partnered fotóküldési kérését elutasítottad.</p>
      )}

      <div className="flex flex-nowrap gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {imageAllowed ? (
          <button type="button" disabled={sending} onClick={() => imageInputRef.current?.click()} className={btn}>
            <ImagePlus aria-hidden="true" className="h-4 w-4" /> Fotó csatolása
          </button>
        ) : outgoing?.status === 'pending' ? (
          <p className="flex min-h-[36px] items-center text-[13px] font-semibold text-[#6b5f52]">
            Fotóküldési kérés függőben — várd meg a partnered engedélyét.
          </p>
        ) : (
          <button type="button" disabled={sending || busy} onClick={() => void sendRequest()} className={btn}>
            <ImagePlus aria-hidden="true" className="h-4 w-4" />
            {outgoing?.status === 'rejected'
              ? 'Fotóküldést újra kérem'
              : 'Fotót szeretnék küldeni'}
          </button>
        )}
        {cvAllowed && (
          <button type="button" disabled={sending} onClick={() => cvInputRef.current?.click()} className={btn}>
            <FileText aria-hidden="true" className="h-4 w-4" /> Önéletrajz csatolása
          </button>
        )}
      </div>
      {outgoing?.status === 'rejected' && (
        <p className="text-xs text-[#6b5f52]">A partnered elutasította a fotóküldési kérésedet.</p>
      )}

      <input ref={imageInputRef} type="file" accept={IMAGE_ACCEPT} className="sr-only"
        aria-label="Kép kiválasztása üzenethez"
        onChange={(e) => { chooseImage(e.target.files?.[0]); e.target.value = ''; }} />
      {cvAllowed && (
        <input ref={cvInputRef} type="file" accept={CV_ACCEPT} className="sr-only"
          aria-label="Önéletrajz kiválasztása"
          onChange={(e) => { chooseCv(e.target.files?.[0]); e.target.value = ''; }} />
      )}

      {pendingImage && pendingImageUrl && (
        <div className="flex items-center gap-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-2">
          <img src={pendingImageUrl} alt="Küldendő kép előnézete" className="h-14 w-14 rounded-lg object-cover" />
          <p className="min-w-0 flex-1 truncate text-xs text-[#6b5f52]">{pendingImage.name}</p>
          <button type="button" aria-label="Csatolt kép eltávolítása" disabled={sending}
            onClick={() => onPendingImage(null, '')}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#7a1f2b] disabled:opacity-50">
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
      )}
      {pendingCv && (
        <div className="flex items-center gap-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-2">
          <FileText aria-hidden="true" className="h-8 w-8 shrink-0 text-[#7a1f2b]" />
          <p className="min-w-0 flex-1 truncate text-xs text-[#6b5f52]">
            {pendingCv.name} ({formatFileSize(pendingCv.size)})
          </p>
          <button type="button" aria-label="Csatolt önéletrajz eltávolítása" disabled={sending}
            onClick={() => onPendingCv(null)}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#7a1f2b] disabled:opacity-50">
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Üzenetben kapott önéletrajz: fájlnév + méret, aláírt linkkel nyitható. */
export function CvAttachment({ path, name, size }: {
  path: string;
  name?: string | null;
  size?: number | null;
}) {
  const [busy, setBusy] = useState(false);
  async function open() {
    if (busy) return;
    setBusy(true);
    const url = await cvDownloadUrl(path);
    setBusy(false);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }
  return (
    <button type="button" disabled={busy} onClick={() => void open()}
      className="mb-2 flex min-h-[44px] w-full items-center gap-2 rounded-xl border border-current/20 px-3 py-2 text-left text-sm font-semibold disabled:opacity-50">
      <FileText aria-hidden="true" className="h-5 w-5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        {name || 'Önéletrajz'}{size ? ` (${formatFileSize(size)})` : ''}
      </span>
      <span className="shrink-0 text-xs underline">Megnyitás</span>
    </button>
  );
}
