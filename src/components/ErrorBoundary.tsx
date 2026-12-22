import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportClientError } from '../lib/errorReport';
import { isChunkLoadError, reloadFresh, reloadOnceForChunkError } from '../lib/lazyWithRetry';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Ha változik (pl. útvonalváltás), a határ magától visszaáll. */
  resetKey?: string;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

/**
 * Utolsó védvonal: renderelési hiba esetén nem fehér/fekete képernyő,
 * hanem érthető magyar üzenet, újratöltés és főoldal gomb jelenik meg.
 * A hiba a reportClientError útján helyben naplózódik, és (korlátokkal)
 * a feedback táblába is bekerülhet.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, isChunkError: false };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, isChunkError: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (isChunkLoadError(error)) {
      // Ha cache-bust frissítés már volt az időablakban, adminban
      // chunk_load okkal naplózzuk, ne tűnjön el vagy legyen unknown.
      if (!reloadOnceForChunkError()) {
        reportClientError(error, 'boundary', info.componentStack, { logChunkError: true });
      }
      return;
    }
    // Eredeti hibaobjektum megy tovább: név/kód/stack nem vész el
    // egy mesterséges Error mögött, komponensverem külön detail.
    reportClientError(error, 'boundary', info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    // Opcionális widget (fallback={null}) chunk-hibánál is csendes.
    if (this.props.fallback !== undefined) return this.props.fallback;
    if (this.state.isChunkError) {
      return (
        <div role="status" aria-live="polite" className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center">
          <h1 className="text-2xl font-bold text-[#211d1a]">Frissült a PiacPro</h1>
          <p className="mt-3 text-sm leading-relaxed text-[#5c5145]">Az oldal új verzióját töltjük be. Ha nem indul magától, nyomd meg a gombot.</p>
          <button type="button" onClick={() => reloadFresh()} className="mt-6 min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white">Frissítés betöltése</button>
        </div>
      );
    }
    return (
      <div
        role="alert"
        className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 py-16 text-center"
      >
        <p className="text-xs font-semibold uppercase tracking-[.22em] text-[#7a1f2b]">Hiba történt</p>
        <h1
          className="mt-3 text-3xl font-bold text-[#211d1a]"
          style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}
        >
          Valami elromlott ezen az oldalon
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#5c5145]">
          Töltsd újra az oldalt — ha újra előjön, a
          „Hiba vagy ötlet?” gombbal jelezd nekünk, mit csináltál éppen.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => reloadFresh()}
            className="min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white hover:bg-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
          >
            Oldal újratöltése
          </button>
          <a
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#e3d5bd] bg-[#fffdf8] px-6 py-3 text-sm font-bold text-[#7a1f2b] hover:bg-[#f7f1e7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
          >
            Vissza a főoldalra
          </a>
        </div>
      </div>
    );
  }
}
