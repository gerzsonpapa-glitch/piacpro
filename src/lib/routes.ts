/**
 * Központi útvonal-regiszter — App.tsx és redirectek szinkronban tartása.
 *
 * APP_ROUTES: élő, kanonikus útvonalak.
 * LEGACY_REDIRECTS: régi / rejtett modulok pontos útvonalai és a
 * céljuk. A paraméteres régi útvonalakat (pl. /shops/:slug,
 * /donations/:id) az App.tsx irányítja át.
 */
export const APP_ROUTES = {
  home: '/',
  login: '/login',
  register: '/register',
  resetPassword: '/reset-password',
  onboarding: '/onboarding',
  howItWorks: '/hogyan-mukodik',
  safety: '/biztonsag',
  businessHub: '/uzleti',
  createListing: '/create',
  createAuction: '/create-auction',
  auctions: '/auctions',
  search: '/search',
  favorites: '/favorites',
  messages: '/messages',
  profile: '/profile',
  admin: '/admin',
  rules: '/rules',
  privacy: '/adatvedelem',
  ideaWall: '/otletfal',
  jobs: '/jobs',
  producers: '/producers',
  producersApply: '/producers/apply',
  localBusinesses: '/helyi-vallalkozasok',
  businessRegister: '/vallalkozas-regisztracio',
  myBusiness: '/vallalkozasom',
} as const;

/** Régi vagy rejtett útvonal → kanonikus cél (pontos egyezés). */
export const LEGACY_REDIRECTS: Record<string, string> = {
  '/discover': '/search',
  '/shops': '/helyi-vallalkozasok',
  '/my-shop': '/vallalkozasom',
  '/donations': '/',
  '/donations/create': '/',
  '/offers': '/search',
  '/offers/create': '/create',
  '/kozosseg': '/search?type=community',
  '/forum': '/otletfal',
  '/forum/hibak': '/otletfal',
  '/vedelem': '/',
  '/piac-ai': '/',
  '/ai-assistant': '/',
  '/job': '/jobs',
  '/chat': '/messages',
  '/listing': '/search',
  '/auction': '/auctions',
  '/create-job': '/jobs?create=1',
  // Jogi oldalak kézenfekvő magyar aliasai.
  '/aszf': '/rules',
  '/szabalyzat': '/rules',
  '/adatvedelmi-tajekoztato': '/adatvedelem',
};

/** Paraméteres élő útvonalak előtagjai (az előtag után azonosító áll). */
const PARAM_PREFIXES = [
  '/listing/',
  '/auction/',
  '/edit-listing/',
  '/checkout/',
  '/profile/',
  '/chat/',
  '/jobs/seeker/',
  '/jobs/',
  '/producers/',
  '/helyi-vallalkozasok/',
] as const;

/** Paraméteres régi útvonalak előtagjai (átirányítással élnek tovább). */
const LEGACY_PARAM_PREFIXES = [
  '/job/',
  '/shops/',
  '/donations/edit/',
  '/donations/',
  '/offers/',
  '/forum/',
] as const;

function normalize(path: string): string {
  const pathname = path.split(/[?#]/)[0] || '/';
  if (pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

export function isKnownAppPath(path: string): boolean {
  const normalized = normalize(path);
  if (normalized === '/') return true;
  const exact = new Set<string>([...Object.values(APP_ROUTES), ...Object.keys(LEGACY_REDIRECTS)]);
  if (exact.has(normalized)) return true;
  // Az előtag után pontosan egy azonosító-szegmens állhat, különben 404.
  // (Extra szegmensnél, pl. /listing/<id>/extra, a router nem ad paramétert,
  // a részletező oldal pedig azonosító nélkül örökre betöltésben maradna.)
  // Egyetlen kivétel a termelő-szerkesztő: /producers/<id>/edit.
  return [...PARAM_PREFIXES, ...LEGACY_PARAM_PREFIXES].some((prefix) => {
    if (!normalized.startsWith(prefix)) return false;
    const rest = normalized.slice(prefix.length);
    if (!rest) return false;
    if (!rest.includes('/')) return true;
    return prefix === '/producers/' && /^[^/]+\/edit$/.test(rest);
  });
}
