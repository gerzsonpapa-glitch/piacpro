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
            className={`${compact && item.path === '/messages' ? 'md:hidden ' : ''}${compact && item.path === '/create' ? 'sm:hidden ' : ''}home-header-quick-nav__btn flex min-h-[44px] shrink-0 items-center gap-1.5 px-2.5 py-1.5 xl:px-3 xl:text-xs rounded-xl text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] ${
              item.match
                ? 'bg-[#7a1f2b]/15 text-[#7a1f2b] border border-[#7a1f2b]/30'
                : 'text-[#4a4239] hover:text-[#7a1f2b] hover:bg-[#f7f1e7] border border-transparent'
            }`}
          >
            <Icon className="w-3.5 h-3.5 flex-shrink-0" />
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
