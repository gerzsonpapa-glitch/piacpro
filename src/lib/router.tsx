import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';

interface RouterContextType {
  path: string;
  search: string;
  navigate: (path: string) => void;
  params: Record<string, string>;
}

export const RouterContext = createContext<RouterContextType>({
  path: '/',
  search: '',
  navigate: () => {},
  params: {},
});

export function useRouter() {
  return useContext(RouterContext);
}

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
  '/producers/:id',
  '/donations/edit/:id',
  '/donations/:id',
  '/offers/:id',
  '/helyi-vallalkozasok/:id',
  '/forum/:slug',
];

export function useRouterProvider(): RouterContextType {
  const normalize = (p: string) => p.length > 1 ? p.replace(/\/+$/, '') || '/' : p;
  const [path, setPath] = useState(normalize(window.location.pathname || '/'));
  const [search, setSearch] = useState(window.location.search || '');
  const [params, setParams] = useState<Record<string, string>>({});

  useEffect(() => {
    const onPopState = () => {
      setPath(normalize(window.location.pathname));
      setSearch(window.location.search);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((newPath: string) => {
    window.history.pushState({}, '', newPath);
    const [pathname, qs] = newPath.split('?');
    setPath(normalize(pathname));
    setSearch(qs ? `?${qs}` : '');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  useEffect(() => {
    const currentParams: Record<string, string> = {};
    for (const pattern of ROUTE_PATTERNS) {
      const regex = new RegExp('^' + pattern.replace(/:([^/]+)/g, '([^/]+)') + '$');
      const match = path.match(regex);
      if (match) {
        const paramNames = pattern.match(/:([^/]+)/g)?.map((p) => p.slice(1)) || [];
        paramNames.forEach((name, i) => { currentParams[name] = match[i + 1]; });
        break;
      }
    }
    setParams(currentParams);
  }, [path]);

  return { path, search, navigate, params };
}

export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  const { navigate } = useRouter();
  return (
    <a href={to} className={className} onClick={(e) => { e.preventDefault(); navigate(to); }}>
      {children}
    </a>
  );
}
