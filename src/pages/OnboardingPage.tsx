import { useState } from 'react';
import { ShoppingCart, Package, Briefcase, Store, CheckCircle, ArrowRight } from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSEO } from '../lib/seo';
import PiacLogo from '../components/PiacLogo';
import {
  setUserIntent,
  completeOnboarding,
  getIntentPath,
  type UserIntent,
} from '../lib/userOnboarding';

const OPTIONS: { id: UserIntent; label: string; desc: string; icon: typeof ShoppingCart }[] = [
  { id: 'buy', label: 'Vásárolni szeretnék', desc: 'Böngészek hirdetéseket és termékeket', icon: ShoppingCart },
  { id: 'sell', label: 'Eladni szeretnék', desc: 'Hirdetést adok fel', icon: Package },
  { id: 'job', label: 'Állást keresek', desc: 'Álláshirdetéseket böngészek és jelentkezem', icon: Briefcase },
  { id: 'business', label: 'Vállalkozó vagyok', desc: 'Termelő vagy helyi szolgáltató vagyok', icon: Store },
];

export default function OnboardingPage() {
  const { navigate } = useRouter();
  useSEO({ title: 'Üdvözöl a PiacPro!', path: '/onboarding' });
  const [selected, setSelected] = useState<UserIntent | null>(null);
  const [step, setStep] = useState<'intent' | 'checklist'>('intent');

  function finish(intent: UserIntent) {
    setUserIntent(intent);
    completeOnboarding();
    navigate(getIntentPath(intent));
  }

  if (step === 'checklist') {
    return (
      <div className="min-h-[70vh] flex items-center justify-center px-4">
        <div className="w-full max-w-md glass rounded-3xl p-8 space-y-6 text-center">
          <div className="flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
          <CheckCircle className="w-12 h-12 text-[#7a1f2b] mx-auto" />
          <div>
            <h1 className="text-xl font-bold text-[#211d1a]">Első lépések</h1>
            <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
              Nézz körül a hirdetések között, ments el egy kedvencet, vagy adj fel hirdetést.
            </p>
          </div>
          <button
            type="button"
            onClick={() => selected && finish(selected)}
            className="w-full py-3 rounded-xl glass-pill-active text-white font-semibold flex items-center justify-center gap-2"
          >
            Kezdjük! <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center pb-2"><PiacLogo variant="lockup" className="h-14 w-auto" /></div>
          <h1 className="text-2xl font-bold text-[#211d1a]">Mi hozott ide?</h1>
          <p className="text-sm text-zinc-400">Segítünk eligazodni az első lépésekben.</p>
        </div>
        <div className="grid gap-3">
          {OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = selected === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelected(opt.id)}
                aria-pressed={active}
                className={`flex items-start gap-4 p-4 rounded-2xl text-left border transition-all ${
                  active ? 'border-[#7a1f2b]/40 bg-[#7a1f2b]/10' : 'border-white/8 bg-white/[0.03] hover:border-white/15'
                }`}
              >
                <span className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${active ? 'bg-[#7a1f2b]/20' : 'bg-white/5'}`}>
                  <Icon className={`w-5 h-5 ${active ? 'text-[#7a1f2b]' : 'text-zinc-400'}`} />
                </span>
                <span>
                  <span className="block font-semibold text-zinc-100">{opt.label}</span>
                  <span className="block text-xs text-zinc-500 mt-0.5">{opt.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          disabled={!selected}
          onClick={() => setStep('checklist')}
          className="w-full py-3.5 rounded-xl font-semibold text-sm glass-pill-active text-white disabled:opacity-40"
        >
          Tovább
        </button>
        <button
          type="button"
          onClick={() => { completeOnboarding(); navigate('/'); }}
          className="w-full text-center text-xs text-zinc-600 hover:text-zinc-400"
        >
          Kihagyom, a főoldalra megyek
        </button>
      </div>
    </div>
  );
}
