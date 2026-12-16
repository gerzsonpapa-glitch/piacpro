import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { Search, Menu, X, ShoppingBag } from 'lucide-react';
import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import DeveloperModeBar from './DeveloperModeBar';
import Footer from './Footer';
import FeedbackButton from './FeedbackButton';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { isSiteDeveloper } from '../lib/developer';
import { getPageSkin, getWorldBackgroundUrl, isBuiltinHubBackground } from '../lib/siteCustomization';
import { isImmersiveHomeVariant, normalizeHomeVariant } from '../lib/homeVariants';
import WorldGlobalBackdrop from './world/WorldGlobalBackdrop';
import ZoneScreenBackdrop from './world/ZoneScreenBackdrop';
import { getZoneAssetForPath } from '../lib/zoneAssets';
import WorldEffects from './WorldEffects';
import InlineDevEditor from './InlineDevEditor';
import PiacEditable from './PiacEditable';
import PiacButton from './ui/PiacButton';
import WorldPageTransition from './world/WorldPageTransition';
import WorldAmbientLayer from './world/WorldAmbientLayer';
import LiveActivityStrip from './world/LiveActivityStrip';
import WorldZoneHub from './world/WorldZoneHub';
import SecondaryWorldsSheet from './world/SecondaryWorldsSheet';
import SystemIdentityMenu from './world/SystemIdentityMenu';
import WorldMobileDock from './world/WorldMobileDock';
import HomeHeaderQuickNav from './world/HomeHeaderQuickNav';
import { getZoneForPath } from '../lib/worldZones';

export default function Layout({ children }: { children: React.ReactNode }) {
  const { user, profile } = useAuth();
  const { navigate, path } = useRouter();
  const { config, canEdit } = useSiteCustomization();
  const homeVariant = normalizeHomeVariant(config.home?.variant);
  const isHome = path === '/';
  const isImmersiveHome = isHome && isImmersiveHomeVariant(homeVariant);
  const activeZone = getZoneForPath(path);
  const showDevStudio = canEdit && isSiteDeveloper(user);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingApps, setPendingApps] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [secondaryOpen, setSecondaryOpen] = useState(false);

  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', fn, { passive: true });
    return () => window.removeEventListener('scroll', fn);
  }, []);

  useEffect(() => {
    if (!profile?.is_admin && !profile?.is_super_admin) return;
    fetchPending();
    const ch = supabase.channel('layout-apps')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'producer_applications' }, fetchPending)
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [profile?.is_admin, profile?.is_super_admin]);

  async function fetchPending() {
    const { count } = await supabase.from('producer_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    setPendingApps(count ?? 0);
  }

  const navTransparent = (isHome && !scrolled) || isImmersiveHome;
  const pageSkin = getPageSkin(config, path);
  const hideChrome = path === '/login' || path === '/register' || path === '/onboarding' || path === '/reset-password';
  const zoneAsset = hideChrome ? null : getZoneAssetForPath(path);
  const homeBgUrl = getWorldBackgroundUrl(config);
  const useCustomHomeBg = isHome && !isBuiltinHubBackground(homeBgUrl);
  const showZoneScreen = !!zoneAsset && !hideChrome && !useCustomHomeBg;
  const showCustomHomeBg = isHome && useCustomHomeBg;
  const showInlineQuickNav = user && !hideChrome;
  const wideNavCenter = isHome || showInlineQuickNav;

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searchQ.trim()) navigate(`/search?q=${encodeURIComponent(searchQ.trim())}`);
  }

  return (
    <div className="min-h-screen text-zinc-100 relative" style={{ background: isHome ? '#07130f' : config.theme.background }} data-world-zone={activeZone?.id ?? 'hub'}>

      <WorldGlobalBackdrop hidden={hideChrome || !!showZoneScreen || !!showCustomHomeBg || isHome} dimmed={!isHome} />
      {showCustomHomeBg && !isHome && <WorldGlobalBackdrop dimmed={false} />}
      {showZoneScreen && zoneAsset && !isHome && (
        <ZoneScreenBackdrop asset={zoneAsset} dimmed />
      )}
      <WorldEffects isHome={isHome && !isImmersiveHome} />
      {!isHome && <WorldAmbientLayer zone={activeZone} />}

      {/* Oldal-specifikus háttér — zóna képernyőnél ne duplikáljuk */}
      {(pageSkin?.bgImage || pageSkin?.bgColor) && !showZoneScreen && (
        <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden>
          {pageSkin.bgImage && (
            <div
              className="absolute inset-0 bg-cover bg-center opacity-40"
              style={{ backgroundImage: `url(${pageSkin.bgImage})` }}
            />
          )}
          {pageSkin.bgColor && (
            <div className="absolute inset-0" style={{ backgroundColor: pageSkin.bgColor, opacity: 0.5 }} />
          )}
          {pageSkin.overlay && (
            <div className="absolute inset-0" style={{ background: pageSkin.overlay }} />
          )}
        </div>
      )}

      {/* Ambient glow — nem a főoldalon (tiszta városkép) */}
      {!isHome && !config.world.floatingOrbs && (
        <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
          <div className="absolute -top-20 left-[10%] w-[800px] h-[500px] rounded-full blur-[180px]" style={{ background: 'rgba(14,107,79,0.032)', transform: 'rotate(-15deg)' }} />
          <div className="absolute top-[30%] right-[5%] w-[600px] h-[400px] rounded-full blur-[160px]" style={{ background: 'rgba(155,34,38,0.025)' }} />
        </div>
      )}

      {/* ── NAVBAR ───────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 transition-all duration-500"
        style={navTransparent ? {
          background: 'linear-gradient(to bottom, rgba(7,19,15,0.42) 0%, rgba(7,19,15,0.12) 70%, transparent 100%)',
          borderBottom: '1px solid transparent',
        } : {
          background: 'rgba(7,19,15,0.94)',
          borderBottom: '1px solid rgba(14,107,79,0.1)',
          backdropFilter: 'blur(48px) saturate(200%) brightness(1.02)',
          WebkitBackdropFilter: 'blur(48px) saturate(200%) brightness(1.02)',
          boxShadow: '0 4px 40px rgba(0,0,0,0.55), 0 1px 0 rgba(14,107,79,0.06) inset',
        }}>
        {!navTransparent && (
          <div className="absolute top-0 left-0 right-0 h-[1px]"
            style={{ background: 'linear-gradient(90deg, transparent 0%, rgba(14,107,79,0.5) 30%, rgba(14,107,79,0.9) 50%, rgba(14,107,79,0.5) 70%, transparent 100%)' }} />
        )}
        <div className="h-[3px] w-full" style={{ background: 'linear-gradient(90deg,#9b2226 0 33%,#f5f0e6 33% 66%,#0e6b4f 66% 100%)' }} />
        <div className="max-w-[1440px] mx-auto px-3 sm:px-4 w-full">
        <div className="flex items-center gap-2 sm:gap-3 min-h-[52px] h-auto py-1.5 min-w-0 w-full">

          {/* Logo */}
          <button onClick={() => navigate('/')} className="flex items-center gap-2 hover:opacity-90 transition-opacity flex-shrink-0 group max-w-[42%] sm:max-w-none">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 breathe-green overflow-hidden"
              style={{ background: '#0b3d2e', border: '1px solid rgba(212,175,55,0.55)' }}>
              {config.media.logoImageUrl ? (
                <img src={config.media.logoImageUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <ShoppingBag className="w-5 h-5 text-[#d4af37]" />
              )}
            </div>
            <div className="leading-none min-w-0">
              <div className="text-base lg:text-[18px] font-black tracking-tight truncate" style={{ color: '#fff' }}>
                Piac<span style={{ color: '#d4af37' }}>Pro</span>
              </div>
              <PiacEditable editKey="nav.brandSubtitle" as="div" className="text-[8px] lg:text-[9px] font-bold tracking-[0.12em] uppercase truncate block max-w-[140px] lg:max-w-[200px]" style={{ color: 'rgba(212,175,55,0.75)' }}>
                {config.nav.brandSubtitle}
              </PiacEditable>
            </div>
          </button>

          {/* Kereső + gyors linkek — egy sor, mint a főoldalon */}
          <div className={`flex-1 min-w-0 mx-1 sm:mx-2 lg:mx-3 flex items-center gap-2 ${wideNavCenter ? '' : 'max-w-md hidden sm:flex'}`}>
            <form onSubmit={handleSearch} className={`min-w-0 ${wideNavCenter ? 'flex-1 max-w-sm lg:max-w-md' : 'w-full hidden sm:block'}`}>
              <div className={`relative flex items-center rounded-2xl overflow-hidden transition-all duration-300 piac-nav-search ${isHome ? 'piac-nav-search-hero flex' : 'piac-nav-search-compact'}`}
                style={{
                  background: isHome ? 'rgba(7,19,15,0.72)' : 'rgba(7,19,15,0.6)',
                  border: `1px solid ${isHome ? 'rgba(14,107,79,0.22)' : 'rgba(255,255,255,0.08)'}`,
                  backdropFilter: 'blur(24px)',
                }}>
                <Search className={`absolute text-zinc-500 pointer-events-none ${isHome ? 'left-3 sm:left-4 w-4 h-4' : 'left-2.5 w-3.5 h-3.5'}`} />
                <input
                  type="text"
                  value={searchQ}
                  onChange={e => setSearchQ(e.target.value)}
                  placeholder={isHome ? 'Mit keresel ma?' : 'Keresés az egész oldalon…'}
                  data-piac-edit="nav.searchPlaceholder"
                  className={`w-full bg-transparent text-zinc-300 placeholder-zinc-600 focus:outline-none min-w-0 ${isHome ? 'pl-9 sm:pl-11 pr-11 sm:pr-14 py-2 sm:py-3 text-xs sm:text-sm' : 'pl-8 pr-3 py-2 text-xs'}`}
                />
                {isHome && (
                  <button
                    type="submit"
                    className="absolute right-1.5 sm:right-2 w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-[#07130f] hover:scale-105 transition-transform"
                    style={{ background: 'linear-gradient(135deg, #0e6b4f, #0b3d2e)', boxShadow: '0 0 16px rgba(14,107,79,0.45)' }}
                    aria-label="Keresés"
                  >
                    <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                )}
              </div>
            </form>
            {showInlineQuickNav && <HomeHeaderQuickNav />}
          </div>

          {/* Rendszer menü */}
          <div className="flex items-center gap-1 sm:gap-2 ml-auto flex-shrink-0">
            {user ? (
              <SystemIdentityMenu pendingApps={pendingApps} />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/hogyan-mukodik')}
                  className="hidden md:inline-flex text-xs text-zinc-500 hover:text-[#d4af37] transition-colors px-2"
                >
                  Hogyan működik?
                </button>
                <PiacButton variant="outline" size="sm" className="hidden sm:inline-flex" onClick={() => navigate('/register')}>
                  Regisztráció
                </PiacButton>
                <PiacButton variant="primary" size="sm" className="hidden sm:inline-flex" onClick={() => navigate('/login')}>
                  Bejelentkezés
                </PiacButton>
                <PiacButton variant="outline" size="sm" className="sm:hidden px-2.5 min-h-[40px]" onClick={() => navigate('/register')} aria-label="Regisztráció">
                  Reg.
                </PiacButton>
                <PiacButton variant="primary" size="sm" className="sm:hidden px-2.5 min-h-[40px]" onClick={() => navigate('/login')} aria-label="Bejelentkezés">
                  Belépés
                </PiacButton>
              </>
            )}

            {!hideChrome && (
              <button onClick={() => setMobileOpen(!mobileOpen)} className="p-2.5 rounded-xl hover:bg-white/[0.05] transition-all flex-shrink-0 sm:hidden" aria-label="Világ menü">
                {mobileOpen ? <X className="w-5 h-5 text-zinc-300" /> : <Menu className="w-5 h-5 text-zinc-400" />}
              </button>
            )}
          </div>
        </div>
        </div>

        {/* Mobil gyors linkek — lg alatt (desktopon inline a fejlécben) */}
        {showInlineQuickNav && (
          <div className="lg:hidden px-3 pb-2">
            <HomeHeaderQuickNav compact />
          </div>
        )}

        {/* Mobil kereső — nem a főoldalon */}
        {!isHome && (
        <div className="md:hidden px-3 pb-2">
          <form onSubmit={handleSearch} className="relative flex items-center rounded-xl"
            style={{ background: 'rgba(7,19,15,0.7)', border: '1px solid rgba(255,255,255,0.08)' }}>
            <Search className="absolute left-2.5 w-3.5 h-3.5 text-zinc-500 pointer-events-none" />
            <input type="text" value={searchQ} onChange={e => setSearchQ(e.target.value)}
              placeholder="Keresés az egész oldalon…" className="w-full bg-transparent pl-8 pr-3 py-2 text-xs text-zinc-300 placeholder-zinc-600 focus:outline-none" />
          </form>
        </div>
        )}

        {/* Világ hub drawer — csak 5 fő zóna + további világok */}
        {mobileOpen && !hideChrome && (
          <div className="border-t max-h-[min(85vh,640px)] overflow-y-auto"
            style={{ background: 'rgba(7,19,15,0.98)', borderTopColor: 'rgba(6,182,212,0.15)', backdropFilter: 'blur(24px)' }}>
            <nav className="p-4 sm:p-6 max-w-lg mx-auto">
              <WorldZoneHub
                onNavigate={() => setMobileOpen(false)}
                onOpenSecondary={() => { setSecondaryOpen(true); setMobileOpen(false); }}
              />
              <button
                type="button"
                onClick={() => { navigate('/hogyan-mukodik'); setMobileOpen(false); }}
                className="w-full mt-4 py-3 rounded-2xl text-sm font-medium text-zinc-400 border border-white/10 hover:text-[#d4af37] hover:border-[#0e6b4f]/25 transition-colors"
              >
                Hogyan működik?
              </button>
              {!user && (
                <div className="flex gap-2 pt-6 mt-6 border-t border-white/10">
                  <PiacButton variant="primary" size="md" className="flex-1" onClick={() => { navigate('/register'); setMobileOpen(false); }}>
                    Regisztráció
                  </PiacButton>
                  <PiacButton variant="outline" size="md" className="flex-1" onClick={() => { navigate('/login'); setMobileOpen(false); }}>
                    Bejelentkezés
                  </PiacButton>
                </div>
              )}
            </nav>
          </div>
        )}
      </header>

      {showDevStudio && !hideChrome && <DeveloperModeBar />}

      <SecondaryWorldsSheet open={secondaryOpen} onClose={() => setSecondaryOpen(false)} />

      {!isHome && path !== '/login' && path !== '/register' && <LiveActivityStrip />}

      {config.announcement.enabled && config.announcement.text && (
        <div
          className="relative z-40 text-center text-sm font-medium px-4 py-2.5"
          style={{
            background: config.announcement.background,
            color: config.announcement.textColor,
            borderBottom: '1px solid rgba(14,107,79,0.15)',
          }}
        >
          {config.announcement.link ? (
            <a href={config.announcement.link} className="hover:underline">
              <PiacEditable editKey="announcement.text" as="span">{config.announcement.text}</PiacEditable>
            </a>
          ) : (
            <PiacEditable editKey="announcement.text" as="span">{config.announcement.text}</PiacEditable>
          )}
        </div>
      )}

      {config.maintenance.enabled && config.maintenance.message && (
        <div className="relative z-40 bg-amber-500/10 border-b border-amber-500/25 px-4 py-2 text-center text-xs text-amber-200">
          {config.maintenance.message}
        </div>
      )}

      {/* Main */}
      <main
        className={`relative z-10 ${isHome ? 'world-home-main pb-0' : 'py-0 pb-40 md:pb-10'} ${!isHome ? 'piac-page-shell world-page-shell' : ''} ${isImmersiveHome ? 'immersive-home-main' : ''}`}
        data-zone={activeZone?.id}
      >
        <div className={!isHome ? 'piac-page-content' : ''}>
          <WorldPageTransition path={path}>{children}</WorldPageTransition>
        </div>
      </main>

      {!(isHome && isImmersiveHome) && (
        <div className={isHome ? 'home-footer-wrap' : undefined}>
          <Footer />
        </div>
      )}

      {!hideChrome && !isHome && <WorldMobileDock onOpenSecondary={() => setSecondaryOpen(true)} />}

      <InlineDevEditor />
          <FeedbackButton />
    </div>
  );
}
