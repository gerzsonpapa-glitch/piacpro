import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { supabase } from '../lib/supabase';
import { Mail, Lock, Eye, EyeOff, ArrowLeft, CheckCircle } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { translateMessage } from '../lib/hu';
import { logAuthFailure } from '../lib/authFailureLog';
import SafeGoogleSignInButton from '../components/SafeGoogleSignInButton';
import { emailSuggestion } from '../lib/registration';

type View = 'login' | 'forgot' | 'forgot-sent';

export default function LoginPage() {
  const { signIn, user, loading: authLoading } = useAuth();
  const { navigate, search } = useRouter();
  const nextParam = new URLSearchParams(search).get('next');
  // Csak belső cél őrizhető meg (open-redirect ellen); bejelentkezett
  // állapotban is oda megyünk vissza, nem a profilra dobjuk el a célt.
  const safeNext = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') && !nextParam.startsWith('/\\')
    && !['/login', '/register', '/reset-password', '/onboarding'].includes(nextParam.split('?')[0]) ? nextParam : null;
  const registerHref = safeNext ? `/register?next=${encodeURIComponent(safeNext)}` : '/register';
  const [view, setView] = useState<View>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const suggestedEmail = emailSuggestion(email);
  const suggestedResetEmail = emailSuggestion(resetEmail);
  const cooldownActive = cooldown > 0;
  useEffect(() => { if (!cooldownActive) return; const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000); return () => clearInterval(t); }, [cooldownActive]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || cooldown > 0) return;
    setError('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Adj meg érvényes e-mail-címet.'); return; }
    if (!password) { setError('Add meg a jelszavad.'); return; }
    setLoading(true);
    let error: string | null;
    try {
      ({ error } = await signIn(email.trim(), password));
    } catch {
      setError('A bejelentkezés most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
      setLoading(false);
      return;
    }
    if (error) {
      if (/túl sok|60 másodperc/i.test(error)) setCooldown(60);
      setError(error);
      setLoading(false);
    } else {
      navigate(safeNext ?? '/');
    }
  }

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || cooldown > 0) return;
    setError('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetEmail.trim())) { void logAuthFailure({ action: 'password_reset', email: resetEmail, reason: 'invalid_email' }); setError('Adj meg érvényes e-mail-címet.'); return; }
    setLoading(true);
    let error: { message: string; code?: string } | null = null;
    try {
      ({ error } = await supabase.auth.resetPasswordForEmail(resetEmail.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/reset-password`,
      }));
    } catch {
      void logAuthFailure({ action: 'password_reset', email: resetEmail, reason: 'network' });
      setLoading(false);
      setError('A visszaállítási link küldése most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    setLoading(false);
    // A Supabase nem létező fiókra is sikert ad vissza (fiók-felderítés
    // ellen), ezért minden tényleges hiba infrastrukturális (SMTP,
    // redirect, captcha, rate-limit): azt őszintén meg kell mutatni,
    // különben „elküldve” képernyő jelenik meg levél nélkül.
    if (error) {
      void logAuthFailure({ action: 'password_reset', email: resetEmail, errorCode: (error as { code?: string }).code || null, errorMessage: error.message });
      setCooldown(60);
      setError(translateMessage((error as { code?: string }).code || error.message));
      return;
    }
    setCooldown(60);
    setView('forgot-sent');
  }

  useEffect(() => { if (!authLoading && user) navigate(safeNext ?? '/'); }, [authLoading, user, safeNext]); // eslint-disable-line react-hooks/exhaustive-deps
  if (authLoading || user) {
    return <div className="min-h-[80vh] flex items-center justify-center px-4" role="status"><p className="text-[#6b5f52]">Fiók ellenőrzése…</p></div>;
  }
  if (view === 'forgot-sent') {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md text-center">
          <div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 space-y-4">
            <div className="w-14 h-14 bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 rounded-2xl flex items-center justify-center mx-auto">
              <CheckCircle className="w-7 h-7 text-[#7a1f2b]" />
            </div>
            <h2 className="text-xl font-bold">Visszaállítási link elküldve</h2>
            <p className="text-[#6b5f52] text-sm leading-relaxed">
              Ha a címhez tartozik fiók, elküldtük a visszaállítási linket erre a címre:
            </p>
            <p className="text-[#7a1f2b] font-medium text-sm break-all">{resetEmail}</p>
            <p className="text-[#6b5f52] text-xs">Ellenőrizd a levélszemét-mappát is. Ha Google-fiókkal regisztráltál, jelszavad nincs: a „Bejelentkezés Google-fiókkal” gombbal lépj be.</p>
            {error && (
              <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">{error}</div>
            )}
            <button
              type="button"
              disabled={loading || cooldown > 0}
              onClick={(e) => void handleForgotSubmit(e as unknown as React.FormEvent)}
              className="w-full py-3 border border-[#7a1f2b] text-[#7a1f2b] font-semibold rounded-xl transition-all disabled:opacity-50"
            >
              {loading ? 'Küldés…' : cooldown > 0 ? `Újraküldés ${cooldown} mp múlva` : 'Nem érkezett meg – újraküldés'}
            </button>
            <button
              onClick={() => { setView('login'); setResetEmail(''); setError(''); }}
              className="w-full py-3 bg-[#7a1f2b] hover:bg-[#5f1620] text-white font-semibold rounded-xl transition-all hover:scale-[1.01] mt-2"
            >
              Vissza a bejelentkezéshez
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'forgot') {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <div className="piac-dark-hero text-center mb-8">
            <div className="w-14 h-14 piac-bubble rounded-2xl flex items-center justify-center mx-auto mb-4">
              <Mail className="w-7 h-7 text-[#7a1f2b]" />
            </div>
            <h1 className="text-2xl font-bold">Elfelejtett jelszó</h1>
            <p className="text-[#6b5f52] mt-1 text-sm">Add meg az e-mail-címedet, küldünk egy visszaállítási linket</p>
          </div>

          <form onSubmit={handleForgotSubmit} className="space-y-4 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6">
            <div>
              <label htmlFor="reset-email" className="block text-sm font-medium text-[#4a4239] mb-1.5">E-mail cím</label>
              <div className="relative">
                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
                <input
                  id="reset-email" autoComplete="email"
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  required
                  autoFocus
                  className="w-full pl-11 pr-4 py-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
                  placeholder="te@email.hu"
                />
              </div>
              {suggestedResetEmail && (
                <p className="mt-2 text-xs text-[#6b5f52]">
                  Nem erre gondoltál?{' '}
                  <button type="button" onClick={() => setResetEmail(suggestedResetEmail)} className="inline-flex min-h-[44px] items-center px-1 font-semibold text-[#7a1f2b] hover:underline">
                    {suggestedResetEmail}
                  </button>
                </p>
              )}
            </div>

            {error && (
              <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || cooldown > 0}
              className="w-full py-3 bg-[#7a1f2b] hover:bg-[#5f1620] text-white font-semibold rounded-xl transition-all hover:scale-[1.01] disabled:opacity-50"
            >
              {loading ? 'Küldés…' : cooldown > 0 ? `Várj ${cooldown} mp-et` : 'Jelszó-visszaállítás küldése'}
            </button>
          </form>

          <p className="text-center text-[#6b5f52] text-sm mt-6">
            <button
              onClick={() => { setView('login'); setError(''); }}
              className="flex min-h-[44px] items-center gap-1.5 px-3 text-[#6b5f52] hover:text-[#211d1a] transition-colors mx-auto"
            >
              <ArrowLeft className="w-4 h-4" />Vissza a bejelentkezéshez
            </button>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="piac-dark-hero text-center mb-8">
          <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="lockup" className="h-16 w-auto max-w-[230px] object-contain" /></div>
          <h1 className="text-2xl font-bold">Üdv újra!</h1>
          <p className="text-[#6b5f52] mt-1">Jelentkezz be a fiókodba</p>
        </div>

        <div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-[#211d1a]">Egy kattintással bent vagy</p>
            <span className="rounded-full bg-[#7a1f2b] px-2.5 py-1 text-xs font-bold text-white">Leggyorsabb</span>
          </div>
          <SafeGoogleSignInButton label="Bejelentkezés Google-fiókkal" nextPath={safeNext} />
          <p className="-mt-1 text-center text-xs text-[#6b5f52]">Ha Google-lal regisztráltál, jelszóra nincs szükséged.</p>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6">
          <div>
            <label htmlFor="login-email" className="block text-sm font-medium text-[#4a4239] mb-1.5">E-mail</label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input
                id="login-email" autoComplete="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full pl-11 pr-4 py-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
                placeholder="te@email.hu"
              />
            </div>
            {suggestedEmail && (
              <p className="mt-2 text-xs text-[#6b5f52]">
                Nem erre gondoltál?{' '}
                <button type="button" onClick={() => setEmail(suggestedEmail)} className="inline-flex min-h-[44px] items-center px-1 font-semibold text-[#7a1f2b] hover:underline">
                  {suggestedEmail}
                </button>
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="login-password" className="block text-sm font-medium text-[#4a4239]">Jelszó</label>
              <button
                type="button"
                onClick={() => { setView('forgot'); setError(''); setResetEmail(email); }}
                className="inline-flex min-h-[44px] items-center px-2 text-xs text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"
              >
                Elfelejtett jelszó?
              </button>
            </div>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full pl-11 pr-11 py-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
                placeholder="••••••••"
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Jelszó elrejtése' : 'Jelszó megjelenítése'}
                aria-pressed={showPassword}
                title={showPassword ? 'Jelszó elrejtése' : 'Jelszó megjelenítése'}
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-[#6b5f52] hover:text-[#7a1f2b]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || cooldown > 0}
            className="w-full py-3 bg-[#7a1f2b] hover:bg-[#5f1620] text-white font-semibold rounded-xl transition-all hover:scale-[1.01] disabled:opacity-50"
          >
            {loading ? 'Bejelentkezés…' : cooldown > 0 ? `Várj ${cooldown} mp-et` : 'Bejelentkezés'}
          </button>
        </form>

        <p className="text-center text-[#6b5f52] text-xs mt-4">
          <a href="/rules" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center px-2 hover:text-[#7a1f2b] hover:underline">Szabályzat</a>
          {' · '}
          <a href="/adatvedelem" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center px-2 hover:text-[#7a1f2b] hover:underline">Adatvédelem</a>
        </p>
        <p className="text-center text-[#6b5f52] text-sm mt-4">
          Nincs fiókod?{' '}
          <button type="button" onClick={() => navigate(registerHref)} className="inline-flex min-h-[44px] items-center px-2 text-[#7a1f2b] font-medium hover:underline">
            Regisztrálj itt
          </button>
        </p>
      </div>
    </div>
  );
}
