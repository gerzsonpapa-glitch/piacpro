import { Briefcase, Home, Leaf, MessageCircle, Plus, Store, User } from 'lucide-react';
import { useRouter } from '../../lib/router';
import { useAuth } from '../../contexts/AuthContext';

/**
 * Mobil alsó navigáció, 3. terv: lebegő lekerekített sáv.
 * Hirdetések (főoldal) · Állások · Termelők · + Feladás középen kiemelve ·
 * Vállalkozások · Üzenetek · Profil.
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
      target: '/', active: path === '/' || path === '/search' || path.startsWith('/listing/') || path === '/discover', center: false,
    },
    {
      key: 'jobs', label: 'Állások', Icon: Briefcase,
      target: '/jobs', active: path === '/jobs' || path.startsWith('/jobs/'), center: false,
    },
    {
      key: 'producers', label: 'Termelők', Icon: Leaf,
      target: '/producers', active: path === '/producers' || path.startsWith('/producers/'), center: false,
    },
    {
      key: 'create', label: 'Feladás', Icon: Plus,
      target: user ? '/create' : '/login?next=/create',
      active: path === '/create' || path === '/create-auction',
      center: true,
    },
    {
      key: 'businesses', label: 'Vállalkozások', Icon: Store,
      target: '/helyi-vallalkozasok',
      active: path === '/helyi-vallalkozasok' || path.startsWith('/helyi-vallalkozasok/'),
      center: false,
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
    <nav aria-label="Mobil navigáció" className="world-mobile-dock world-mobile-dock--floating md:hidden fixed inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom,0px))] z-40">
      <div className="flex items-stretch min-h-[60px] px-1 py-1">
        {items.map(({ key, label, Icon, target, active, center }) => (
          <button
            key={key}
            type="button"
            onClick={() => navigate(target)}
            className={`world-dock-item relative flex-1 flex flex-col items-center justify-center gap-0.5 min-w-0 px-0 min-h-[48px] rounded-2xl ${active && !center ? 'world-dock-item-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            aria-label={label}
          >
            {center ? (
              <span className="flex h-11 w-11 -translate-y-2.5 items-center justify-center rounded-full bg-[#7a1f2b] text-white shadow-[0_8px_20px_rgba(122,31,43,0.35)] ring-4 ring-[#fffdf8]">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            ) : (
              <Icon
                className={`w-[1.1rem] h-[1.1rem] flex-shrink-0 ${active ? 'text-white' : ''}`}
                aria-hidden="true"
              />
            )}
            <span className={`text-[8px] min-[400px]:text-[9px] font-semibold max-w-full leading-tight whitespace-nowrap ${center ? '-translate-y-2' : ''} ${active && !center ? 'text-white' : ''}`}>{label}</span>
            {active && !center && (
              <span aria-hidden="true" className="absolute bottom-0.5 h-1 w-1 rounded-full bg-white" />
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}
