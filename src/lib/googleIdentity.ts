/** Google Identity Services helpers. Client ID is public; no secret here. */

export interface GoogleIdentityServices {
  accounts: {
    id: {
      initialize: (config: Record<string, unknown>) => void;
      renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
    };
  };
}

export function googleIdentityServices(): GoogleIdentityServices | undefined {
  return (window as Window & { google?: GoogleIdentityServices }).google;
}
export const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';

export function createRawNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashNonce(rawNonce: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

let gisPromise: Promise<void> | null = null;
export function loadGoogleIdentityServices(): Promise<void> {
  if (googleIdentityServices()?.accounts?.id) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => { gisPromise = null; reject(new Error('gis_load_failed')); };
    document.head.appendChild(script);
  });
  return gisPromise;
}
