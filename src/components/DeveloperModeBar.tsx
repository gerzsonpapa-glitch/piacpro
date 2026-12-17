import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Code2, ChevronDown, ChevronUp, Eye, EyeOff, MousePointer2, X, Map, LayoutGrid,
  List, MapPin, ShoppingBag, Gavel, Briefcase, Sprout, Building2, Mail, Lightbulb,
  MessageSquareWarning, ShieldCheck, Sparkles, Navigation, Scale, Globe, Server,
  Database, Github, CheckCircle2, Circle, Heart, PlusCircle, Search, Home, Settings2,
  Users, Flag, RefreshCw, ExternalLink, Lock, User, LogIn, UserPlus, KeyRound,
  Compass, Store, HandHeart, MessagesSquare, type LucideIcon,
} from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { useLiveWorldStats } from '../hooks/useLiveWorldStats';
import { supabase } from '../lib/supabase';
import { isKnownAppPath } from '../lib/routes';
import {
  DEV_CHECK_ITEMS, DEV_HIDDEN_MODULES, DEV_STATUS_LABEL, devFunctionGroups,
  type DevFunctionItem,
} from '../lib/developerMode';
import DevPageStudioDrawer from './dev/DevPageStudioDrawer';
import type { HomeMenuStyleId, SiteCustomizationConfig } from '../lib/siteCustomization';
import { applySiteTheme, saveConfigToLocalStorage, HOME_VARIANTS, normalizeHomeVariant, homeVariantSupportsMenuStyle } from '../lib/siteCustomization';

const COLLAPSE_KEY = 'piac_dev_panel_collapsed';
const HINT_KEY = 'piac_dev_hint_hidden';
const CHECK_KEY = 'piac_dev_checklist_v2';
const LEGACY_CHECK_KEY = 'piac_dev_checklist_v1';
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

const FUNCTION_ICONS: Record<string, LucideIcon> = {
  search: Search, community: HandHeart, 'distance-map': Navigation, create: PlusCircle,
  'create-ai': Sparkles, favorites: Heart, auctions: Gavel, 'create-auction': Gavel,
  jobs: Briefcase, 'create-job': Briefcase, 'create-seeker': User, producers: Sprout,
  'producers-apply': Sprout, 'business-hub': Building2, 'local-businesses': Store,
  'business-register': Building2, 'my-business': Building2, messages: Mail,
  'idea-wall': Lightbulb, 'how-it-works': Compass, 'profile-rank': ShieldCheck,
  login: LogIn, register: UserPlus, onboarding: Compass, 'reset-password': KeyRound,
  admin: ShieldCheck, 'admin-reports': Flag, 'admin-feedback': MessageSquareWarning,
  'admin-producers': Sprout, 'admin-developer': Settings2, rules: Scale, privacy: Scale,
};

interface ExtraCounts {
  users: number | null;
  businesses: number | null;
  pendingReports: number | null;
  newFeedback: number | null;
  pendingProducerApps: number | null;
}

const EMPTY_EXTRA: ExtraCounts = {
  users: null, businesses: null, pendingReports: null, newFeedback: null, pendingProducerApps: null,
};

function loadChecks(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECK_KEY);
    if (raw) return JSON.parse(raw) as Record<string, boolean>;
    // Régi (szövegkulcsos) pipák átvétele, hogy az ellenőrzés ne vesszen el.
    const legacy = JSON.parse(localStorage.getItem(LEGACY_CHECK_KEY) || '{}') as Record<string, boolean>;
    const migrated: Record<string, boolean> = {};
    for (const item of DEV_CHECK_ITEMS) {
      if (legacy[item.check]) migrated[item.id] = true;
    }
    return migrated;
  } catch {
    return {};
  }
}

export default function DeveloperModeBar() {
  const { navigate, path } = useRouter();
  const { canEdit, devModeActive, setDevModeActive, config, setDevPreviewConfig, saveConfig } = useSiteCustomization();
  const { stats, refresh: refreshStats } = useLiveWorldStats();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) !== '0'; } catch { return true; }
  });
  const [hintHidden, setHintHidden] = useState(() => {
    try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; }
  });
  const [studioOpen, setStudioOpen] = useState(false);
  const [tab, setTab] = useState<TabId>('overview');
  const [checks, setChecks] = useState<Record<string, boolean>>(loadChecks);
  const [extra, setExtra] = useState<ExtraCounts>(EMPTY_EXTRA);
  const [extraState, setExtraState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [saveState, setSaveState] = useState('');
  const [mapToolAvailable, setMapToolAvailable] = useState(false);

  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* ignore */ } }, [collapsed]);
  useEffect(() => { try { localStorage.setItem(HINT_KEY, hintHidden ? '1' : '0'); } catch { /* ignore */ } }, [hintHidden]);
  useEffect(() => { try { localStorage.setItem(CHECK_KEY, JSON.stringify(checks)); } catch { /* ignore */ } }, [checks]);

  const loadExtra = useCallback(async () => {
    setExtraState('loading');
    try {
      const [users, businesses, reports, feedback, producerApps] = await Promise.all([
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('local_businesses').select('id', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('feedback').select('id', { count: 'exact', head: true }).eq('status', 'new'),
        supabase.from('producer_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);
      const next: ExtraCounts = {
        users: users.error ? null : users.count ?? 0,
        businesses: businesses.error ? null : businesses.count ?? 0,
        pendingReports: reports.error ? null : reports.count ?? 0,
        newFeedback: feedback.error ? null : feedback.count ?? 0,
        pendingProducerApps: producerApps.error ? null : producerApps.count ?? 0,
      };
      setExtra(next);
      setExtraState(Object.values(next).every((v) => v === null) ? 'error' : 'idle');
    } catch {
      setExtraState('error');
    }
  }, []);

  // Darabszámok csak nyitott panelnél és csak fejlesztői fióknak kérdeződnek le.
  useEffect(() => {
    if (canEdit && !collapsed) void loadExtra();
  }, [canEdit, collapsed, loadExtra]);

  useEffect(() => {
    setMapToolAvailable(Boolean(document.querySelector('[data-dev-map-tool]')));
  }, [path, tab, collapsed]);

  const doneCount = useMemo(
    () => DEV_CHECK_ITEMS.filter((item) => checks[item.id]).length,
    [checks],
  );
  const groups = useMemo(devFunctionGroups, []);

  if (!canEdit) return null;

  const onAdmin = path.startsWith('/admin');
  const isHome = path === '/';
  const homeVariant = normalizeHomeVariant(config.home?.variant);
  const homeMenu: HomeMenuStyleId = config.home?.menuStyle === 'floating' ? 'floating' : 'rail';
  const attention: { label: string; count: number; path: string }[] = [
    { label: 'függő bejelentés', count: extra.pendingReports ?? 0, path: '/admin?tab=reports' },
    { label: 'új visszajelzés', count: extra.newFeedback ?? 0, path: '/admin?tab=feedback' },
    { label: 'termelői kérelem', count: extra.pendingProducerApps ?? 0, path: '/admin?tab=producers' },
  ].filter((a) => a.count > 0);
  const attentionKnown = extra.pendingReports !== null || extra.newFeedback !== null || extra.pendingProducerApps !== null;

  async function patchHome(patch: Partial<SiteCustomizationConfig['home']>) {
    const next: SiteCustomizationConfig = { ...config, home: { ...config.home, ...patch } };
    setDevPreviewConfig(next);
    applySiteTheme(next);
    saveConfigToLocalStorage(next);
    setSaveState('Mentés…');
    const { error, usedLocalFallback } = await saveConfig(next);
    setSaveState(error
      ? `Mentés sikertelen: ${error}`
      : usedLocalFallback
        ? 'Csak ebben a böngészőben mentve (adatbázis-mentés nem sikerült).'
        : 'Kinézet mentve, minden látogató látja.');
  }

  function refreshCounts() {
    void refreshStats();
    void loadExtra();
  }

  const fmt = (value: number | null, loading: boolean) =>
    value === null ? (loading ? '…' : '—') : value.toLocaleString('hu-HU');

  const functionCard = (item: DevFunctionItem) => {
    const Icon = FUNCTION_ICONS[item.id] ?? ShoppingBag;
    const checked = Boolean(checks[item.id]);
    const isCurrent = path === item.path.split('?')[0];
    return (
      <div key={item.id} className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${isCurrent ? BURGUNDY : BORDER}` }}>
        <button type="button" onClick={() => navigate(item.path)} className="flex min-h-[44px] w-full items-start gap-2 text-left">
          <Icon className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: BURGUNDY }} />
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}>{item.label}</span>
            <span className="block text-[11px] leading-snug" style={{ color: MUTED }}>{item.desc}</span>
            <span className="mt-1 block text-[10px] font-semibold" style={{ color: MUTED }}>
              {DEV_STATUS_LABEL[item.status]} · <span className="font-mono">{item.path}</span>
              {isCurrent ? ' · ezen az oldalon vagy' : ''}
            </span>
          </span>
        </button>
        <button
          type="button"
          aria-pressed={checked}
          aria-label={`${item.check}: ${checked ? 'ellenőrizve' : 'ellenőrzésre vár'}`}
          onClick={() => setChecks((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
          className="mt-1 flex min-h-[36px] items-center gap-1.5 text-[11px] font-semibold"
          style={{ color: checked ? BURGUNDY : MUTED }}
        >
          {checked ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
          {checked ? 'Ellenőrizve' : 'Ellenőrzésre vár'}
        </button>
      </div>
    );
  };

  const countCard = (label: string, value: number | null, note: string, target: string, Icon: LucideIcon) => (
    <button
      key={label}
      type="button"
      onClick={() => navigate(target)}
      className="min-h-[44px] rounded-2xl p-3 text-left"
      style={{ background: IVORY, border: `1px solid ${BORDER}` }}
    >
      <span className="flex items-center gap-2 text-[11px] font-bold" style={{ color: MUTED }}>
        <Icon className="h-3.5 w-3.5" style={{ color: BURGUNDY }} />{label}
      </span>
      <span className="mt-1 block text-xl font-bold leading-none" style={{ color: INK, fontFamily: SERIF }}>
        {fmt(value, stats.loading || extraState === 'loading')}
      </span>
      <span className="mt-1 block text-[10px]" style={{ color: MUTED }}>{note} · {target}</span>
    </button>
  );

  if (collapsed) {
    return (
      <div className="piac-dev-top-bar piac-dev-top-bar--collapsed sticky top-[52px] z-[220] px-3 py-1">
        <button type="button" aria-expanded={false} onClick={() => setCollapsed(false)} className="mx-auto flex min-h-[36px] items-center gap-2 rounded-full px-3 py-1.5 text-[10px] font-semibold shadow-sm" style={{ color: BURGUNDY, border: `1px solid ${BORDER}`, background: 'rgba(255,253,248,0.95)' }}>
          <Code2 className="h-3.5 w-3.5" />
          Fejlesztői mód {devModeActive ? '· szerkesztés aktív' : ''} · {doneCount}/{DEV_CHECK_ITEMS.length} ellenőrizve
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const systemRows: {
    label: string; value: string; note: string; Icon: LucideIcon;
    href?: string; internalPath?: string;
  }[] = [
    { label: 'Domain', value: 'piacpro.hu · Rackhost · 2027-05-13-ig érvényes', note: 'Megújítás legkésőbb 2027-04-13-ig emlékeztetővel', Icon: Globe, href: 'https://piacpro.hu' },
    { label: 'Vercel', value: 'Frontend tárhely — GitHub main push = élesítés', note: 'Állapot és env (VITE_SUPABASE_URL / ANON_KEY) a dashboardon; érték itt nem jelenik meg', Icon: Server, href: 'https://vercel.com/dashboard' },
    { label: 'Supabase', value: 'Postgres, bejelentkezés, képtárhely, Edge Functionök', note: 'Migráció és AI-újratelepítés csak jóváhagyással fut', Icon: Database, href: 'https://supabase.com/dashboard' },
    { label: 'GitHub', value: 'gerzsonpapa-glitch/piacpro', note: 'Push csak jóváhagyott csomagban', Icon: Github, href: 'https://github.com/gerzsonpapa-glitch/piacpro' },
    { label: 'AI hirdetéssegítő', value: 'ai-listing-assistant Edge Function', note: '90 napos fiók vagy külön AI-jog; a PiacAI csevegőoldal rejtett', Icon: Sparkles, internalPath: '/create?mode=ai' },
    { label: 'SEO fájlok', value: 'sitemap.xml + robots.txt', note: 'Rejtett modul nem szerepelhet bennük ígéretként', Icon: Search, href: 'https://piacpro.hu/sitemap.xml' },
  ];

  return (
    <>
      <div className="piac-dev-top-bar sticky top-[52px] z-[220] space-y-1.5 px-2 pb-2 sm:px-3">
        {devModeActive && !hintHidden && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] leading-snug" style={{ background: BURGUNDY, color: '#fff' }}>
            <MousePointer2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
            <span className="flex-1">Szerkesztés aktív: a keretes szövegekre/képekre kattintva nyílik a helyszíni szerkesztő. A panel fülein a valódi funkciók, darabszámok és rendszerlinkek vannak.</span>
            <button type="button" onClick={() => setHintHidden(true)} className="min-h-[32px] min-w-[32px] p-0.5 hover:opacity-70" aria-label="Súgó elrejtése"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        <div className="rounded-3xl p-3 shadow-xl" style={{ background: CREAM, border: `1px solid ${BORDER}` }}>
          <div className="flex flex-wrap items-center gap-2">
            <Code2 className="h-4 w-4" style={{ color: BURGUNDY }} />
            <span className="text-sm font-bold" style={{ color: INK, fontFamily: SERIF }}>Fejlesztői mód</span>
            <span className="text-[11px]" style={{ color: MUTED }}>
              {doneCount}/{DEV_CHECK_ITEMS.length} ellenőrzés kész · aktuális oldal: <span className="font-mono">{path}</span>
              {isKnownAppPath(path) ? '' : ' (ismeretlen útvonal — 404)'}
            </span>
            <button type="button" aria-pressed={devModeActive} onClick={() => setDevModeActive(!devModeActive)} className="ml-auto flex min-h-[40px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={devModeActive ? { background: BURGUNDY, color: '#fff' } : { background: IVORY, color: MUTED, border: `1px solid ${BORDER}` }}>
              {devModeActive ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {devModeActive ? 'Szerkesztés aktív' : 'Szerkesztés ki'}
            </button>
            <button type="button" aria-expanded={true} onClick={() => setCollapsed(true)} className="min-h-[40px] min-w-[40px] rounded-full p-1.5" style={{ color: MUTED }} aria-label="Panel összecsukása"><ChevronUp className="h-4 w-4" /></button>
          </div>

          <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: BORDER }} role="progressbar" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={DEV_CHECK_ITEMS.length} aria-label="Ellenőrzési haladás">
            <div className="h-full rounded-full transition-all" style={{ width: `${DEV_CHECK_ITEMS.length ? (doneCount / DEV_CHECK_ITEMS.length) * 100 : 0}%`, background: BURGUNDY }} />
          </div>

          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Fejlesztői mód fülek">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className="min-h-[40px] flex-shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold" style={tab === t.id ? { background: BURGUNDY, color: '#fff' } : { background: IVORY, color: INK, border: `1px solid ${BORDER}` }}>
                {t.label}
              </button>
            ))}
          </div>

          <div role="tabpanel" aria-label={TABS.find((x) => x.id === tab)?.label} className="mt-3 max-h-[52vh] overflow-y-auto pr-1">
            {tab === 'overview' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {countCard('Aktív hirdetés', stats.loading ? null : stats.listings, `ma ${stats.listingsToday} új`, '/search', ShoppingBag)}
                  {countCard('Aktív aukció', stats.loading ? null : stats.auctions, 'licitek', '/auctions', Gavel)}
                  {countCard('Aktív állás', stats.loading ? null : stats.jobs, `ma ${stats.jobsToday} új`, '/jobs', Briefcase)}
                  {countCard('Termelő', stats.loading ? null : stats.producers, 'helyi termelők', '/producers', Sprout)}
                </div>
                <div className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                  <p className="text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}>Teendő</p>
                  {attention.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {attention.map((a) => (
                        <button key={a.path} type="button" onClick={() => navigate(a.path)} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold text-white" style={{ background: BURGUNDY }}>
                          {a.count} {a.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px]" style={{ color: MUTED }}>
                      {attentionKnown
                        ? 'Nincs függő bejelentés, új visszajelzés vagy termelői kérelem.'
                        : extraState === 'loading'
                          ? 'Függő tételek betöltése…'
                          : 'A függő tételek száma most nem kérdezhető le — az Admin felületen ellenőrizhető.'}
                    </p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => navigate('/admin')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: BURGUNDY, border: `1px solid ${BORDER}` }}>Admin</button>
                    <button type="button" onClick={() => navigate('/otletfal')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: INK, border: `1px solid ${BORDER}` }}>Ötletfal</button>
                    <button type="button" onClick={() => navigate('/create')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: INK, border: `1px solid ${BORDER}` }}>Hirdetés feladása</button>
                    <button type="button" onClick={() => setTab('functions')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: INK, border: `1px solid ${BORDER}` }}>Funkciólista ({doneCount}/{DEV_CHECK_ITEMS.length})</button>
                  </div>
                </div>
                <p className="text-[11px]" style={{ color: MUTED }}>
                  Rejtett modulok ({DEV_HIDDEN_MODULES.length}): {DEV_HIDDEN_MODULES.map((m) => m.label).join(', ')} — részletek a Funkciók fülön, letiltva.
                </p>
              </div>
            )}

            {tab === 'functions' && (
              <div className="space-y-4">
                {groups.map(({ group, items }) => (
                  <section key={group}>
                    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: BURGUNDY }}>{group}</h3>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{items.map(functionCard)}</div>
                  </section>
                ))}
                <section>
                  <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>Rejtett modulok — nem élő funkciók</h3>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {DEV_HIDDEN_MODULES.map((item) => (
                      <div key={item.id} className="rounded-2xl p-3 opacity-70" style={{ background: CREAM, border: `1px dashed ${BORDER}` }}>
                        <p className="flex items-center gap-2 text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}>
                          <Lock className="h-3.5 w-3.5" style={{ color: MUTED }} />{item.label}
                        </p>
                        <p className="mt-0.5 text-[11px]" style={{ color: MUTED }}>{item.desc}</p>
                        <button type="button" disabled className="mt-2 min-h-[36px] cursor-not-allowed rounded-full px-3 py-1 text-[11px] font-bold" style={{ background: IVORY, color: MUTED, border: `1px solid ${BORDER}` }} aria-disabled="true">
                          {DEV_STATUS_LABEL.hidden}: {item.path}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {tab === 'content' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[11px]" style={{ color: MUTED }}>
                    Élő darabszámok az adatbázisból. A „—” azt jelenti: most nem kérdezhető le (nem nulla).
                  </p>
                  <button type="button" onClick={refreshCounts} disabled={extraState === 'loading'} className="ml-auto flex min-h-[40px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold disabled:opacity-50" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
                    <RefreshCw className={`h-3.5 w-3.5 ${extraState === 'loading' ? 'animate-spin' : ''}`} /> Frissítés
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {countCard('Aktív hirdetés', stats.loading ? null : stats.listings, `ma ${stats.listingsToday} új`, '/search', ShoppingBag)}
                  {countCard('Aktív aukció', stats.loading ? null : stats.auctions, 'licitek', '/auctions', Gavel)}
                  {countCard('Aktív állás', stats.loading ? null : stats.jobs, `ma ${stats.jobsToday} új`, '/jobs', Briefcase)}
                  {countCard('Termelő', stats.loading ? null : stats.producers, 'profilok', '/producers', Sprout)}
                  {countCard('Helyi vállalkozás', extra.businesses, 'aktív profilok', '/helyi-vallalkozasok', Building2)}
                  {countCard('Regisztrált felhasználó', extra.users, 'profilok', '/admin?tab=users', Users)}
                  {countCard('Függő bejelentés', extra.pendingReports, 'moderálásra vár', '/admin?tab=reports', Flag)}
                  {countCard('Új visszajelzés', extra.newFeedback, 'Ötletfal / hibajelentés', '/admin?tab=feedback', MessagesSquare)}
                  {countCard('Termelői kérelem', extra.pendingProducerApps, 'elbírálásra vár', '/admin?tab=producers', Sprout)}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  {[
                    { label: 'Főoldal', desc: 'Hero, friss hirdetések, aukció- és álláspanel', target: '/', Icon: Home },
                    { label: 'Szabályzat', desc: 'Üzemeltetői adatok kitöltendők jelölve', target: '/rules', Icon: Scale },
                    { label: 'Adatvédelem', desc: 'Adatkezelési tájékoztató', target: '/adatvedelem', Icon: Scale },
                  ].map(({ label, desc, target, Icon }) => (
                    <button key={target} type="button" onClick={() => navigate(target)} className="min-h-[44px] rounded-2xl p-3 text-left" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                      <span className="flex items-center gap-2 text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}>
                        <Icon className="h-4 w-4" style={{ color: BURGUNDY }} />{label}
                      </span>
                      <span className="mt-0.5 block text-[11px]" style={{ color: MUTED }}>{desc} · {target}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === 'system' && (
              <div className="grid gap-2 sm:grid-cols-2">
                {systemRows.map((r) => (
                  <div key={r.label} className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                    <div className="flex items-center gap-2 text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}><r.Icon className="h-4 w-4" style={{ color: BURGUNDY }} />{r.label}</div>
                    <div className="mt-1 text-[12px]" style={{ color: INK }}>{r.value}</div>
                    <div className="text-[11px]" style={{ color: MUTED }}>{r.note}</div>
                    {r.href && (
                      <a href={r.href} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
                        Megnyitás <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {r.internalPath && (
                      <button type="button" onClick={() => navigate(r.internalPath!)} className="mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
                        Kipróbálás: {r.internalPath}
                      </button>
                    )}
                  </div>
                ))}
                <p className="text-[11px] sm:col-span-2" style={{ color: MUTED }}>
                  Titkos kulcs, jelszó és token ebben a panelben szándékosan nem jelenik meg; az állapotot a fenti dashboardok mutatják, ez a panel nem mér éles állapotot.
                </p>
              </div>
            )}

            {tab === 'design' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex min-h-[44px] items-center gap-1.5 rounded-full px-3 py-1.5" style={{ background: IVORY, border: `1px solid ${BORDER}`, opacity: isHome ? 1 : 0.6 }}>
                    <span className="text-[11px] font-semibold" style={{ color: MUTED }}>Főoldal arculatváltozat</span>
                    <select
                      value={homeVariant}
                      disabled={!isHome}
                      onChange={(e) => void patchHome({ variant: normalizeHomeVariant(e.target.value) })}
                      className="cursor-pointer bg-transparent text-[11px] font-bold outline-none disabled:cursor-not-allowed"
                      style={{ color: INK }}
                      aria-label="Főoldal arculatváltozat választása"
                    >
                      {HOME_VARIANTS.map((v) => <option key={v.id} value={v.id}>{v.short}</option>)}
                    </select>
                  </label>
                  {!isHome && (
                    <button type="button" onClick={() => navigate('/')} className="flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
                      <Home className="h-3.5 w-3.5" /> Arculatváltáshoz ugrás a főoldalra
                    </button>
                  )}
                  {isHome && homeVariantSupportsMenuStyle(homeVariant) && (
                    <div className="flex items-center gap-1 rounded-full p-0.5" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                      <button type="button" aria-pressed={homeMenu === 'rail'} onClick={() => void patchHome({ menuStyle: 'rail' })} className="flex min-h-[40px] items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold" style={homeMenu === 'rail' ? { background: BURGUNDY, color: '#fff' } : { color: MUTED }}><List className="h-3.5 w-3.5" />Lista</button>
                      <button type="button" aria-pressed={homeMenu === 'floating'} onClick={() => void patchHome({ menuStyle: 'floating' })} className="flex min-h-[40px] items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold" style={homeMenu === 'floating' ? { background: BURGUNDY, color: '#fff' } : { color: MUTED }}><MapPin className="h-3.5 w-3.5" />Lebegő menü</button>
                    </div>
                  )}
                  {isHome && homeVariant === 'city' && (
                    <button
                      type="button"
                      disabled={!mapToolAvailable}
                      onClick={() => document.querySelector('[data-dev-map-tool]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
                      className="flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold disabled:cursor-not-allowed disabled:opacity-50"
                      style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}
                      title={mapToolAvailable ? 'Ugrás a térképszerkesztőhöz' : 'A térképszerkesztő ezen a nézeten nem érhető el'}
                    >
                      <Map className="h-3.5 w-3.5" />Térképszerkesztő{mapToolAvailable ? '' : ' (nem elérhető itt)'}
                    </button>
                  )}
                  <button type="button" onClick={() => setStudioOpen(true)} className="flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold text-white" style={{ background: BURGUNDY }}><LayoutGrid className="h-3.5 w-3.5" />Oldalszerkesztő fiók</button>
                  {!onAdmin && (
                    <button type="button" onClick={() => navigate('/admin?tab=developer')} className="flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}><Settings2 className="h-3.5 w-3.5" />Teljes weboldal-szerkesztő</button>
                  )}
                </div>
                {saveState && <p role="status" className="text-[11px] font-semibold" style={{ color: BURGUNDY }}>{saveState}</p>}
                <p className="text-[11px]" style={{ color: MUTED }}>
                  Arculat: elefántcsont háttér, grafit szöveg, bordó hangsúly, serif címek. A helyszíni szerkesztés a fenti „Szerkesztés” kapcsolóval indul; arculatváltás mentéssel minden látogatónál érvényes.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
      <DevPageStudioDrawer open={studioOpen} onClose={() => setStudioOpen(false)} />
    </>
  );
}
