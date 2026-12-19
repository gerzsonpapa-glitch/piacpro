import { Suspense, useEffect, useRef } from 'react';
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
import PiacLogo from './components/PiacLogo';
import { LiveWorldStatsProvider } from './contexts/LiveWorldStatsContext';

// A chat-lebegőgomb nem kell az első festéshez: külön chunk, üres fallbackkel.
const ChatWidget = lazyWithRetry(() => import('./components/ChatWidget'));
const IdeaWallPage = lazyWithRetry(() => import('./pages/IdeaWallPage'));
const HomePage = lazyWithRetry(() => import('./pages/HomePage'));
const LoginPage = lazyWithRetry(() => import('./pages/LoginPage'));
const RegisterPage = lazyWithRetry(() => import('./pages/RegisterPage'));
const CreateListingPage = lazyWithRetry(() => import('./pages/CreateListingPage'));
const ListingDetailPage = lazyWithRetry(() => import('./pages/ListingDetailPage'));
const SearchPage = lazyWithRetry(() => import('./pages/SearchPage'));
const ProfilePage = lazyWithRetry(() => import('./pages/ProfilePage'));
const FavoritesPage = lazyWithRetry(() => import('./pages/FavoritesPage'));
const MessagesPage = lazyWithRetry(() => import('./pages/MessagesPage'));
const AuctionsPage = lazyWithRetry(() => import('./pages/AuctionsPage'));
const AuctionDetailPage = lazyWithRetry(() => import('./pages/AuctionDetailPage'));
const CreateAuctionPage = lazyWithRetry(() => import('./pages/CreateAuctionPage'));
const EditListingPage = lazyWithRetry(() => import('./pages/EditListingPage'));
const CheckoutPage = lazyWithRetry(() => import('./pages/CheckoutPage'));
const AdminPage = lazyWithRetry(() => import('./pages/AdminPage'));
const RulesPage = lazyWithRetry(() => import('./pages/RulesPage'));
const JobsPage = lazyWithRetry(() => import('./pages/JobsPage'));
const ProducersPage = lazyWithRetry(() => import('./pages/ProducersPage'));
const ProducerProfilePage = lazyWithRetry(() => import('./pages/ProducerProfilePage'));
const ProducerSetupPage = lazyWithRetry(() => import('./pages/ProducerSetupPage'));
const LocalBusinessesPage = lazyWithRetry(() => import('./pages/LocalBusinessesPage'));
const BusinessProfilePage = lazyWithRetry(() => import('./pages/BusinessProfilePage'));
const BusinessSetupPage = lazyWithRetry(() => import('./pages/BusinessSetupPage'));
const BusinessHubPage = lazyWithRetry(() => import('./pages/BusinessHubPage'));
const HowItWorksPage = lazyWithRetry(() => import('./pages/HowItWorksPage'));
const SafetyPage = lazyWithRetry(() => import('./pages/SafetyPage'));
const OnboardingPage = lazyWithRetry(() => import('./pages/OnboardingPage'));
const ResetPasswordPage = lazyWithRetry(() => import('./pages/ResetPasswordPage'));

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
  return (
    <div className="min-h-[50vh] flex items-center justify-center px-4" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3">
        <PiacLogo variant="icon" className="h-16 w-16 rounded-2xl object-cover" alt="" />
        <div
          className="w-9 h-9 rounded-full border-2 border-[#7a1f2b]/30 border-t-[#7a1f2b] animate-spin"
          aria-hidden
        />
        <p className="text-sm text-[#6b5f52]">Betöltés…</p>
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
 * Globális elfogadás-őr: Google-felhasználó szabályzat + 18+ elfogadás
 * nélkül nem kerülheti meg az onboardingot közvetlen URL-lel. Jogi oldalak
 * és az onboarding elérhetők; RPC-hibánál (SQL-sor előtt) nem zárjuk ki a
 * felhasználót, csak bizonyítottan hiányzó elfogadásnál irányítunk át.
 */
function AcceptanceGuard() {
  const { user, loading } = useAuth();
  const { path, navigate } = useRouter();
  const acceptedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (loading || !user) return;
    const provider = user.app_metadata?.provider;
    const providers = user.app_metadata?.providers;
    const isGoogle = provider === 'google'
      || (Array.isArray(providers) && providers.includes('google'))
      || (user.identities || []).some((identity) => identity.provider === 'google');
    if (!isGoogle) return;
    if (['/onboarding', '/rules', '/adatvedelem', '/login', '/register',
         '/reset-password'].includes(path)) return;
    if (acceptedForRef.current === user.id) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc('get_registration_state');
      if (cancelled || error) return;
      const row = Array.isArray(data) ? data[0] : data;
      if (row?.terms_accepted_at && row?.age_confirmed_at) {
        acceptedForRef.current = user.id;
      } else {
        navigate('/onboarding', { replace: true });
      }
    })();
    return () => { cancelled = true; };
  }, [loading, user, path, navigate]);
  return null;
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
    else if (path.startsWith('/listing/')) page = <ListingDetailPage />;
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
