import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { Mail, Lock, User, Eye, EyeOff, CheckCircle } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { logAuthFailure, type AuthFailureReason } from '../lib/authFailureLog';
import SafeGoogleSignInButton from '../components/SafeGoogleSignInButton';
import { emailSuggestion, escapeLikePattern, normalizeUsernameInput, passwordStrength, suggestAlternativeUsername, usernameFromEmailInput, usernameProblem } from '../lib/registration';
import { withTimeout } from '../lib/resilientQuery';
import { supabase } from '../lib/supabase';

export default function RegisterPage() {
  const { signUp, user, loading: authLoading } = useAuth();
  const { navigate, search } = useRouter();
  const nextParam = new URLSearchParams(search).get('next');
  const safeNext = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') && !nextParam.startsWith('/\\')
    && !['/login', '/register', '/reset-password', '/onboarding'].includes(nextParam.split('?')[0]) ? nextParam : null;
  const loginHref = safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : '/login';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [usernameTaken, setUsernameTaken] = useState<boolean | null>(null);
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  // Dupla submit zár + sorszám: a felhasználónév-ellenőrzés awaitje alatt
  // a loading még false, ezért külön ref-zár kell; elavult kör nem oldhatja fel.
  const submitLockRef = useRef(false);
  const submitSeqRef = useRef(0);
  const usernameCheckSeqRef = useRef(0);
  const suggestedEmail = emailSuggestion(email);
  const strength = passwordStrength(password);
  const usernameIssue = username ? usernameProblem(username) : null;
  const cleanUsername = normalizeUsernameInput(username);
  // E-mail került a felhasználónév mezőbe: ebből automatikusan név lesz,
  // mezőelhagyáskor/beküldéskor láthatóan át is írjuk a mezőben.
  const usernameFromEmail = usernameFromEmailInput(username);
  const usernameSuggestion = usernameIssue?.suggestion || (usernameTaken ? suggestAlternativeUsername(cleanUsername) : null);

  async function checkUsernameTaken(value: string): Promise<boolean | null> {
    const candidate = normalizeUsernameInput(value);
    const seq = ++usernameCheckSeqRef.current;
    if (usernameProblem(candidate)) { setUsernameTaken(null); return null; }
    setUsernameChecking(true);
    try {
      const { data, error } = await withTimeout(
        supabase.from('profiles').select('id').ilike('username', escapeLikePattern(candidate)).limit(1),
        8_000,
        { data: null, error: { message: 'timeout', code: 'timeout', details: '', hint: '', name: 'PostgrestError' }, count: null, status: 0, statusText: 'timeout' },
      );
      if (error) { if (seq === usernameCheckSeqRef.current) setUsernameTaken(null); return null; }
      const taken = Boolean(data?.length);
      // Elavult ellenőrzés (közben új név/kör indult) nem írhatja felül az állapotot.
      if (seq === usernameCheckSeqRef.current) setUsernameTaken(taken);
      return taken;
    } catch { if (seq === usernameCheckSeqRef.current) setUsernameTaken(null); return null; }
    finally { if (seq === usernameCheckSeqRef.current) setUsernameChecking(false); }
  }
  // Gépelés közben, kis késleltetéssel ellenőrzünk (nem csak mezőelhagyáskor),
  // hogy a foglalt név ne a beküldésnél derüljön ki.
  useEffect(() => {
    if (!cleanUsername || usernameProblem(cleanUsername)) return;
    const timer = window.setTimeout(() => { void checkUsernameTaken(cleanUsername); }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanUsername]);
  const cooldownActive = cooldown > 0;
  useEffect(() => { if (!cooldownActive) return; const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000); return () => clearInterval(t); }, [cooldownActive]);
  useEffect(() => { if (!authLoading && user) navigate(safeNext ?? '/'); }, [authLoading, user, safeNext]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitLockRef.current || loading || cooldown > 0) return;
    submitLockRef.current = true;
    const seq = ++submitSeqRef.current;
    try {
      await submitRegistration();
    } finally {
      if (seq === submitSeqRef.current) {
        submitLockRef.current = false;
        setLoading(false);
      }
    }
  }

  async function submitRegistration() {
    setError('');
    // E-mail alakú felhasználónév látható átalakítása beküldéskor is:
    // a mezőben a képzett név jelenik meg, azzal folytatódik a regisztráció.
    if (cleanUsername && cleanUsername !== username) setUsername(cleanUsername);
    const failValidation = (reason: AuthFailureReason, message: string) => {
      void logAuthFailure({ action: 'register', email, reason, username: cleanUsername, fullName, detail: message });
      setError(message);
    };
    if (!acceptedTerms) { failValidation('validation_terms', 'A regisztrációhoz el kell fogadnod a Felhasználási szabályzatot, és tudomásul kell venned az Adatvédelmi tájékoztatót.'); return; }
    if (!ageConfirmed) { failValidation('validation_age', 'A regisztrációhoz külön ki kell jelentened, hogy elmúltál 18 éves. 18 év alatt a PiacPro nem használható.'); return; }
    if (fullName.trim().length < 2) { failValidation('validation_name', 'Add meg a teljes neved.'); return; }
    const issue = usernameProblem(username);
    if (issue) { failValidation('validation_username', issue.suggestion ? `${issue.message} Javaslat: @${issue.suggestion}` : issue.message); return; }
    const taken = await checkUsernameTaken(cleanUsername);
    if (taken) {
      const suggestion = suggestAlternativeUsername(cleanUsername);
      failValidation('validation_username_taken', `A @${cleanUsername} felhasználónév már foglalt.${suggestion ? ` Próbáld ezt: @${suggestion}` : ''}`);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { failValidation('invalid_email', 'Adj meg érvényes e-mail-címet.'); return; }
    if (password.length < 10) {
      failValidation('validation_password', 'A jelszónak legalább 10 karakter hosszúnak kell lennie.');
      return;
    }
    setLoading(true);
    let result: Awaited<ReturnType<typeof signUp>>;
    try {
      result = await signUp(email.trim().toLowerCase(), password, cleanUsername, fullName.trim());
    } catch {
      void logAuthFailure({ action: 'register', email, reason: 'network', username: cleanUsername, fullName, detail: 'Hálózati hiba regisztráció közben' });
      setError('A regisztráció most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
      setLoading(false);
      return;
    }
    const { error, needsConfirmation } = result;
    if (error) {
      if (/e-mail küldési keret/i.test(error)) { setError(error); } else if (/túl sok|60 másodperc|rate|429/i.test(error)) { setCooldown(60); setError(error); } else setError(error);
      setLoading(false);
    } else if (needsConfirmation) {
      setConfirming(true);
      setLoading(false);
    } else {
      navigate(safeNext ? `/onboarding?next=${encodeURIComponent(safeNext)}` : '/onboarding');
    }
  }

  async function handleResend() {
    if (resending || cooldown > 0) return;
    setResending(true);
    setError('');
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim().toLowerCase(),
        options: { emailRedirectTo: `${window.location.origin}${loginHref}` },
      });
      if (resendError) {
        setError('A megerősítő levél újraküldése most nem sikerült. Várj egy percet, és próbáld újra.');
      } else {
        setResent(true);
      }
    } catch {
      setError('A megerősítő levél újraküldése most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setCooldown(60);
    setResending(false);
  }

  if (authLoading || user) {
    return <div className="min-h-[80vh] flex items-center justify-center px-4" role="status"><p className="text-[#6b5f52]">Fiók ellenőrzése…</p></div>;
  }
  if (confirming) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 text-center space-y-5">
            <div className="w-16 h-16 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-2xl flex items-center justify-center mx-auto">
              <Mail className="w-8 h-8 text-[#7a1f2b]" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#211d1a] mb-2">Már majdnem kész vagy</h2>
              <p className="text-[#6b5f52] text-sm leading-relaxed">
                Elküldtünk egy megerősítő linket a{' '}
                <span className="text-[#211d1a] font-medium break-all">{email.trim()}</span>{' '}
                címre. Kattints a levélben lévő linkre, és kész a fiókod. Addig is nyugodtan nézelődj az oldalon.
              </p>
            </div>
            <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
              <p className="text-amber-800 text-xs">Ha nem látod a levelet, nézd meg a levélszemét-mappát is.</p>
            </div>
            {resent && (
              <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                Újra elküldtük a megerősítő levelet.
              </p>
            )}
            {error && (
              <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">{error}</div>
            )}
            <button type="button"
              onClick={() => navigate('/search')}
              className="w-full py-3 bg-[#7a1f2b] hover:bg-[#5f1620] text-white font-semibold rounded-xl transition-all hover:scale-[1.01]"
            >
              Addig is nézelődök
            </button>
            <button type="button"
              disabled={resending || cooldown > 0}
              onClick={() => void handleResend()}
              className="w-full py-3 border border-[#7a1f2b] text-[#7a1f2b] font-semibold rounded-xl transition-all disabled:opacity-50"
            >
              {resending ? 'Küldés…' : cooldown > 0 ? `Levél újraküldése ${cooldown} mp múlva` : 'Nem érkezett meg – levél újraküldése'}
            </button>
            <button type="button"
              onClick={() => navigate(loginHref)}
              className="min-h-[44px] w-full py-2 text-sm font-medium text-[#6b5f52] hover:text-[#7a1f2b] hover:underline"
            >
              Már megerősítettem – bejelentkezés
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="piac-dark-hero text-center mb-8">
          <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="lockup" className="h-16 w-auto max-w-[230px] object-contain" /></div>
          <h1 className="text-2xl font-bold">Csatlakozz!</h1>
          <p className="text-[#6b5f52] mt-1">Hozd létre a fiókod</p>
        </div>

        <div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-[#211d1a]">Egy kattintással kész</p>
            <span className="rounded-full bg-[#7a1f2b] px-2.5 py-1 text-xs font-bold text-white">Leggyorsabb</span>
          </div>
          <SafeGoogleSignInButton label="Regisztráció Google-fiókkal" nextPath={safeNext} />
          <p className="-mt-1 text-center text-xs text-[#6b5f52]">Nincs új jelszó, és nincs visszaigazoló levél sem.</p>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6">
          <div>
            <label htmlFor="register-name" className="block text-sm font-medium text-[#4a4239] mb-1.5">Teljes név</label>
            <div className="relative">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input
                id="register-name" autoComplete="name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full pl-11 pr-4 py-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
                placeholder="Kovács János"
              />
            </div>
          </div>

          <div>
            <label htmlFor="register-username" className="block text-sm font-medium text-[#4a4239] mb-1.5">Felhasználónév</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#6b5f52] text-sm">@</span>
              <input
                id="register-username" autoComplete="username"
                autoCapitalize="none" autoCorrect="off" spellCheck={false}
                aria-invalid={Boolean(usernameIssue || usernameTaken)}
                aria-describedby="register-username-hint"
                type="text"
                value={username}
                onChange={(e) => { setUsername(e.target.value); setUsernameTaken(null); }}
                onBlur={() => { setUsername(cleanUsername); void checkUsernameTaken(cleanUsername); }}
                required
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
                placeholder="janos123"
              />
            </div>
            <p id="register-username-hint" className={`mt-2 text-xs ${usernameIssue || usernameTaken ? 'text-red-700' : 'text-[#6b5f52]'}`} aria-live="polite">
              {usernameFromEmail && (
                <>E-mail-címet írtál ide. Ebből automatikusan <strong>@{usernameFromEmail}</strong> felhasználónév lesz, és ez látszik majd nyilvánosan. Át is írhatod.{' '}</>
              )}
              {usernameIssue ? usernameIssue.message
                : usernameChecking ? 'Felhasználónév ellenőrzése…'
                : usernameTaken ? `A @${cleanUsername} már foglalt.`
                : cleanUsername && usernameTaken === false ? `A @${cleanUsername} szabadnak tűnik.`
                : usernameFromEmail ? ''
                : 'Ez lesz a nyilvános neved, ide ne az e-mail-címedet írd. 3–30 karakter: ékezet nélküli betű, szám, pont, kötőjel vagy aláhúzás; szóköz nélkül. Ha mégis e-mailt írsz ide, automatikusan a @ előtti részből készítünk felhasználónevet.'}
              {usernameSuggestion && usernameSuggestion !== cleanUsername && (
                <> Javaslat: <button type="button" onClick={() => { setUsername(usernameSuggestion); setUsernameTaken(null); void checkUsernameTaken(usernameSuggestion); }} className="inline-flex min-h-[44px] items-center px-1 font-semibold text-[#7a1f2b] hover:underline">@{usernameSuggestion}</button></>
              )}
            </p>
          </div>

          <div>
            <label htmlFor="register-email" className="block text-sm font-medium text-[#4a4239] mb-1.5">E-mail</label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input
                id="register-email" autoComplete="email"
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
            <label htmlFor="register-password" className="block text-sm font-medium text-[#4a4239] mb-1.5">Jelszó</label>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input
                id="register-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={10}
                className="w-full pl-11 pr-11 py-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
                placeholder="••••••••"
                autoComplete="new-password"
                aria-describedby="password-hint"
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

          <div id="password-hint" className="-mt-2 space-y-1.5">
            <div className="flex gap-1" aria-hidden="true">
              {[1, 2, 3, 4].map((level) => (
                <span key={level} className={`h-1.5 flex-1 rounded-full ${strength.score >= level ? 'bg-[#7a1f2b]' : 'bg-[#efe4cf]'}`} />
              ))}
            </div>
            <p className="text-xs text-[#6b5f52]">
              Jelszó erőssége: <strong>{strength.label}</strong>. {strength.hint}
            </p>
          </div>

          <div className="flex min-h-[44px] items-start gap-1 text-sm text-[#6b5f52]">
            <label htmlFor="register-accept-terms" className="flex h-11 w-11 shrink-0 cursor-pointer items-start justify-center pt-0.5" aria-label="Szabályzat elfogadása">
              <input id="register-accept-terms" type="checkbox" required checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                aria-label="Elfogadom a felhasználási szabályzatot és tudomásul veszem az adatvédelmi tájékoztatót"
                className="h-5 w-5 shrink-0 accent-[#7a1f2b]" />
            </label>
            <span>
              Elfogadom a{' '}
              <a href="/rules" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center px-1 text-[#7a1f2b] font-medium hover:underline">Felhasználási szabályzatot</a>
              {', és tudomásul veszem az '}
              <a href="/adatvedelem" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center px-1 text-[#7a1f2b] font-medium hover:underline">Adatvédelmi tájékoztatót</a>
              {'.'}
            </span>
          </div>

          <div className="flex min-h-[44px] items-start gap-1 text-sm text-[#6b5f52]">
            <label htmlFor="register-age-18" className="flex h-11 w-11 shrink-0 cursor-pointer items-start justify-center pt-0.5" aria-label="18 éves kor kijelentése">
              <input id="register-age-18" type="checkbox" required checked={ageConfirmed}
                onChange={(e) => setAgeConfirmed(e.target.checked)}
                aria-label="Kijelentem, hogy elmúltam 18 éves"
                className="h-5 w-5 shrink-0 accent-[#7a1f2b]" />
            </label>
            <label htmlFor="register-age-18" className="min-h-[44px] cursor-pointer py-2">
              Kijelentem, hogy elmúltam 18 éves. Tudom, hogy 18 év alatt a PiacPro szülői hozzájárulással sem használható.
            </label>
          </div>

          <div className="flex items-start gap-2 bg-[#7a1f2b]/5 border border-[#7a1f2b]/15 rounded-xl px-4 py-3">
            <Mail className="w-4 h-4 text-[#7a1f2b] flex-shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-[#6b5f52] text-xs leading-relaxed">
              Nincs visszaigazoló levél: regisztráció után azonnal bent vagy. Az e-mail-címedet azért nézd meg jól, mert elfelejtett jelszónál oda küldjük a visszaállító linket.
            </p>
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
            {loading ? 'Regisztráció…' : cooldown > 0 ? `Várj ${cooldown} mp-et` : 'Regisztráció'}
          </button>
        </form>

        <p className="text-center text-[#6b5f52] text-sm mt-6">
          Már van fiókod?{' '}
          <button type="button" onClick={() => navigate(loginHref)} className="inline-flex min-h-[44px] items-center px-2 text-[#7a1f2b] font-medium hover:underline">
            Jelentkezz be
          </button>
        </p>
      </div>
    </div>
  );
}
