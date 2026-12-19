#!/usr/bin/env node
/**
 * UI/mobil audit regressziós tesztek (2026-12-19).
 * Függőség nélkül fut: node scripts/test-audit-ui.mjs
 * A lebegő elemek geometriáját a forrásban rögzített pozíciókból
 * számolja, hogy átfedés ne térhessen vissza észrevétlenül.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok - ${name}`);
  } catch (err) {
    console.error(`FAIL - ${name}\n  ${err.message}`);
    process.exitCode = 1;
  }
}
const has = (src, needle, msg) => assert.ok(src.includes(needle), msg || `hiányzik: ${needle}`);
const lacks = (src, needle, msg) => assert.ok(!src.includes(needle), msg || `nem kellene szerepelnie: ${needle}`);

/** bottom-[calc(Xrem+env(safe-area...))] érték kinyerése px-ben (16px = 1rem). */
function bottomPx(src, prefix) {
  const m = src.match(new RegExp(`${prefix}\\[calc\\(([0-9.]+)rem`));
  assert.ok(m, `nincs ${prefix} pozíció`);
  return Number(m[1]) * 16;
}

const css = read('src/index.css');
const layout = read('src/components/Layout.tsx');
const feedback = read('src/components/FeedbackButton.tsx');
const bell = read('src/components/NotificationsPanel.tsx');
const pwa = read('src/components/PwaInstallPrompt.tsx');
const chatRoot = read('src/lib/chatPortalRoot.ts');
const chatWidget = read('src/components/ChatWidget.tsx');
const dock = read('src/components/world/WorldMobileDock.tsx');
const router = read('src/lib/router.tsx');

// ── 1) Lebegő gombok: nincs átfedés, modal fölött nem maradnak ──
check('PC jobb oszlop: chat < Hiba gomb < csengő, átfedés nélkül', () => {
  const chatBottom = 20; // computeChatBottomPx alapérték PC-n
  const chatTop = chatBottom + 52; // launcher min-height 3.25rem
  const feedbackBottom = bottomPx(feedback, 'md:bottom-');
  const bellBottom = bottomPx(bell, 'md:bottom-');
  assert.ok(feedbackBottom >= chatTop, `Hiba gomb (${feedbackBottom}) takarja a chatet (teteje ${chatTop})`);
  assert.ok(bellBottom >= feedbackBottom + 44, `csengő (${bellBottom}) takarja a Hiba gombot`);
  has(chatRoot, 'let base = 20;');
});

check('640-767px: dock fölött marad chat és lebegő gombok', () => {
  has(chatWidget, "useMediaQuery('(max-width: 767px)')", 'chat dock-magasság 768 alatt érvényes');
  has(chatRoot, 'if (hasMobileDock) base = 90;', 'chat a 56px dock fölött');
  // A sm: (640px) pozíciók nem kapcsolhatnak PC-elrendezésre dock mellett.
  lacks(feedback, 'sm:bottom-', 'Hiba gomb 640-767 közt mobil pozícióban marad');
  lacks(bell, 'sm:bottom-', 'csengő 640-767 közt mobil pozícióban marad');
  has(dock, 'z-40', 'dock modalok alatt');
});

check('mobil PWA sáv nem fedi a chat-indítót és a csengőt', () => {
  const pwaBottom = bottomPx(pwa, 'bottom-');
  const chatTopMobile = 90 + 52;
  assert.ok(pwaBottom >= chatTopMobile, `PWA (${pwaBottom}) fedi a chatet (teteje ${chatTopMobile})`);
  has(pwa, 'max-w-[min(calc(100vw-7rem),320px)]', 'PWA elég keskeny a bal oldali gomboszlop mellett');
});

check('nyitott modal elrejti a lebegő elemeket és a dockot', () => {
  has(css, 'body:has(.fixed.inset-0:not(.pointer-events-none)) .piac-floating-feedback');
  has(css, 'body:has(.fixed.inset-0:not(.pointer-events-none)) .piac-floating-bell');
  has(css, 'body:has(.fixed.inset-0:not(.pointer-events-none)) .piac-floating-pwa');
  has(css, 'body:has(.fixed.inset-0:not(.pointer-events-none)) .world-mobile-dock');
  has(css, 'body:has(.fixed.inset-0:not(.pointer-events-none)) #piac-chat-mount');
  has(css, '#piac-chat-mount{z-index:70!important}', 'chat nem maximális z-indexen, modal fölé nem kerül');
  assert.ok(css.lastIndexOf('#piac-chat-mount{z-index:70!important}') > css.indexOf('z-index: 2147483647'),
    'a 70-es z-index szabály a régi maximális után áll, tehát felülírja');
  has(feedback, 'fixed inset-0 z-[110]', 'Hiba/ötlet modal a fejléc/dock fölött');
});

check('űrlapos oldalakon nincs lebegő gomb', () => {
  has(layout, '{!hideFloating && <ErrorBoundary fallback={null}><Suspense fallback={null}><FeedbackButton /></Suspense></ErrorBoundary>}');
  has(layout, "path === '/admin'");
  has(chatWidget, "'/login', '/register', '/onboarding', '/reset-password'");
});

// ── 2) Sötét hero elefántcsont címmel ──
check('sötét hero-sáv garantált kontraszttal minden érintett oldalon', () => {
  has(css, '.piac-dark-hero{background:#211d1a;color:#f7f1e7');
  has(css, '.piac-dark-hero h1,.piac-dark-hero h2{color:#f7f1e7!important}');
  for (const page of [
    'src/pages/LoginPage.tsx', 'src/pages/RegisterPage.tsx', 'src/pages/SafetyPage.tsx',
    'src/pages/ProducerSetupPage.tsx', 'src/pages/BusinessSetupPage.tsx',
  ]) {
    has(read(page), 'piac-dark-hero', `${page} címblokk hero-sávban`);
  }
  const jobs = read('src/pages/JobsPage.tsx');
  assert.equal((jobs.match(/piac-dark-hero mb-6/g) || []).length, 4,
    'állás/álláskereső feladás és szerkesztés mind hero-sávban');
});

// ── 3) Csevegőfej nem csúszik fejléc alá ──
check('fejlécmagasság mérve, csevegő és horgony ez alapján számol', () => {
  has(layout, "root.style.setProperty('--piac-sticky-header-h'");
  has(layout, 'ResizeObserver');
  const messages = read('src/pages/MessagesPage.tsx');
  has(messages, 'var(--piac-sticky-header-h,6rem)', 'chat magasság a mért fejléc alapján');
  has(css, 'html{scroll-padding-top:calc(var(--piac-sticky-header-h,6rem)');
});

// ── 4) Hamburger + rendszermenü ──
check('hamburger és rendszermenü nem nyílik egymásra, nincs scroll-vesztés', () => {
  has(layout, "window.dispatchEvent(new CustomEvent('piac:hamburger-open'))");
  has(layout, "window.addEventListener('piac:identity-menu-open'");
  const identity = read('src/components/world/SystemIdentityMenu.tsx');
  has(identity, "window.addEventListener('piac:hamburger-open'");
  has(identity, "window.dispatchEvent(new CustomEvent('piac:identity-menu-open'))");
  has(identity, 'aria-expanded={open}');
  has(layout, 'absolute left-0 right-0 top-full z-40', 'mobil menü overlay, nem tolja a tartalmat');
});

// ── 5) Kereső ──
check('kereső: azonnali szűrés-jelzés, panel X, Escape nem töröl, Szűrők látható', () => {
  const search = read('src/pages/SearchPage.tsx');
  has(search, 'useEffect(() => { setLoading(true); const t=setTimeout(() => fetchListings(0),350);',
    'debounce alatt nem a régi lista látszik');
  has(search, 'setGlobalItems([]);', 'régi globális találat nem marad az új szó alatt');
  has(search, 'aria-controls="search-advanced-filters"');
  has(search, "showFilters ? 'Szűrők zárása' : 'Szűrők'");
  has(search, 'max-sm:static', 'kategória legördülő mobilon nem takar, folyamatban nyílik');
  const box = read('src/components/GlobalSearchBox.tsx');
  has(box, 'aria-label="Javaslatok bezárása"', 'javaslatpanel X gombbal');
  has(box, "if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }",
    'Escape csak panelt zár, szöveget nem töröl');
  has(box, 'aria-label="Keresőszó törlése"');
});

// ── 6) Betöltési állapotok ──
check('nincs 0-számláló/üres villanás, egységes skeleton', () => {
  const jobs = read('src/pages/JobsPage.tsx');
  has(jobs, "{jobsLoading ? '…' : jobsTotal}");
  has(jobs, "{seekersLoading ? '…' : seekersTotal}");
  has(jobs, 'setJobsLoading(true);');
  has(jobs, 'setSeekersLoading(true);');
  const auctions = read('src/pages/AuctionsPage.tsx');
  has(auctions, 'setLoading(true);');
  has(auctions, "countsLoaded ? activeCount : '…'");
  has(css, '.piac-skeleton{background:#f3e7cf');
  const detail = read('src/pages/ListingDetailPage.tsx');
  has(detail, 'lg:grid-cols-5', 'hirdetésrészlet skeleton a valódi elrendezést tükrözi');
  has(detail, 'aspect-[4/3]');
});

// ── 7) Fejléc következetesség ──
check('alsó nav kezdőlapon is, Üzenetek nem triplázódik, szekciósor jelzett', () => {
  has(layout, '{!hideChrome && !(isHome && isImmersiveHome) && <WorldMobileDock');
  const identity = read('src/components/world/SystemIdentityMenu.tsx');
  lacks(identity, "label: 'Üzenetek'", 'rendszermenüben nincs Üzenetek-duplikáció');
  has(layout, 'piac-section-nav-wrap');
  has(layout, 'data-can-scroll-right={sectionNavFade.right}');
  has(layout, "sessionStorage.getItem('piac-section-nav-scroll')", 'szekciósor görgetése megmarad');
  has(layout, "background: '#f7f1e7'", 'fejléc tömör, nem áttetsző');
  lacks(layout, 'blur(48px)', 'nincs áttetsző ragadós fejléc');
  has(layout, 'min-h-[44px] shrink-0 items-center gap-1', 'szekciógomb 44px');
  lacks(layout, 'min-h-[38px]', 'nincs 38px szekciógomb');
});

// ── 8) Admin, URL-állapot, scroll, vissza, ötletfal ──
check('admin termelői tábla görgethető, ikonművelet 44px aria-labellel', () => {
  const admin = read('src/pages/AdminPage.tsx');
  has(admin, 'glass rounded-2xl piac-table-scroll');
  has(css, '.piac-table-scroll{overflow-x:auto');
  has(css, '.piac-table-scroll table{min-width:640px}');
  lacks(admin, 'p-1.5 glass-pill rounded-lg', 'nincs ~26px ikonművelet');
  has(admin, 'aria-label={`Jog visszavonása: ${p.name}`}');
  has(admin, 'aria-label={`Termelő törlése: ${p.name}`}');
  has(admin, 'function selectTab(next: Tab)');
  has(admin, "navigate(next === 'stats' ? '/admin' : `/admin?tab=${next}`)", 'admin fül URL-ben');
});

check('regisztrációs jogi link új lapon, next paraméter megmarad', () => {
  const register = read('src/pages/RegisterPage.tsx');
  has(register, '<a href="/rules" target="_blank" rel="noopener noreferrer"');
  has(register, '<a href="/adatvedelem" target="_blank" rel="noopener noreferrer"');
  has(register, 'const loginHref = nextParam');
  const login = read('src/pages/LoginPage.tsx');
  has(login, 'const registerHref = nextParam');
  has(login, '<a href="/rules" target="_blank" rel="noopener noreferrer"');
});

check('állás feladás/szerkesztés URL-ben, scroll-visszaállítás, vissza-csapda nélkül', () => {
  const jobs = read('src/pages/JobsPage.tsx');
  has(jobs, "view: ['create', 'edit', 'seeker-create', 'seeker-edit'].includes(view) ? view : undefined");
  has(jobs, "sp.get('view')", 'view visszaállítása URL-ből');
  has(router, 'piacScroll: window.scrollY', 'scroll mentése előzménybe');
  has(router, "window.history.scrollRestoration = 'manual'");
  has(router, 'goBack', 'belső Vissza valódi vissza');
  has(router, 'scrollToAnchorWhenReady', 'horgony lazy oldalra ismétléssel');
  has(read('src/lib/urlFilters.ts'), 'const prev = (window.history.state ?? {})',
    'szűrő-URL nem törli a router history-állapotát');
});

check('ötletfal: hiba és üres állapot nem egyszerre, retry van', () => {
  const wall = read('src/pages/IdeaWallPage.tsx');
  has(wall, 'error && ideas.length === 0');
  has(wall, 'Ez betöltési hiba, nem azt jelenti, hogy nincs ötlet.');
  assert.ok((wall.match(/Újrapróbálom/g) || []).length >= 2, 'retry gomb hibaállapotban');
});

console.log(`\n${passed} ellenőrzés kész${process.exitCode ? ' (HIBÁVAL)' : ''}.`);
