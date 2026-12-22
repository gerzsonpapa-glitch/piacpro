import { useEffect, useState } from 'react';
import { Lock, Eye, EyeOff, CheckCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useRouter } from '../lib/router';
import PiacLogo from '../components/PiacLogo';
import { translateMessage } from '../lib/hu';

export default function ResetPasswordPage() {
  const { navigate } = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const hash = window.location.hash;
        const { data, error: sessionError } = await supabase.auth.getSession();
        const ok = !sessionError && !!data.session && (hash.includes('type=recovery') || hash.includes('access_token') || !!data.session);
        if (!cancelled) {
          setHasSession(Boolean(data.session));
          if (!ok) setError('A visszaállító link lejárt vagy érvénytelen. Kérj új linket a bejelentkezés oldalon.');
        }
      } catch {
        if (!cancelled) {
          setHasSession(false);
          setError('A visszaállító link ellenőrzése nem sikerült. Ellenőrizd a kapcsolatot, és töltsd újra az oldalt.');
        }
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (loading) return;
    if (!hasSession) { setError('A visszaállító link lejárt vagy érvénytelen. Kérj új linket a bejelentkezés oldalon.'); return; }
    if (password.length < 10) {
      setError('A jelszó legalább 10 karakter legyen, mint regisztrációkor.');
      return;
    }
    if (password !== confirm) {
      setError('A két jelszó nem egyezik.');
      return;
    }
    setLoading(true);
    let updateError: { message: string; code?: string } | null = null;
    try {
      ({ error: updateError } = await supabase.auth.updateUser({ password }));
    } catch {
      setLoading(false);
      setError('A jelszó mentése most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    setLoading(false);
    if (updateError) {
      setError(translateMessage((updateError as { code?: string }).code || updateError.message));
      return;
    }
    setSuccess(true);
    // A recovery munkamenet ne maradjon bejelentkezve a gépen.
    await supabase.auth.signOut().catch(() => undefined);
    window.setTimeout(() => navigate('/login'), 2500);
  }

  if (!ready) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <p role="status" className="text-sm text-[#6b5f52]">Betöltés…</p>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <div className="text-center max-w-md">
          <CheckCircle className="w-12 h-12 text-[#7a1f2b] mx-auto mb-4" />
          <h1 className="text-xl font-bold text-[#211d1a] mb-2">Jelszó frissítve</h1>
          <p role="status" className="text-sm text-[#6b5f52]">Átirányítás a bejelentkezéshez…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[60vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6 sm:p-8">
        <div className="mb-4 flex justify-center"><PiacLogo variant="icon" className="h-12 w-12 rounded-2xl object-cover" /></div>
        <h1 className="text-xl font-black text-[#211d1a] mb-1">Új jelszó beállítása</h1>
        <p className="text-sm text-[#6b5f52] mb-6">Add meg az új jelszavadat a fiókodhoz.</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="reset-new-password" className="block text-xs font-semibold text-[#4a4239] mb-1.5">Új jelszó</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input
                id="reset-new-password" minLength={10}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-10 pr-12 py-2.5 rounded-xl bg-white border border-[#e3d5bd] text-sm text-[#211d1a] focus:outline-none focus:border-[#7a1f2b]/50"
                autoComplete="new-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-[#6b5f52] hover:text-[#7a1f2b]"
                aria-label={showPassword ? 'Jelszó elrejtése' : 'Jelszó megjelenítése'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-[#4a4239] mb-1.5">Jelszó megerősítése</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input
                id="reset-confirm-password" minLength={10}
                type={showPassword ? 'text' : 'password'}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 rounded-xl bg-white border border-[#e3d5bd] text-sm text-[#211d1a] focus:outline-none focus:border-[#7a1f2b]/50"
                autoComplete="new-password"
                required
              />
            </div>
          </div>

          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

          <button
            type="submit"
            disabled={loading || !hasSession}
            className="w-full py-3 rounded-xl font-bold text-sm text-white bg-[#7a1f2b] hover:bg-[#5f1620] disabled:opacity-60"
          >
            {loading ? 'Mentés…' : 'Jelszó mentése'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => navigate('/login')}
          className="w-full mt-4 text-sm text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"
        >
          Vissza a bejelentkezéshez
        </button>
      </div>
    </div>
  );
}
