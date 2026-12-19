import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { googleSignInErrorMessage } from '../lib/registration';

/**
 * Google belépés Supabase OAuth-tal. Titkos kulcs nincs a kódban:
 * a provider Client ID / Secret értéke csak a Supabase felületén él.
 * Ha a provider még nincs bekapcsolva, érthető üzenetet adunk, az
 * e-mailes belépés ettől függetlenül működik.
 */
export default function GoogleSignInButton({
  label = 'Folytatás Google-fiókkal',
  onError,
}: {
  label?: string;
  onError?: (message: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/onboarding?auth=google`,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (oauthError) {
        const message = googleSignInErrorMessage(oauthError.message);
        setError(message);
        onError?.(message);
        setLoading(false);
      }
      // Siker esetén a böngésző átmegy a Google oldalára, itt nincs teendő.
    } catch {
      const message = googleSignInErrorMessage(null);
      setError(message);
      onError?.(message);
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={start}
        disabled={loading}
        className="flex min-h-11 w-full items-center justify-center gap-3 rounded-xl border border-[#d8c7a8] bg-white px-4 py-3 font-semibold text-[#211d1a] transition hover:border-[#7a1f2b]/50 disabled:opacity-50"
      >
        <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full border border-[#e3d5bd] text-sm font-bold text-[#7a1f2b]">G</span>
        {loading ? 'Átirányítás a Google-hoz…' : label}
      </button>
      {error && (
        <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3 py-1 text-xs text-[#8a7a68]" aria-hidden="true">
        <span className="h-px flex-1 bg-[#e3d5bd]" />
        vagy e-mail címmel
        <span className="h-px flex-1 bg-[#e3d5bd]" />
      </div>
    </div>
  );
}
