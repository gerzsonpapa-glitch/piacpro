import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { needsEmailConfirmation } from '../lib/emailGate';

/**
 * E-mail megerősítési kapu felülete: csak akkor látszik, ha a bejelentkezett
 * felhasználó e-mailje még nincs megerősítve. A „Levél újraküldése” gomb a
 * Supabase signup megerősítő levelét küldi újra a saját címre; 60 másodperces
 * várakozás védi a dupla kattintástól és a küldési korláttól (ugyanaz a
 * minta, mint a RegisterPage újraküldésénél).
 */
export default function EmailConfirmGate() {
  const { user } = useAuth();
  const [msg, setMsg] = useState('');
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  if (!needsEmailConfirmation(user)) return null;

  async function handleResend() {
    if (!user?.email || resending || cooldown > 0) return;
    setResending(true);
    setMsg('');
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: user.email,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      });
      setMsg(
        error
          ? 'A megerősítő levél újraküldése most nem sikerült. Várj egy percet, és próbáld újra.'
          : 'Megerősítő levelet küldtünk. Nézd meg a postafiókodat, a spam mappát is, és kattints a levélben lévő linkre.',
      );
    } catch {
      setMsg('A megerősítő levél újraküldése most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setCooldown(60);
    setResending(false);
  }

  return (
    <div
      role="alert"
      className="rounded-3xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-5 text-sm text-[#211d1a]"
    >
      <b>Erősítsd meg az e-mail-címedet</b>
      <p className="mt-1 text-[#6b5f52]">
        Az első hirdetés vagy üzenet előtt kattints a megerősítő levél linkjére.
        {user?.email ? (
          <>
            {' '}A levelet erre a címre küldtük: <span className="font-medium text-[#211d1a] break-all">{user.email}</span>
          </>
        ) : null}
      </p>
      <button
        type="button"
        disabled={resending || cooldown > 0}
        onClick={() => void handleResend()}
        className="mt-3 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 font-bold text-white transition-opacity disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
      >
        {resending
          ? 'Küldés folyamatban…'
          : cooldown > 0
            ? `Levél újraküldése ${cooldown} mp múlva`
            : 'Levél újraküldése'}
      </button>
      {msg && (
        <p role="status" aria-live="polite" className="mt-2 text-[#5c554d]">
          {msg}
        </p>
      )}
    </div>
  );
}
