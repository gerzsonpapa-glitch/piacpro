import { X, Palette, Type, MapPin, Layers, Settings2 } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useSiteCustomization } from '../../contexts/SiteCustomizationContext';
import { CITY_CARD_STYLES, CITY_PIN_SIZES, CITY_PIN_VARIANTS } from '../../lib/cityMapPages';
import { DEV_FUNCTIONS } from '../../lib/developerMode';

const BURGUNDY = '#7a1f2b';
const IVORY = '#fffdf8';
const CREAM = '#f7f1e7';
const BORDER = '#e3d5bd';
const INK = '#211d1a';
const MUTED = '#6b5f52';
const SERIF = "Georgia, 'Times New Roman', serif";

/**
 * Helyben szerkeszthető mezők — csak olyan kulcs, amelyhez tényleg
 * tartozik PiacEditable elem a felületen (grep: editKey=).
 */
const QUICK_EDITS = [
  { key: 'hero.title', label: 'Főoldal cím', where: 'Főoldal hero', icon: Type },
  { key: 'hero.subtitle', label: 'Főoldal alcím', where: 'Főoldal hero', icon: Type },
  { key: 'hero.badgeTop', label: 'Jelvény felső sor', where: 'Főoldal hero', icon: Type },
  { key: 'hero.badgeBottom', label: 'Jelvény alsó sor', where: 'Főoldal hero', icon: Type },
  { key: 'announcement.text', label: 'Bejelentő sáv szövege', where: 'Minden oldal teteje (ha be van kapcsolva)', icon: Type },
  { key: 'footer.tagline', label: 'Lábléc szöveg', where: 'Minden oldal alja', icon: Type },
];

const PIN_CATALOG = [
  { label: 'Pin stílusok', count: CITY_PIN_VARIANTS.length, desc: 'Csak város/fantasy arculatnál' },
  { label: 'Kártya stílusok', count: CITY_CARD_STYLES.length, desc: 'Csak város/fantasy arculatnál' },
  { label: 'Pin méretek', count: CITY_PIN_SIZES.length, desc: 'Skála 50–200%' },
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
        onClick={(e) => e.stopPropagation()}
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
          <button type="button" onClick={onClose} className="min-h-[44px] min-w-[44px] rounded-xl p-2" style={{ color: MUTED }} aria-label="Fiók bezárása">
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
            Helyben szerkeszthető mezők
          </p>
          <div className="grid gap-2">
            {QUICK_EDITS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.key}
                  className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-xs"
                  style={{ background: IVORY, border: `1px solid ${BORDER}`, color: INK }}
                >
                  <Icon className="h-3.5 w-3.5 flex-shrink-0" style={{ color: BURGUNDY }} />
                  <span className="min-w-0">
                    <span className="block font-semibold">{item.label}</span>
                    <span className="block text-[10px]" style={{ color: MUTED }}>{item.where}</span>
                  </span>
                  <code className="ml-auto text-[9px]" style={{ color: MUTED }}>{item.key}</code>
                </div>
              );
            })}
          </div>
          <p className="text-[11px]" style={{ color: MUTED }}>
            Kapcsold be a szerkesztést, majd kattints a keretes elemre az oldalon. Kép, szín és
            oldalháttér a teljes weboldal-szerkesztőben állítható.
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
                  onClick={() => { navigate(item.path); onClose(); setDevModeActive(true); }}
                  className="min-h-[44px] rounded-xl px-3 py-2 text-left text-xs"
                  style={isCurrent
                    ? { background: IVORY, color: BURGUNDY, border: `1px solid ${BURGUNDY}` }
                    : { background: 'transparent', color: INK, border: `1px solid transparent` }}
                >
                  {item.label}
                  <span className="block font-mono text-[10px]" style={{ color: MUTED }}>{item.path}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2 rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: BURGUNDY }}>
            <Layers className="h-3.5 w-3.5" /> Várostérkép katalógus
          </p>
          <div className="grid grid-cols-3 gap-2">
            {PIN_CATALOG.map((item) => (
              <div key={item.label} className="rounded-xl px-2.5 py-2" style={{ background: CREAM, border: `1px solid ${BORDER}` }}>
                <p className="text-[10px] font-bold" style={{ color: INK }}>{item.label}</p>
                <p className="mt-0.5 text-lg font-bold leading-none" style={{ color: BURGUNDY, fontFamily: SERIF }}>{item.count}×</p>
                <p className="mt-1 text-[9px] leading-snug" style={{ color: MUTED }}>{item.desc}</p>
              </div>
            ))}
          </div>
          <ul className="list-inside list-disc space-y-1 text-[11px] leading-relaxed" style={{ color: MUTED }}>
            <li>Fogantyú húzása = pin pozíció</li>
            <li>Pinre kattintás = stílus, kártya, méret és skála</li>
            <li>Globális alapok: Admin → Weboldal-szerkesztő → Pin / kártya</li>
          </ul>
          <button
            type="button"
            onClick={() => { navigate('/'); onClose(); setDevModeActive(true); }}
            className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
            style={{ background: BURGUNDY }}
          >
            <MapPin className="h-3.5 w-3.5" /> Ugrás a főoldalra
          </button>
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
