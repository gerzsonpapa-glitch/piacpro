import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary';
import { installClientErrorReporting } from './lib/errorReport';
import { reloadOnceForChunkError } from './lib/lazyWithRetry';
import { startUpdateCheck } from './lib/updateCheck';
import './index.css';

installClientErrorReporting();

// Élő verzióellenőrzéshez: böngészőkonzolban window.__PIAC_BUILD__.
(window as unknown as { __PIAC_BUILD__: string }).__PIAC_BUILD__ = __PIAC_BUILD_ID__;

// Atomikus verzióváltás: ha a HTML meta jelölője nem egyezik a futó
// JS buildjével, régi HTML + új JS (vagy fordítva) keveredik cache-ből.
// Ilyenkor egyszeri cache-ürítő újratöltés, nem nyers/rossz felület.
const htmlBuild = document
  .querySelector('meta[name="piac-build"]')
  ?.getAttribute('content');
if (htmlBuild && htmlBuild !== __PIAC_BUILD_ID__) {
  reloadOnceForChunkError();
}

// Nyitott munkamenetben deploy után is jelezzük az új verziót,
// különben a régi JS fut tovább észrevétlenül.
startUpdateCheck(__PIAC_BUILD_ID__);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
