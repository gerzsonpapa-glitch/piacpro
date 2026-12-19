import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import PiacLogo from './PiacLogo';
import { useRouter } from '../lib/router';

/**
 * Kicsi PWA telepítési lehetőség mobilon, az alsó navigáció fölött.
 * Androidon a böngésző valódi telepítési ablakát nyitja
 * (beforeinstallprompt), iOS-en rövid Megosztás-útmutatót mutat.
 * Bezárás után 30 napig nem zavar újra; telepített (standalone)
 * módban, chatben és nyitott billentyűzetnél nem jelenik meg.
 */

const BURGUNDY = '#7a1f2b';
const INK = '#211d1a';
const LINE = '#e3d5bd';
const CREAM = '#f7f1e7';
const DISMISS_KEY = 'piacpro:pwa-install-dismissed-at';
const INSTALLED_KEY = 'piacpro:pwa-installed';
const DISMISS_DAYS = 30;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosDevice(): boolean {
  const ua = window.navigator.userAgent;
  // iPad asztali módban Macintosh-nak látszik, de érintős.
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (/macintosh/i.test(ua) && window.navigator.maxTouchPoints > 1)
  );
}

function recentlyDismissed(): boolean {
  try {
    if (localStorage.getItem(INSTALLED_KEY) === '1') return true;
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export default function PwaInstallPrompt() {
  const { path } = useRouter();
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [iosOpen, setIosOpen] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  // Chatben és üzenetlistában sosem takarhatja a beszélgetést vagy a mezőt.
  const onChatRoute =
    path === '/messages' || path === '/chat' || path.startsWith('/chat/');

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
      setHidden(false);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const onInstalled = () => {
      setHidden(true);
      try {
        localStorage.setItem(INSTALLED_KEY, '1');
      } catch {
        // Tároló nélkül a standalone mód úgyis elrejti.
      }
    };
    window.addEventListener('appinstalled', onInstalled);

    // iOS (Safari, Brave, Chrome) nem küld beforeinstallprompt eseményt:
    // rövid kézi útmutató, kis késleltetéssel, hogy ne zavarjon azonnal.
    let timer: number | undefined;
    if (isIosDevice()) {
      timer = window.setTimeout(() => {
        setShowIosHint(true);
        setHidden(false);
      }, 4000);
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  // Nyitott billentyűzetnél eltűnik, hogy ne takarja a beírómezőt.
  useEffect(() => {
    const vv = window.visualViewport;
    const check = () => {
      const shrunk = vv ? vv.height < window.innerHeight * 0.75 : false;
      const active = document.activeElement;
      const typing =
        !!active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          (active as HTMLElement).isContentEditable);
      setKeyboardOpen(shrunk || typing);
    };
    check();
    vv?.addEventListener('resize', check);
    document.addEventListener('focusin', check);
    document.addEventListener('focusout', check);
    return () => {
      vv?.removeEventListener('resize', check);
      document.removeEventListener('focusin', check);
      document.removeEventListener('focusout', check);
    };
  }, []);

  function dismiss() {
    setHidden(true);
    setIosOpen(false);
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
    if (choice.outcome === 'accepted') {
      setHidden(true);
      try {
        localStorage.setItem(INSTALLED_KEY, '1');
      } catch {
        // Nem baj, az appinstalled/standalone is elrejti.
      }
    } else {
      dismiss();
    }
  }

  if (hidden || onChatRoute || keyboardOpen || (!installEvent && !showIosHint)) return null;

  return (
    <div
      role="complementary"
      aria-label="PiacPro kezdőképernyőre tétele"
      className="piac-floating-pwa fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] left-1/2 z-40 w-max max-w-[min(calc(100vw-5.5rem),340px)] -translate-x-1/2 md:hidden"
    >
      {iosOpen && !installEvent && (
        <div
          className="mb-2 rounded-2xl px-4 py-3 text-sm shadow-xl"
          style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
        >
          <p className="flex items-start gap-2">
            <Share className="mt-0.5 h-4 w-4 shrink-0" style={{ color: BURGUNDY }} aria-hidden="true" />
            <span>
              Koppints a <strong>Megosztás</strong> gombra, majd válaszd a{' '}
              <strong>„Főképernyőhöz adás”</strong> lehetőséget.
            </span>
          </p>
        </div>
      )}
      <div
        className="flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-1 shadow-xl"
        style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
      >
        <PiacLogo
          variant="icon"
          alt=""
          loading="lazy"
          className="h-9 w-9 shrink-0 rounded-full border object-cover"
        />
        <button
          type="button"
          onClick={installEvent ? install : () => setIosOpen((open) => !open)}
          aria-expanded={installEvent ? undefined : iosOpen}
          className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
        >
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-bold leading-tight">
              PiacPro kezdőképernyőre
            </span>
            <span className="block truncate text-[11px] leading-tight" style={{ color: '#6b5f52' }}>
              {installEvent ? 'Egy érintéssel telepíthető' : 'Megosztás → Főképernyőhöz adás'}
            </span>
          </span>
          <span
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-bold text-white"
            style={{ background: BURGUNDY }}
          >
            {installEvent ? (
              <>
                <Download className="h-4 w-4" aria-hidden="true" />
                Telepítés
              </>
            ) : (
              <>
                <Share className="h-4 w-4" aria-hidden="true" />
                Így
              </>
            )}
          </span>
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Kezdőképernyőre tétel bezárása"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
          style={{ background: CREAM, color: '#5f1620' }}
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
