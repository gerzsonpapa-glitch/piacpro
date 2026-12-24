import { useEffect } from 'react';

export const SITE_NAME = 'PiacPro';
export const BASE_URL = 'https://piacpro.hu';
const DEFAULT_IMAGE = '/og-image.jpg?v=20261219';
/** Az index.html alapértékeivel egyeznie kell (cím, leírás, kép, képaláírás). */
const DEFAULT_IMAGE_ALT = 'PiacPro – A magyarok piactere';
const DEFAULT_DESC =
  'PiacPro – reklámmentes magyar közösségi piactér. Adj el, vegyél, licitálj, keress munkát, találj helyi termelőt, szakembert és közösségi segítséget a közeledben. Ingyenes hirdetésfeladás.';

export interface SEOOptions {
  title?: string;
  description?: string;
  image?: string;
  path?: string;
  type?: 'website' | 'article' | 'product';
  noindex?: boolean;
  /** Megosztókép leírása (og:image:alt / twitter:image:alt); alapból az oldalcím. */
  imageAlt?: string;
}

function setMeta(name: string, content: string, attr: 'name' | 'property' = 'name') {
  let el = document.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function removeMeta(name: string, attr: 'name' | 'property' = 'name') {
  document.querySelector(`meta[${attr}="${name}"]`)?.remove();
}

function setLink(rel: string, href: string) {
  let el = document.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/** hreflang alternatíva: az index.html csak a főoldalra mutat, ezért
 *  minden oldalon a saját kanonikus címre kell átállítani, különben
 *  minden aloldal a főoldal nyelvi változatának látszana. */
function setAlternate(hreflang: string, href: string) {
  let el = document.querySelector(
    `link[rel="alternate"][hreflang="${hreflang}"]`,
  ) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'alternate');
    el.setAttribute('hreflang', hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/** Kanonikus útvonal: lekérdezés/horgony és záró perjel nélkül. */
function normalizePath(path: string): string {
  const pathname = path.split(/[?#]/)[0] || '/';
  if (pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

function absoluteUrl(value: string): string {
  if (/^https?:\/\//i.test(value)) return value;
  return `${BASE_URL}${value.startsWith('/') ? '' : '/'}${value}`;
}

function fullTitle(title?: string): string {
  const trimmed = title?.trim();
  if (!trimmed) return `${SITE_NAME} – magyar közösségi piactér`;
  // Ne legyen „PiacPro | PiacPro”, ha a hívó már tartalmazza a márkanevet.
  if (trimmed === SITE_NAME || trimmed.endsWith(`| ${SITE_NAME}`)) return trimmed;
  return `${trimmed} | ${SITE_NAME}`;
}

function clampDescription(value: string): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= 160) return clean;
  const cut = clean.slice(0, 157);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function useSEO({ title, description, image, path, type = 'website', noindex = false, imageAlt }: SEOOptions) {
  useEffect(() => {
    const pageTitle = fullTitle(title);
    const desc = clampDescription(description?.trim() || DEFAULT_DESC);
    const isDefaultImage = !image || image === DEFAULT_IMAGE;
    const alt = imageAlt?.trim() || (isDefaultImage ? DEFAULT_IMAGE_ALT : pageTitle);
    const img = absoluteUrl(image || DEFAULT_IMAGE);
    const url = `${BASE_URL}${normalizePath(path || window.location.pathname)}`;

    document.title = pageTitle;

    setMeta('description', desc);
    setMeta(
      'robots',
      noindex ? 'noindex,nofollow' : 'index,follow,max-image-preview:large,max-snippet:-1',
    );

    // Open Graph
    setMeta('og:title', pageTitle, 'property');
    setMeta('og:description', desc, 'property');
    setMeta('og:image', img, 'property');
    // Az index.html-ben szereplő secure_url-t is szinkronban kell tartani,
    // különben részletező oldalon a főoldali képre mutatna.
    setMeta('og:image:secure_url', img, 'property');
    setMeta('og:image:alt', alt, 'property');
    if (img === `${BASE_URL}${DEFAULT_IMAGE}`) {
      // Csak az alapértelmezett megosztókép mérete ismert biztosan.
      setMeta('og:image:width', '1200', 'property');
      setMeta('og:image:height', '630', 'property');
      setMeta('og:image:type', 'image/jpeg', 'property');
    } else {
      // Más képnél az index.html-ből maradt méret/típus félrevezető lenne.
      removeMeta('og:image:width', 'property');
      removeMeta('og:image:height', 'property');
      removeMeta('og:image:type', 'property');
    }
    setMeta('og:url', url, 'property');
    setMeta('og:type', type, 'property');
    setMeta('og:site_name', SITE_NAME, 'property');
    setMeta('og:locale', 'hu_HU', 'property');

    // Twitter Card
    setMeta('twitter:card', 'summary_large_image');
    setMeta('twitter:title', pageTitle);
    setMeta('twitter:description', desc);
    setMeta('twitter:image', img);
    setMeta('twitter:image:alt', alt);

    // Canonical + nyelvi alternatívák (egynyelvű oldal: saját cím)
    setLink('canonical', url);
    setAlternate('hu', url);
    setAlternate('x-default', url);
  }, [title, description, image, path, type, noindex, imageAlt]);
}

// Pre-built configs for static pages.
// Minden bejegyzéshez tartozik kanonikus `path`, hogy a canonical cím
// ne a pillanatnyi (pl. záró perjeles) címsorból származzon.
export const SEO_PAGES = {
  home: {
    title: undefined,
    description: DEFAULT_DESC,
    path: '/',
  },
  search: {
    title: 'Hirdetések',
    description: 'Használt és új termékek a közeledben: elektronika, bútor, ruha, autó és sok más, reklám nélkül – PiacPro hirdetések.',
    path: '/search',
  },
  auctions: {
    title: 'Aukciók',
    description: 'Online aukciók Magyarországon, reklám nélkül. Licitálj helyi eladók termékeire – PiacPro Aukciók.',
    path: '/auctions',
  },
  jobs: {
    title: 'Álláskeresés és álláshirdetések',
    description: 'Keress munkát vagy hirdess meg állásokat Magyarországon. Teljes és részmunkaidős állások, távmunka lehetőségek, fizikai és szellemi munkák – PiacPro Állások.',
    path: '/jobs',
  },
  producers: {
    title: 'Helyi termelők',
    description: 'Írj közvetlenül a termelőnek! Friss zöldség, tejtermék, méz, tojás – helyi gazdáktól PiacPrón.',
    path: '/producers',
  },
  favorites: {
    title: 'Kedvenceim',
    description: undefined,
    path: '/favorites',
    noindex: true,
  },
  notifications: { title: 'Értesítések', description: undefined, path: '/notifications', noindex: true },
  settings: { title: 'Beállítások', description: undefined, path: '/settings', noindex: true },
  messages: {
    title: 'Üzenetek',
    description: 'Üzenetváltás vásárlókkal és eladókkal a PiacPro piactéren.',
    path: '/messages',
    noindex: true,
  },
  admin: {
    title: 'Adminisztráció',
    description: undefined,
    path: '/admin',
    noindex: true,
  },
  rules: {
    title: 'Felhasználási szabályzat',
    description: 'A PiacPro felhasználási feltételei és közösségi szabályai: hirdetések, aukciók, állások, üzenetek és moderáció.',
    path: '/rules',
  },
  privacy: {
    title: 'Adatvédelem',
    description: 'A PiacPro adatkezelési tájékoztatója: milyen adatokat kezelünk, miért, és milyen jogaid vannak.',
    path: '/adatvedelem',
  },
  howItWorks: {
    title: 'Hogyan működik?',
    description: 'Használati útmutató: hirdetések, aukciók, állások, vállalkozások, termelők és üzenetek — lépésről lépésre.',
    path: '/hogyan-mukodik',
  },
  safety: {
    title: 'Biztonsági tippek',
    description: 'Csalás elleni tippek a PiacPrón: előreutalás, külső link, kód, személyes átvétel, jelentés, képengedély és önéletrajz.',
    path: '/biztonsag',
  },
  ideaWall: {
    title: 'Ötletfal',
    description: 'Mondd el, mit fejlesszünk a PiacPrón – közösségi ötletek és visszajelzések egy helyen.',
    path: '/otletfal',
  },
  localBusinesses: {
    title: 'Helyi vállalkozások',
    description: 'Fedezz fel helyi szolgáltatókat, kézműveseket és vállalkozásokat a környékeden, és írj nekik üzenetet – PiacPro.',
    path: '/helyi-vallalkozasok',
  },
  businessHub: {
    title: 'Vállalkozások',
    description: 'Termelői profil vagy helyi vállalkozás a PiacPrón — válaszd ki, melyik illik hozzád, és mutatkozz be a környékbelieknek reklám nélkül.',
    path: '/uzleti',
  },
  // Bejelentkezéshez kötött / űrlap jellegű oldalak: egyedi cím,
  // de keresőben nem szerepelnek.
  login: { title: 'Bejelentkezés', description: undefined, path: '/login', noindex: true },
  register: { title: 'Regisztráció', description: undefined, path: '/register', noindex: true },
  resetPassword: { title: 'Jelszó visszaállítása', description: undefined, path: '/reset-password', noindex: true },
  onboarding: { title: 'Üdvözöl a PiacPro!', description: undefined, path: '/onboarding', noindex: true },
  createListing: { title: 'Hirdetés feladása', description: undefined, path: '/create', noindex: true },
  createAuction: { title: 'Aukció indítása', description: undefined, path: '/create-auction', noindex: true },
  editListing: { title: 'Hirdetés szerkesztése', description: undefined, noindex: true },
  checkout: { title: 'Átvétel egyeztetése', description: undefined, noindex: true },
  profile: { title: 'Profil', description: undefined, noindex: true },
  businessRegister: { title: 'Vállalkozás regisztrációja', description: undefined, path: '/vallalkozas-regisztracio', noindex: true },
  myBusiness: { title: 'Vállalkozásom', description: undefined, path: '/vallalkozasom', noindex: true },
  producerApply: { title: 'Termelői profil', description: undefined, noindex: true },
  notFound: { title: 'Az oldal nem található', description: undefined, noindex: true },
  redirect: { title: 'Átirányítás', description: undefined, noindex: true },
  // Rejtett funkciók: útvonaluk átirányít, keresőben nem ígérjük őket.
  // A címük ettől még egyedi, hogy ne ütközzön élő oldal címével.
  shops: { title: 'Boltok', description: undefined, path: '/shops', noindex: true },
  donations: { title: 'Adományok', description: undefined, path: '/donations', noindex: true },
  forum: { title: 'Fórum', description: undefined, path: '/forum', noindex: true },
  discover: { title: 'Felfedezés', description: undefined, path: '/discover', noindex: true },
  vedelem: { title: 'Vásárlóvédelem', description: undefined, path: '/vedelem', noindex: true },
  offers: { title: 'Ajánlatok', description: undefined, path: '/offers/create', noindex: true },
  piacAi: { title: 'Piac AI', description: undefined, path: '/piac-ai', noindex: true },
} as const;

/**
 * Azoknak az útvonalaknak a SEO-beállítása, amelyek oldala maga nem
 * hív useSEO-t. Enélkül az előző oldal címe, leírása és robots
 * beállítása öröklődne (pl. Admin után a Hirdetés feladása is
 * noindex maradna, Kedvencek után az Ötletfal „Kedvenceim” címet kapna).
 * Az App.tsx alkalmazza; null esetén az oldal maga kezeli a SEO-t.
 */
export function seoForRouteWithoutOwnMeta(path: string): SEOOptions | null {
  switch (path) {
    // A HomePage nem hív useSEO-t: enélkül aloldalról visszalépve az
    // előző oldal címe/OG-metája maradna a főoldalon.
    case '/': return SEO_PAGES.home;
    case '/login': return SEO_PAGES.login;
    case '/register': return SEO_PAGES.register;
    case '/reset-password': return SEO_PAGES.resetPassword;
    // Az OnboardingPage saját címet állít, de indexelhetően; ez a
    // beállítás a cím megtartásával noindexre váltja.
    case '/onboarding': return SEO_PAGES.onboarding;
    case '/create': return SEO_PAGES.createListing;
    case '/create-auction': return SEO_PAGES.createAuction;
    case '/otletfal': return SEO_PAGES.ideaWall;
    case '/vallalkozas-regisztracio': return SEO_PAGES.businessRegister;
    case '/vallalkozasom': return SEO_PAGES.myBusiness;
    case '/producers/apply': return { ...SEO_PAGES.producerApply, path };
    // Rejtett modulok: átirányítanak, de ha bármelyik mégis renderelődne,
    // akkor is noindex maradjon (ne ígérjünk fórumot/adományt/webshopot/védelmet).
    case '/notifications': return SEO_PAGES.notifications;
    case '/settings': return SEO_PAGES.settings;
    case '/shops': return SEO_PAGES.shops;
    case '/donations': return SEO_PAGES.donations;
    case '/forum': return SEO_PAGES.forum;
    case '/discover': return SEO_PAGES.discover;
    case '/vedelem': return SEO_PAGES.vedelem;
    case '/offers/create': return SEO_PAGES.offers;
    case '/piac-ai':
    case '/ai-assistant': return SEO_PAGES.piacAi;
    default:
      break;
  }
  if (path === '/profile' || path.startsWith('/profile/')) {
    return { ...SEO_PAGES.profile, path };
  }
  if (path.startsWith('/edit-listing/')) return { ...SEO_PAGES.editListing, path };
  if (path.startsWith('/checkout/')) return { ...SEO_PAGES.checkout, path };
  if (path.startsWith('/shops/')) return { ...SEO_PAGES.shops, path };
  if (path.startsWith('/donations/')) return { ...SEO_PAGES.donations, path };
  if (path.startsWith('/forum/')) return { ...SEO_PAGES.forum, path };
  if (path.startsWith('/offers/')) return { ...SEO_PAGES.offers, path };
  if (path.startsWith('/chat/')) return { ...SEO_PAGES.messages, path };
  if (path.startsWith('/producers/') && path.endsWith('/edit')) {
    return { ...SEO_PAGES.producerApply, path };
  }
  return null;
}
