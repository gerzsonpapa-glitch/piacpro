import { Home, MessageCircle, Plus, Search, User } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useAuth } from '../../contexts/AuthContext';

/**
 * Mobil alsó navigáció a 2. profil-terv szerint:
 * Hirdetések · Keresés · + Feladás (középen kiemelve) · Üzenetek · Profil.
 * Vendégnél a Feladás/Üzenetek/Profil bejelentkezés után folytatódik.
 */
export default function WorldMobileDock(_props: {
  onOpenSecondary: () => void;
}) {
  const { navigate, path } = useRouter();
  const { user } = useAuth();

  const items = [
    {
      key: 'home', label: 'Hirdetések', Icon: Home,
      target: '/', active: path === '/', center: false,
    },
    {
      key: 'search', label: 'Keresés', Icon: Search,
      target: '/search',
      active: path === '/search' || path.startsWith('/listing/') || path === '/discover',
      center: false,
    },
    {
      key: 'create', label: 'Feladás', Icon: Plus,
      target: user ? '/create' : '/login?next=/create',
      active: path === '/create' || path === '/create-auction',
      center: true,
    },
    {
      key: 'messages', label: 'Üzenetek', Icon: MessageCircle,
      target: user ? '/messages' : '/login?next=/messages',
      active: path.startsWith('/messages') || path.startsWith('/chat'),
      center: false,
    },
    {
      key: 'profile', label: 'Profil', Icon: User,
      target: user ? `/profile/${user.id}` : '/login?next=/profile',
      active: path.startsWith('/profile'),
      center: false,
    },
  ];

  return (
    <nav aria-label="Mobil navigáció" className="world-mobile-dock md:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe">
      <div className="flex items-stretch min-h-[56px] h-[56px]">
        {items.map(({ key, label, Icon, target, active, center }) => (
          <button
            key={key}
            type="button"
            onClick={() => navigate(target)}
            className={`world-dock-item relative flex-1 flex flex-col items-center justify-center gap-0.5 min-w-0 px-0.5 min-h-[44px] ${active && !center ? 'world-dock-item-active' : ''}`}
            style={active && !center ? { color: '#7a1f2b' } : undefined}
            aria-current={active ? 'page' : undefined}
            aria-label={label}
          >
            {center ? (
              <span className="flex h-11 w-11 -translate-y-2 items-center justify-center rounded-full bg-[#7a1f2b] text-white shadow-[0_8px_20px_rgba(122,31,43,0.35)] ring-4 ring-[#fffdf8]">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            ) : (
              <Icon
                className="w-[1.15rem] h-[1.15rem] flex-shrink-0"
                style={active ? { color: '#7a1f2b' } : undefined}
                aria-hidden="true"
              />
            )}
            <span className={`text-[9px] sm:text-[10px] font-semibold truncate max-w-full leading-tight ${center ? '-translate-y-1.5' : ''} ${active ? 'text-[#7a1f2b]' : ''}`}>{label}</span>
            {active && !center && (
              <span aria-hidden="true" className="absolute bottom-1 h-1 w-1 rounded-full bg-[#7a1f2b]" />
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}
