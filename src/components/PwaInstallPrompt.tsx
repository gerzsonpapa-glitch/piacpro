import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import PiacLogo from './PiacLogo';

/**
 * PWA telepítési felhívás. Csak akkor jelenik meg, ha a böngésző valóban
 * felajánlja a telepítést (beforeinstallprompt), vagy iOS-en kézi
 * útmutatóként. Elutasítás után 14 napig nem zavar újra; telepített
 * (standalone) módban sosem jelenik meg.
 */

const BURGUNDY = '#7a1f2b';
const INK = '#211d1a';
const LINE = '#e3d5bd';
const CREAM = '#f7f1e7';
const SERIF = "Georgia, 'Times New Roman', serif";
const DISMISS_KEY = 'piacpro:pwa-install-dismissed-at';
const DISMISS_DAYS = 14;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function recentlyDismissed(): boolean {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export default function PwaInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
      setHidden(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const onInstalled = () => setHidden(true);
    window.addEventListener('appinstalled', onInstalled);

    // iOS Safari nem küld beforeinstallprompt eseményt: kézi útmutató.
    const ua = window.navigator.userAgent;
    const isIos = /iphone|ipad|ipod/i.test(ua);
    const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    let timer: number | undefined;
    if (isIos && isSafari) {
      timer = window.setTimeout(() => { setShowIosHint(true); setHidden(false); }, 4000);
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  function dismiss() {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Tároló nélkül csak erre a betöltésre rejtjük el.
    }
  }

  async function install() {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
    setInstallEvent(null);
    if (choice.outcome === 'accepted') setHidden(true);
    else dismiss();
  }

  if (hidden || (!installEvent && !showIosHint)) return null;

  return (
    <div
      role="complementary"
      aria-label="PiacPro telepítése"
      className="piac-floating-pwa fixed bottom-[calc(9.75rem+env(safe-area-inset-bottom,0px))] right-[max(0.75rem,env(safe-area-inset-right,0px))] z-40 w-[min(calc(100vw-1.5rem),340px)] rounded-3xl p-5 shadow-2xl md:bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] md:right-5"
      style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <PiacLogo variant="icon" alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-xl border object-cover" />
          <h2 className="text-lg leading-snug" style={{ fontFamily: SERIF }}>PiacPro a kezdőképernyőre</h2>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Telepítési felhívás bezárása"
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
          style={{ background: CREAM, color: '#5f1620' }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <p className="mt-1 text-sm" style={{ color: '#6b5f52' }}>
        Telepítsd alkalmazásként: gyorsabban nyílik, és egy érintéssel elérsz mindent — reklám nélkül.
      </p>
      {installEvent ? (
        <button
          type="button"
          onClick={install}
          className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-5 py-3 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
          style={{ background: BURGUNDY }}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Telepítés
        </button>
      ) : (
        <p className="mt-3 flex items-start gap-2 rounded-2xl px-4 py-3 text-sm" style={{ background: CREAM, color: '#5f1620' }}>
          <Share className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Koppints a megosztás gombra, majd válaszd a „Főképernyőhöz adás” lehetőséget.
          </span>
        </p>
      )}
    </div>
  );
}
