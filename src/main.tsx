import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary';
import { installClientErrorReporting } from './lib/errorReport';
import './index.css';

installClientErrorReporting();

// Élő verzióellenőrzéshez: böngészőkonzolban window.__PIAC_BUILD__.
(window as unknown as { __PIAC_BUILD__: string }).__PIAC_BUILD__ = __PIAC_BUILD_ID__;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
