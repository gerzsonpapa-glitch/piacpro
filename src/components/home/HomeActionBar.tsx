import { Briefcase, MapPin, PlusCircle } from 'lucide-react';
import { useRouter } from '../../lib/router';

const ACTIONS = [
  {
    title: 'Hirdetést adok fel',
    subtitle: 'Ingyen, pár perc alatt',
    path: '/create',
    Icon: PlusCircle,
    primary: true,
  },
  {
    title: 'Közelben keresek',
    subtitle: 'Hirdetések a környéken',
    path: '/search',
    Icon: MapPin,
    primary: false,
  },
  {
    title: 'Munkát vagy szakembert keresek',
    subtitle: 'Állások és helyi szolgáltatók',
    path: '/jobs',
    Icon: Briefcase,
    primary: false,
  },
] as const;

export default function HomeActionBar() {
  const { navigate } = useRouter();

  return (
    <section className="relative z-20 mx-auto -mt-16 w-full max-w-5xl px-3 pb-8 sm:-mt-20 sm:px-4">
      <div className="rounded-2xl border border-white/10 bg-[#0b1728]/95 p-3 shadow-2xl backdrop-blur sm:p-4">
        <h1 className="px-1 pb-3 text-center text-xl font-bold text-white sm:text-2xl">
          Adj el, vegyél és találj munkát a közeledben.
        </h1>
        <div className="grid gap-2 sm:grid-cols-3">
          {ACTIONS.map(({ title, subtitle, path, Icon, primary }) => (
            <button
              key={path}
              type="button"
              onClick={() => navigate(path)}
              className={
                primary
                  ? 'flex min-h-16 items-center gap-3 rounded-xl bg-[#0f766e] px-4 py-3 text-left text-[#07111f] transition hover:bg-[#00d8a6]'
                  : 'flex min-h-16 items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-left text-white transition hover:border-[#0f766e]/50 hover:bg-white/[0.07]'
              }
            >
              <Icon className="h-6 w-6 shrink-0" aria-hidden />
              <span>
                <span className="block text-sm font-bold leading-tight">{title}</span>
                <span className={primary ? 'block text-xs text-[#07111f]/75' : 'block text-xs text-zinc-400'}>
                  {subtitle}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
