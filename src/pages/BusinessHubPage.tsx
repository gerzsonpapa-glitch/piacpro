import { Store, Leaf, Building2, ChevronRight, ArrowLeft } from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSEO } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import Breadcrumb from '../components/navigation/Breadcrumb';

const BUSINESS_OPTIONS = [
  {
    title: 'Helyi vállalkozások böngészése',
    desc: 'Keresd meg a környékbeli szolgáltatókat és kézműveseket, és írj nekik üzenetet.',
    path: '/helyi-vallalkozasok',
    cta: 'Vállalkozások megtekintése',
    icon: Store,
    color: '#7a1f2b',
  },
  {
    title: 'Termelő vagyok',
    desc: 'Friss termék, kosár, rendelés üzenetben — helyi vásárlóknak.',
    path: '/producers/apply',
    cta: 'Termelői regisztráció',
    icon: Leaf,
    color: '#7a1f2b',
  },
  {
    title: 'Helyi szolgáltató vagyok',
    desc: 'Vállalkozás profil, elérhetőség, üzenetek — a környékeden.',
    path: '/vallalkozas-regisztracio',
    cta: 'Vállalkozás regisztráció',
    icon: Building2,
    color: '#7a1f2b',
  },
];

export default function BusinessHubPage() {
  const { navigate } = useRouter();
  useSEO({
    title: 'Vállalkozások',
    description: 'Termelői profil vagy helyi vállalkozás — válaszd ki, melyik illik hozzád.',
    path: '/uzleti',
  });

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Breadcrumb items={[
        { label: 'Főoldal', path: '/' },
        { label: 'Vállalkozások' },
      ]} />

      <WorldZonePageHeader
        zoneId="business"
        title="Üzleti központ"
        subtitle="Válaszd ki, melyik modell illik hozzád"
        variant="plain"
        compact
      />

      <p className="text-sm text-[#6b5f52] leading-relaxed">
        Böngéssz helyi vállalkozásokat, vagy regisztrálj termelőként, illetve helyi szolgáltatóként. A kapcsolatfelvétel üzenetben történik, online fizetés nincs a platformon.
      </p>

      <div className="grid gap-4">
        {BUSINESS_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          return (
            <button
              key={opt.path}
              type="button"
              onClick={() => navigate(opt.path)}
              className="group text-left rounded-2xl p-5 border transition-all hover:scale-[1.01]"
              style={{
                background: '#fffdf8',
                borderColor: `${opt.color}33`,
              }}
            >
              <div className="flex items-start gap-4">
                <span
                  className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0"
                  style={{ background: `${opt.color}18`, border: `1px solid ${opt.color}44` }}
                >
                  <Icon className="w-6 h-6" style={{ color: opt.color }} />
                </span>
                <div className="flex-1 min-w-0">
                  <h2 className="font-bold text-[#211d1a] text-lg">{opt.title}</h2>
                  <p className="text-sm text-[#6b5f52] mt-1 leading-relaxed">{opt.desc}</p>
                  <span className="inline-flex items-center gap-1 mt-3 text-sm font-semibold text-[#7a1f2b] group-hover:gap-2 transition-all">
                    {opt.cta} <ChevronRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => navigate('/')}
        className="flex min-h-[44px] items-center gap-2 px-2 -ml-2 text-sm text-[#6b5f52] hover:text-[#211d1a] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Vissza a főoldalra
      </button>
    </div>
  );
}
