import { Briefcase, Home, Leaf, MessageCircle, Store, Tag, User } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useAuth } from '../../contexts/AuthContext';

/**
 * Mobil alsó navigáció: képernyő aljához rögzített hagyományos sáv, nem lebeg.
 * Főoldal · Hirdetések · Állások · Termelők · Vállalkozások · Üzenetek · Profil.
 * Feladás gomb nincs az alsó sávban, így az ikonok és feliratok nagyobbak.
 * Vendégnél az Üzenetek/Profil bejelentkezés után folytatódik.
 */
export default function WorldMobileDock(_props: {
  onOpenSecondary: () => void;
}) {
  const { navigate, path } = useRouter();
  const { user } = useAuth();

  const items = [
    {
      key: 'home', label: 'Főoldal', display: 'Főoldal', Icon: Home,
      target: '/', active: path === '/',
    },
    {
      key: 'listings', label: 'Hirdetések', display: 'Hirdetések', Icon: Tag,
      target: '/search', active: path === '/search' || path.startsWith('/listing/') || path === '/discover',
    },
    {
      key: 'jobs', label: 'Állások', display: 'Állások', Icon: Briefcase,
      target: '/jobs', active: path === '/jobs' || path.startsWith('/jobs/'),
    },
    {
      key: 'producers', label: 'Termelők', display: 'Termelők', Icon: Leaf,
      target: '/producers', active: path === '/producers' || path.startsWith('/producers/'),
    },
    {
      key: 'businesses', label: 'Vállalkozások', display: 'Cégek', Icon: Store,
      target: '/helyi-vallalkozasok',
      active: path === '/helyi-vallalkozasok' || path.startsWith('/helyi-vallalkozasok/'),
    },
    {
      key: 'messages', label: 'Üzenetek', display: 'Üzenetek', Icon: MessageCircle,
      target: user ? '/messages' : '/login?next=/messages',
      active: path.startsWith('/messages') || path.startsWith('/chat'),
    },
    {
      key: 'profile', label: 'Profil', display: 'Profil', Icon: User,
      target: user ? `/profile/${user.id}` : '/login?next=/profile',
      active: path.startsWith('/profile'),
    },
  ];

  return (
    <nav aria-label="Mobil navigáció" className="world-mobile-dock world-mobile-dock--fixed world-mobile-dock--piacpro md:hidden fixed inset-x-0 bottom-0 z-40">
      <div aria-hidden="true" className="world-dock-folk-strip" />
      <div className="flex items-stretch min-h-[68px] px-0.5 pt-1.5 pb-1">
        {items.map(({ key, label, display, Icon, target, active }) => (
          <button
            key={key}
            type="button"
            onClick={() => navigate(target)}
            className={`world-dock-item relative flex-1 flex flex-col items-center justify-center gap-1 min-w-0 px-0 min-h-[60px] ${active ? 'world-dock-item-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            aria-label={label}
          >
            <Icon
              className="world-dock-icon h-[26px] w-[26px] flex-shrink-0"
              strokeWidth={active ? 2 : 1.7}
              aria-hidden="true"
            />
            <span className="world-dock-label text-[10px] min-[400px]:text-[11px] max-w-full leading-tight whitespace-nowrap">{display}</span>
            {active && (
              <span aria-hidden="true" className="world-dock-diamond absolute bottom-1" />
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}
