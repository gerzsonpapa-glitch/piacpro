import ErrorBoundary from './ErrorBoundary';
import GoogleSignInButton from './GoogleSignInButton';

/**
 * A Google GIS külső DOM-ot (iframe/gomb) kezel. Ha sessionváltáskor
 * a login oldal hirtelen unmountol és a GIS renderelése összeakad
 * Reacttel, csak a Google-gomb essen ki — az e-mailes belépés maradjon.
 */
export default function SafeGoogleSignInButton(props: {
  label?: string;
  nextPath?: string | null;
  onError?: (message: string) => void;
}) {
  return (
    <ErrorBoundary
      fallback={(
        <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          A Google belépés most nem töltődött be. Jelentkezz be e-mail címmel, vagy töltsd újra az oldalt.
        </p>
      )}
    >
      <GoogleSignInButton {...props} />
    </ErrorBoundary>
  );
}
