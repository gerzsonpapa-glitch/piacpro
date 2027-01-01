import { supabase } from './supabase';

/**
 * Web-push kliensoldali előkészítés — biztonságosan, alapból kikapcsolva.
 *
 * - Engedélyt SOHA nem kérünk automatikusan: csak a felhasználó kifejezett
 *   kattintására (enablePush) indul regisztráció + engedélykérés.
 * - VITE_VAPID_PUBLIC_KEY nélkül a funkció nem kapcsolható be; a felület
 *   ilyenkor őszintén „előkészítés” állapotot mutat. A privát kulcs csak
 *   szerveroldalon (Supabase Secrets) élhet, ide sosem kerül.
 * - A feliratkozás a push_subscriptions táblába kerül (saját sor, RLS),
 *   a hozzájárulás időbélyegét DB-trigger bélyegzi push_enabled alapján.
 * - Küldés továbbra sincs: azt a notification-sender végzi majd, külön
 *   jóváhagyott élesítés után. Ez a modul csak feliratkozni tud.
 */

export type PushReadiness =
  | 'unsupported' // böngésző nem támogatja (pl. iOS nem telepített PWA)
  | 'not-configured' // nincs VAPID nyilvános kulcs beállítva
  | 'denied' // felhasználó letiltotta az értesítéseket
  | 'ready'; // bekapcsolható kattintásra

export function vapidPublicKey(): string {
  const key = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ?? '';
  // Helyőrző vagy nyilvánvalóan hibás érték nem konfiguráció.
  if (!key || key.includes('[') || key.length < 80) return '';
  return key;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function pushReadiness(): PushReadiness {
  if (!isPushSupported()) return 'unsupported';
  if (!vapidPublicKey()) return 'not-configured';
  if (Notification.permission === 'denied') return 'denied';
  return 'ready';
}

/** base64url VAPID kulcs -> Uint8Array a PushManager.subscribe-hoz. */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export interface PushSubscriptionRow {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  last_seen_at: string;
  revoked_at: null;
}

/** PushSubscription JSON -> push_subscriptions sor (DB checkekkel összhangban). */
export function subscriptionToRow(
  userId: string,
  sub: { endpoint?: string; keys?: { p256dh?: string; auth?: string } },
  userAgent: string,
  nowIso: string,
): PushSubscriptionRow | null {
  const endpoint = sub.endpoint ?? '';
  const p256dh = sub.keys?.p256dh ?? '';
  const auth = sub.keys?.auth ?? '';
  if (!endpoint.startsWith('https://') || endpoint.length > 2000) return null;
  if (!p256dh || p256dh.length > 500 || !auth || auth.length > 500) return null;
  return {
    user_id: userId,
    endpoint,
    p256dh,
    auth,
    user_agent: userAgent ? userAgent.slice(0, 500) : null,
    last_seen_at: nowIso,
    revoked_at: null,
  };
}

/** Csak belső útvonal nyitható meg pushból (phishing-védelem, mint outboxnál). */
export function safeInternalPath(path: unknown): string {
  if (typeof path !== 'string') return '/';
  if (!path.startsWith('/') || path.startsWith('//') || path.length > 500) return '/';
  return path;
}

/**
 * Push bekapcsolása — CSAK felhasználói kattintásból hívható.
 * Sorrend: engedély -> SW regisztráció -> feliratkozás -> mentés ->
 * push_enabled. Bármely lépés hibájánál nem hagy félkész hozzájárulást:
 * push_enabled csak sikeres mentés után kapcsol be.
 */
export async function enablePush(userId: string): Promise<{ ok: boolean; message: string }> {
  const readiness = pushReadiness();
  if (readiness === 'unsupported') {
    return { ok: false, message: 'Ez a böngésző nem támogatja a push értesítést. iPhone-on a PiacPrót előbb add hozzá a kezdőképernyőhöz.' };
  }
  if (readiness === 'not-configured') {
    return { ok: false, message: 'A push ezen az eszközön most nem kapcsolható be. Próbáld újra később.' };
  }
  if (readiness === 'denied') {
    return { ok: false, message: 'Az értesítések le vannak tiltva ebben a böngészőben. A böngésző beállításaiban engedélyezheted újra.' };
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { ok: false, message: 'Nem adtál engedélyt az értesítésekre, így a push kikapcsolva maradt.' };
    }
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey()) as BufferSource,
    });
    // Fiókváltás közben a feliratkozás nem kerülhet az előző fiókhoz:
    // mentés előtt ellenőrizzük, hogy még ugyanaz a fiók aktív.
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (currentUser?.id !== userId) {
      await subscription.unsubscribe().catch(() => undefined);
      return { ok: false, message: 'Fiókváltás történt, a push nem kapcsolódott be. Próbáld újra.' };
    }
    const row = subscriptionToRow(
      userId,
      subscription.toJSON(),
      navigator.userAgent,
      new Date().toISOString(),
    );
    if (!row) {
      await subscription.unsubscribe().catch(() => undefined);
      return { ok: false, message: 'A feliratkozás adatai érvénytelenek voltak, nem mentettünk semmit.' };
    }
    const { error: saveError } = await supabase
      .from('push_subscriptions')
      .upsert(row, { onConflict: 'endpoint' });
    if (saveError) {
      await subscription.unsubscribe().catch(() => undefined);
      return { ok: false, message: 'A feliratkozást nem sikerült elmenteni. Próbáld újra később.' };
    }
    // A hozzájárulás időbélyegét is írjuk, nem csak a DB-triggerre
    // hagyatkozunk: élő sémában a consent-trigger hiányzott, ezért
    // push_enabled=true mellett push_consent_at üres maradt, és a
    // backend (enqueue + sender) no_push_consent okkal eldobta a
    // jelzést, miközben a felület bekapcsoltat mutatott.
    const nowIso = new Date().toISOString();
    const { error: prefError } = await supabase
      .from('notification_preferences')
      .upsert({ user_id: userId, push_enabled: true, push_consent_at: nowIso, updated_at: nowIso });
    if (prefError) {
      return { ok: false, message: 'A feliratkozás kész, de a bekapcsolást nem sikerült rögzíteni. Próbáld újra.' };
    }
    return { ok: true, message: 'Push értesítés bekapcsolva ezen az eszközön.' };
  } catch {
    return { ok: false, message: 'A push bekapcsolása nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.' };
  }
}

/** Push kikapcsolása: hozzájárulás vissza, feliratkozás visszavonva. */
export async function disablePush(userId: string): Promise<{ ok: boolean; message: string }> {
  try {
    const { error } = await supabase
      .from('notification_preferences')
      .upsert({ user_id: userId, push_enabled: false, push_consent_at: null, updated_at: new Date().toISOString() });
    if (error) return { ok: false, message: 'A kikapcsolást nem sikerült rögzíteni. Próbáld újra.' };
    if (isPushSupported()) {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await supabase
          .from('push_subscriptions')
          .update({ revoked_at: new Date().toISOString() })
          .eq('endpoint', subscription.endpoint);
        await subscription.unsubscribe().catch(() => undefined);
      }
    }
    return { ok: true, message: 'Push értesítés kikapcsolva.' };
  } catch {
    return { ok: false, message: 'A push kikapcsolása nem sikerült. Próbáld újra.' };
  }
}

/** Van-e ezen az eszközön élő push-feliratkozás (nem csak beállítás)? */
export async function hasDevicePushSubscription(): Promise<boolean> {
  try {
    if (!isPushSupported()) return false;
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    return Boolean(subscription);
  } catch {
    return false;
  }
}

/**
 * Eszköz push-feliratkozásának visszavonása kijelentkezéskor /
 * fiókváltáskor / munkamenet-lejáratkor.
 *
 * Közös eszközön az előző fiók feliratkozása nem maradhat élő:
 * különben az ő értesítései érkeznének erre az eszközre akkor is,
 * ha már más van bejelentkezve. A böngésző-feliratkozást minden
 * esetben megszüntetjük; ha még az előző fiók munkamenete aktív
 * (kijelentkezés előtt), a saját sorát is visszavontnak jelöljük.
 * A felhasználó globális push-beállítását nem kapcsoljuk ki: az
 * más eszközein továbbra is érvényes lehet — ezen az eszközön a
 * felület a tényleges feliratkozás alapján mutat állapotot.
 * Sosem dob hibát, és időkorlátos, hogy a kijelentkezést ne tartsa fel.
 */
export async function revokeDevicePushSubscription(
  previousUserId?: string | null,
): Promise<void> {
  const work = (async () => {
    try {
      if (!isPushSupported()) return;
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) return;
      if (previousUserId) {
        try {
          await supabase
            .from('push_subscriptions')
            .update({ revoked_at: new Date().toISOString() })
            .eq('endpoint', subscription.endpoint)
            .eq('user_id', previousUserId);
        } catch { /* a böngésző-oldali visszavonás akkor is megtörténik */ }
      }
      await subscription.unsubscribe().catch(() => undefined);
    } catch { /* best effort: kijelentkezés ettől nem akadhat el */ }
  })();
  await Promise.race([
    work,
    new Promise<void>((resolve) => { setTimeout(resolve, 2500); }),
  ]);
}
