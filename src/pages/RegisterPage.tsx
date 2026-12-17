import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { ShoppingBag, Mail, Lock, User, Eye, EyeOff, CheckCircle } from 'lucide-react';

export default function RegisterPage() {
  const { signUp } = useAuth();
  const { navigate } = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError('A jelszónak legalább 6 karakter hosszúnak kell lennie');
      return;
    }
    setLoading(true);
    const { error, needsConfirmation } = await signUp(email, password, username, fullName);
    if (error) {
      setError(error);
      setLoading(false);
    } else if (needsConfirmation) {
      setConfirming(true);
      setLoading(false);
    } else {
      navigate('/onboarding');
    }
  }

  if (confirming) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <div className="w-full max-w-md">
          <div className="glass rounded-3xl p-8 text-center space-y-5">
            <div className="w-16 h-16 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-2xl flex items-center justify-center mx-auto">
              <Mail className="w-8 h-8 text-[#7a1f2b]" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-zinc-100 mb-2">Erősítsd meg az email címed</h2>
              <p className="text-zinc-400 text-sm leading-relaxed">
                Elküldtünk egy megerősítő linket a{' '}
                <span className="text-zinc-200 font-medium">{email}</span>{' '}
                címre. Kattints a levélben lévő linkre a regisztráció befejezéséhez.
              </p>
            </div>
            <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-3">
              <CheckCircle className="w-4 h-4 text-amber-400 flex-shrink-0" />
              <p className="text-amber-300 text-xs">Ha nem látod a levelet, nézd meg a spam mappát is.</p>
            </div>
            <button
              onClick={() => navigate('/login')}
              className="w-full py-3 glass-pill-active text-white font-semibold rounded-xl transition-all hover:scale-[1.01]"
            >
              Bejelentkezés
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="w-14 h-14 glass-bubble rounded-2xl flex items-center justify-center mx-auto mb-4">
            <ShoppingBag className="w-7 h-7 text-[#7a1f2b]" />
          </div>
          <h1 className="text-2xl font-bold">Csatlakozz!</h1>
          <p className="text-zinc-400 mt-1">Hozd létre a fiókod</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 glass rounded-3xl p-6">
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">Teljes név</label>
            <div className="relative">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full pl-11 pr-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all"
                placeholder="Kovács János"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">Felhasználónév</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 text-sm">@</span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full pl-10 pr-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all"
                placeholder="janos123"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">E-mail</label>
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full pl-11 pr-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all"
                placeholder="te@email.hu"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">Jelszó</label>
            <div className="relative">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                className="w-full pl-11 pr-11 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all"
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
                className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-[#7a1f2b]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <p id="password-hint" className="text-xs text-zinc-500 -mt-2">
            A jelszó legalább 6 karakter legyen.{password.length > 0 && (password.length >= 6 ? ' ✓ Megfelelő hosszúságú.' : ` Még ${6 - password.length} karakter kell.`)}
          </p>

          <label className="flex items-start gap-2.5 text-sm text-zinc-400 cursor-pointer">
            <input type="checkbox" required checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#7a1f2b]" />
            <span>
              Elfogadom a{' '}
              <button type="button" onClick={() => navigate('/rules')} className="text-[#7a1f2b] font-medium hover:underline">Felhasználási szabályzatot</button>
              {', tudomásul veszem az '}
              <button type="button" onClick={() => navigate('/adatvedelem')} className="text-[#7a1f2b] font-medium hover:underline">Adatvédelmi tájékoztatót</button>
              {', és kijelentem, hogy elmúltam 18 éves.'}
            </span>
          </label>

          {error && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-400 text-sm px-4 py-3 rounded-xl">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 glass-pill-active text-white font-semibold rounded-xl transition-all hover:scale-[1.01] disabled:opacity-50"
          >
            {loading ? 'Regisztráció…' : 'Regisztráció'}
          </button>
        </form>

        <p className="text-center text-zinc-400 text-sm mt-6">
          Már van fiókod?{' '}
          <button onClick={() => navigate('/login')} className="text-[#7a1f2b] hover:text-white font-medium">
            Jelentkezz be
          </button>
        </p>
      </div>
    </div>
  );
}
