import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { Search, Menu, X, ShoppingBag, Mail, Plus } from 'lucide-react';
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

  // Útvonalváltáskor a nyitott hamburger/„további világok” menü záruljon be,
  // különben az alsó navigációval lépve a menü eltakarja az új tartalmat.
  useEffect(() => {
    setMobileOpen(false);
    setSecondaryOpen(false);
  }, [path]);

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
  const showZoneScreen = false;
  const showCustomHomeBg = isHome && useCustomHomeBg;
  const showInlineQuickNav = user && !hideChrome;
  const wideNavCenter = isHome || showInlineQuickNav;

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (searchQ.trim()) navigate(`/search?q=${encodeURIComponent(searchQ.trim())}`);
  }

  return (
    <div className="min-h-screen relative" style={{ background: '#f7f1e7' }} data-world-zone={activeZone?.id ?? 'hub'}>

      
      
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
      <header className="sticky top-0 z-50 transition-all duration-500"
        style={navTransparent ? {
          background: 'rgba(247,241,231,0.97)',
          borderBottom: '1px solid #e3d5bd',
        } : {
          background: 'rgba(247,241,231,0.97)',
          borderBottom: '1px solid #e3d5bd',
          backdropFilter: 'blur(48px) saturate(200%) brightness(1.02)',
          WebkitBackdropFilter: 'blur(48px) saturate(200%) brightness(1.02)',
          boxShadow: '0 8px 30px rgba(90,60,30,.08)',
        }}>
        {!navTransparent && (
          <div className="absolute top-0 left-0 right-0 h-[1px]"
            style={{ background: 'linear-gradient(90deg, transparent 0%, rgba(122,31,43,0.45) 30%, rgba(122,31,43,0.8) 50%, rgba(122,31,43,0.45) 70%, transparent 100%)' }} />
        )}
        <div className="max-w-[1440px] mx-auto px-3 sm:px-4 w-full">
        <div className="flex items-center gap-2 sm:gap-3 min-h-[52px] h-auto py-1.5 min-w-0 w-full">

          {/* Logo */}
          <button onClick={() => navigate('/')} className="flex items-center gap-2 hover:opacity-90 transition-opacity flex-shrink-0 group max-w-[42%] sm:max-w-none">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 breathe-green overflow-hidden"
              style={{ background: '#fffdf8', border: '1px solid #e3d5bd' }}>
              {config.media.logoImageUrl ? (
                <img src={config.media.logoImageUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <ShoppingBag className="w-5 h-5 text-[#7a1f2b]" />
              )}
            </div>
            <div className="min-w-0" style={{ lineHeight: 1.25 }}>
              <div className="text-xl lg:text-2xl font-semibold tracking-tight truncate" style={{ color: '#211d1a', fontFamily: "Georgia, 'Times New Roman', serif" }}>
                Piac<span style={{ color: '#7a1f2b' }}>Pro</span>
              </div>
              <PiacEditable editKey="nav.brandSubtitle" as="div" className="hidden sm:block text-[9px] lg:text-[10px] font-bold tracking-[0.08em] uppercase whitespace-nowrap" style={{ color: '#6b5f52' }}>
                {config.nav.brandSubtitle}
              </PiacEditable>
            </div>
          </button>

          {/* Kereső + gyors linkek — egy sor, mint a főoldalon */}
          <div className={`flex-1 min-w-0 mx-1 sm:mx-2 lg:mx-3 items-center gap-2 ${isHome ? 'hidden lg:flex' : wideNavCenter ? 'flex' : 'max-w-md hidden sm:flex'}`}>
            {path !== '/search' && (
            <form onSubmit={handleSearch} className={`min-w-0 ${wideNavCenter ? 'flex-1 max-w-sm lg:max-w-md' : 'w-full hidden sm:block'}`}>
              <div className={`relative flex items-center rounded-2xl overflow-hidden transition-all duration-300 piac-nav-search ${isHome ? 'piac-nav-search-hero flex' : 'piac-nav-search-compact'}`}
                style={{
                  background: '#fffdf8',
                  border: '1px solid #e3d5bd',
                  backdropFilter: 'blur(24px)',
                }}>
                <Search className={`absolute text-zinc-500 pointer-events-none ${isHome ? 'left-3 sm:left-4 w-4 h-4' : 'left-2.5 w-3.5 h-3.5'}`} />
                <input
                  type="text"
                  value={searchQ}
                  onChange={e => setSearchQ(e.target.value)}
                  placeholder={isHome ? 'Mit keresel?' : 'Keresés…'}
                  aria-label="Keresés hirdetések, állások és termelők között"
                  data-piac-edit="nav.searchPlaceholder"
                  className={`w-full bg-transparent placeholder-zinc-500 focus:outline-none min-w-0 ${isHome ? 'pl-9 sm:pl-11 pr-24 sm:pr-28 py-2 sm:py-3 text-xs sm:text-sm' : 'pl-8 pr-3 py-2 text-xs'}`} style={{ color: '#211d1a', border: 'none' }}
                />
                {isHome && (
                  <button
                    type="submit"
                    className="piac-btn-burgundy absolute right-1.5 sm:right-2 h-8 sm:h-9 px-4 rounded-full flex items-center justify-center text-white font-bold text-sm hover:scale-105 transition-transform"
                    style={{ background: '#7a1f2b' }}
                    aria-label="Keresés"
                  >
                    Keresés
                  </button>
                )}
              </div>
            </form>
            )}
            {showInlineQuickNav && <HomeHeaderQuickNav />}
          </div>

          {/* Rendszer menü */}
          <div className="flex items-center gap-1 sm:gap-2 ml-auto flex-shrink-0">
            {!hideChrome && (
              <>
                <button type="button" onClick={() => navigate(user ? '/messages' : '/login')}
                  className="hidden md:inline-flex items-center gap-2 text-sm font-semibold px-3 py-2"
                  style={{ color: '#211d1a', background: 'transparent' }}>
                  <Mail className="w-5 h-5" style={{ color: '#7a1f2b' }} /> Üzenetek
                </button>
                <button type="button" onClick={() => navigate('/create')}
                  className="piac-btn-burgundy hidden sm:inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-bold text-white"
                  style={{ background: '#7a1f2b' }}>
                  <Plus className="w-4 h-4" /> Hirdetés feladása
                </button>
              </>
            )}
            {user ? (
              <SystemIdentityMenu pendingApps={pendingApps} />
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/hogyan-mukodik')}
                  className="hidden md:inline-flex text-xs text-zinc-500 hover:text-[#7a1f2b] transition-colors px-2"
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
              <button onClick={() => setMobileOpen(!mobileOpen)} className="p-2.5 rounded-xl hover:bg-white/[0.05] transition-all flex-shrink-0 sm:hidden" aria-label={mobileOpen ? 'Menü bezárása' : 'Menü megnyitása'} aria-expanded={mobileOpen}>
                {mobileOpen ? <X className="w-5 h-5 text-[#211d1a]" /> : <Menu className="w-5 h-5 text-[#211d1a]" />}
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
        {!isHome && path !== '/search' && (
        <div className="md:hidden px-3 pb-2">
          <form onSubmit={handleSearch} className="relative flex items-center rounded-xl"
            style={{ background: '#fffdf8', border: '1px solid #e3d5bd' }}>
            <Search className="absolute left-2.5 w-3.5 h-3.5 text-zinc-500 pointer-events-none" />
            <input type="text" value={searchQ} onChange={e => setSearchQ(e.target.value)}
              placeholder="Keresés az egész oldalon…" className="w-full bg-transparent pl-8 pr-3 py-2 text-xs text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" style={{ border: 'none' }} />
          </form>
        </div>
        )}

        {/* Világ hub drawer — csak 5 fő zóna + további világok */}
        {mobileOpen && !hideChrome && (
          <div className="border-t max-h-[min(85vh,640px)] overflow-y-auto"
            style={{ background: '#f7f1e7', borderTopColor: '#e3d5bd', backdropFilter: 'blur(24px)' }}>
            <nav className="p-4 sm:p-6 max-w-lg mx-auto">
              <WorldZoneHub
                onNavigate={() => setMobileOpen(false)}
                onOpenSecondary={() => { setSecondaryOpen(true); setMobileOpen(false); }}
              />
              <button
                type="button"
                onClick={() => { navigate('/hogyan-mukodik'); setMobileOpen(false); }}
                className="w-full mt-4 py-3 rounded-2xl text-sm font-medium text-[#211d1a] bg-[#fffdf8] border border-[#e3d5bd] transition-colors"
              >
                Hogyan működik?
              </button>
              <button
                type="button"
                onClick={() => { navigate('/otletfal'); setMobileOpen(false); }}
                className="w-full mt-2 py-3 rounded-2xl text-sm font-medium text-[#7a1f2b] bg-[#fffdf8] border border-[#e3d5bd] transition-colors"
              >
                Ötletfal
              </button>
              {!user && (
                <div className="flex gap-2 pt-6 mt-6 border-t border-[#e3d5bd]">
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
            borderBottom: '1px solid #e3d5bd',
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
        className={`relative z-10 ${isHome ? 'world-home-main pb-0' : 'py-0 pb-40 md:pb-24'} ${!isHome ? 'piac-page-shell world-page-shell' : ''} ${isImmersiveHome ? 'immersive-home-main' : ''}`}
        data-zone={activeZone?.id}
      >
        <div className={!isHome ? 'piac-page-content' : ''}>
          <WorldPageTransition path={path}>{children}</WorldPageTransition>
        </div>
      </main>

      {!(isHome && isImmersiveHome) && (
        <div className={`${isHome ? 'home-footer-wrap ' : ''}pb-28 sm:pb-24`}>
          <Footer />
        </div>
      )}

      {!hideChrome && !isHome && <WorldMobileDock onOpenSecondary={() => setSecondaryOpen(true)} />}

      <InlineDevEditor />
          <FeedbackButton />
    </div>
  );
}
