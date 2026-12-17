import { useEffect, useMemo, useState } from 'react';
import {
  Code2, ChevronDown, ChevronUp, Eye, EyeOff, MousePointer2, X, Map, LayoutGrid,
  List, MapPin, ShoppingBag, Gavel, Briefcase, Sprout, Building2, Mail, Lightbulb,
  MessageSquareWarning, ShieldCheck, Sparkles, Navigation, Scale, Globe, Server,
  Database, Github, CheckCircle2, Circle, Heart, PlusCircle, Search, Home, Settings2,
} from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import DevPageStudioDrawer from './dev/DevPageStudioDrawer';
import type { HomeMenuStyleId, SiteCustomizationConfig } from '../lib/siteCustomization';
import { applySiteTheme, saveConfigToLocalStorage, HOME_VARIANTS, normalizeHomeVariant, homeVariantSupportsMenuStyle } from '../lib/siteCustomization';

const COLLAPSE_KEY = 'piac_dev_panel_collapsed';
const HINT_KEY = 'piac_dev_hint_hidden';
const CHECK_KEY = 'piac_dev_checklist_v1';
const BURGUNDY = '#7a1f2b';
const IVORY = '#fffdf8';
const CREAM = '#f7f1e7';
const BORDER = '#e3d5bd';
const INK = '#211d1a';
const MUTED = '#6b5f52';
const SERIF = "Georgia, 'Times New Roman', serif";

type TabId = 'overview' | 'functions' | 'content' | 'system' | 'design';

const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Áttekintés' },
  { id: 'functions', label: 'Funkciók' },
  { id: 'content', label: 'Tartalom' },
  { id: 'system', label: 'Rendszer' },
  { id: 'design', label: 'Kinézet' },
];

interface DevLink { label: string; desc: string; path: string; Icon: typeof ShoppingBag; check: string }

const FUNCTION_LINKS: DevLink[] = [
  { label: 'Hirdetések', desc: 'Keresés, szűrés, részletek', path: '/search', Icon: Search, check: 'Hirdetéslista és részletoldal tesztelve' },
  { label: 'Hirdetés feladása', desc: 'Saját szöveg és AI-generálás', path: '/create', Icon: PlusCircle, check: 'Közzététel pontos hibaüzenettel tesztelve' },
  { label: 'AI-hirdetés', desc: 'Kép + rövid leírás, automatikus kitöltés', path: '/create?mode=ai', Icon: Sparkles, check: 'AI kitöltés képpel tesztelve' },
  { label: 'Távolságkeresés', desc: 'Település és kilométeres sugár', path: '/search', Icon: Navigation, check: 'Közelben keresés tesztelve' },
  { label: 'Aukciók', desc: 'Aktív és lezárult licitek', path: '/auctions', Icon: Gavel, check: 'Aukciólista és licit tesztelve' },
  { label: 'Állások', desc: 'Álláshirdetések és feladás', path: '/jobs', Icon: Briefcase, check: 'Állások oldal tesztelve' },
  { label: 'Termelők', desc: 'Helyi termelők és jelentkezés', path: '/producers', Icon: Sprout, check: 'Termelők és jelentkezés tesztelve' },
  { label: 'Vállalkozások', desc: 'Helyi szolgáltatók, regisztráció', path: '/uzleti', Icon: Building2, check: 'Vállalkozások oldal tesztelve' },
  { label: 'Üzenetek', desc: 'Chat és beszélgetések', path: '/messages', Icon: Mail, check: 'Üzenetek bejelentkezve tesztelve' },
  { label: 'Kedvencek', desc: 'Mentett hirdetések', path: '/favorites', Icon: Heart, check: 'Kedvenc mentés profilban tesztelve' },
  { label: 'Ötletfal', desc: 'Ötletek és hibajelentések', path: '/otletfal', Icon: Lightbulb, check: 'Ötletfal navigáció tesztelve' },
  { label: 'Admin', desc: 'Moderálás és vezérlő', path: '/admin', Icon: ShieldCheck, check: 'Admin panel bejelentkezve tesztelve' },
  { label: 'Rangrendszer', desc: 'Újonc → PiacPro Partner, eladás + értékelés alapján', path: '/', Icon: ShieldCheck, check: 'Profil, üzenet, hirdetés és lábléc ugyanazt a rangot mutatja' },
];

const CONTENT_LINKS: DevLink[] = [
  { label: 'Főoldal', desc: 'Hero, friss hirdetések, panelek', path: '/', Icon: Home, check: 'Főoldal mobilon és PC-n ellenőrizve' },
  { label: 'Hogyan működik', desc: 'Útmutató felhasználóknak', path: '/hogyan-mukodik', Icon: Lightbulb, check: 'Útmutató csak valós funkciót ígér' },
  { label: 'Szabályzat', desc: 'Használati szabályok', path: '/rules', Icon: Scale, check: 'Szabályzat naprakész' },
  { label: 'Adatvédelem', desc: 'Adatkezelési tájékoztató', path: '/adatvedelem', Icon: Scale, check: 'Adatvédelem link működik' },
  { label: 'Hiba vagy ötlet', desc: 'Lebegő visszajelzés gomb', path: '/otletfal', Icon: MessageSquareWarning, check: 'Visszajelzés nem takar tartalmat' },
];

const SYSTEM_ROWS = [
  { label: 'Domain', value: 'piacpro.hu · Rackhost · 2027-05-13-ig', note: 'Lejárat előtt hosszabbítani', Icon: Globe },
  { label: 'Vercel', value: 'Élesítés GitHub main ágról', note: 'Állapot kézzel ellenőrizendő, kulcs itt nem jelenik meg', Icon: Server },
  { label: 'Supabase', value: 'Adatbázis, bejelentkezés, AI funkciók', note: 'Migrációk és AI újratelepítés Vörössel', Icon: Database },
  { label: 'GitHub', value: 'gerzsonpapa-glitch/piacpro', note: 'Push csak jóváhagyással, csomagban', Icon: Github },
];

export default function DeveloperModeBar() {
  const { navigate, path } = useRouter();
  const { canEdit, devModeActive, setDevModeActive, config, setDevPreviewConfig, saveConfig } = useSiteCustomization();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) !== '0'; } catch { return true; }
  });
  const [hintHidden, setHintHidden] = useState(() => {
    try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; }
  });
  const [studioOpen, setStudioOpen] = useState(false);
  const [tab, setTab] = useState<TabId>('overview');
  const [checks, setChecks] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(CHECK_KEY) || '{}') as Record<string, boolean>; } catch { return {}; }
  });

  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* ignore */ } }, [collapsed]);
  useEffect(() => { try { localStorage.setItem(HINT_KEY, hintHidden ? '1' : '0'); } catch { /* ignore */ } }, [hintHidden]);
  useEffect(() => { try { localStorage.setItem(CHECK_KEY, JSON.stringify(checks)); } catch { /* ignore */ } }, [checks]);

  const allChecks = useMemo(() => [...FUNCTION_LINKS, ...CONTENT_LINKS].map((l) => l.check), []);
  const doneCount = allChecks.filter((c) => checks[c]).length;

  if (!canEdit) return null;

  const onAdmin = path.startsWith('/admin');
  const isHome = path === '/';
  const homeVariant = normalizeHomeVariant(config.home?.variant);
  const homeMenu: HomeMenuStyleId = config.home?.menuStyle === 'floating' ? 'floating' : 'rail';

  function patchHome(patch: Partial<SiteCustomizationConfig['home']>) {
    const next: SiteCustomizationConfig = { ...config, home: { ...config.home, ...patch } };
    setDevPreviewConfig(next);
    applySiteTheme(next);
    saveConfigToLocalStorage(next);
    void saveConfig(next);
  }

  function toggleCheck(label: string) {
    setChecks((prev) => ({ ...prev, [label]: !prev[label] }));
  }

  const linkCard = (l: DevLink) => (
    <div key={l.label + l.path} className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
      <button type="button" onClick={() => navigate(l.path)} className="flex w-full items-start gap-2 text-left">
        <l.Icon className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: BURGUNDY }} />
        <span className="min-w-0">
          <span className="block text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}>{l.label}</span>
          <span className="block text-[11px] leading-snug" style={{ color: MUTED }}>{l.desc}</span>
        </span>
      </button>
      <button type="button" aria-pressed={Boolean(checks[l.check])} aria-label={`${l.check}: ${checks[l.check] ? 'ellenőrizve' : 'ellenőrzésre vár'}`} onClick={() => toggleCheck(l.check)} className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: checks[l.check] ? BURGUNDY : MUTED }}>
        {checks[l.check] ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
        {checks[l.check] ? 'Ellenőrizve' : 'Ellenőrzésre vár'}
      </button>
    </div>
  );

  if (collapsed) {
    return (
      <div className="piac-dev-top-bar piac-dev-top-bar--collapsed sticky top-[52px] z-[220] px-3 py-1">
        <button type="button" aria-expanded={false} onClick={() => setCollapsed(false)} className="mx-auto flex items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-semibold shadow-sm" style={{ color: BURGUNDY, border: `1px solid ${BORDER}`, background: 'rgba(255,253,248,0.95)' }}>
          <Code2 className="h-3.5 w-3.5" />
          Fejlesztői mód {devModeActive ? '· aktív' : ''} · {doneCount}/{allChecks.length} ellenőrizve
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="piac-dev-top-bar sticky top-[52px] z-[220] space-y-1.5 px-2 pb-2 sm:px-3">
        {devModeActive && !hintHidden && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] leading-snug" style={{ background: BURGUNDY, color: '#fff' }}>
            <MousePointer2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
            <span className="flex-1">Fejlesztői mód: funkciók, tartalom, rendszer és kinézet egy helyen. Szerkeszthető elemre kattintva nyílik a szerkesztő.</span>
            <button type="button" onClick={() => setHintHidden(true)} className="p-0.5 hover:opacity-70" aria-label="Súgó elrejtése"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        <div className="rounded-3xl p-3 shadow-xl" style={{ background: CREAM, border: `1px solid ${BORDER}` }}>
          <div className="flex flex-wrap items-center gap-2">
            <Code2 className="h-4 w-4" style={{ color: BURGUNDY }} />
            <span className="text-sm font-bold" style={{ color: INK, fontFamily: SERIF }}>Fejlesztői mód</span>
            <span className="text-[11px]" style={{ color: MUTED }}>{doneCount}/{allChecks.length} ellenőrzés kész · aktuális oldal: {path}</span>
            <button type="button" aria-pressed={devModeActive} onClick={() => setDevModeActive(!devModeActive)} className="ml-auto flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={devModeActive ? { background: BURGUNDY, color: '#fff' } : { background: IVORY, color: MUTED, border: `1px solid ${BORDER}` }}>
              {devModeActive ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {devModeActive ? 'Aktív' : 'Ki'}
            </button>
            <button type="button" aria-expanded={true} onClick={() => setCollapsed(true)} className="rounded-full p-1.5" style={{ color: MUTED }} aria-label="Panel összecsukása"><ChevronUp className="h-4 w-4" /></button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Fejlesztői mód fülek">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className="rounded-full px-3 py-1.5 text-[11px] font-bold" style={tab === t.id ? { background: BURGUNDY, color: '#fff' } : { background: IVORY, color: INK, border: `1px solid ${BORDER}` }}>
                {t.label}
              </button>
            ))}
          </div>

          <div role="tabpanel" aria-label={TABS.find((x) => x.id === tab)?.label} className="mt-3 max-h-[46vh] overflow-y-auto pr-1">
            {tab === 'overview' && (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {FUNCTION_LINKS.slice(0, 8).map(linkCard)}
              </div>
            )}
            {tab === 'functions' && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{FUNCTION_LINKS.map(linkCard)}</div>}
            {tab === 'content' && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{CONTENT_LINKS.map(linkCard)}</div>}
            {tab === 'system' && (
              <div className="grid gap-2 sm:grid-cols-2">
                {SYSTEM_ROWS.map((r) => (
                  <div key={r.label} className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                    <div className="flex items-center gap-2 text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}><r.Icon className="h-4 w-4" style={{ color: BURGUNDY }} />{r.label}</div>
                    <div className="mt-1 text-[12px]" style={{ color: INK }}>{r.value}</div>
                    <div className="text-[11px]" style={{ color: MUTED }}>{r.note}</div>
                  </div>
                ))}
                <p className="text-[11px] sm:col-span-2" style={{ color: MUTED }}>Titkos kulcs, jelszó és token ebben a panelben szándékosan nem jelenik meg.</p>
              </div>
            )}
            {tab === 'design' && (
              <div className="flex flex-wrap items-center gap-2">
                {isHome && (
                  <label className="flex items-center gap-1.5 rounded-full px-3 py-1.5" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                    <span className="text-[11px] font-semibold" style={{ color: MUTED }}>Arculatváltozat</span>
                    <select value={homeVariant} onChange={(e) => patchHome({ variant: normalizeHomeVariant(e.target.value) })} className="cursor-pointer bg-transparent text-[11px] font-bold outline-none" style={{ color: INK }} aria-label="Főoldal skin választása">
                      {HOME_VARIANTS.map((v) => <option key={v.id} value={v.id}>{v.short}</option>)}
                    </select>
                  </label>
                )}
                {isHome && homeVariantSupportsMenuStyle(homeVariant) && (
                  <div className="flex items-center gap-1 rounded-full p-0.5" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                    <button type="button" aria-pressed={homeMenu === 'rail'} onClick={() => patchHome({ menuStyle: 'rail' })} className="flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold" style={homeMenu === 'rail' ? { background: BURGUNDY, color: '#fff' } : { color: MUTED }}><List className="h-3.5 w-3.5" />Lista</button>
                    <button type="button" aria-pressed={homeMenu === 'floating'} onClick={() => patchHome({ menuStyle: 'floating' })} className="flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold" style={homeMenu === 'floating' ? { background: BURGUNDY, color: '#fff' } : { color: MUTED }}><MapPin className="h-3.5 w-3.5" />Lebegő menü</button>
                  </div>
                )}
                {isHome && homeVariant === 'city' && (
                  <button type="button" onClick={() => document.querySelector('[data-dev-map-tool]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })} className="flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}><Map className="h-3.5 w-3.5" />Térkép</button>
                )}
                <button type="button" onClick={() => setStudioOpen(true)} className="flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold text-white" style={{ background: BURGUNDY }}><LayoutGrid className="h-3.5 w-3.5" />Oldalszerkesztő</button>
                {!onAdmin && (
                  <button type="button" onClick={() => navigate('/admin?tab=developer')} className="flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}><Settings2 className="h-3.5 w-3.5" />Szerkesztő</button>
                )}
                {!isHome && (
                  <button type="button" onClick={() => navigate('/')} className="flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: IVORY, color: INK, border: `1px solid ${BORDER}` }}><Home className="h-3.5 w-3.5" />Főoldal</button>
                )}
                <p className="w-full text-[11px]" style={{ color: MUTED }}>Arculat: elefántcsont háttér, grafit szöveg, bordó hangsúly, serif címek. Arculatváltás csak fejlesztői módban, mentéssel.</p>
              </div>
            )}
          </div>
        </div>
      </div>
      <DevPageStudioDrawer open={studioOpen} onClose={() => setStudioOpen(false)} />
    </>
  );
}
