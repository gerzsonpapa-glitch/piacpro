import { CheckCircle2, Circle } from 'lucide-react';
import { useRouter } from '../../lib/router';
import {
  getOnboardingState,
  checklistProgress,
  type OnboardingState,
} from '../../lib/userOnboarding';
import { useEffect, useState } from 'react';
import { ACTIVE_USER_STORAGE_EVENT } from '../../lib/userStorage';

const ITEMS = [
  { key: 'browsedListings' as const, label: 'Böngéssz hirdetéseket', path: '/search' },
  { key: 'savedFavorite' as const, label: 'Ments el egy kedvencet', path: '/search' },
  { key: 'createdListing' as const, label: 'Adj fel hirdetést (opcionális)', path: '/create' },
];

export default function OnboardingChecklist() {
  const { navigate } = useRouter();
  const [state, setState] = useState<OnboardingState | null>(null);

  useEffect(() => {
    setState(getOnboardingState());
    const onStorage = () => setState(getOnboardingState());
    window.addEventListener('storage', onStorage);
    window.addEventListener(ACTIVE_USER_STORAGE_EVENT, onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(ACTIVE_USER_STORAGE_EVENT, onStorage);
    };
  }, []);

  if (!state || !state.intent) return null;
  if (checklistProgress(state) >= ITEMS.length) return null;

  return (
    <div className="piac-card rounded-2xl p-4 border border-[#7a1f2b]/15 mb-6">
      <div className="flex items-center justify-between gap-2 mb-3">
        <p className="text-sm font-semibold text-[#211d1a]">Első lépések</p>
        <span className="text-xs text-[#35a37c] font-bold">{checklistProgress(state)}/{ITEMS.length}</span>
      </div>
      <ul className="space-y-2">
        {ITEMS.map((item) => {
          const checked = state.checklist[item.key];
          return (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => !checked && navigate(item.path)}
                className={`w-full flex items-center gap-2.5 text-left text-sm py-1.5 ${checked ? 'text-[#6b5f52]' : 'text-[#211d1a] hover:text-[#d4af37]'}`}
              >
                {checked ? (
                  <CheckCircle2 className="w-4 h-4 text-[#35a37c] flex-shrink-0" />
                ) : (
                  <Circle className="w-4 h-4 text-[#5c5145] flex-shrink-0" />
                )}
                <span className={checked ? 'line-through' : ''}>{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
