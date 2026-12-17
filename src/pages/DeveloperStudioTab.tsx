import { useEffect, useMemo, useState } from 'react';
import {
  Code, ExternalLink, Megaphone, Palette, RotateCcw, Save, SlidersHorizontal,
} from 'lucide-react';
import { useNotification } from '../contexts/NotificationContext';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import {
  DEFAULT_SITE_CONFIG,
  type SiteCustomizationConfig,
} from '../lib/siteCustomization';

type StudioSection = 'messages' | 'theme' | 'effects' | 'css';

const INPUT_CLS =
  'w-full rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 py-2.5 text-sm text-[#211d1a] placeholder-[#6b5f52] focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]/35';
const LABEL_CLS = 'mb-1.5 block text-xs font-semibold text-[#6b5f52]';
const SECTION_TITLE_CLS =
  'text-[11px] font-bold uppercase tracking-widest text-[#7a1f2b]';

/**
 * A mentett konfiguráció régi mezőket is tartalmazhat (város/világ,
 * negyedek, oldal-hátterek, főoldal-skin-ek). Ezeket a jelenlegi élő
 * felület nem használja, ezért a szerkesztő nem kínálja őket, mentéskor
 * pedig kikapcsolja a régi effektjelzőket. A többi régi adatot nem
 * töröljük: csak nem ígérjük élő beállításként.
 */
function normalizeDraft(config: SiteCustomizationConfig): SiteCustomizationConfig {
  return {
    ...config,
    home: { variant: 'city', menuStyle: 'rail' },
    world: {
      ...config.world,
      scanLines: false,
      heroKenBurns: false,
      neonPulse: false,
      particleColor:
        config.world.particleColor?.toLowerCase() === '#0e6b4f'
          ? '#7a1f2b'
          : config.world.particleColor,
    },
  };
}

function Field({ label, children, hint }: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div>
      <label className={LABEL_CLS}>{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] leading-relaxed text-[#6b5f52]">{hint}</p>}
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-[#f7f1e7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]/40"
    >
      <span
        aria-hidden="true"
        className={`relative h-5 w-10 flex-shrink-0 rounded-full transition-colors ${checked ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-5' : 'left-0.5'}`}
        />
      </span>
      <span>
        <span className="block text-sm font-medium text-[#211d1a]">{label}</span>
        {hint && <span className="block text-[11px] text-[#6b5f52]">{hint}</span>}
      </span>
    </button>
  );
}

function ColorField({ label, value, onChange, hint }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
}) {
  const colorValue = /^#[0-9a-f]{6}$/i.test(value) ? value : '#7a1f2b';
  return (
    <Field label={label} hint={hint}>
      <div className="flex gap-2">
        <input
          type="color"
          aria-label={`${label} színválasztó`}
          value={colorValue}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 w-12 flex-shrink-0 cursor-pointer rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-1"
        />
        <input
          className={INPUT_CLS}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
        />
      </div>
    </Field>
  );
}

export default function DeveloperStudioTab() {
  const { persistedConfig, saveConfig, setDevPreviewConfig } = useSiteCustomization();
  const { showToast } = useNotification();
  const [draft, setDraft] = useState<SiteCustomizationConfig>(() => normalizeDraft(persistedConfig));
  const [section, setSection] = useState<StudioSection>('messages');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const persistedNormalized = useMemo(
    () => normalizeDraft(persistedConfig),
    [persistedConfig],
  );
  const dirty = JSON.stringify(draft) !== JSON.stringify(persistedNormalized);

  // Ha máshonnan érkezik mentett konfig és nincs helyi módosítás,
  // a piszkozat kövesse azt. Módosítás közben nem írjuk felül.
  useEffect(() => {
    if (!dirty) setDraft(persistedNormalized);
    // A dirty szándékosan nincs a függőségek között: csak új mentett
    // konfig érkezésekor szinkronizálunk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistedNormalized]);

  // Élő előnézet csak ezen a fülön: kilépéskor visszaáll a mentett állapot,
  // különben a nem mentett piszkozat az egész oldalon ott maradna.
  useEffect(() => {
    setDevPreviewConfig(draft);
    return () => setDevPreviewConfig(null);
  }, [draft, setDevPreviewConfig]);

  function patch<K extends keyof SiteCustomizationConfig>(
    key: K,
    value: SiteCustomizationConfig[K],
  ) {
    setSaveError('');
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function validate(): string {
    if (draft.announcement.enabled && !draft.announcement.text.trim()) {
      return 'A bejelentő sáv be van kapcsolva, de nincs szövege — így nem jelenne meg semmi.';
    }
    const link = draft.announcement.link.trim();
    if (link && (link.startsWith('//') || (!link.startsWith('/') && !/^https?:\/\//i.test(link)))) {
      return 'A bejelentő sáv linkje belső útvonal (/…) vagy http(s):// cím lehet.';
    }
    if (draft.maintenance.enabled && !draft.maintenance.message.trim()) {
      return 'A karbantartási üzenet be van kapcsolva, de üres — így nem jelenne meg semmi.';
    }
    if (!draft.footer.tagline.trim()) {
      return 'A lábléc szövege nem lehet üres.';
    }
    return '';
  }

  async function handleSave() {
    const validationError = validate();
    if (validationError) {
      setSaveError(validationError);
      showToast('error', 'Mentés sikertelen', validationError);
      return;
    }
    setSaving(true);
    setSaveError('');
    const { error, usedLocalFallback } = await saveConfig(normalizeDraft(draft));
    setSaving(false);
    if (error) {
      setSaveError(error);
      showToast('error', 'Mentés sikertelen', error);
    } else if (usedLocalFallback) {
      // Ez nem élő mentés: csak ebben a böngészőben látszik.
      showToast(
        'info',
        'Csak helyben mentve',
        'Az adatbázis-mentés nem sikerült, ezért a változást a látogatók nem látják. Ellenőrizd a Supabase site_customization táblát és a jogosultságot.',
        12000,
      );
    } else {
      showToast('success', 'Weboldal mentve', 'A mentett beállításokat minden látogató látja.');
    }
  }

  function handleReset() {
    if (!confirm('Visszaállítod az itt szerkeszthető beállításokat az elefántcsont–grafit–bordó alapra? A visszaállítás csak a Mentés gomb után lesz élő.')) return;
    setSaveError('');
    setDraft((current) => normalizeDraft({
      ...current,
      announcement: { ...DEFAULT_SITE_CONFIG.announcement },
      maintenance: { ...DEFAULT_SITE_CONFIG.maintenance },
      footer: { ...DEFAULT_SITE_CONFIG.footer },
      theme: { ...DEFAULT_SITE_CONFIG.theme },
      world: { ...DEFAULT_SITE_CONFIG.world, enabled: false, particles: false, floatingOrbs: false, gridVisible: false, cardFloat: false },
      customCss: '',
    }));
  }

  function handleDiscard() {
    setSaveError('');
    setDraft(persistedNormalized);
  }

  const sections: { id: StudioSection; label: string; icon: React.ElementType }[] = [
    { id: 'messages', label: 'Üzenetek és lábléc', icon: Megaphone },
    { id: 'theme', label: 'Arculat', icon: Palette },
    { id: 'effects', label: 'Háttéreffektek', icon: SlidersHorizontal },
    { id: 'css', label: 'Egyéni CSS', icon: Code },
  ];

  return (
    <div className="space-y-5">
      <div className="glass rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h3 className="flex items-center gap-2 font-serif text-lg font-bold text-[#211d1a]">
              <Palette className="h-5 w-5 text-[#7a1f2b]" />
              Weboldal-szerkesztő
            </h3>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#6b5f52]">
              Csak olyan beállítás szerepel itt, amelyet a jelenlegi élő felület valóban használ:
              bejelentő sáv, karbantartási üzenet, lábléc, globális arculati alapok,
              háttéreffektek és egyéni CSS. A főoldal címe, mézes képe, logója és
              keresőszövege a jóváhagyott arculat része, ezért itt nem módosítható.
              A módosítás előnézetben azonnal látszik; élővé a mentés teszi.
            </p>
            <p role="status" className="mt-2 text-xs font-semibold text-[#7a1f2b]">
              {dirty ? 'Nem mentett módosítás van.' : 'Nincs nem mentett módosítás.'}
            </p>
            {saveError && (
              <p role="alert" className="mt-2 rounded-xl border border-[#7a1f2b]/35 bg-[#f7f1e7] px-3 py-2 text-xs font-semibold text-[#7a1f2b]">
                {saveError}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#e3d5bd] bg-[#f7f1e7] px-3 py-2 text-xs font-semibold text-[#211d1a]"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Főoldal előnézete
            </a>
            <button
              type="button"
              onClick={handleDiscard}
              disabled={!dirty || saving}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 py-2 text-xs font-semibold text-[#6b5f52] disabled:opacity-50"
            >
              Módosítás elvetése
            </button>
            <button
              type="button"
              onClick={handleReset}
              disabled={saving}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 py-2 text-xs font-semibold text-[#6b5f52] disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Alaphelyzet
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !dirty}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#7a1f2b] px-5 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Mentés…' : 'Mentés az élő oldalra'}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4 xl:flex-row">
        <div className="glass flex flex-row gap-1 overflow-x-auto rounded-2xl bg-[#fffdf8] p-1.5 xl:w-52 xl:flex-col">
          {sections.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={section === item.id}
              onClick={() => setSection(item.id)}
              className={`flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-semibold transition-colors ${
                section === item.id
                  ? 'bg-[#7a1f2b] text-white'
                  : 'text-[#6b5f52] hover:bg-[#f7f1e7] hover:text-[#7a1f2b]'
              }`}
            >
              <item.icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          ))}
        </div>

        <div className="glass min-w-0 flex-1 space-y-5 rounded-2xl bg-[#fffdf8] p-5">
          {section === 'messages' && (
            <>
              <div className="space-y-3">
                <p className={SECTION_TITLE_CLS}>Bejelentő sáv</p>
                <Toggle
                  checked={draft.announcement.enabled}
                  onChange={(value) => patch('announcement', { ...draft.announcement, enabled: value })}
                  label="Bejelentő sáv megjelenítése"
                  hint="Minden oldal tetején, a fejléc alatt jelenik meg."
                />
                <Field label="Szöveg">
                  <input
                    className={INPUT_CLS}
                    value={draft.announcement.text}
                    onChange={(event) => patch('announcement', { ...draft.announcement, text: event.target.value })}
                    placeholder="Pl. Új helyi termelők csatlakoztak"
                  />
                </Field>
                <Field label="Link (opcionális)" hint="Belső útvonal, például /producers, vagy teljes https:// cím.">
                  <input
                    className={INPUT_CLS}
                    value={draft.announcement.link}
                    onChange={(event) => patch('announcement', { ...draft.announcement, link: event.target.value })}
                    placeholder="/producers"
                    spellCheck={false}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ColorField
                    label="Szövegszín"
                    value={draft.announcement.textColor}
                    onChange={(value) => patch('announcement', { ...draft.announcement, textColor: value })}
                  />
                  <Field label="Háttérszín" hint="Hex vagy rgba érték, például rgba(122,31,43,0.12).">
                    <input
                      className={INPUT_CLS}
                      value={draft.announcement.background}
                      onChange={(event) => patch('announcement', { ...draft.announcement, background: event.target.value })}
                      spellCheck={false}
                    />
                  </Field>
                </div>
              </div>

              <div className="space-y-3 border-t border-[#e3d5bd] pt-5">
                <p className={SECTION_TITLE_CLS}>Karbantartási üzenet</p>
                <Toggle
                  checked={draft.maintenance.enabled}
                  onChange={(value) => patch('maintenance', { ...draft.maintenance, enabled: value })}
                  label="Karbantartási üzenet megjelenítése"
                  hint="Csak tájékoztató sáv: az oldalt nem zárja le és a funkciókat nem tiltja le."
                />
                <Field label="Üzenet">
                  <textarea
                    className={`${INPUT_CLS} resize-none`}
                    rows={3}
                    value={draft.maintenance.message}
                    onChange={(event) => patch('maintenance', { ...draft.maintenance, message: event.target.value })}
                  />
                </Field>
              </div>

              <div className="space-y-3 border-t border-[#e3d5bd] pt-5">
                <p className={SECTION_TITLE_CLS}>Lábléc</p>
                <Field label="Lábléc bemutatkozó szövege">
                  <textarea
                    className={`${INPUT_CLS} resize-none`}
                    rows={3}
                    value={draft.footer.tagline}
                    onChange={(event) => patch('footer', { tagline: event.target.value })}
                  />
                </Field>
              </div>
            </>
          )}

          {section === 'theme' && (
            <>
              <p className={SECTION_TITLE_CLS}>Elefántcsont · grafit · bordó</p>
              <p className="text-xs leading-relaxed text-[#6b5f52]">
                Ezek globális alapok. Több oldal a jóváhagyott arculatot rögzített
                színekkel használja, ezért egy szín módosítása nem festi át az egész
                felületet. Az alaphelyzet gomb visszaállítja a referenciához illő értékeket.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <ColorField
                  label="Elsődleges hangsúly"
                  value={draft.theme.accent}
                  onChange={(value) => patch('theme', { ...draft.theme, accent: value })}
                />
                <ColorField
                  label="Másodlagos hangsúly"
                  value={draft.theme.accentSecondary}
                  onChange={(value) => patch('theme', { ...draft.theme, accentSecondary: value })}
                />
                <ColorField
                  label="Oldalháttér alapja"
                  value={draft.theme.background}
                  onChange={(value) => patch('theme', { ...draft.theme, background: value })}
                />
                <ColorField
                  label="Kártyafelület alapja"
                  value={draft.theme.surface}
                  onChange={(value) => patch('theme', { ...draft.theme, surface: value })}
                />
              </div>
              <Field label={`Kártyák háttérelmosása (${draft.theme.glassBlur}px)`}>
                <input
                  type="range"
                  min={0}
                  max={80}
                  value={draft.theme.glassBlur}
                  onChange={(event) => patch('theme', { ...draft.theme, glassBlur: Number(event.target.value) })}
                  className="w-full accent-[#7a1f2b]"
                />
              </Field>
            </>
          )}

          {section === 'effects' && (
            <>
              <p className={SECTION_TITLE_CLS}>Háttéreffektek</p>
              <p className="text-xs leading-relaxed text-[#6b5f52]">
                Az effektek a főoldalon nem jelennek meg. Mobilon és csökkentett
                mozgás beállításnál a lebegő elemek automatikusan kikapcsolnak.
                A nyugodt, referenciához illő megjelenéshez kapcsold ki a főkapcsolót.
              </p>
              <Toggle
                checked={draft.world.enabled}
                onChange={(value) => patch('world', { ...draft.world, enabled: value })}
                label="Háttéreffektek főkapcsolója"
              />
              <div className="grid gap-1 sm:grid-cols-2">
                <Toggle
                  checked={draft.world.particles}
                  onChange={(value) => patch('world', { ...draft.world, particles: value })}
                  label="Apró lebegő pontok"
                />
                <Toggle
                  checked={draft.world.floatingOrbs}
                  onChange={(value) => patch('world', { ...draft.world, floatingOrbs: value })}
                  label="Lágy háttérfények"
                />
                <Toggle
                  checked={draft.world.gridVisible}
                  onChange={(value) => patch('world', { ...draft.world, gridVisible: value })}
                  label="Finom háttérrács"
                />
                <Toggle
                  checked={draft.world.cardFloat}
                  onChange={(value) => patch('world', { ...draft.world, cardFloat: value })}
                  label="Kártyák enyhe emelkedése rámutatáskor"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={`Lebegő pontok száma (${draft.world.particleCount})`}>
                  <input
                    type="range"
                    min={8}
                    max={100}
                    value={draft.world.particleCount}
                    onChange={(event) => patch('world', { ...draft.world, particleCount: Number(event.target.value) })}
                    className="w-full accent-[#7a1f2b]"
                  />
                </Field>
                <ColorField
                  label="Lebegő pontok színe"
                  value={draft.world.particleColor}
                  onChange={(value) => patch('world', { ...draft.world, particleColor: value })}
                />
                <Field label={`Háttérfények mozgása (${draft.world.parallaxStrength})`}>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.1}
                    value={draft.world.parallaxStrength}
                    onChange={(event) => patch('world', { ...draft.world, parallaxStrength: Number(event.target.value) })}
                    className="w-full accent-[#7a1f2b]"
                  />
                </Field>
                <Field label={`Háttérfények erőssége (${draft.world.orbIntensity})`}>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={draft.world.orbIntensity}
                    onChange={(event) => patch('world', { ...draft.world, orbIntensity: Number(event.target.value) })}
                    className="w-full accent-[#7a1f2b]"
                  />
                </Field>
                <Field label={`Háttérrács erőssége (${draft.world.gridOpacity})`}>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={draft.world.gridOpacity}
                    onChange={(event) => patch('world', { ...draft.world, gridOpacity: Number(event.target.value) })}
                    className="w-full accent-[#7a1f2b]"
                  />
                </Field>
              </div>
            </>
          )}

          {section === 'css' && (
            <>
              <p className={SECTION_TITLE_CLS}>Haladó egyéni CSS</p>
              <p role="alert" className="rounded-xl border border-[#7a1f2b]/35 bg-[#f7f1e7] px-3 py-2 text-xs leading-relaxed text-[#7a1f2b]">
                Az itt mentett CSS minden látogatónál érvényes, és elronthatja a
                felületet. Csak ellenőrzött szabályt ments; hiba esetén ürítsd ki
                ezt a mezőt, majd ments újra.
              </p>
              <textarea
                aria-label="Egyéni CSS"
                value={draft.customCss}
                onChange={(event) => patch('customCss', event.target.value)}
                rows={18}
                spellCheck={false}
                className="w-full rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 py-3 font-mono text-xs leading-relaxed text-[#211d1a] focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]/35"
                placeholder="/* Példa: .glass { box-shadow: 0 8px 30px rgba(90,60,30,0.08); } */"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
