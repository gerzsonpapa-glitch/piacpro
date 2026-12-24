import { useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingCart, Package, Briefcase, Store, CheckCircle, ArrowRight, Camera } from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSEO } from '../lib/seo';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import PiacLogo from '../components/PiacLogo';
import { profileCompleteness } from '../lib/profileCompleteness';
import { findSettlement, searchSettlements } from '../lib/settlements';
import { validateImageFile, IMAGE_ACCEPT } from '../lib/uploadValidation';
import { prepareImageForUpload } from '../lib/imageUpload';
import { reportClientError } from '../lib/errorReport';
import { withTimeout, QUERY_TIMEOUT_MS } from '../lib/resilientQuery';
import {
  setUserIntent,
  completeOnboarding,
  getIntentPath,
  getOnboardingState,
  type UserIntent,
} from '../lib/userOnboarding';
import { hasRegistrationAcceptance, needsProfileOnboarding } from '../lib/authRedirect';
import { normalizeUsernameInput, usernameFromEmailInput, usernameProblem } from '../lib/registration';

const OPTIONS: { id: UserIntent; label: string; desc: string; icon: typeof ShoppingCart }[] = [
  { id: 'buy', label: 'Vásárolni szeretnék', desc: 'Böngészek hirdetéseket és termékeket', icon: ShoppingCart },
  { id: 'sell', label: 'Eladni szeretnék', desc: 'Hirdetést adok fel', icon: Package },
  { id: 'job', label: 'Állást keresek', desc: 'Álláshirdetéseket böngészek és jelentkezem', icon: Briefcase },
  { id: 'business', label: 'Vállalkozó vagyok', desc: 'Termelő vagy helyi szolgáltató vagyok', icon: Store },
];

type Step = 'loading' | 'acceptance' | 'profile' | 'intent' | 'done';

export default function OnboardingPage() {
  const { navigate, search } = useRouter();
  const nextParam = new URLSearchParams(search).get('next');
  const safeNext = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') && !nextParam.startsWith('/\\')
    && !['/login', '/register', '/reset-password', '/onboarding'].includes(nextParam.split('?')[0]) ? nextParam : null;
  const { user, profile, loading: authLoading, refreshProfile } = useAuth();
  useSEO({ title: 'Üdvözöl a PiacPro!', path: '/onboarding' });
  const [step, setStep] = useState<Step>('loading');
  const [selected, setSelected] = useState<UserIntent | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const initialCheckForRef = useRef<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [settlement, setSettlement] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (!user) { setStep('intent'); return; }
    if (initialCheckForRef.current === user.id) return;
    initialCheckForRef.current = user.id;
    let cancelled = false;
    (async () => {
      // Elfogadás-kapu minden providerre (e-mail, Google, jövőbeli OAuth):
      // fail-closed — csak bizonyítottan rögzített mindhárom elfogadás
      // enged tovább. RPC-hiba, hiányzó profil vagy részleges elfogadás
      // esetén az elfogadó lépés jön, nem a profilvarázsló. Hálózati
      // elakadásnál sem ragadhat „Betöltés…” állapotban: időkorlát + catch.
      try {
        const { data, error: stateError } = await withTimeout(
          supabase.rpc('get_registration_state'), QUERY_TIMEOUT_MS,
          { data: null, error: { message: 'timeout' } } as never,
        );
        if (cancelled) return;
        const row = Array.isArray(data) ? data[0] : data;
        const accepted = !stateError && hasRegistrationAcceptance(row);
        if (!accepted) setStep('acceptance');
        else if (!needsProfileOnboarding(profile, getOnboardingState().onboardingDone)) {
          // Meglévő kész profil (pl. ismételt Google-belépés vagy OAuth
          // tartalék út): nem profilvarázsló jön, hanem a kért cél/főoldal.
          completeOnboarding();
          navigate(safeNext ?? '/', { replace: true });
        } else setStep('profile');
      } catch {
        if (cancelled) return;
        setError('Az elfogadás állapotának ellenőrzése nem sikerült. Fogadd el újra lent, vagy próbáld később.');
        setStep('acceptance');
      }
    })();
    return () => { cancelled = true; };
  }, [authLoading, user, profile, safeNext, navigate]);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name || '');
    setUsername(profile.username || '');
    setSettlement(profile.settlement || '');
    setBio(profile.bio || '');
    setAvatarUrl(profile.avatar_url || '');
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const completeness = useMemo(() => profileCompleteness({
    full_name: fullName,
    username,
    avatar_url: avatarUrl,
    bio,
    settlement,
    location: findSettlement(settlement)?.county || profile?.location || '',
    phone: profile?.phone,
    contact_email: profile?.contact_email,
  }), [fullName, username, avatarUrl, bio, settlement, profile?.location, profile?.phone, profile?.contact_email]);

  const settlementOptions = useMemo(() => searchSettlements(settlement, 8), [settlement]);

  async function saveAcceptance() {
    setError('');
    if (!acceptedTerms) { setError('A folytatáshoz el kell fogadnod a Felhasználási szabályzatot, és tudomásul kell venned az Adatvédelmi tájékoztatót.'); return; }
    if (!ageConfirmed) { setError('A folytatáshoz külön ki kell jelentened, hogy elmúltál 18 éves.'); return; }
    setSaving(true);
    let rpcError: { code?: string; message?: string } | null = null;
    try {
      ({ error: rpcError } = await supabase.rpc('record_registration_acceptance', {
        p_terms: true,
        p_privacy: true,
        p_age_18: true,
      }));
    } catch {
      rpcError = { message: 'network' };
    } finally {
      setSaving(false);
    }
    if (rpcError) {
      // Pontos backend hibakód az admin oldalhibák naplójába, hogy ne
      // általános üzenetből kelljen találgatni (pl. PGRST202 = hiányzó RPC).
      reportClientError(
        `record_registration_acceptance hiba [${rpcError.code || 'ismeretlen'}]: ${rpcError.message || ''}`,
        'manual',
      );
      setError(`Az elfogadás mentése most nem sikerült (hibakód: ${rpcError.code || 'ismeretlen'}). Próbáld újra pár perc múlva; az elfogadás rögzítéséig nem tudsz továbbmenni.`);
      return;
    }
    if (!needsProfileOnboarding(profile, getOnboardingState().onboardingDone)) {
      completeOnboarding();
      navigate(safeNext ?? '/', { replace: true });
      return;
    }
    setStep('profile');
  }

  async function handleAvatar(file: File | undefined) {
    if (!file || !user) return;
    const validationError = validateImageFile(file);
    if (validationError) { setError(validationError); return; }
    setSaving(true);
    setError('');
    try {
      const prepared = await prepareImageForUpload(file, 'profile');
      const path = `${user.id}/avatar.${prepared.ext}`;
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, prepared.blob, { upsert: true, contentType: prepared.contentType });
      if (uploadError) { setError('A kép feltöltése nem sikerült, kihagyhatod ezt a lépést.'); return; }
      const { data } = supabase.storage.from('avatars').getPublicUrl(path);
      setAvatarUrl(data.publicUrl);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'A kép feltöltése nem sikerült, kihagyhatod ezt a lépést.');
    } finally {
      setSaving(false);
    }
  }

  async function saveProfileWizard(skip = false) {
    if (skip || !user) { completeOnboarding(); navigate(safeNext ?? '/', { replace: true }); return; }
    setError('');
    const cleanUsername = normalizeUsernameInput(username);
    if (cleanUsername && cleanUsername !== username) setUsername(cleanUsername);
    const issue = cleanUsername ? usernameProblem(cleanUsername) : null;
    if (issue) {
      setError(issue.suggestion ? `${issue.message} Javaslat: @${issue.suggestion}` : issue.message);
      return;
    }
    setSaving(true);
    const found = findSettlement(settlement);
    let updateError: { message?: string } | null = null;
    try {
    ({ error: updateError } = await supabase.from('profiles').update({
      full_name: fullName.trim() || null,
      username: cleanUsername || null,
      settlement: settlement.trim() || null,
      settlement_visible: false,
      location: found?.county || profile?.location || null,
      bio: bio.trim() || null,
      avatar_url: avatarUrl || null,
      updated_at: new Date().toISOString(),
    }).eq('id', user.id));
    } catch {
      updateError = { message: 'network' };
    } finally {
      setSaving(false);
    }
    if (updateError) {
      setError('A profil mentése nem sikerült. Ellenőrizd a felhasználónevet, vagy hagyd ki ezt a lépést.');
      return;
    }
    try { await refreshProfile(); } catch { /* mentve van; a profil később frissül */ }
    completeOnboarding();
    navigate(safeNext ?? '/', { replace: true });
  }

  function finish(intent: UserIntent) {
    setUserIntent(intent);
    completeOnboarding();
    navigate(safeNext ?? getIntentPath(intent));
  }

  const shell = (children: React.ReactNode) => (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center pb-2"><PiacLogo variant="lockup" className="h-14 w-auto" /></div>
        </div>
        {children}
      </div>
    </div>
  );

  if (step === 'loading') {
    return shell(<p className="text-center text-sm text-[#6b5f52]">Betöltés…</p>);
  }

  if (step === 'acceptance') {
    return shell(
      <div className="space-y-5 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6">
        <div>
          <h1 className="text-2xl font-bold text-[#211d1a]">Még egy lépés</h1>
          <p className="mt-1 text-sm text-[#6b5f52]">
            A PiacPro használatához fogadd el a szabályzatot,
            és jelentsd ki, hogy elmúltál 18 éves. Az elfogadás időpontját elmentjük.
          </p>
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-start gap-2.5 py-2 text-sm text-[#6b5f52]">
          <input type="checkbox" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#7a1f2b]" />
          <span>
            Elfogadom a{' '}
            <a href="/rules" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center px-1 font-medium text-[#7a1f2b] hover:underline">Felhasználási szabályzatot</a>
            {', és tudomásul veszem az '}
            <a href="/adatvedelem" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center px-1 font-medium text-[#7a1f2b] hover:underline">Adatvédelmi tájékoztatót</a>
            {'.'}
          </span>
        </label>
        <label className="flex min-h-[44px] cursor-pointer items-start gap-2.5 py-2 text-sm text-[#6b5f52]">
          <input type="checkbox" checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#7a1f2b]" />
          <span>Kijelentem, hogy elmúltam 18 éves. Tudom, hogy 18 év alatt a PiacPro szülői hozzájárulással sem használható.</span>
        </label>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <button type="button" disabled={saving || !acceptedTerms || !ageConfirmed} onClick={saveAcceptance}
          className="w-full rounded-xl bg-[#7a1f2b] py-3.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? 'Mentés…' : 'Elfogadom, tovább'}
        </button>
      </div>,
    );
  }

  if (step === 'profile' && user) {
    return shell(
      <div className="space-y-5 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6">
        <div>
          <h1 className="text-2xl font-bold text-[#211d1a]">Tedd teljessé a profilod</h1>
          <p className="mt-1 text-sm text-[#6b5f52]">Minden lépés kihagyható, később a profilodban is kitöltheted.</p>
        </div>
        <div>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-[#4a4239]">Profil teljessége</span>
            <span className="font-bold text-[#7a1f2b]">{completeness.percent}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#efe4cf]" role="progressbar" aria-valuenow={completeness.percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-[#7a1f2b] transition-all" style={{ width: `${completeness.percent}%` }} />
          </div>
          {completeness.missing.length > 0 && (
            <p className="mt-2 text-xs text-[#8a7a68]">Hiányzik még: {completeness.missing.map((item) => item.label.toLowerCase()).join(', ')}.</p>
          )}
        </div>

        <label className="flex cursor-pointer items-center gap-4 rounded-2xl border border-[#e3d5bd] p-4">
          {avatarUrl
            ? <img src={avatarUrl} alt="" className="h-14 w-14 rounded-2xl object-cover" />
            : <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#7a1f2b]/10 text-[#7a1f2b]"><Camera className="h-6 w-6" /></span>}
          <span>
            <span className="block font-semibold text-[#211d1a]">Profilkép</span>
            <span className="block text-xs text-[#8a7a68]">Koppints a feltöltéshez; automatikusan tömörítjük.</span>
          </span>
          <input type="file" accept={IMAGE_ACCEPT} className="sr-only" onChange={(e) => void handleAvatar(e.target.files?.[0])} />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-[#4a4239]">
            Teljes név
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name"
              className="mt-1.5 w-full rounded-xl border border-[#e3d5bd] bg-white px-4 py-3 text-[#211d1a]" placeholder="Kovács János" />
          </label>
          <label className="block text-sm font-medium text-[#4a4239]">
            Felhasználónév
            <input value={username} onChange={(e) => setUsername(e.target.value)}
              onBlur={() => setUsername(normalizeUsernameInput(username))}
              autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className="mt-1.5 w-full rounded-xl border border-[#e3d5bd] bg-white px-4 py-3 text-[#211d1a]" placeholder="janos123" />
            <span className="mt-1 block text-xs font-normal text-[#8a7a68]">
              {usernameFromEmailInput(username)
                ? `E-mail-címet írtál ide, ebből automatikusan @${usernameFromEmailInput(username)} felhasználónév lesz.`
                : 'Ez lesz a nyilvános neved, ide ne az e-mail-címedet írd.'}
            </span>
          </label>
        </div>

        <label className="block text-sm font-medium text-[#4a4239]">
          Település
          <input value={settlement} onChange={(e) => setSettlement(e.target.value)} list="onboarding-settlements"
            className="mt-1.5 w-full rounded-xl border border-[#e3d5bd] bg-white px-4 py-3 text-[#211d1a]" placeholder="Például Kesztölc" />
          <datalist id="onboarding-settlements">
            {settlementOptions.map((item) => <option key={item.name} value={item.name} />)}
          </datalist>
          <span className="mt-1 block text-xs font-normal text-[#8a7a68]">Csak a település neve kell, pontos cím soha. Alapból nem nyilvános.</span>
        </label>

        <label className="block text-sm font-medium text-[#4a4239]">
          Bemutatkozás
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} maxLength={500}
            className="mt-1.5 w-full rounded-xl border border-[#e3d5bd] bg-white px-4 py-3 text-[#211d1a]"
            placeholder="Írj egy mondatot arról, mit árulsz vagy keresel." />
        </label>

        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <button type="button" disabled={saving} onClick={() => void saveProfileWizard(false)}
          className="w-full rounded-xl bg-[#7a1f2b] py-3.5 text-sm font-semibold text-white disabled:opacity-50">
          {saving ? 'Mentés…' : 'Mentem és tovább'}
        </button>
        <button type="button" onClick={() => void saveProfileWizard(true)}
          className="min-h-[44px] w-full py-3 text-center text-sm text-[#8a7a68] hover:text-[#7a1f2b]">
          Kihagyom ezt a lépést
        </button>
      </div>,
    );
  }

  if (step === 'done') {
    return shell(
      <div className="space-y-6 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 text-center">
        <CheckCircle className="mx-auto h-12 w-12 text-[#7a1f2b]" />
        <div>
          <h1 className="text-xl font-bold text-[#211d1a]">Első lépések</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#6b5f52]">
            Nézz körül a hirdetések között, ments el egy kedvencet, vagy adj fel hirdetést.
          </p>
        </div>
        <button type="button" onClick={() => selected && finish(selected)}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#7a1f2b] py-3 font-semibold text-white">
          Kezdjük! <ArrowRight className="h-4 w-4" />
        </button>
      </div>,
    );
  }

  return shell(
    <>
      <div className="text-center">
        <h1 className="text-2xl font-bold text-[#211d1a]">Mi hozott ide?</h1>
        <p className="mt-1 text-sm text-[#6b5f52]">Segítünk eligazodni az első lépésekben.</p>
      </div>
      <div className="grid gap-3">
        {OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = selected === opt.id;
          return (
            <button key={opt.id} type="button" onClick={() => setSelected(opt.id)} aria-pressed={active}
              className={`flex items-start gap-4 rounded-2xl border p-4 text-left transition ${active ? 'border-[#7a1f2b]/50 bg-[#7a1f2b]/10' : 'border-[#e3d5bd] bg-[#fffdf8] hover:border-[#7a1f2b]/30'}`}>
              <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-[#7a1f2b]/15' : 'bg-[#efe4cf]'}`}>
                <Icon className={`h-5 w-5 ${active ? 'text-[#7a1f2b]' : 'text-[#8a7a68]'}`} />
              </span>
              <span>
                <span className="block font-semibold text-[#211d1a]">{opt.label}</span>
                <span className="mt-0.5 block text-xs text-[#8a7a68]">{opt.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" disabled={!selected} onClick={() => setStep('done')}
        className="w-full rounded-xl bg-[#7a1f2b] py-3.5 text-sm font-semibold text-white disabled:opacity-40">
        Tovább
      </button>
      <button type="button" onClick={() => { completeOnboarding(); navigate(safeNext ?? '/'); }}
        className="min-h-[44px] w-full py-3 text-center text-sm text-[#8a7a68] hover:text-[#7a1f2b]">
        Kihagyom, a főoldalra megyek
      </button>
    </>,
  );
}
