import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { googleSignInErrorMessage } from '../lib/registration';
import { GOOGLE_CLIENT_ID, createRawNonce, googleIdentityServices, hashNonce, loadGoogleIdentityServices } from '../lib/googleIdentity';
import { useRouter } from '../lib/router';
import { onboardingPath, postLoginPath, safeNextPath } from '../lib/authRedirect';
import { isOnboardingDoneForUser } from '../lib/userOnboarding';
import { clearExplicitSignOut, markExplicitSignOut } from '../lib/authSessionGuard';
import { EMBEDDED_BROWSER_GOOGLE_MESSAGE, currentEmbeddedBrowser } from '../lib/embeddedBrowser';

/**
 * Google belépés elsődlegesen Google Identity Services + Supabase
 * signInWithIdToken úton, a piacpro.hu domainen, Supabase callback
 * domain megjelenítése nélkül. Ha VITE_GOOGLE_CLIENT_ID nincs beállítva
 * vagy GIS nem tölthető (pl. egyes beágyazott böngészők), a régi OAuth
 * redirect marad tartalék, hogy a belépés ne törjön el.
 * Sikeres belépés után csak hiányzó elfogadásnál vagy valóban hiányos
 * alapprofilnál megyünk onboardingra. Meglévő kész profil a kért
 * `next` célra, ennek hiányában a főoldalra érkezik.
 */
export default function GoogleSignInButton({
  label = 'Folytatás Google-fiókkal',
  nextPath,
  onError,
}: {
  label?: string;
  nextPath?: string | null;
  onError?: (message: string) => void;
}) {
  const { navigate } = useRouter();
  const buttonRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [gisReady, setGisReady] = useState(false);
  const [error, setError] = useState('');
  const embeddedApp = currentEmbeddedBrowser();
  const [linkCopied, setLinkCopied] = useState(false);

  function fail(message: string) {
    setError(message);
    onError?.(message);
    setLoading(false);
  }

  async function startOAuthFallback() {
    if (loading) return;
    if (embeddedApp) { fail(EMBEDDED_BROWSER_GOOGLE_MESSAGE); return; }
    setLoading(true);
    setError('');
    clearExplicitSignOut();
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}${onboardingPath(nextPath)}`,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (oauthError) { markExplicitSignOut(null); fail(googleSignInErrorMessage(oauthError.message)); }
    } catch {
      markExplicitSignOut(null);
      fail(googleSignInErrorMessage(null));
    }
  }

  async function resolveDestination(userId: string | undefined): Promise<string> {
    // Ha az állapot nem bizonyítható, fail-closed onboardingra megyünk;
    // ott az elfogadás-őr és a profil-ellenőrzés újra lefut.
    if (!userId) return onboardingPath(nextPath);
    try {
      const [stateResult, profileResult] = await Promise.all([
        supabase.rpc('get_registration_state'),
        supabase.rpc('get_my_profile'),
      ]);
      if (stateResult.error || profileResult.error) return onboardingPath(nextPath);
      const state = Array.isArray(stateResult.data) ? stateResult.data[0] : stateResult.data;
      const profile = Array.isArray(profileResult.data) ? profileResult.data[0] : profileResult.data;
      return postLoginPath(state, profile, isOnboardingDoneForUser(userId), safeNextPath(nextPath));
    } catch {
      return onboardingPath(nextPath);
    }
  }

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || embeddedApp || !buttonRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        await loadGoogleIdentityServices();
        if (cancelled || !buttonRef.current) return;
        const rawNonce = createRawNonce();
        const hashedNonce = await hashNonce(rawNonce);
        // Sessionváltás/kijelentkezés közben a login oldal unmountolhat.
        // Ilyenkor GIS-t már nem inicializálunk és nem renderelünk null
        // vagy leválasztott DOM-csomópontba.
        if (cancelled || !buttonRef.current?.isConnected) return;
        const google = googleIdentityServices();
        if (!google) throw new Error('gis_unavailable');
        google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashedNonce,
          ux_mode: 'popup',
          auto_select: false,
          cancel_on_tap_outside: true,
          callback: async (response: { credential?: string }) => {
            if (cancelled) return;
            if (!response.credential) return fail(googleSignInErrorMessage(null));
            setLoading(true);
            setError('');
            clearExplicitSignOut();
            try {
              const { data, error: idError } = await supabase.auth.signInWithIdToken({
                provider: 'google',
                token: response.credential,
                nonce: rawNonce,
              });
              if (idError) { markExplicitSignOut(null); return fail(googleSignInErrorMessage(idError.message)); }
              if (!cancelled) navigate(await resolveDestination(data.user?.id), { replace: true });
            } catch {
              markExplicitSignOut(null);
              if (!cancelled) fail(googleSignInErrorMessage(null));
            }
          },
        });
        const buttonHost = buttonRef.current;
        if (cancelled || !buttonHost?.isConnected) return;
        buttonHost.replaceChildren();
        google.accounts.id.renderButton(buttonHost, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: label.includes('Regisztráció') ? 'signup_with' : 'signin_with',
          shape: 'rectangular',
          logo_alignment: 'left',
          width: Math.min(400, buttonHost.clientWidth || 320),
          locale: 'hu',
        });
        if (!cancelled) setGisReady(true);
      } catch {
        if (!cancelled) setGisReady(false);
      }
    })();
    return () => { cancelled = true; };
    // label csak a GIS gomb szövegét befolyásolja, egyszer renderelünk.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function copyLoginLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/login`);
      setLinkCopied(true);
    } catch { setLinkCopied(false); }
  }

  return (
    <div className="space-y-2">
      {embeddedApp && (
        <div role="note" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p>{EMBEDDED_BROWSER_GOOGLE_MESSAGE}</p>
          <button type="button" onClick={copyLoginLink} className="mt-2 font-semibold underline">
            {linkCopied ? 'Link másolva' : 'Belépési link másolása'}
          </button>
        </div>
      )}
      <div ref={buttonRef} className={gisReady ? 'flex min-h-11 w-full justify-center [&>div]:w-full' : 'hidden'} aria-busy={loading} />
      {!gisReady && (
        <button
          type="button"
          onClick={startOAuthFallback}
          disabled={loading}
          className="flex min-h-11 w-full items-center justify-center gap-3 rounded-xl border border-[#d8c7a8] bg-white px-4 py-3 font-semibold text-[#211d1a] transition hover:border-[#7a1f2b]/50 disabled:opacity-50"
        >
          <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full border border-[#e3d5bd] text-sm font-bold text-[#7a1f2b]">G</span>
          {loading ? 'Átirányítás a Google-hoz…' : label}
        </button>
      )}
      {loading && gisReady && <p className="text-center text-sm text-[#6b5f52]">Google belépés folyamatban…</p>}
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
