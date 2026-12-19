import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { prefetchRoute } from './routePrefetch';

export interface NavigateOptions {
  /** Igaz esetén nem kerül új bejegyzés a böngésző előzményeibe
   *  (átirányításoknál ez akadályozza meg a „vissza” gomb csapdáját). */
  replace?: boolean;
}

interface RouterContextType {
  path: string;
  search: string;
  hash: string;
  navigate: (path: string, options?: NavigateOptions) => void;
  /** Belső „Vissza”: ha van előzményünk az appban, valódi vissza
   *  (scroll-pozícióval), különben a megadott lista replace-szel —
   *  így a Vissza gomb nem hoz létre vissza-csapdát. */
  goBack: (fallback: string) => void;
  params: Record<string, string>;
}

export const RouterContext = createContext<RouterContextType>({
  path: '/',
  search: '',
  hash: '',
  navigate: () => {},
  goBack: () => {},
  params: {},
});

export function useRouter() {
  return useContext(RouterContext);
}

// A sorrend számít: a konkrétabb minták megelőzik az általánosakat.
const ROUTE_PATTERNS = [
  '/listing/:id',
  '/auction/:id',
  '/edit-listing/:id',
  '/checkout/:id',
  '/profile/:id',
  '/chat/:id',
  '/job/:id',
  '/jobs/seeker/:seekerId',
  '/jobs/:id',
  '/shops/:slug',
  '/producers/:id/edit',
  '/producers/:id',
  '/donations/edit/:id',
  '/donations/:id',
  '/offers/:id',
  '/helyi-vallalkozasok/:id',
  '/forum/:slug',
];

// Pontos útvonalak, amelyek paraméteres mintára is illeszkednének
// (pl. /producers/apply nem „apply” azonosítójú termelő).
const RESERVED_EXACT_PATHS = new Set([
  '/producers/apply',
  '/donations/create',
  '/offers/create',
  '/forum/hibak',
]);

function normalizePathname(p: string): string {
  if (!p || p === '/') return '/';
  const withoutTrailingSlash = p.replace(/\/+$/, '');
  return withoutTrailingSlash || '/';
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseParams(path: string): Record<string, string> {
  if (RESERVED_EXACT_PATHS.has(path)) return {};
  for (const pattern of ROUTE_PATTERNS) {
    const regex = new RegExp('^' + pattern.replace(/:([^/]+)/g, '([^/]+)') + '$');
    const match = path.match(regex);
    if (match) {
      const paramNames = pattern.match(/:([^/]+)/g)?.map((p) => p.slice(1)) || [];
      const params: Record<string, string> = {};
      paramNames.forEach((name, i) => {
        params[name] = safeDecode(match[i + 1]);
      });
      return params;
    }
  }
  return {};
}

interface LocationState {
  path: string;
  search: string;
  hash: string;
}

function readLocation(): LocationState {
  return {
    path: normalizePathname(window.location.pathname || '/'),
    search: window.location.search || '',
    hash: window.location.hash || '',
  };
}

interface HistoryState { piacDepth?: number; piacScroll?: number }

function currentHistoryState(): HistoryState {
  const s = window.history.state as HistoryState | null;
  return s && typeof s === 'object' ? s : {};
}

/** Horgony keresése ismétléssel: lazy oldal esetén az elem csak a
 *  chunk betöltése után jelenik meg, egyszeri keresés nem elég. */
function scrollToAnchorWhenReady(id: string) {
  let tries = 0;
  const attempt = () => {
    const anchor = document.getElementById(id);
    if (anchor) { anchor.scrollIntoView(); return; }
    if (++tries < 40) window.setTimeout(attempt, 50);
  };
  attempt();
}

export function useRouterProvider(): RouterContextType {
  const [location, setLocation] = useState<LocationState>(readLocation);

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    if (currentHistoryState().piacDepth === undefined) {
      window.history.replaceState({ ...currentHistoryState(), piacDepth: 0 }, '');
    }
    const onPopState = (e: PopStateEvent) => {
      setLocation(readLocation());
      const state = (e.state ?? {}) as HistoryState;
      if (window.location.hash) {
        scrollToAnchorWhenReady(safeDecode(window.location.hash.slice(1)));
        return;
      }
      const y = typeof state.piacScroll === 'number' ? state.piacScroll : 0;
      // Lazy tartalomnál a magasság később áll be: többször próbáljuk.
      let tries = 0;
      const restore = () => {
        window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
        if (Math.abs(window.scrollY - y) > 4 && ++tries < 20) window.setTimeout(restore, 50);
      };
      requestAnimationFrame(restore);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((newPath: string, options?: NavigateOptions) => {
    // Külső címre / mailto: / tel: hivatkozásra a böngésző navigáljon,
    // ne a belső router próbálja útvonalként értelmezni.
    let url: URL;
    try {
      url = new URL(newPath, window.location.origin);
    } catch {
      window.location.assign(newPath);
      return;
    }
    if (url.origin !== window.location.origin) {
      window.location.assign(url.href);
      return;
    }

    const next: LocationState = {
      path: normalizePathname(url.pathname),
      search: url.search,
      hash: url.hash,
    };
    const target = `${next.path}${next.search}${next.hash}`;
    const current = `${normalizePathname(window.location.pathname)}${window.location.search}${window.location.hash}`;

    if (target !== current) {
      const state = currentHistoryState();
      if (options?.replace) {
        window.history.replaceState({ ...state, piacDepth: state.piacDepth ?? 0 }, '', target);
      } else {
        // A jelenlegi oldal scroll-pozícióját az előzménybe mentjük,
        // hogy Visszánál oda térjünk vissza, ahol tartottunk.
        window.history.replaceState({ ...state, piacScroll: window.scrollY }, '');
        window.history.pushState({ piacDepth: (state.piacDepth ?? 0) + 1 }, '', target);
      }
      setLocation(next);
    }

    if (next.hash) {
      scrollToAnchorWhenReady(safeDecode(next.hash.slice(1)));
      return;
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const goBack = useCallback((fallback: string) => {
    if ((currentHistoryState().piacDepth ?? 0) > 0) window.history.back();
    else navigate(fallback, { replace: true });
  }, [navigate]);

  // A paraméterek szinkronban, az első rendereléskor is elérhetők.
  // (Korábban effect töltötte őket, ezért közvetlen betöltéskor az
  // átirányítók azonosító nélkül, a részletező oldalak üres
  // azonosítóval indultak.)
  const params = useMemo(() => parseParams(location.path), [location.path]);

  return { path: location.path, search: location.search, hash: location.hash, navigate, goBack, params };
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  children: ReactNode;
}

export function Link({ to, children, onClick, target, onMouseEnter, onFocus, onTouchStart, ...rest }: LinkProps) {
  const { navigate, path } = useRouter();
  const targetPath = normalizePathname(to.split(/[?#]/)[0] || '/');
  const isCurrent = targetPath === path;

  function handleClick(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented) return;
    // Új lap / új ablak / letöltés: a böngésző alapműködése maradjon.
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (target && target !== '_self') return;
    e.preventDefault();
    navigate(to);
  }

  return (
    <a
      href={to}
      target={target}
      aria-current={isCurrent ? 'page' : undefined}
      onClick={handleClick}
      onMouseEnter={(e) => { prefetchRoute(to); onMouseEnter?.(e); }}
      onFocus={(e) => { prefetchRoute(to); onFocus?.(e); }}
      onTouchStart={(e) => { prefetchRoute(to); onTouchStart?.(e); }}
      {...rest}
    >
      {children}
    </a>
  );
}
