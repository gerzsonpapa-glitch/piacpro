import { Suspense, useEffect, useRef, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { SiteCustomizationProvider } from './contexts/SiteCustomizationContext';
import { Link, RouterContext, useRouterProvider, useRouter } from './lib/router';
import { isKnownAppPath } from './lib/routes';
import { SEO_PAGES, seoForRouteWithoutOwnMeta, useSEO, type SEOOptions } from './lib/seo';
import Layout from './components/Layout';
import { supabase } from './lib/supabase';
import ErrorBoundary from './components/ErrorBoundary';
import { lazyWithRetry } from './lib/lazyWithRetry';
import { registerRouteLoader, prefetchMainRoutesIdle } from './lib/routePrefetch';
import PiacLogo from './components/PiacLogo';
import { LiveWorldStatsProvider } from './contexts/LiveWorldStatsContext';
import { recordSiteVisit } from './lib/siteVisitors';

// A chat-lebegőgomb nem kell az első festéshez: külön chunk, üres fallbackkel.
const loadChatWidget = () => import('./components/ChatWidget');
const ChatWidget = lazyWithRetry(loadChatWidget);
const loadIdeaWallPage = () => import('./pages/IdeaWallPage');
const IdeaWallPage = lazyWithRetry(loadIdeaWallPage);
const loadHomePage = () => import('./pages/HomePage');
const HomePage = lazyWithRetry(loadHomePage);
const loadLoginPage = () => import('./pages/LoginPage');
const LoginPage = lazyWithRetry(loadLoginPage);
const loadRegisterPage = () => import('./pages/RegisterPage');
const RegisterPage = lazyWithRetry(loadRegisterPage);
const loadCreateListingPage = () => import('./pages/CreateListingPage');
const CreateListingPage = lazyWithRetry(loadCreateListingPage);
const loadListingDetailPage = () => import('./pages/ListingDetailPage');
const ListingDetailPage = lazyWithRetry(loadListingDetailPage);
const loadSearchPage = () => import('./pages/SearchPage');
const SearchPage = lazyWithRetry(loadSearchPage);
const loadProfilePage = () => import('./pages/ProfilePage');
const ProfilePage = lazyWithRetry(loadProfilePage);
const loadFavoritesPage = () => import('./pages/FavoritesPage');
const FavoritesPage = lazyWithRetry(loadFavoritesPage);
const loadMessagesPage = () => import('./pages/MessagesPage');
const MessagesPage = lazyWithRetry(loadMessagesPage);
const NotificationsPage = lazyWithRetry(() => import('./pages/NotificationsPage'));
const SettingsPage = lazyWithRetry(() => import('./pages/SettingsPage'));
const loadAuctionsPage = () => import('./pages/AuctionsPage');
const AuctionsPage = lazyWithRetry(loadAuctionsPage);
const loadAuctionDetailPage = () => import('./pages/AuctionDetailPage');
const AuctionDetailPage = lazyWithRetry(loadAuctionDetailPage);
const loadCreateAuctionPage = () => import('./pages/CreateAuctionPage');
const CreateAuctionPage = lazyWithRetry(loadCreateAuctionPage);
const loadEditListingPage = () => import('./pages/EditListingPage');
const EditListingPage = lazyWithRetry(loadEditListingPage);
const loadCheckoutPage = () => import('./pages/CheckoutPage');
const CheckoutPage = lazyWithRetry(loadCheckoutPage);
const loadAdminPage = () => import('./pages/AdminPage');
const AdminPage = lazyWithRetry(loadAdminPage);
const loadRulesPage = () => import('./pages/RulesPage');
const RulesPage = lazyWithRetry(loadRulesPage);
const loadJobsPage = () => import('./pages/JobsPage');
const JobsPage = lazyWithRetry(loadJobsPage);
const loadProducersPage = () => import('./pages/ProducersPage');
const ProducersPage = lazyWithRetry(loadProducersPage);
const loadProducerProfilePage = () => import('./pages/ProducerProfilePage');
const ProducerProfilePage = lazyWithRetry(loadProducerProfilePage);
const loadProducerSetupPage = () => import('./pages/ProducerSetupPage');
const ProducerSetupPage = lazyWithRetry(loadProducerSetupPage);
const loadLocalBusinessesPage = () => import('./pages/LocalBusinessesPage');
const LocalBusinessesPage = lazyWithRetry(loadLocalBusinessesPage);
const loadBusinessProfilePage = () => import('./pages/BusinessProfilePage');
const BusinessProfilePage = lazyWithRetry(loadBusinessProfilePage);
const loadBusinessSetupPage = () => import('./pages/BusinessSetupPage');
const BusinessSetupPage = lazyWithRetry(loadBusinessSetupPage);
const loadBusinessHubPage = () => import('./pages/BusinessHubPage');
const BusinessHubPage = lazyWithRetry(loadBusinessHubPage);
const loadHowItWorksPage = () => import('./pages/HowItWorksPage');
const HowItWorksPage = lazyWithRetry(loadHowItWorksPage);
const loadSafetyPage = () => import('./pages/SafetyPage');
const SafetyPage = lazyWithRetry(loadSafetyPage);
const loadOnboardingPage = () => import('./pages/OnboardingPage');
const OnboardingPage = lazyWithRetry(loadOnboardingPage);
const loadResetPasswordPage = () => import('./pages/ResetPasswordPage');
const ResetPasswordPage = lazyWithRetry(loadResetPasswordPage);

// Útvonal-előtöltés: linkre mutatva/érintésre és üresjáratban a chunk
// már kattintás előtt betöltődik (routePrefetch.ts).
registerRouteLoader('/', loadHomePage);
registerRouteLoader('/search', loadSearchPage);
registerRouteLoader('/listing', loadListingDetailPage);
registerRouteLoader('/auctions', loadAuctionsPage);
registerRouteLoader('/auction', loadAuctionDetailPage);
registerRouteLoader('/jobs', loadJobsPage);
registerRouteLoader('/producers', loadProducersPage);
registerRouteLoader('/helyi-vallalkozasok', loadLocalBusinessesPage);
registerRouteLoader('/otletfal', loadIdeaWallPage);
registerRouteLoader('/messages', loadMessagesPage);
registerRouteLoader('/chat', loadMessagesPage);
registerRouteLoader('/profile', loadProfilePage);
registerRouteLoader('/favorites', loadFavoritesPage);
registerRouteLoader('/create', loadCreateListingPage);
registerRouteLoader('/login', loadLoginPage);
registerRouteLoader('/register', loadRegisterPage);
registerRouteLoader('/hogyan-mukodik', loadHowItWorksPage);
registerRouteLoader('/admin', loadAdminPage);

function RedirectTo({ to }: { to: string }) {
  const { navigate } = useRouter();
  // A régi/rejtett útvonal keresőben ne szerepeljen, és az átirányítás
  // ne kerüljön az előzményekbe (különben a „vissza” gomb visszadobna ide).
  useSEO({ ...SEO_PAGES.redirect, path: window.location.pathname });
  useEffect(() => { navigate(to, { replace: true }); }, [navigate, to]);
  return <PageLoader />;
}

/** Azon oldalak cím/meta beállítása, amelyek maguk nem hívnak useSEO-t. */
function RouteSEO({ config }: { config: SEOOptions }) {
  useSEO(config);
  return null;
}
function PiacAIRedirect() { return <RedirectTo to="/" />; }
function ShopSlugRedirect() {
  const { params, search } = useRouter();
  const target = params.slug
    ? `/helyi-vallalkozasok/${encodeURIComponent(params.slug)}`
    : '/helyi-vallalkozasok';
  return <RedirectTo to={`${target}${search}`} />;
}

function PageLoader() {
  // Azonnali váz spinner helyett: lapozáskor rögtön látszik az oldal
  // szerkezete, nem üres képernyő pörög (dizájn színei változatlanok).
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8" role="status" aria-live="polite" aria-label="Oldal betöltése">
      <div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] px-5 py-6 text-center shadow-[0_14px_36px_rgba(90,60,30,0.08)]">
        <p className="font-serif text-xl font-bold text-[#211d1a]">Oldal betöltése…</p>
        <p className="mt-1 text-sm text-[#6b5f52]">Egy pillanat, a tartalom érkezik.</p>
        <div className="mx-auto mt-5 h-2 max-w-sm overflow-hidden rounded-full bg-[#f3e7cf]" aria-hidden="true">
          <div className="h-full w-1/2 animate-pulse rounded-full bg-[#7a1f2b]" />
        </div>
      </div>
    </div>
  );
}

function JobDetailRedirect() {
  const { params, search } = useRouter();
  const target = params.id ? `/jobs/${encodeURIComponent(params.id)}` : '/jobs';
  return <RedirectTo to={`${target}${search}`} />;
}

function JobCreateRedirect() {
  return <RedirectTo to="/jobs?create=1" />;
}

function NotFoundPage() {
  useSEO({ ...SEO_PAGES.notFound, path: window.location.pathname });
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <div className="flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
      <p className="mt-4 text-xs font-semibold uppercase tracking-[.22em] text-[#7a1f2b]" aria-hidden="true">404</p>
      <h1 className="mt-3 text-3xl font-bold text-[#211d1a]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>Ez az oldal nem található</h1>
      <p className="mt-3 text-sm text-[#6b5f52]">Lehet, hogy a hirdetés már lejárt, vagy elírtad a címet. Nézz körül a friss hirdetések között.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link to="/search" className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Hirdetések böngészése</Link>
        <Link to="/" className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#e3d5bd] bg-[#fffdf8] px-6 py-3 text-sm font-bold text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Vissza a főoldalra</Link>
      </div>
    </div>
  );
}


/**
 * Globális elfogadás-őr minden providerre (e-mail, Google, jövőbeli
 * OAuth): szabályzat + adatvédelem + 18+ elfogadás nélkül az onboarding
 * közvetlen URL-lel sem kerülhető meg. Fail-closed: RPC-hiba, időtúllépés,
 * hiányzó profil vagy részleges elfogadás is az onboardingra irányít, és
 * az ellenőrzés ideje alatt az oldal nem használható. Csak a jogi oldalak,
 * a be-/regisztráció és maga az onboarding érhető el elfogadás nélkül.
 */
const ACCEPTANCE_ALLOWED_PATHS = ['/onboarding', '/rules', '/adatvedelem',
  '/aszf', '/szabalyzat', '/adatvedelmi-tajekoztato',
  '/login', '/register', '/reset-password'];

function AcceptanceGuard() {
  const { user, loading } = useAuth();
  const { path, navigate } = useRouter();
  const acceptedForRef = useRef<string | null>(null);
  const [gate, setGate] = useState<{ userId: string; status: 'checking' | 'accepted' | 'blocked' } | null>(null);
  const allowedPath = ACCEPTANCE_ALLOWED_PATHS.includes(path);
  useEffect(() => {
    if (loading || !user || allowedPath) return;
    if (acceptedForRef.current === user.id) {
      setGate((prev) => (prev?.userId === user.id && prev.status === 'accepted'
        ? prev : { userId: user.id, status: 'accepted' }));
      return;
    }
    let cancelled = false;
    setGate({ userId: user.id, status: 'checking' });
    (async () => {
      let accepted = false;
      try {
        const result = await Promise.race([
          supabase.rpc('get_registration_state'),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000)),
        ]);
        const row = Array.isArray(result.data) ? result.data[0] : result.data;
        accepted = !result.error && Boolean(row?.terms_accepted_at
          && row?.privacy_acknowledged_at && row?.age_confirmed_at);
      } catch {
        accepted = false;
      }
      if (cancelled) return;
      if (accepted) {
        acceptedForRef.current = user.id;
        setGate({ userId: user.id, status: 'accepted' });
      } else {
        setGate({ userId: user.id, status: 'blocked' });
        navigate('/onboarding', { replace: true });
      }
    })();
    return () => { cancelled = true; };
  }, [loading, user, allowedPath, navigate]);
  const gateClosed = Boolean(user) && !allowedPath
    && !(gate?.userId === user?.id && gate?.status === 'accepted')
    && acceptedForRef.current !== user?.id;
  // A lebegő chat a body-n, maximális z-indexszel él: kapu alatt rejtjük,
  // különben az ellenőrzés ideje alatt üzenet küldhető lenne.
  useEffect(() => {
    document.body.classList.toggle('piac-acceptance-gate', gateClosed);
    return () => document.body.classList.remove('piac-acceptance-gate');
  }, [gateClosed]);
  if (!gateClosed) return null;
  return (
    <div role="status" aria-live="polite" aria-label="Elfogadás ellenőrzése…"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-[#f7f1e7] px-4">
      <div className="w-full max-w-md space-y-3" aria-hidden="true"><div className="h-10 rounded-2xl bg-[#e3d5bd]/70 animate-pulse"/><div className="h-24 rounded-3xl bg-[#fffdf8] animate-pulse"/><div className="h-24 rounded-3xl bg-[#fffdf8] animate-pulse"/></div><p className="sr-only">Elfogadás ellenőrzése…</p>
    </div>
  );
}

/** Tiltott fiók: őszinte jelzés minden oldalon, kijelentkezési lehetőséggel. */
function BannedBanner() {
  const { isBanned, signOut } = useAuth();
  if (!isBanned) return null;
  return (
    <div role="alert" className="mx-auto max-w-3xl px-4 pt-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">
        <p className="flex-1 min-w-[12rem]">
          Ez a fiók le van tiltva: hirdetés, üzenet és licit nem küldhető róla.
          Ha szerinted tévedés, a „Hiba vagy ötlet?” gombbal jelezd.
        </p>
        <button type="button" onClick={() => void signOut()}
          className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
          Kijelentkezés
        </button>
      </div>
    </div>
  );
}

function App() {
  const router = useRouterProvider();

  useEffect(() => {
    prefetchMainRoutesIdle(['/search', '/auctions', '/jobs', '/producers', '/helyi-vallalkozasok', '/listing/x']);
  }, []);

  // Saját látogatószám adminnak (siteVisitors.ts): csak oldalcsoport megy
  // ki, azonosító/keresőszó nem; az admin külön csoportként mérődik.
  useEffect(() => {
    void recordSiteVisit(router.path);
    const retry = () => { void recordSiteVisit(router.path); };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
    };
  }, [router.path]);

  function renderPage() {
    const { path } = router;

    let page: JSX.Element;
    // Ismeretlen vagy extra szegmenst tartalmazó cím (pl. /listing/<id>/extra)
    // 404-et kap: enélkül a részletező oldal azonosító nélkül, beragadó
    // betöltéssel renderelődne a startsWith-ágakon.
    if (!isKnownAppPath(path)) page = <NotFoundPage />;
    else if (path === '/') page = <HomePage />;
    else if (path === '/login') page = <LoginPage />;
    else if (path === '/register') page = <RegisterPage />;
    else if (path === '/reset-password') page = <ResetPasswordPage />;
    else if (path === '/onboarding') page = <OnboardingPage />;
    else if (path === '/hogyan-mukodik') page = <HowItWorksPage />;
    else if (path === '/biztonsag') page = <SafetyPage />;
    else if (path === '/uzleti') page = <BusinessHubPage />;
    else if (path === '/create') page = <CreateListingPage />;
    else if (path === '/create-auction') page = <CreateAuctionPage />;
    else if (path === '/auctions') page = <AuctionsPage />;
    else if (path === '/search') page = <SearchPage />;
    else if (path === '/kozosseg') page = <RedirectTo to="/search?type=community" />;
    else if (path === '/discover') page = <RedirectTo to={`/search${router.search}`} />;
    else if (path === '/favorites') page = <FavoritesPage />;
    else if (path === '/messages') page = <MessagesPage />;
    else if (path === '/notifications') page = <NotificationsPage />;
    else if (path === '/settings') page = <SettingsPage />;
    else if (path.startsWith('/listing/')) page = <ListingDetailPage key={router.params.id ?? path} />;
    else if (path.startsWith('/auction/')) page = <AuctionDetailPage />;
    else if (path.startsWith('/edit-listing/')) page = <EditListingPage />;
    else if (path.startsWith('/checkout/')) page = <CheckoutPage />;
    else if (path === '/profile' || path.startsWith('/profile/')) page = <ProfilePage key={router.params.id} />;
    else if (path.startsWith('/chat/')) page = <MessagesPage />;
    else if (path === '/admin') page = <AdminPage />;
    else if (path === '/rules' || path === '/adatvedelem') page = <RulesPage />;
    else if (path === '/aszf' || path === '/szabalyzat') page = <RedirectTo to="/rules" />;
    else if (path === '/adatvedelmi-tajekoztato') page = <RedirectTo to="/adatvedelem" />;
    else if (path === '/job') page = <RedirectTo to="/jobs" />;
    else if (path.startsWith('/jobs/seeker/')) page = <JobsPage />;
    else if (path.startsWith('/job/')) page = <JobDetailRedirect />;
    else if (path === '/create-job') page = <JobCreateRedirect />;
    else if (path.startsWith('/jobs/')) page = <JobsPage />;
    else if (path === '/jobs') page = <JobsPage />;
    else if (path === '/shops') page = <RedirectTo to="/helyi-vallalkozasok" />;
    else if (path.startsWith('/shops/')) page = <ShopSlugRedirect />;
    else if (path === '/my-shop') page = <RedirectTo to="/vallalkozasom" />;
    else if (path === '/producers') page = <ProducersPage />;
    else if (path === '/producers/apply') page = <ProducerSetupPage />;
    else if (path.startsWith('/producers/') && !path.endsWith('/edit')) page = <ProducerProfilePage />;
    else if (path.startsWith('/producers/') && path.endsWith('/edit')) page = <ProducerSetupPage />;
    else if (path === '/helyi-vallalkozasok') page = <LocalBusinessesPage />;
    else if (path === '/vallalkozas-regisztracio') page = <BusinessSetupPage />;
    else if (path === '/vallalkozasom') page = <BusinessSetupPage />;
    else if (path.startsWith('/helyi-vallalkozasok/')) page = <BusinessProfilePage id={router.params.id} />;
    else if (path === '/donations') page = <RedirectTo to="/" />;
    else if (path === '/donations/create') page = <RedirectTo to="/" />;
    else if (path.startsWith('/donations/edit/')) page = <RedirectTo to="/" />;
    else if (path.startsWith('/donations/')) page = <RedirectTo to="/" />;
    else if (path === '/offers') page = <RedirectTo to="/search" />;
    else if (path === '/offers/create') page = <RedirectTo to="/create" />;
    else if (path.startsWith('/offers/')) page = <RedirectTo to="/search" />;
    else if (path === '/forum') page = <RedirectTo to="/otletfal" />;
    else if (path === '/forum/hibak') page = <RedirectTo to="/otletfal" />;
    else if (path.startsWith('/forum/')) page = <RedirectTo to="/otletfal" />;
    else if (path === '/vedelem') page = <RedirectTo to="/" />;
    else if (path === '/piac-ai') page = <PiacAIRedirect />;
    else if (path === '/ai-assistant') page = <PiacAIRedirect />;
    else if (path === '/otletfal') page = <IdeaWallPage />;
    // Azonosító nélküli részletező címek a megfelelő listára visznek, nem 404-re.
    else if (path === '/chat') page = <RedirectTo to="/messages" />;
    else if (path === '/listing') page = <RedirectTo to="/search" />;
    else if (path === '/auction') page = <RedirectTo to="/auctions" />;
    else page = <NotFoundPage />;

    return (
      <ErrorBoundary resetKey={`${router.path}${router.search}`}>
        <Suspense fallback={<PageLoader />}>{page}</Suspense>
      </ErrorBoundary>
    );
  }

  return (
    <RouterContext.Provider value={router}>
      <AuthProvider>
        <SiteCustomizationProvider>
          <NotificationProvider>
            <LiveWorldStatsProvider>
            <Layout><AcceptanceGuard /><BannedBanner />{renderPage()}</Layout>
            {(() => {
              const routeSeo = seoForRouteWithoutOwnMeta(router.path);
              return routeSeo ? <RouteSEO config={routeSeo} /> : null;
            })()}
            <ErrorBoundary fallback={null}><Suspense fallback={null}><ChatWidget /></Suspense></ErrorBoundary>
            </LiveWorldStatsProvider>
          </NotificationProvider>
        </SiteCustomizationProvider>
      </AuthProvider>
    </RouterContext.Provider>
  );
}

export default App;
