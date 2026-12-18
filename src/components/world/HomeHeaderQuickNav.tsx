import {
  Home, User, MessageCircle, PlusCircle, LayoutDashboard,
} from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useAuth } from '../../contexts/AuthContext';

export default function HomeHeaderQuickNav({ compact = false }: { compact?: boolean }) {
  const { navigate, path } = useRouter();
  const { user, profile, unreadCount } = useAuth();

  if (!user) return null;

  const profilePath = `/profile/${user.id}`;
  const isAdmin = profile?.is_admin || profile?.is_super_admin;

  const allItems = [
    { icon: Home, label: 'Főoldal', path: '/', match: path === '/' },
    { icon: User, label: 'Profilom', path: profilePath, match: path === profilePath },
    { icon: MessageCircle, label: 'Üzenetek', path: '/messages', badge: unreadCount, match: path === '/messages' },
    { icon: PlusCircle, label: 'Hirdetés feladása', path: '/create', match: path === '/create' },
    ...(isAdmin
      ? [{ icon: LayoutDashboard, label: 'Admin vezérlő', path: '/admin', match: path === '/admin' }]
      : []),
  ];
  // PC-n az Üzenetek és a Hirdetés feladása már a fejléc jobb oldalán
  // szerepel egyetlen jelvénnyel — itt nem duplikáljuk. Compact nézetben
  // csak azon a szélességen mutatjuk őket, ahol a fejlécgomb még rejtett:
  // Üzenetek md alatt, Hirdetés feladása sm alatt.
  const items = compact
    ? allItems
    : allItems.filter((item) => item.path !== '/messages' && item.path !== '/create');

  return (
    <nav
      className={`home-header-quick-nav flex items-center gap-1 flex-shrink-0 ${
        compact ? 'overflow-x-auto scrollbar-none max-w-full py-0.5' : 'hidden xl:flex'
      }`}
      aria-label="Gyors navigáció"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.path}
            type="button"
            onClick={() => navigate(item.path)}
            title={item.label}
            aria-label={'badge' in item && item.badge ? `${item.label}, ${item.badge} olvasatlan` : item.label}
            aria-current={item.match ? 'page' : undefined}
            style={{
              border: 'none',
              borderRadius: '14px',
              background: item.match ? '#7a1f2b' : '#fffaf0',
              color: item.match ? '#ffffff' : '#211d1a',
              boxShadow: item.match
                ? 'inset 0 0 0 1px #7a1f2b'
                : 'inset 0 0 0 1px rgba(227,213,189,0.55)',
              outline: 'none',
              backdropFilter: 'none',
              WebkitBackdropFilter: 'none',
            }}
            className={`${compact && item.path === '/messages' ? 'md:hidden ' : ''}${compact && item.path === '/create' ? 'sm:hidden ' : ''}home-header-quick-nav__btn flex min-h-[44px] shrink-0 items-center gap-2 border-0 px-3 py-2 rounded-[14px] text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]`}
          >
            <Icon aria-hidden="true" strokeWidth={2} className="h-5 w-5 flex-shrink-0" style={{ color: item.match ? '#ffffff' : '#7a1f2b', filter: 'none' }} />
            <span>{item.label}</span>
            {'badge' in item && item.badge ? (
              <span aria-hidden="true" className="min-w-[1rem] h-4 px-0.5 bg-red-500 text-white text-[9px] font-black rounded-full flex items-center justify-center">
                {item.badge > 9 ? '9+' : item.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
