import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Facebook, MessageCircle, QrCode, Share2, X } from 'lucide-react';
import {
  canNativeShare, copyShareLink, facebookShareUrl, messengerShareUrl,
  nativeShare, shareUrl, whatsappShareUrl, type ShareTarget,
} from '../lib/share';
import { qrMatrix } from '../lib/qrCode';
import ModalPortal from './ModalPortal';

/**
 * Egységes Megosztás gomb minden tartalomra. Mobilon natív megosztás,
 * mellette Facebook, Messenger, WhatsApp és link másolása.
 * showQr esetén QR kód is kérhető (termelő/vállalkozás profil),
 * letölthető PNG-ben, nyomtatható formában.
 */
export default function ShareButton({
  target,
  label = 'Megosztás',
  showQr = false,
  qrTitle,
  className,
}: {
  target: ShareTarget;
  label?: string;
  showQr?: boolean;
  qrTitle?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const placeMenu = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(260, window.innerWidth - 16);
    const height = showQr ? 340 : 300;
    const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
    const below = rect.bottom + 8;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, rect.top - height - 8);
    setMenuPos({ top, left, width });
  }, [showQr]);

  useEffect(() => {
    if (!open) return;
    placeMenu();
    const onClick = (event: MouseEvent) => {
      const node = event.target as Node;
      if (!wrapRef.current?.contains(node) && !menuRef.current?.contains(node)) setOpen(false);
    };
    const onMove = () => placeMenu();
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onFocus = (event: FocusEvent) => {
      const node = event.target as Node;
      if (!wrapRef.current?.contains(node) && !menuRef.current?.contains(node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, placeMenu]);

  const itemClass = 'flex w-full min-h-[44px] items-center gap-3 px-4 py-2.5 text-left text-sm text-[#211d1a] transition-colors hover:bg-[#f7f1e7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a1f2b]';

  // Nincs z-index a burkolón: a gomb nem emelkedhet modalok (z-50+) fölé.
  // Csak a portálos menü kap magas réteget, nyitott állapotban.
  return (
    <div className="relative inline-block scroll-mb-36" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${target.title}`}
        onClick={(event) => { event.stopPropagation(); placeMenu(); setOpen((value) => !value); }}
        className={`${className ?? 'flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-[#7a1f2b] transition-colors hover:bg-[#7a1f2b]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]'} min-h-[44px] min-w-[44px] touch-manipulation`}
        style={className ? undefined : { border: '1px solid rgba(122,31,43,0.35)', background: '#fffdf8' }}
      >
        <Share2 className="h-4 w-4" aria-hidden="true" />
        {label}
      </button>
      {open && menuPos && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label="Megosztás lehetőségei"
          className="fixed z-[260] max-h-[calc(100dvh-16px)] overflow-y-auto rounded-2xl shadow-2xl"
          style={{ top: menuPos.top, left: menuPos.left, width: menuPos.width, background: 'rgba(255,253,248,0.98)', border: '1px solid #e3d5bd' }}
        >
          <p className="border-b px-4 py-2 text-xs font-semibold text-[#6b5f52]" style={{ borderColor: '#f0e6d2' }}>
            Megosztás – ezzel a PiacPrót is hirdeted
          </p>
          {canNativeShare() && (
            <button type="button" role="menuitem" className={itemClass}
              onClick={async () => { setOpen(false); await nativeShare(target); }}>
              <Share2 className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />
              Megosztás telefonról
            </button>
          )}
          <a role="menuitem" className={itemClass} href={facebookShareUrl(target)}
            target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
            <Facebook className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />
            Facebook
          </a>
          <a role="menuitem" className={itemClass} href={messengerShareUrl(target)}
            target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
            <MessageCircle className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />
            Messenger
          </a>
          <a role="menuitem" className={itemClass} href={whatsappShareUrl(target)}
            target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}>
            <MessageCircle className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />
            WhatsApp
          </a>
          <button type="button" role="menuitem" className={itemClass}
            onClick={async () => {
              const ok = await copyShareLink(target);
              setCopied(ok);
              window.setTimeout(() => { setCopied(false); setOpen(false); }, 1200);
            }}>
            {copied
              ? <Check className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />
              : <Copy className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />}
            {copied ? 'Link másolva!' : 'Link másolása'}
          </button>
          {showQr && (
            <button type="button" role="menuitem" className={itemClass}
              onClick={() => { setOpen(false); setQrOpen(true); }}>
              <QrCode className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" />
              QR kód nyomtatáshoz
            </button>
          )}
        </div>, document.body)}
      {qrOpen && (
        <QrModal
          url={shareUrl(target.path)}
          title={qrTitle || target.title}
          onClose={() => setQrOpen(false)}
        />
      )}
    </div>
  );
}

export function QrModal({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const matrix = useMemo(() => {
    try { return qrMatrix(url); } catch { return null; }
  }, [url]);
  const size = matrix?.length ?? 0;
  const quiet = 4;
  const view = size + quiet * 2;

  function downloadPng() {
    if (!matrix) return;
    const scale = 24;
    const canvas = document.createElement('canvas');
    canvas.width = view * scale;
    canvas.height = view * scale + 140;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#211d1a';
    matrix.forEach((row, y) => {
      row.forEach((dark, x) => {
        if (dark) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
      });
    });
    ctx.fillStyle = '#7a1f2b';
    ctx.font = 'bold 44px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(title.slice(0, 40), canvas.width / 2, view * scale + 58);
    ctx.fillStyle = '#6b5f52';
    ctx.font = '32px Georgia, serif';
    ctx.fillText('PiacPro – a magyarok piactere', canvas.width / 2, view * scale + 108);
    const link = document.createElement('a');
    link.download = 'piacpro-qr.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-[140] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog" aria-modal="true" aria-label="QR kód" onClick={onClose}>
      <div className="w-full max-w-sm rounded-t-3xl p-6 text-center sm:rounded-3xl"
        style={{ background: '#fffdf8', border: '1px solid #e3d5bd' }}
        onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-left text-base font-bold text-[#211d1a]">{title}</h3>
          <button type="button" aria-label="Bezárás" onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6b5f52] hover:text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {matrix ? (
          <svg viewBox={`0 0 ${view} ${view}`} className="mx-auto w-full max-w-[280px]" role="img"
            aria-label={`QR kód: ${url}`}>
            <rect width={view} height={view} fill="#ffffff" />
            {matrix.flatMap((row, y) => row.map((dark, x) => (
              dark
                ? <rect key={`${x}-${y}`} x={x + quiet} y={y + quiet} width={1} height={1} fill="#211d1a" />
                : null
            )))}
          </svg>
        ) : (
          <p className="text-sm text-[#7a1f2b]">A QR kód nem készíthető el ehhez a linkhez.</p>
        )}
        <p className="mt-3 break-all text-xs text-[#6b5f52]">{url}</p>
        <p className="mt-1 text-xs text-[#6b5f52]">
          Nyomtasd ki és tedd a pultra vagy a csomagba: a vásárlód
          beolvasva közvetlenül a profilodra érkezik.
        </p>
        <button type="button" onClick={downloadPng} disabled={!matrix}
          className="mt-4 min-h-[44px] w-full rounded-xl bg-[#7a1f2b] px-4 py-3 text-sm font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
          QR kód letöltése (PNG)
        </button>
      </div>
    </div></ModalPortal>
  );
}
