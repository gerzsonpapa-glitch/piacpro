import { Building2, Leaf, Lightbulb, Megaphone, Palette, Settings2, Type, X } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useSiteCustomization } from '../../contexts/SiteCustomizationContext';
import { DEV_FUNCTIONS } from '../../lib/developerMode';

const BURGUNDY = '#7a1f2b';
const IVORY = '#fffdf8';
const CREAM = '#f7f1e7';
const BORDER = '#e3d5bd';
const INK = '#211d1a';
const MUTED = '#6b5f52';
const SERIF = "Georgia, 'Times New Roman', serif";

const LIVE_SHORTCUTS = [
  { label: 'Helyi vállalkozások', desc: 'Szolgáltatók és helyi üzletek profiljai', path: '/helyi-vallalkozasok', Icon: Building2 },
  { label: 'Termelők', desc: 'Helyi termelők listája és profiljai', path: '/producers', Icon: Leaf },
  { label: 'Ötletfal', desc: 'Ötletek és hibajelentések állapota', path: '/otletfal', Icon: Lightbulb },
];

export default function DevPageStudioDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { navigate, path } = useRouter();
  const { setDevModeActive, devModeActive } = useSiteCustomization();

  if (!open) return null;

  // Navigáció csak élő útvonalakra, duplikált cél nélkül.
  const navItems = DEV_FUNCTIONS.filter(
    (item, index, all) => all.findIndex((other) => other.path === item.path) === index,
  );

  return (
    <div className="fixed inset-0 z-[200] flex justify-end" onClick={onClose} role="presentation">
      <div
        className="h-full w-full max-w-md space-y-5 overflow-y-auto p-5 shadow-2xl"
        style={{ background: CREAM, borderLeft: `1px solid ${BORDER}` }}
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-label="Oldalszerkesztő fiók"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold" style={{ color: INK, fontFamily: SERIF }}>
              <Palette className="h-4 w-4" style={{ color: BURGUNDY }} />
              Oldalszerkesztő
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: MUTED }}>
              Fejlesztői mód · helyszíni szerkesztés {devModeActive ? 'aktív' : 'kikapcsolva'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl p-2"
            style={{ color: MUTED }}
            aria-label="Fiók bezárása"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!devModeActive && (
          <button
            type="button"
            onClick={() => setDevModeActive(true)}
            className="min-h-[44px] w-full rounded-xl px-4 py-2.5 text-xs font-bold text-white"
            style={{ background: BURGUNDY }}
          >
            Helyszíni szerkesztés bekapcsolása
          </button>
        )}

        <section className="space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: BURGUNDY }}>
            Helyben szerkeszthető élő mezők
          </p>
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => { navigate('/'); onClose(); setDevModeActive(true); }}
              className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs"
              style={{ background: IVORY, border: `1px solid ${BORDER}`, color: INK }}
            >
              <Type className="h-3.5 w-3.5 flex-shrink-0" style={{ color: BURGUNDY }} />
              <span>
                <span className="block font-semibold">Lábléc bemutatkozó szövege</span>
                <span className="block text-[10px]" style={{ color: MUTED }}>
                  Ugrás a főoldalra, majd kattints a keretes láblécszövegre.
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => { navigate('/admin?tab=developer'); onClose(); }}
              className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs"
              style={{ background: IVORY, border: `1px solid ${BORDER}`, color: INK }}
            >
              <Megaphone className="h-3.5 w-3.5 flex-shrink-0" style={{ color: BURGUNDY }} />
              <span>
                <span className="block font-semibold">Bejelentő sáv és karbantartási üzenet</span>
                <span className="block text-[10px]" style={{ color: MUTED }}>
                  Bekapcsolás, szöveg, link és szín a weboldal-szerkesztőben.
                </span>
              </span>
            </button>
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: MUTED }}>
            A főoldal címe, mézes képe, logója és keresőszövege a jóváhagyott
            elefántcsont–grafit–bordó arculat rögzített része, ezért itt nem
            kínálunk hozzájuk hatástalan szerkesztőgombot.
          </p>
        </section>

        <section className="space-y-2">
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: BURGUNDY }}>
            Élő oldalak
          </p>
          <div className="grid max-h-64 gap-1 overflow-y-auto pr-1">
            {navItems.map((item) => {
              const isCurrent = path === item.path.split('?')[0];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { navigate(item.path); onClose(); }}
                  className="min-h-[44px] rounded-xl px-3 py-2 text-left text-xs"
                  style={isCurrent
                    ? { background: IVORY, color: BURGUNDY, border: `1px solid ${BURGUNDY}` }
                    : { background: 'transparent', color: INK, border: '1px solid transparent' }}
                >
                  {item.label}
                  <span className="block font-mono text-[10px]" style={{ color: MUTED }}>{item.path}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2 rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: BURGUNDY }}>
            Gyors ellenőrzés
          </p>
          <div className="grid gap-2">
            {LIVE_SHORTCUTS.map(({ label, desc, path: target, Icon }) => (
              <button
                key={target}
                type="button"
                onClick={() => { navigate(target); onClose(); }}
                className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 text-left text-xs"
                style={{ background: CREAM, border: `1px solid ${BORDER}`, color: INK }}
              >
                <Icon className="h-4 w-4 flex-shrink-0" style={{ color: BURGUNDY }} />
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="block text-[10px]" style={{ color: MUTED }}>{desc} · {target}</span>
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => { navigate('/admin?tab=developer'); onClose(); }}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            style={{ background: CREAM, color: BURGUNDY, border: `1px solid ${BORDER}` }}
          >
            <Settings2 className="h-3.5 w-3.5" /> Teljes weboldal-szerkesztő
          </button>
        </section>
      </div>
    </div>
  );
}
