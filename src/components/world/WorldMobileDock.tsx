import { Briefcase, Home, Sprout, Store, Tag } from 'lucide-react';
import { useRouter } from '../../lib/router';

/**
 * Mobil alsó navigáció: képernyő aljához rögzített hagyományos sáv, nem lebeg.
 * Főoldal · Hirdetések · Állások · Termelők · Cégek.
 * Üzenetek és Profil a fejlécben érhető el, lent nem szerepel.
 * Feladás gomb nincs az alsó sávban, így az ikonok és feliratok nagyobbak.
 */
export default function WorldMobileDock(_props: {
  onOpenSecondary: () => void;
}) {
  const { navigate, path } = useRouter();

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
      key: 'producers', label: 'Termelők', display: 'Termelők', Icon: Sprout,
      target: '/producers', active: path === '/producers' || path.startsWith('/producers/'),
    },
    {
      key: 'businesses', label: 'Vállalkozások', display: 'Cégek', Icon: Store,
      target: '/helyi-vallalkozasok',
      active: path === '/helyi-vallalkozasok' || path.startsWith('/helyi-vallalkozasok/'),
    },
  ];

  return (
    <nav aria-label="Mobil navigáció" className="world-mobile-dock world-mobile-dock--fixed world-mobile-dock--piacpro world-mobile-dock--modern-capsule world-mobile-dock--bordo-arany-viragos md:hidden fixed inset-x-0 bottom-0 z-40">
      <div aria-hidden="true" className="world-dock-folk-strip" />
      <div className="flex items-stretch min-h-[68px] px-1 pt-1.5 pb-1.5">
        {items.map(({ key, label, display, Icon, target, active }) => (
          <button
            key={key}
            type="button"
            onClick={() => navigate(target)}
            className={`world-dock-item relative flex-1 flex flex-col items-center justify-center gap-1 min-w-0 px-0.5 min-h-[60px] ${active ? 'world-dock-item-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            aria-label={label}
          >
            <Icon
              className="world-dock-icon h-[27px] w-[27px] flex-shrink-0"
              strokeWidth={active ? 2 : 1.8}
              aria-hidden="true"
            />
            <span className="world-dock-label text-[11px] min-[400px]:text-[12px] max-w-full leading-tight whitespace-nowrap">{display}</span>
            {active && (
              <>
                <span aria-hidden="true" className="world-dock-flower">✿</span>
                <span aria-hidden="true" className="world-dock-diamond absolute bottom-1" />
              </>
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}
