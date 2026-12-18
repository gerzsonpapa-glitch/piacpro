import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Code2, ChevronDown, ChevronUp, Eye, EyeOff, MousePointer2, X, LayoutGrid,
  ShoppingBag, Gavel, Briefcase, Sprout, Building2, Mail, Lightbulb,
  MessageSquareWarning, ShieldCheck, Sparkles, Navigation, Scale, Globe, Server,
  Database, Github, CheckCircle2, Circle, Heart, PlusCircle, Search, Home, Settings2,
  Users, Flag, RefreshCw, ExternalLink, User, LogIn, UserPlus, KeyRound,
  Compass, Store, HandHeart, MessagesSquare, type LucideIcon,
} from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { supabase } from '../lib/supabase';
import { isKnownAppPath } from '../lib/routes';
import {
  DEV_CHECK_ITEMS, DEV_STATUS_LABEL, devFunctionGroups,
  type DevFunctionItem,
} from '../lib/developerMode';
import DevPageStudioDrawer from './dev/DevPageStudioDrawer';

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
  listings: number | null;
  auctions: number | null;
  jobs: number | null;
  producers: number | null;
  users: number | null;
  businesses: number | null;
  pendingReports: number | null;
  newFeedback: number | null;
  pendingProducerApps: number | null;
}

const EMPTY_EXTRA: ExtraCounts = {
  listings: null, auctions: null, jobs: null, producers: null,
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
  const { canEdit, devModeActive, setDevModeActive } = useSiteCustomization();
  const [collapsed, setCollapsed] = useState(() => {
    return true;
  });
  const [hintHidden, setHintHidden] = useState(() => {
    try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; }
  });
  const [studioOpen, setStudioOpen] = useState(false);
  const [tab, setTab] = useState<TabId>('overview');
  const [checks, setChecks] = useState<Record<string, boolean>>(loadChecks);
  const [extra, setExtra] = useState<ExtraCounts>(EMPTY_EXTRA);
  const [extraState, setExtraState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [checkSaveError, setCheckSaveError] = useState(false);

  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* ignore */ } }, [collapsed]);
  useEffect(() => { try { localStorage.setItem(HINT_KEY, hintHidden ? '1' : '0'); } catch { /* ignore */ } }, [hintHidden]);
  useEffect(() => {
    try {
      localStorage.setItem(CHECK_KEY, JSON.stringify(checks));
      setCheckSaveError(false);
    } catch {
      setCheckSaveError(true);
    }
  }, [checks]);

  const loadExtra = useCallback(async () => {
    setExtraState('loading');
    try {
      const now = new Date().toISOString();
      const [listings, auctions, jobs, producers, users, businesses, reports, feedback, producerApps] = await Promise.all([
        supabase.from('listings').select('id', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('auctions').select('id', { count: 'exact', head: true }).eq('status', 'active'),
        supabase.from('jobs').select('id', { count: 'exact', head: true })
          .eq('status', 'active').eq('moderation_status', 'active').gt('expires_at', now),
        supabase.from('producers').select('id', { count: 'exact', head: true }),
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
        supabase.from('local_businesses').select('id', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('feedback').select('id', { count: 'exact', head: true }).eq('status', 'new'),
        supabase.from('producer_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      ]);
      const next: ExtraCounts = {
        listings: listings.error ? null : listings.count ?? 0,
        auctions: auctions.error ? null : auctions.count ?? 0,
        jobs: jobs.error ? null : jobs.count ?? 0,
        producers: producers.error ? null : producers.count ?? 0,
        users: users.error ? null : users.count ?? 0,
        businesses: businesses.error ? null : businesses.count ?? 0,
        pendingReports: reports.error ? null : reports.count ?? 0,
        newFeedback: feedback.error ? null : feedback.count ?? 0,
        pendingProducerApps: producerApps.error ? null : producerApps.count ?? 0,
      };
      setExtra(next);
      setExtraState(Object.values(next).some((value) => value === null) ? 'error' : 'idle');
    } catch {
      setExtra(EMPTY_EXTRA);
      setExtraState('error');
    }
  }, []);

  // Darabszámok csak nyitott panelnél és csak fejlesztői fióknak kérdeződnek le.
  useEffect(() => {
    if (canEdit && !collapsed) void loadExtra();
  }, [canEdit, collapsed, loadExtra]);


  const doneCount = useMemo(
    () => DEV_CHECK_ITEMS.filter((item) => checks[item.id]).length,
    [checks],
  );
  const groups = useMemo(devFunctionGroups, []);

  if (!canEdit) return null;

  const onAdmin = path.startsWith('/admin');
  const attention: { label: string; count: number; path: string }[] = [
    { label: 'függő bejelentés', count: extra.pendingReports ?? 0, path: '/admin?tab=reports' },
    { label: 'új visszajelzés', count: extra.newFeedback ?? 0, path: '/admin?tab=feedback' },
    { label: 'termelői kérelem', count: extra.pendingProducerApps ?? 0, path: '/admin?tab=producers' },
  ].filter((a) => a.count > 0);
  const attentionKnown = extra.pendingReports !== null && extra.newFeedback !== null && extra.pendingProducerApps !== null;


  function refreshCounts() {
    void loadExtra();
  }

  const fmt = (value: number | null, loading: boolean) =>
    value === null ? (loading ? '…' : '—') : value.toLocaleString('hu-HU');

  // Panelből navigálva előbb összecsukunk: nyitott sticky panel mobilon
  // takarta a céloldalt, és az Admin gomb látszólag nem navigált.
  const go = (target: string) => {
    setCollapsed(true);
    navigate(target);
    window.scrollTo({ top: 0 });
  };

  const functionCard = (item: DevFunctionItem) => {
    const Icon = FUNCTION_ICONS[item.id] ?? ShoppingBag;
    const checked = Boolean(checks[item.id]);
    const isCurrent = path === item.path.split('?')[0];
    return (
      <div key={item.id} className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${isCurrent ? BURGUNDY : BORDER}` }}>
        <button type="button" onClick={() => go(item.path)} className="flex min-h-[44px] w-full items-start gap-2 text-left">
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
      onClick={() => go(target)}
      className="min-h-[44px] rounded-2xl p-3 text-left"
      style={{ background: IVORY, border: `1px solid ${BORDER}` }}
    >
      <span className="flex items-center gap-2 text-[11px] font-bold" style={{ color: MUTED }}>
        <Icon className="h-3.5 w-3.5" style={{ color: BURGUNDY }} />{label}
      </span>
      <span className="mt-1 block text-xl font-bold leading-none" style={{ color: INK, fontFamily: SERIF }}>
        {fmt(value, extraState === 'loading')}
      </span>
      <span className="mt-1 block text-[10px]" style={{ color: MUTED }}>{note} · {target}</span>
    </button>
  );

  if (collapsed) {
    return (
      <div className="piac-dev-top-bar piac-dev-top-bar--collapsed fixed right-2 top-[calc(108px+env(safe-area-inset-top,0px))] z-[220] sm:right-3 lg:top-[84px]">
        <button type="button" aria-expanded={false} aria-label="Fejlesztői mód megnyitása" title="Fejlesztői mód" onClick={() => setCollapsed(false)} className="flex min-h-[44px] min-w-[44px] opacity-90 hover:opacity-100 items-center justify-center gap-2 rounded-full px-2 py-1.5 text-[10px] font-semibold shadow-sm sm:min-h-[36px] sm:px-3" style={{ color: BURGUNDY, border: `1px solid ${BORDER}`, background: 'rgba(255,253,248,0.95)' }}>
          <Code2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          <span className="hidden sm:inline">Fejlesztői mód {devModeActive ? '· szerkesztés aktív' : ''} · {doneCount}/{DEV_CHECK_ITEMS.length} ellenőrizve</span>
          <ChevronDown className="hidden h-3.5 w-3.5 sm:block" />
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
    { label: 'AI hirdetéssegítő', value: 'ai-listing-assistant Edge Function', note: '90 napos fiók vagy külön AI-jog; csak hirdetésfeladásnál érhető el', Icon: Sparkles, internalPath: '/create?mode=ai' },
    { label: 'SEO fájlok', value: 'sitemap.xml + robots.txt', note: 'Rejtett modul nem szerepelhet bennük ígéretként', Icon: Search, href: 'https://piacpro.hu/sitemap.xml' },
  ];

  return (
    <>
      <div className="piac-dev-top-bar sticky top-[52px] z-[220] space-y-1.5 px-2 pb-2 sm:px-3">
        {devModeActive && !hintHidden && (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] leading-snug" style={{ background: BURGUNDY, color: '#fff' }}>
            <MousePointer2 className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
            <span className="flex-1">Szerkesztés aktív: a keretes bejelentő- vagy láblécszövegre kattintva nyílik a helyszíni szerkesztő. A panel fülein a valódi funkciók, darabszámok és rendszerlinkek vannak.</span>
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

          {checkSaveError && (
            <p role="alert" className="mt-2 rounded-xl px-3 py-2 text-[11px] font-semibold" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
              Az ellenőrzési pipákat a böngésző nem tudta helyben menteni; frissítés után visszaállhatnak.
            </p>
          )}
          <div role="tabpanel" aria-label={TABS.find((x) => x.id === tab)?.label} className="mt-3 max-h-[52vh] overflow-y-auto pr-1">
            {tab === 'overview' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {countCard('Aktív hirdetés', extra.listings, 'összes aktív hirdetés', '/search', ShoppingBag)}
                  {countCard('Aktív aukció', extra.auctions, 'licitek', '/auctions', Gavel)}
                  {countCard('Aktív állás', extra.jobs, 'jóváhagyott, nem lejárt', '/jobs', Briefcase)}
                  {countCard('Termelő', extra.producers, 'helyi termelők', '/producers', Sprout)}
                </div>
                <div className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                  <p className="text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}>Teendő</p>
                  {attention.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {attention.map((a) => (
                        <button key={a.path} type="button" onClick={() => go(a.path)} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold text-white" style={{ background: BURGUNDY }}>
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
                    <button type="button" onClick={() => go('/admin')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: BURGUNDY, border: `1px solid ${BORDER}` }}>Admin</button>
                    <button type="button" onClick={() => go('/otletfal')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: INK, border: `1px solid ${BORDER}` }}>Ötletfal</button>
                    <button type="button" onClick={() => go('/create')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: INK, border: `1px solid ${BORDER}` }}>Hirdetés feladása</button>
                    <button type="button" onClick={() => setTab('functions')} className="min-h-[40px] rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: INK, border: `1px solid ${BORDER}` }}>Funkciólista ({doneCount}/{DEV_CHECK_ITEMS.length})</button>
                  </div>
                </div>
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
              </div>
            )}

            {tab === 'content' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[11px]" style={{ color: MUTED }}>
                    Élő darabszámok az adatbázisból. A „—” azt jelenti: most nem kérdezhető le (nem nulla).
                  {extraState === 'error' ? ' Egy vagy több szám lekérdezése sikertelen volt.' : ''}
                  </p>
                  <button type="button" onClick={refreshCounts} disabled={extraState === 'loading'} className="ml-auto flex min-h-[40px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold disabled:opacity-50" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
                    <RefreshCw className={`h-3.5 w-3.5 ${extraState === 'loading' ? 'animate-spin' : ''}`} /> Frissítés
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {countCard('Aktív hirdetés', extra.listings, 'összes aktív hirdetés', '/search', ShoppingBag)}
                  {countCard('Aktív aukció', extra.auctions, 'licitek', '/auctions', Gavel)}
                  {countCard('Aktív állás', extra.jobs, 'jóváhagyott, nem lejárt', '/jobs', Briefcase)}
                  {countCard('Termelő', extra.producers, 'profilok', '/producers', Sprout)}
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
                    <button key={target} type="button" onClick={() => go(target)} className="min-h-[44px] rounded-2xl p-3 text-left" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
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
                      <button type="button" onClick={() => go(r.internalPath!)} className="mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: CREAM, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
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
                <div className="rounded-2xl p-3" style={{ background: IVORY, border: `1px solid ${BORDER}` }}>
                  <p className="text-[12px] font-bold" style={{ color: INK, fontFamily: SERIF }}>
                    Rögzített arculat: elefántcsont · grafit · bordó
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed" style={{ color: MUTED }}>
                    A főoldal címe, mézes képe, logója és keresőszövege a jóváhagyott
                    referencia része, ezért nincs hozzájuk arculatválasztó vagy
                    hatástalan szerkesztőgomb. Helyben a bejelentő sáv szövege és a
                    lábléc bemutatkozása szerkeszthető; a többi élő beállítás a
                    weboldal-szerkesztőben van.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={devModeActive}
                    onClick={() => setDevModeActive(!devModeActive)}
                    className="flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold text-white"
                    style={{ background: BURGUNDY }}
                  >
                    {devModeActive ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    {devModeActive ? 'Helyszíni szerkesztés kikapcsolása' : 'Helyszíni szerkesztés bekapcsolása'}
                  </button>
                  <button type="button" onClick={() => setStudioOpen(true)} className="flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
                    <LayoutGrid className="h-3.5 w-3.5" /> Oldalszerkesztő fiók
                  </button>
                  {!onAdmin && (
                    <button type="button" onClick={() => go('/admin?tab=developer')} className="flex min-h-[44px] items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold" style={{ background: IVORY, color: BURGUNDY, border: `1px solid ${BORDER}` }}>
                      <Settings2 className="h-3.5 w-3.5" /> Teljes weboldal-szerkesztő
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <DevPageStudioDrawer open={studioOpen} onClose={() => setStudioOpen(false)} />
    </>
  );
}
