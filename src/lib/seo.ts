import { useEffect } from 'react';

const SITE_NAME = 'PiacPro';
const BASE_URL = 'https://piacpro.hu';
const DEFAULT_IMAGE = '/zones/hub.jpg';
const DEFAULT_DESC =
  'PiacPro – reklámmentes magyar közösségi piactér. Adj el, vegyél, licitálj, keress munkát, találj helyi termelőt a közeledben. Ingyenes hirdetésfeladás.';

export interface SEOOptions {
  title?: string;
  description?: string;
  image?: string;
  path?: string;
  type?: 'website' | 'article' | 'product';
  noindex?: boolean;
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

export function useSEO({ title, description, image, path, type = 'website', noindex = false }: SEOOptions) {
  useEffect(() => {
    const pageTitle = fullTitle(title);
    const desc = description?.trim() || DEFAULT_DESC;
    const img = absoluteUrl(image || DEFAULT_IMAGE);
    const url = `${BASE_URL}${normalizePath(path || window.location.pathname)}`;

    document.title = pageTitle;

    setMeta('description', desc);
    setMeta('robots', noindex ? 'noindex,nofollow' : 'index,follow');

    // Open Graph
    setMeta('og:title', pageTitle, 'property');
    setMeta('og:description', desc, 'property');
    setMeta('og:image', img, 'property');
    setMeta('og:image:alt', pageTitle, 'property');
    if (img === `${BASE_URL}${DEFAULT_IMAGE}`) {
      // Csak az alapértelmezett megosztókép mérete ismert biztosan.
      setMeta('og:image:width', '1920', 'property');
      setMeta('og:image:height', '1280', 'property');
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
    setMeta('twitter:image:alt', pageTitle);

    // Canonical
    setLink('canonical', url);
  }, [title, description, image, path, type, noindex]);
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
    description: 'Írj közvetlenül a termelőnek! Bioélelmiszer, friss zöldség, tejtermék, méz, tojás – helyi gazdáktól PiacPrón.',
    path: '/producers',
  },
  favorites: {
    title: 'Kedvenceim',
    description: undefined,
    path: '/favorites',
    noindex: true,
  },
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
  // Bejelentkezéshez kötött / űrlap jellegű oldalak: egyedi cím,
  // de keresőben nem szerepelnek.
  login: { title: 'Bejelentkezés', description: undefined, path: '/login', noindex: true },
  register: { title: 'Regisztráció', description: undefined, path: '/register', noindex: true },
  resetPassword: { title: 'Jelszó visszaállítása', description: undefined, path: '/reset-password', noindex: true },
  onboarding: { title: 'Üdvözöl a PiacPro!', description: undefined, path: '/onboarding', noindex: true },
  createListing: { title: 'Hirdetés feladása', description: undefined, path: '/create', noindex: true },
  createAuction: { title: 'Aukció indítása', description: undefined, path: '/create-auction', noindex: true },
  editListing: { title: 'Hirdetés szerkesztése', description: undefined, noindex: true },
  checkout: { title: 'Vásárlás egyeztetése', description: undefined, noindex: true },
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
    default:
      break;
  }
  if (path === '/profile' || path.startsWith('/profile/')) {
    return { ...SEO_PAGES.profile, path };
  }
  if (path.startsWith('/edit-listing/')) return { ...SEO_PAGES.editListing, path };
  if (path.startsWith('/checkout/')) return { ...SEO_PAGES.checkout, path };
  if (path.startsWith('/producers/') && path.endsWith('/edit')) {
    return { ...SEO_PAGES.producerApply, path };
  }
  return null;
}
