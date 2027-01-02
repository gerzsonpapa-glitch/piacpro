import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { formatPersonName } from '../lib/displayText';
import { Search, Menu, X, Plus, Tag, Gavel, Briefcase, Store, Leaf, MessageCircle, Bell, User, Heart, Shield, HelpCircle, LogOut, ChevronRight } from 'lucide-react';
import PiacLogo from './PiacLogo';
import { useState, useEffect, useRef, Suspense } from 'react';
import { lazyWithRetry } from '../lib/lazyWithRetry';
import ErrorBoundary from './ErrorBoundary';
import { supabase } from '../lib/supabase';
const DeveloperModeBar = lazyWithRetry(() => import('./DeveloperModeBar'));
import Footer from './Footer';
const FeedbackButton = lazyWithRetry(() => import('./FeedbackButton'));
const NotificationsPanel = lazyWithRetry(() => import('./NotificationsPanel'));
const PwaInstallPrompt = lazyWithRetry(() => import('./PwaInstallPrompt'));
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { isSiteDeveloper } from '../lib/developer';
import { canAdmin, canModerate } from '../lib/roles';
import { isImmersiveHomeVariant, normalizeHomeVariant } from '../lib/homeVariants';
import ZoneScreenBackdrop from './world/ZoneScreenBackdrop';
import { getZoneAssetForPath } from '../lib/zoneAssets';
import WorldEffects from './WorldEffects';
const InlineDevEditor = lazyWithRetry(() => import('./InlineDevEditor'));
import PiacEditable from './PiacEditable';
import PiacButton from './ui/PiacButton';
import WorldPageTransition from './world/WorldPageTransition';
import LiveActivityStrip from './world/LiveActivityStrip';
import SystemIdentityMenu from './world/SystemIdentityMenu';
import WorldMobileDock from './world/WorldMobileDock';
import HomeHeaderQuickNav from './world/HomeHeaderQuickNav';
import { getZoneForPath } from '../lib/worldZones';
import { canonicalAppPath } from '../lib/routes';
import { EMPTY_ADMIN_BADGE, OPEN_REPORT_STATUSES, adminBadgeBreakdown, adminBadgeTotal, type AdminBadgeSummary } from '../lib/adminBadge';
import { withTimeout } from '../lib/resilientQuery';
import { todayYesterdayBounds } from '../lib/adminOverview';
import { OPEN_ADMIN_FEEDBACK_STATUSES } from '../lib/adminFeedback';
import { ADMIN_SEEN_EVENT, readAdminSeen, unseenCount } from '../lib/adminSeen';

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, profile, unreadCount, notificationUnreadCount, signOut } = useAuth();
  const { navigate, path } = useRouter();
  const { config } = useSiteCustomization();
  const homeVariant = normalizeHomeVariant(config.home?.variant);
  const isHome = path === '/';
  // Ezeken az oldalakon saját, célzott kereső van: fejlécben nem duplikáljuk.
  const hasOwnSearch = isHome || ['/search','/auctions','/jobs','/producers','/helyi-vallalkozasok','/kozosseg','/admin'].includes(path) || path.startsWith('/helyi-vallalkozasok/') || path.startsWith('/admin/');
  const isImmersiveHome = isHome && isImmersiveHomeVariant(homeVariant);
  const activeZone = getZoneForPath(path);
  // Fejlesztői mód felirat csak tulajdonos/admin fejlesztői fióknak; látogatónak és sima felhasználónak sosem.
  const showDevStudio = !!user && profile?.id === user.id && canAdmin(profile) && isSiteDeveloper(user);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [adminBadge, setAdminBadge] = useState<AdminBadgeSummary>(EMPTY_ADMIN_BADGE);
  // Jelvény sorszám + hibaállapot: elavult válasz nem ír felül frissebbet,
  // lekérdezési hibánál nem hamis 0-t mutatunk, hanem „!” jelzést.
  const adminBadgeSeqRef = useRef(0);
  const [adminBadgeError, setAdminBadgeError] = useState(false);
  const pendingApps = adminBadgeTotal(adminBadge);
  const [scrolled, setScrolled] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const sectionNavRef = useRef<HTMLElement>(null);
  const [sectionNavFade, setSectionNavFade] = useState({ left: false, right: false });

  // Útvonalváltáskor a nyitott hamburger menü záruljon be,
  // különben az alsó navigációval lépve a menü eltakarja az új tartalmat.
  useEffect(() => {
    setMobileOpen(false);
    setMobileSearchOpen(false);
  }, [path]);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', fn, { passive: true });
    return () => window.removeEventListener('scroll', fn);
  }, []);

  // Mobil billentyűzet: visualViewport alapján jelezzük a CSS-nek, hogy
  // fejléc-, alsó- és lebegő elemek ne takarják a szerkesztett mezőt.
  useEffect(() => {
    const root = document.documentElement;
    const update = () => {
      const vv = window.visualViewport;
      const keyboardHeight = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      const keyboardOpen = window.innerWidth < 1024 && keyboardHeight > 120;
      root.dataset.keyboardOpen = keyboardOpen ? 'true' : 'false';
      root.style.setProperty('--piac-keyboard-height', `${keyboardHeight}px`);
      root.style.setProperty('--piac-visual-height', `${vv?.height ?? window.innerHeight}px`);
    };
    update();
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      delete root.dataset.keyboardOpen;
      root.style.removeProperty('--piac-keyboard-height');
      root.style.removeProperty('--piac-visual-height');
    };
  }, []);

  useEffect(() => {
    if (mobileSearchOpen) mobileSearchRef.current?.focus();
  }, [mobileSearchOpen]);

  // A ragadós fejléc valós magassága CSS-változóba: horgonyugrás és a
  // csevegőfej ez alapján nem csúszik a fejléc alá.
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty('--piac-sticky-header-h', `${el.offsetHeight}px`);
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    window.addEventListener('resize', update);
    return () => { ro?.disconnect(); window.removeEventListener('resize', update); };
  }, []);

  // Hamburger és rendszermenü ne nyíljon egymásra; Escape zár.
  useEffect(() => {
    const onIdentity = () => setMobileOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('piac:identity-menu-open', onIdentity);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('piac:identity-menu-open', onIdentity);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // Szekciónavigáció: görgetési pozíció megmarad oldalváltáskor,
  // a szélső áttűnés jelzi, ha van még tartalom oldalra.
  const updateSectionNavFade = () => {
    const el = sectionNavRef.current;
    if (!el) return;
    setSectionNavFade({
      left: el.scrollLeft > 4,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
    });
  };
  useEffect(() => {
    const el = sectionNavRef.current;
    if (!el) return;
    try {
      const saved = 0; // mindig bal szélről induljon, ne vágott menüvel
      if (saved > 0) el.scrollLeft = saved;
    } catch { /* tároló nélkül nincs visszaállítás */ }
    const active = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) {
      const left = active.offsetLeft;
      const right = left + active.offsetWidth;
      if (left < el.scrollLeft) el.scrollLeft = left - 8;
      else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = Math.max(0,left - 8);
    }
    updateSectionNavFade();
  }, [path]);

  const layoutUserId = user?.id;
  const layoutCanModerate = !!layoutUserId && profile?.id === layoutUserId && canModerate(profile);
  useEffect(() => {
    if (!layoutCanModerate) { adminBadgeSeqRef.current += 1; setAdminBadge(EMPTY_ADMIN_BADGE); setAdminBadgeError(false); return; }
    void fetchAdminBadge();
    let pendingTimer: ReturnType<typeof setTimeout> | null = null;
    const schedulePending = () => {
      if (pendingTimer) return;
      pendingTimer = setTimeout(() => { pendingTimer = null; void fetchAdminBadge(); }, 800);
    };
    // Minden forrás, ami a jelvényt mozgatja: új regisztráció, kérelem,
    // bejelentés, moderálandó tartalom, hiba/visszajelzés, mai hibák.
    let ch = supabase.channel('layout-admin-badge');
    for (const table of ['profiles', 'producer_applications', 'local_business_applications', 'reports', 'listings', 'jobs', 'job_seeker_ads', 'bug_reports', 'feedback', 'auth_failure_log', 'site_error_log']) {
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, schedulePending);
    }
    ch.subscribe();
    // Realtime nélkül is frissüljön: percenként és fókuszra visszatérve.
    const poll = setInterval(schedulePending, 60000);
    const onFocus = () => schedulePending();
    const onVisible = () => { if (document.visibilityState === 'visible') schedulePending(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    // Admin oldalon „Láttam” jelölés: jelvény azonnal csökkenjen.
    window.addEventListener(ADMIN_SEEN_EVENT, schedulePending);
    return () => {
      adminBadgeSeqRef.current += 1;
      if (pendingTimer) clearTimeout(pendingTimer);
      clearInterval(poll);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(ADMIN_SEEN_EVENT, schedulePending);
      supabase.removeChannel(ch);
    };
  }, [layoutCanModerate]);

  async function fetchAdminBadge() {
    const seq = ++adminBadgeSeqRef.current;
    const { todayStart } = todayYesterdayBounds();
    let anyError = false;
    const countOf = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
      try {
        const { count, error } = await withTimeout(query, 12_000, { count: null, error: { message: 'timeout' } });
        if (error) { anyError = true; return null; }
        return count ?? 0;
      } catch { anyError = true; return null; }
    };
    const head = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });
    // Információs tétel (mai regisztráció, regisztrációs hiba): azonosító
    // kell, hogy a „Láttam” jelölés levonódjon a jelvényből.
    const unseenIds = async (table: string, type: 'registration' | 'auth_failure') => {
      try {
        const { data, error } = await withTimeout<{ data: { id: string }[] | null; error: unknown }>(
          supabase.from(table).select('id').gte('created_at', todayStart).limit(5000),
          12_000, { data: null, error: { message: 'timeout' } },
        );
        if (error || !data) { anyError = true; return null; }
        return unseenCount(readAdminSeen(layoutUserId), type, data.map((r: { id: string }) => r.id));
      } catch { anyError = true; return null; }
    };
    const [todayRegistrations, pendingProducerApps, pendingBusinessApps, openReports,
      pendingListings, pendingJobs, pendingSeekers, pendingUrgency, pendingBugs, pendingFeedbackItems,
      todayAuthFailures, todaySiteErrors] = await Promise.all([
      unseenIds('profiles', 'registration'),
      countOf(head('producer_applications').eq('status', 'pending')),
      countOf(head('local_business_applications').eq('status', 'pending')),
      countOf(head('reports').in('status', [...OPEN_REPORT_STATUSES])),
      countOf(head('listings').eq('moderation_status', 'pending').neq('status', 'deleted')),
      countOf(head('jobs').eq('moderation_status', 'pending')),
      countOf(head('job_seeker_ads').eq('moderation_status', 'pending')),
      // Ugyanaz a moderációs definíció, mint az Admin oldalon (sürgősségi kérelmek is).
      countOf(head('listings').eq('listing_type', 'help').eq('help_urgency_status', 'pending').eq('status', 'active')),
      countOf(head('bug_reports').in('status', [...OPEN_ADMIN_FEEDBACK_STATUSES])),
      countOf(head('feedback').in('status', [...OPEN_ADMIN_FEEDBACK_STATUSES])),
      unseenIds('auth_failure_log', 'auth_failure'),
      (async () => {
        const open = await countOf(head('site_error_log').eq('status', 'open').gte('created_at', todayStart));
        return open ?? countOf(head('site_error_log').gte('created_at', todayStart));
      })(),
    ]);
    if (seq !== adminBadgeSeqRef.current) return;
    setAdminBadgeError(anyError);
    // Hibás részszámlálónál a korábbi érték marad (nem hamis 0).
    setAdminBadge((prev) => ({
      todayRegistrations: todayRegistrations ?? prev.todayRegistrations,
      pendingProducerApps: pendingProducerApps ?? prev.pendingProducerApps,
      pendingBusinessApps: pendingBusinessApps ?? prev.pendingBusinessApps,
      openReports: openReports ?? prev.openReports,
      pendingModeration: pendingListings === null && pendingJobs === null && pendingSeekers === null && pendingUrgency === null
        ? prev.pendingModeration
        : (pendingListings ?? 0) + (pendingJobs ?? 0) + (pendingSeekers ?? 0) + (pendingUrgency ?? 0),
      pendingFeedback: pendingBugs === null && pendingFeedbackItems === null
        ? prev.pendingFeedback
        : (pendingBugs ?? 0) + (pendingFeedbackItems ?? 0),
      todayAuthFailures: todayAuthFailures ?? prev.todayAuthFailures,
      todaySiteErrors: todaySiteErrors ?? prev.todaySiteErrors,
    }));
  }

  const navTransparent = (isHome && !scrolled) || isImmersiveHome;
  const hideChrome = path === '/login' || path === '/register' || path === '/onboarding' || path === '/reset-password';
  // Admin felületen a lebegő gombok (hiba/ötlet, értesítés, PWA) a füleket
  // és műveleteket takarták; ott saját hibajelentés/visszajelzés fül van.
  const hideFloating = hideChrome || path === '/admin' || path.startsWith('/admin/');
  const zoneAsset = hideChrome ? null : getZoneAssetForPath(path);
  const showZoneScreen = false;
  const showInlineQuickNav = user && !hideChrome;
  const wideNavCenter = isHome || showInlineQuickNav;

  const mainSections = [
    { label: 'Hirdetések', path: '/search', Icon: Tag, match: path === '/search' || path.startsWith('/listing/') },
    { label: 'Állások', path: '/jobs', Icon: Briefcase, match: path === '/jobs' || path.startsWith('/jobs/') },
    { label: 'Helyi vállalkozások', path: '/helyi-vallalkozasok', Icon: Store, match: path === '/helyi-vallalkozasok' || path.startsWith('/helyi-vallalkozasok/') },
    { label: 'Termelők', path: '/producers', Icon: Leaf, match: path === '/producers' || path.startsWith('/producers/') || path.startsWith('/producer/') },
    { label: 'Aukciók', path: '/auctions', Icon: Gavel, match: path === '/auctions' || path.startsWith('/auctions/') },
    { label: 'Ötletfal', path: '/otletfal', Icon: MessageCircle, match: path === '/otletfal' },
  ];

  // Mobil hamburger: csak fiók- és segítségfunkciók. A fő területek már
  // a fejléc egysoros szekciónavigációjában ott vannak, nem ismételjük őket.
  const mobileMenuItems = [
    ...(user ? [
      { label: 'Profilom és beállítások', path: `/profile/${user.id}`, Icon: User, badge: 0 },
      { label: 'Kedvenceim', path: '/favorites', Icon: Heart, badge: 0 },
    ] : []),
    { label: 'Hirdetés feladása', path: '/create', Icon: Plus, badge: 0 },
    ...(layoutCanModerate ? [{ label: 'Admin vezérlő', path: '/admin', Icon: Shield, badge: pendingApps }] : []),
    { label: 'Aukciók', path: '/auctions', Icon: Gavel, badge: 0 },
    { label: 'Ötletfal', path: '/otletfal', Icon: MessageCircle, badge: 0 },
    { label: 'Hogyan működik?', path: '/hogyan-mukodik', Icon: HelpCircle, badge: 0 },
    { label: 'Biztonság és segítség', path: '/biztonsag', Icon: Shield, badge: 0 },
  ];

  function goMobileMenu(target: string) {
    navigate(target);
    setMobileOpen(false);
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    navigate(searchQ.trim() ? `/search?q=${encodeURIComponent(searchQ.trim())}` : '/search');
  }

  return (
    <div className="min-h-screen relative overflow-x-clip" style={{ background: '#f7f1e7' }} data-world-zone={activeZone?.id ?? 'hub'}>
      <a
        href="#piac-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-full focus:bg-[#7a1f2b] focus:px-5 focus:py-3 focus:text-sm focus:font-bold focus:text-white"
      >
        Ugrás a tartalomra
      </a>

      
      
      {showZoneScreen && zoneAsset && !isHome && (
        <ZoneScreenBackdrop asset={zoneAsset} dimmed />
      )}
      <WorldEffects isHome={isHome && !isImmersiveHome} />
      

      {/* Ambient glow — nem a főoldalon (tiszta városkép) */}
      {!isHome && !config.world.floatingOrbs && (
        <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
          <div className="absolute -top-20 left-[10%] w-[800px] h-[500px] rounded-full blur-[180px]" style={{ background: 'rgba(122,31,43,0.035)', transform: 'rotate(-15deg)' }} />
          <div className="absolute top-[30%] right-[5%] w-[600px] h-[400px] rounded-full blur-[160px]" style={{ background: 'rgba(155,34,38,0.025)' }} />
        </div>
      )}

      {/* ── NAVBAR ───────────────────────────────────────────────── */}
      <header ref={headerRef} className="piac-mobile-header sticky top-0 z-40 pt-[env(safe-area-inset-top,0px)] transition-shadow duration-200"
        style={{
          // Tömör elefántcsont: görgetett tartalom nem üt át a fejlécen.
          background: '#f7f1e7',
          borderBottom: '1px solid #e3d5bd',
          boxShadow: navTransparent ? 'none' : '0 8px 30px rgba(90,60,30,.08)',
        }}>
        {!navTransparent && (
          <div className="absolute top-0 left-0 right-0 h-[1px]"
            style={{ background: 'linear-gradient(90deg, transparent 0%, rgba(122,31,43,0.45) 30%, rgba(122,31,43,0.8) 50%, rgba(122,31,43,0.45) 70%, transparent 100%)' }} />
        )}
        <div className="piac-header-inner w-full px-3 sm:px-4 lg:px-10 xl:px-14 2xl:px-20">
        <div className="piac-header-row flex flex-nowrap items-center gap-1.5 sm:gap-3 lg:gap-4 min-h-[48px] h-auto py-1 lg:py-1 min-w-0 w-full">

          {/* Logo */}
          <button type="button" onClick={() => navigate('/')} aria-label="PiacPro főoldal" className="piac-header-logo-button flex min-h-[44px] items-center rounded-xl hover:opacity-90 transition-opacity flex-shrink-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
            <PiacLogo className="h-auto w-[82px] max-w-[24vw] sm:w-[96px] sm:max-w-[96px] lg:w-[104px] lg:max-w-[104px]" />
          </button>

          {/* Kereső + gyors linkek — egy sor, mint a főoldalon */}
          <div className={`flex-1 min-w-0 mx-1 sm:mx-2 lg:mx-0 items-center gap-2 lg:gap-4 ${isHome ? 'hidden lg:flex' : wideNavCenter ? 'hidden md:flex' : 'max-w-md lg:max-w-none hidden md:flex'}`}>
            {!hasOwnSearch && (
            <form role="search" onSubmit={handleSearch} className={`min-w-0 hidden md:block ${wideNavCenter ? 'flex-1 max-w-sm lg:max-w-none lg:min-w-[220px]' : 'w-full'}`}>
              <div className={`relative flex items-center rounded-2xl overflow-hidden transition-colors duration-200 piac-nav-search ${isHome ? 'piac-nav-search-hero flex' : 'piac-nav-search-compact'}`}
                style={{
                  background: '#fffdf8',
                  border: '1px solid #e3d5bd',
                  backdropFilter: 'blur(24px)',
                }}>
                <Search aria-hidden="true" className={`absolute text-[#6b5f52] pointer-events-none ${isHome ? 'left-3 sm:left-4 w-4 h-4' : 'left-2.5 w-3.5 h-3.5'}`} />
                <input
                  type="text"
                  value={searchQ}
                  onChange={e => setSearchQ(e.target.value)}
                  placeholder={isHome ? 'Mit keresel? Pl. kerámia, asztal, állás, méz…' : 'Keresés a hirdetések között…'}
                  aria-label="Keresés a hirdetések között"
                  data-piac-edit="nav.searchPlaceholder"
                  className={`w-full min-h-[44px] bg-transparent placeholder-[#6b5f52] focus:outline-none min-w-0 ${isHome ? 'pl-9 sm:pl-11 pr-24 sm:pr-28 py-2 sm:py-3 text-sm' : 'pl-8 pr-24 py-2 text-sm'}`} style={{ color: '#211d1a', border: 'none' }}
                />
                <button
                    type="submit"
                    className="piac-btn-burgundy absolute right-1.5 sm:right-2 top-1/2 min-h-[44px] -translate-y-1/2 gap-1.5 px-5 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-[0_8px_20px_rgba(122,31,43,0.35)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                    style={{ background: 'linear-gradient(150deg,#93303f,#6d1a26)' }}
                    aria-label="Keresés indítása"
                  >
                    <Search aria-hidden="true" className="h-4 w-4" />
                    Keresés
                </button>
              </div>
            </form>
            )}
            {showInlineQuickNav && <HomeHeaderQuickNav />}
          </div>

          {/* Rendszer menü */}
          <div className="piac-header-actions flex items-center gap-1 sm:gap-2 ml-auto flex-shrink-0">
            {!hideChrome && layoutCanModerate && (
              <button type="button" onClick={() => navigate('/admin')}
                aria-current={path === '/admin' || path.startsWith('/admin/') ? 'page' : undefined}
                aria-label={adminBadgeError ? `Admin vezérlő, a jelvény frissítése nem sikerült${pendingApps > 0 ? `, legutóbb összesen ${pendingApps}` : ''}` : pendingApps > 0 ? `Admin vezérlő, összesen ${pendingApps}: ${adminBadgeBreakdown(adminBadge).join(', ')}` : 'Admin vezérlő, nincs új teendő'}
                title={adminBadgeError ? 'A jelvény frissítése nem sikerült' : pendingApps > 0 ? adminBadgeBreakdown(adminBadge).join(' · ') : 'Admin vezérlő'}
                className="relative hidden md:inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[14px] px-2.5 py-2 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] sm:px-3"
                style={{ color: path === '/admin' || path.startsWith('/admin/') ? '#ffffff' : '#7a1f2b', background: path === '/admin' || path.startsWith('/admin/') ? '#7a1f2b' : '#fffaf0', border: '1px solid #e3d5bd' }}>
                <Shield aria-hidden="true" className="h-5 w-5" />
                <span className="hidden lg:inline">Admin</span>
                {(pendingApps > 0 || adminBadgeError) && (
                  <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7a1f2b] px-1 text-[10px] font-black text-white ring-2 ring-[#f7f1e7]">
                    {pendingApps > 99 ? '99+' : pendingApps > 0 ? pendingApps : '!'}
                  </span>
                )}
              </button>
            )}
            {!hideChrome && (
              <>
                <button type="button" onClick={() => navigate(user ? '/messages' : '/login')}
                  aria-current={path.startsWith('/messages') || path.startsWith('/chat') ? 'page' : undefined}
                  aria-label={unreadCount > 0 ? `Üzenetek, ${unreadCount} olvasatlan` : 'Üzenetek'}
                  className="relative hidden min-h-[44px] shrink-0 whitespace-nowrap md:inline-flex items-center gap-2 rounded-[14px] text-sm font-semibold px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                  style={{ color: path.startsWith('/messages') || path.startsWith('/chat') ? '#ffffff' : '#211d1a', background: path.startsWith('/messages') || path.startsWith('/chat') ? '#7a1f2b' : '#fffaf0', border: '1px solid #d8c49c', boxShadow: 'none' }}>
                  <MessageCircle aria-hidden="true" className="w-5 h-5" style={{ color: path.startsWith('/messages') || path.startsWith('/chat') ? '#ffffff' : '#7a1f2b' }} /> Üzenetek
                  {unreadCount > 0 && (
                    <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7a1f2b] px-1 text-[10px] font-black text-white">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>
                <button type="button" onClick={() => navigate('/create')}
                  className="piac-btn-burgundy hidden min-h-[44px] shrink-0 whitespace-nowrap sm:inline-flex items-center gap-1.5 rounded-[14px] px-5 py-2.5 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                  style={{ background: '#7a1f2b' }}>
                  <Plus aria-hidden="true" className="w-4 h-4" /> Hirdetés feladása
                </button>
              </>
            )}
            {!hideChrome && (
              <>
                <button type="button" onClick={() => hasOwnSearch ? navigate('/search') : setMobileSearchOpen((open) => !open)}
                  aria-label={mobileSearchOpen ? 'Kereső bezárása' : 'Kereső megnyitása'} aria-expanded={!hasOwnSearch ? mobileSearchOpen : undefined}
                  className="piac-header-icon-button relative inline-flex max-[359px]:hidden min-h-[40px] min-w-[36px] shrink-0 items-center justify-center rounded-xl text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] lg:hidden">
                  <Search aria-hidden="true" className="h-5 w-5" />
                </button>
                {user && (
                  <button type="button" onClick={() => navigate('/messages')}
                    aria-label={unreadCount > 0 ? `Üzenetek, ${unreadCount} olvasatlan` : 'Üzenetek'}
                    className="relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] md:hidden">
                    <MessageCircle aria-hidden="true" className="h-5 w-5" />
                    {unreadCount > 0 && <span aria-hidden="true" className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7a1f2b] px-1 text-[10px] font-black text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>}
                  </button>
                )}
              </>
            )}
            {user && <button type="button" onClick={() => navigate('/notifications')} aria-label={notificationUnreadCount > 0 ? `Értesítések, ${notificationUnreadCount} olvasatlan` : 'Értesítések'} className="relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] text-[#7a1f2b] border border-[#e3d5bd] bg-[#fffaf0]"><Bell className="h-5 w-5"/>{notificationUnreadCount > 0 && <span aria-hidden="true" className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7a1f2b] px-1 text-[10px] font-black text-white">{notificationUnreadCount > 9 ? '9+' : notificationUnreadCount}</span>}</button>}
            {user ? (
              <SystemIdentityMenu />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/hogyan-mukodik')}
                  className="hidden min-h-[44px] md:inline-flex items-center rounded-xl text-xs font-semibold text-[#5c5145] hover:text-[#7a1f2b] transition-colors px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                >
                  Hogyan működik?
                </button>
                <PiacButton variant="outline" size="sm" className="hidden min-h-[44px] sm:inline-flex" onClick={() => navigate('/register')}>
                  Regisztráció
                </PiacButton>
                <PiacButton variant="primary" size="sm" className="hidden min-h-[44px] sm:inline-flex" onClick={() => navigate('/login')}>
                  Bejelentkezés
                </PiacButton>
                <PiacButton variant="outline" size="sm" className="piac-header-auth-button sm:hidden px-2 min-h-[40px]" onClick={() => navigate('/register')} aria-label="Regisztráció">
                  Reg.
                </PiacButton>
                <PiacButton variant="primary" size="sm" className="piac-header-auth-button sm:hidden px-2 min-h-[40px]" onClick={() => navigate('/login')} aria-label="Bejelentkezés">
                  Belépés
                </PiacButton>
              </>
            )}

            {!hideChrome && (
              <button type="button" onClick={() => { const next = !mobileOpen; setMobileOpen(next); if (next) window.dispatchEvent(new CustomEvent('piac:hamburger-open')); }} className="piac-header-icon-button min-h-[40px] min-w-[36px] p-2 rounded-xl hover:bg-[#f3e7cf] transition-all flex-shrink-0 md:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]" aria-label={mobileOpen ? 'Menü bezárása' : 'Menü megnyitása'} aria-expanded={mobileOpen} aria-controls="piac-mobile-menu">
                {mobileOpen ? <X aria-hidden="true" className="w-5 h-5 text-[#211d1a]" /> : <Menu aria-hidden="true" className="w-5 h-5 text-[#211d1a]" />}
              </button>
            )}
          </div>
        </div>
        </div>

        {/* Mobilon nincs külön Főoldal/Profilom/Üzenetek sor: logó, profil-
            ikon, üzenetikon és alsó navigáció adja ugyanezt duplikáció nélkül. */}

        {/* Ikonos fő navigáció — md-től a fejléc alsó sora. Mobilon az alsó
            dokk adja ugyanezt, duplikáció nélkül, így az első tartalom feljebb kerül. */}
        {!hideChrome && (
          <div className="piac-section-nav-wrap hidden md:block" data-can-scroll-left={sectionNavFade.left} data-can-scroll-right={sectionNavFade.right}>
          <nav ref={sectionNavRef} aria-label="Fő területek"
            onScroll={() => {
              updateSectionNavFade();
              try { sessionStorage.setItem('piac-section-nav-scroll', String(sectionNavRef.current?.scrollLeft ?? 0)); } catch { /* nem kritikus */ }
            }}
            className="piac-section-nav flex w-full flex-nowrap items-center gap-x-0 overflow-x-auto overscroll-x-contain px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-4 lg:px-10 xl:px-14 2xl:px-20">
            {mainSections.map((item, i) => (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path)}
                aria-current={item.match ? 'page' : undefined}
                className="inline-flex min-h-[44px] lg:min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap text-[13px] lg:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] sm:gap-2 sm:text-[15px]"
                style={{
                  color: item.match ? '#ffffff' : '#211d1a',
                  fontWeight: item.match ? 700 : 500,
                  background: item.match ? '#7a1f2b' : 'transparent',
                  padding: '0.35rem 0.7rem',
                  border: 'none',
                  borderRight: i < mainSections.length - 1 ? '1px solid #e3d5bd' : 'none',
                  borderRadius: 14,
                  boxShadow: 'none',
                }}
              >
                <item.Icon aria-hidden="true" className="h-4 w-4 lg:h-[18px] lg:w-[18px]" style={{ color: item.match ? '#ffffff' : '#7a1f2b' }} />
                {item.label}
              </button>
            ))}
            <span className="ml-auto hidden shrink-0 items-center gap-3 whitespace-nowrap text-sm font-semibold xl:inline-flex" style={{ color: '#5c5145' }}>Magyar piac. Minőség. Közösség.</span>
          </nav>
          </div>
        )}

        {/* Mobil kereső — nem a főoldalon */}
        {!hasOwnSearch && mobileSearchOpen && (
        <div className="piac-mobile-search md:hidden px-3 pb-2">
          <form role="search" onSubmit={handleSearch} className="relative flex items-center rounded-xl"
            style={{ background: '#fffdf8', border: '1px solid #e3d5bd' }}>
            <Search aria-hidden="true" className="absolute left-2.5 w-3.5 h-3.5 text-[#6b5f52] pointer-events-none" />
            <input ref={mobileSearchRef} type="text" inputMode="search" enterKeyHint="search" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMobileSearchOpen(false); } }} value={searchQ} onChange={e => setSearchQ(e.target.value)}
              placeholder="Keresés…" aria-label="Keresés a hirdetések között" className="w-full min-w-0 min-h-[44px] bg-transparent pl-8 pr-3 py-2 text-base text-[#211d1a] placeholder-[#6b5f52] focus:outline-none" style={{ border: 'none' }} />
          </form>
        </div>
        )}

        {/* Kompakt mobil fiókmenü: fő területek duplikációja nélkül */}
        {mobileOpen && !hideChrome && (
          <div id="piac-mobile-menu" className="absolute left-0 right-0 top-full z-40 border-t shadow-xl max-h-[min(85dvh,640px)] overflow-y-auto overscroll-contain md:hidden"
            style={{ background: '#f7f1e7', borderTopColor: '#e3d5bd' }}>
            <nav aria-label="Mobil menü" className="mx-auto max-w-lg p-3">
              {user && (
                <div className="px-3 pb-2 pt-1">
                  <p className="truncate text-sm font-bold text-[#211d1a]">{formatPersonName(profile?.full_name) || profile?.username || 'PiacPro fiók'}</p>
                  {user.email && <p className="truncate text-xs text-[#6b5f52]">{user.email}</p>}
                </div>
              )}
              <div className="overflow-hidden rounded-2xl border border-[#e3d5bd] bg-[#fffdf8]">
                {mobileMenuItems.map((item, index) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => goMobileMenu(item.path)}
                    className={`flex min-h-[48px] w-full items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold text-[#211d1a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a1f2b] ${index > 0 ? 'border-t border-[#eee2cc]' : ''}`}
                  >
                    <item.Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-[#7a1f2b]" />
                    <span className="min-w-0 flex-1">{item.label}</span>
                    {item.badge > 0 && (
                      <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7a1f2b] px-1 text-[10px] font-black text-white">
                        {item.badge > 9 ? '9+' : item.badge}
                      </span>
                    )}
                    <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[#8a7a63]" />
                  </button>
                ))}
              </div>
              {user ? (
                <button
                  type="button"
                  onClick={() => { setMobileOpen(false); void signOut(); }}
                  className="mt-2 flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] px-4 py-2.5 text-left text-sm font-semibold text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                >
                  <LogOut aria-hidden="true" className="h-5 w-5 shrink-0" />
                  Kilépés
                </button>
              ) : (
                <div className="mt-3 flex gap-2">
                  <PiacButton variant="primary" size="md" className="min-h-[48px] flex-1" onClick={() => goMobileMenu('/register')}>
                    Regisztráció
                  </PiacButton>
                  <PiacButton variant="outline" size="md" className="min-h-[48px] flex-1" onClick={() => goMobileMenu('/login')}>
                    Bejelentkezés
                  </PiacButton>
                </div>
              )}
            </nav>
          </div>
        )}
      </header>

      {showDevStudio && !hideChrome && <ErrorBoundary fallback={null}><Suspense fallback={null}><DeveloperModeBar /></Suspense></ErrorBoundary>}


      {!isHome && path !== '/login' && path !== '/register' && <div className="hidden lg:block"><LiveActivityStrip /></div>}

      {config.announcement.enabled && config.announcement.text && (
        <div
          className="relative z-40 text-center text-sm font-medium px-4 py-2.5"
          style={{
            background: config.announcement.background,
            color: config.announcement.textColor,
            borderBottom: '1px solid #e3d5bd',
          }}
        >
          {config.announcement.link && !config.announcement.link.startsWith('//') && (config.announcement.link.startsWith('/') || /^https?:\/\//i.test(config.announcement.link)) ? (
            <a href={config.announcement.link.startsWith('/') ? canonicalAppPath(config.announcement.link) : config.announcement.link} className="inline-flex min-h-[44px] items-center px-2 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
              <PiacEditable editKey="announcement.text" as="span">{config.announcement.text}</PiacEditable>
            </a>
          ) : (
            <PiacEditable editKey="announcement.text" as="span">{config.announcement.text}</PiacEditable>
          )}
        </div>
      )}

      {config.maintenance.enabled && config.maintenance.message && (
        <div className="relative z-40 bg-[#f3e7cf] border-b border-[#e3d5bd] px-4 py-2 text-center text-xs font-semibold text-[#5f1620]" role="status">
          {config.maintenance.message}
        </div>
      )}

      {/* Main */}
      <main
        id="piac-main"
        tabIndex={-1}
        className={`relative z-10 focus:outline-none ${isHome ? 'world-home-main pb-0' : 'py-0 pb-[calc(10rem+env(safe-area-inset-bottom,0px))] md:pb-24 lg:pb-10'} ${!isHome ? 'piac-page-shell world-page-shell' : ''} ${isImmersiveHome ? 'immersive-home-main' : ''}`}
        data-zone={activeZone?.id}
      >
        <div className={!isHome ? 'piac-page-content' : ''}>
          <WorldPageTransition path={path}>{children}</WorldPageTransition>
        </div>
      </main>

      {!(isHome && isImmersiveHome) && (
        <div className={`${isHome ? 'home-footer-wrap ' : ''}pb-[calc(7rem+env(safe-area-inset-bottom,0px))] sm:pb-24 lg:pb-0`}>
          <Footer />
        </div>
      )}

      {!hideChrome && !(isHome && isImmersiveHome) && <WorldMobileDock onOpenSecondary={() => undefined} />}

      {showDevStudio && <ErrorBoundary fallback={null}><Suspense fallback={null}><InlineDevEditor /></Suspense></ErrorBoundary>}
          {!hideFloating && <ErrorBoundary fallback={null}><Suspense fallback={null}><FeedbackButton /></Suspense></ErrorBoundary>}
      {!hideFloating && <ErrorBoundary fallback={null}><Suspense fallback={null}><NotificationsPanel /></Suspense></ErrorBoundary>}
      {!hideFloating && <ErrorBoundary fallback={null}><Suspense fallback={null}><PwaInstallPrompt /></Suspense></ErrorBoundary>}
    </div>
  );
}
