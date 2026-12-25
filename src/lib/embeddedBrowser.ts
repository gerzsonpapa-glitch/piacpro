/**
 * Beágyazott (alkalmazáson belüli) böngésző felismerése.
 *
 * A Google a beágyazott webview-ban indított OAuth belépést
 * `disallowed_useragent` hibával blokkolja, ezért Facebook/Messenger/
 * Instagram alkalmazáson belül a Google-belépés nem működik. Ilyenkor
 * nem indítunk reménytelen OAuth folyamatot, hanem magyarul jelezzük,
 * hogy a PiacPrót külső böngészőben (Chrome/Safari) kell megnyitni.
 * Az e-mailes belépés beágyazott böngészőben is működik, azt nem tiltjuk.
 */
export type EmbeddedBrowserApp = 'facebook' | 'messenger' | 'instagram' | null;

export function detectEmbeddedBrowser(userAgent: string): EmbeddedBrowserApp {
  const ua = userAgent || '';
  // Messenger előbb: a Messenger UA Facebook jelölést is tartalmazhat.
  if (/FBAN\/Messenger|MessengerForiOS|MessengerLite|Orca-Android/i.test(ua)) return 'messenger';
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) return 'facebook';
  return null;
}

export function currentEmbeddedBrowser(): EmbeddedBrowserApp {
  if (typeof navigator === 'undefined') return null;
  return detectEmbeddedBrowser(navigator.userAgent || '');
}

export const EMBEDDED_BROWSER_GOOGLE_MESSAGE =
  'Facebook alkalmazáson belül a Google-belépés nem működik. Nyisd meg a PiacPrót külső böngészőben (Chrome vagy Safari): koppints a jobb felső sarokban a három pontra, és válaszd a „Megnyitás böngészőben” lehetőséget. E-mail címmel itt is be tudsz lépni.';
