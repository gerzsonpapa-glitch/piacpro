import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Bookmark, Pause, Play, Trash2, X } from 'lucide-react';
import {
  loadNotificationPrefs, saveNotificationPrefs, NOTIFICATION_PREFS_EVENT,
  NOTIFICATION_DELIVERY_NOTICE,
  type NotificationPrefs,
} from '../lib/community';
import {
  listPriceAlerts, listSavedSearches, removePriceAlert, removeSavedSearch,
  savedSearchUrl, togglePriceAlertActive, toggleSavedSearchNotify,
  SAVED_SEARCH_EVENT, NOTIFICATION_FREQUENCY_LABELS, type PriceAlert, type SavedSearch,
} from '../lib/savedSearch';
import { formatPrice } from '../lib/utils';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { disablePush, enablePush, hasDevicePushSubscription, pushReadiness } from '../lib/pushClient';
import { ACTIVE_USER_STORAGE_EVENT } from '../lib/userStorage';

const BURGUNDY = '#7a1f2b';
const INK = '#211d1a';
const LINE = '#e3d5bd';
const CREAM = '#f7f1e7';
const MUTED = '#6b5f52';
const SERIF = "Georgia, 'Times New Roman', serif";

const PREF_ROWS: Array<{ key: keyof Omit<NotificationPrefs, 'emailDigest'>; label: string; hint: string }> = [
  { key: 'savedSearch', label: 'Mentett keresés találata', hint: 'Jelezzük a felületen, és e-mailben/pushban is, ha azokat bekapcsoltad.' },
  { key: 'priceDrop', label: 'Árcsökkenés', hint: 'Jelezzük a felületen, és e-mailben/pushban is, ha azokat bekapcsoltad.' },
  { key: 'messages', label: 'Új üzenet', hint: 'Jelezzük a felületen, és e-mailben/pushban is, ha azokat bekapcsoltad.' },
  { key: 'community', label: 'Közösségi hirdetések', hint: 'Jelezzük a felületen, és e-mailben/pushban is, ha azokat bekapcsoltad.' },
];

function Switch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
      style={{ background: on ? BURGUNDY : '#d8c9a8' }}
    >
      <span
        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
        style={{ left: on ? 22 : 2 }}
      />
    </span>
  );
}

/**
 * Értesítési alapok: beállítások + mentett keresések + áralertek egy helyen.
 * A beállítások egyelőre ezen az eszközön (localStorage) élnek, bejelentkezve
 * best-effort szinkronnal; e-mail / push küldés csak külön backend és
 * hozzájárulás után indul, addig a jelzés a felületen jelenik meg.
 */
export default function NotificationsPanel() {
  const { navigate } = useRouter();
  const { user, notificationUnreadCount } = useAuth();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  const refresh = useCallback(() => {
    // Mindig az aktuális fiók névteréből olvasunk.
    setSearches(listSavedSearches(user?.id));
    setAlerts(listPriceAlerts(user?.id));
  }, [user?.id]);

  useEffect(() => {
    refresh();
    const onPrefs = () => setPrefs(loadNotificationPrefs(user?.id));
    // Fiókváltáskor a panel azonnal az új fiók adatait mutatja.
    const onUserChange = () => { refresh(); onPrefs(); setPushOn(false); };
    window.addEventListener(SAVED_SEARCH_EVENT, refresh);
    window.addEventListener(NOTIFICATION_PREFS_EVENT, onPrefs);
    window.addEventListener(ACTIVE_USER_STORAGE_EVENT, onUserChange);
    return () => {
      window.removeEventListener(SAVED_SEARCH_EVENT, refresh);
      window.removeEventListener(NOTIFICATION_PREFS_EVENT, onPrefs);
      window.removeEventListener(ACTIVE_USER_STORAGE_EVENT, onUserChange);
    };
  }, [refresh, user?.id]);

  useEffect(() => {
    if (!open) return;
    refresh();
    if (user) {
      // Őszinte állapot: csak akkor „bekapcsolva”, ha a beállítás és
      // ezen az eszközön élő feliratkozás is van (kijelentkezéskor a
      // feliratkozást visszavonjuk, a beállítás önmagában nem elég).
      Promise.all([
        supabase
          .from('notification_preferences')
          .select('push_enabled,push_consent_at,saved_search,price_drop,messages,community,email_digest')
          .eq('user_id', user.id)
          .maybeSingle(),
        hasDevicePushSubscription(),
      ]).then(([{ data }, subscribed]) => { setPushOn(Boolean(data?.push_enabled) && Boolean(data?.push_consent_at) && subscribed); if (data) { const serverPrefs = { savedSearch: data.saved_search !== false, priceDrop: data.price_drop !== false, messages: data.messages !== false, community: data.community === true, emailDigest: data.email_digest === 'daily' || data.email_digest === 'weekly' ? data.email_digest : 'off' } as NotificationPrefs; setPrefs(serverPrefs); saveNotificationPrefs(serverPrefs, user.id); } }, () => undefined);
    } else {
      setPushOn(false);
    }
    setMessage('');
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, user, refresh]);

  async function updatePrefs(next: NotificationPrefs) {
    setPrefs(next);
    const persisted = saveNotificationPrefs(next, user?.id);
    if (!persisted) {
      setMessage('A beállítást nem sikerült tartósan elmenteni ezen az eszközön.');
      return;
    }
    // Best-effort szinkron; ha a migráció még nem futott, jelezzük, nem hallgatjuk el.
    if (user) {
      let error: { message?: string } | null = null;
      try {
        ({ error } = await supabase.from('notification_preferences').upsert({
        user_id: user.id,
        saved_search: next.savedSearch,
        price_drop: next.priceDrop,
        messages: next.messages,
        community: next.community,
        email_digest: next.emailDigest,
        updated_at: new Date().toISOString(),
        }));
      } catch {
        error = { message: 'network' };
      }
      setMessage(error
        ? 'A beállítás ezen az eszközön elmentődött, a fiókodba most nem sikerült szinkronizálni.'
        : '');
    } else {
      setMessage('');
    }
  }

  function syncNote(synced: boolean, persisted: boolean): string {
    if (!persisted) return 'Nem sikerült tartósan elmenteni ezen az eszközön.';
    if (user && !synced) return 'Ezen az eszközön kész, a fiókodba most nem sikerült szinkronizálni.';
    return '';
  }

  async function handleToggleSearch(search: SavedSearch) {
    if (busyId) return;
    setBusyId(search.id);
    try {
      const { synced, persisted } = await toggleSavedSearchNotify(search.id, !search.notify, user?.id);
      refresh();
      setMessage(syncNote(synced, persisted));
    } catch {
      setMessage('A művelet nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setBusyId(null);
  }

  async function handleRemoveSearch(search: SavedSearch) {
    if (busyId) return;
    setBusyId(search.id);
    try {
      const { synced, persisted } = await removeSavedSearch(search.id, user?.id);
      refresh();
      setMessage(syncNote(synced, persisted) || `Mentett keresés törölve: ${search.name}`);
    } catch {
      setMessage('A művelet nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setBusyId(null);
  }

  async function handleToggleAlert(alert: PriceAlert) {
    if (busyId) return;
    setBusyId(alert.id);
    try {
      const { synced, persisted } = await togglePriceAlertActive(alert.id, !alert.active, user?.id);
      refresh();
      setMessage(syncNote(synced, persisted));
    } catch {
      setMessage('A művelet nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setBusyId(null);
  }

  async function handleRemoveAlert(alert: PriceAlert) {
    if (busyId) return;
    setBusyId(alert.id);
    try {
      const { synced, persisted } = await removePriceAlert(alert.id, user?.id);
      refresh();
      setMessage(syncNote(synced, persisted) || `Árfigyelés törölve: ${alert.title}`);
    } catch {
      setMessage('A művelet nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setBusyId(null);
  }

  async function handlePushToggle() {
    if (pushBusy || !user) return;
    setPushBusy(true);
    const result = pushOn ? await disablePush(user.id) : await enablePush(user.id);
    if (result.ok) setPushOn(!pushOn);
    setMessage(result.message);
    setPushBusy(false);
  }

  // Harangszámláló: csak valódi olvasatlan notifications sorok száma
  // (AuthContext realtime + poll), nem mentett keresés/árfigyelés.
  useEffect(() => { const openPanel = () => setOpen(true); window.addEventListener('piacpro:open-notifications', openPanel); return () => window.removeEventListener('piacpro:open-notifications', openPanel); }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => navigate('/notifications')}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={notificationUnreadCount > 0 ? `Értesítések, ${notificationUnreadCount} olvasatlan` : 'Értesítések és mentett keresések'}
        title="Értesítések és mentett keresések"
        className="piac-floating-bell fixed bottom-[calc(8.5rem+env(safe-area-inset-bottom,0px))] right-[max(0.5rem,env(safe-area-inset-right,0px))] z-40 flex h-11 w-11 items-center justify-center rounded-full shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 md:bottom-[calc(8.5rem+env(safe-area-inset-bottom,0px))] md:right-[max(1rem,env(safe-area-inset-right,0px))]"
        style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: BURGUNDY }}
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {notificationUnreadCount > 0 && (
          <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#7a1f2b] px-1 text-[10px] font-black text-white">
            {notificationUnreadCount > 9 ? '9+' : notificationUnreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Értesítések és mentett keresések"
          className="fixed bottom-[calc(12rem+env(safe-area-inset-bottom,0px))] left-3 right-3 z-[60] max-h-[min(68dvh,calc(100dvh-13rem-env(safe-area-inset-bottom,0px)))] overflow-y-auto overscroll-contain rounded-3xl p-5 shadow-2xl md:bottom-[calc(11.75rem+env(safe-area-inset-bottom,0px))] md:left-auto md:right-4 md:w-[min(390px,calc(100vw-1.5rem))] md:max-h-[min(68dvh,calc(100dvh-12.5rem-env(safe-area-inset-bottom,0px)))]"
          style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-xl" style={{ fontFamily: SERIF }}>Értesítési beállítások</h2>
            <button
              ref={closeRef}
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Értesítések bezárása"
              className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
              style={{ background: CREAM, color: '#5f1620' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {message && (
            <p role="status" className="mt-3 rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: CREAM, border: `1px solid ${LINE}`, color: '#5f1620' }}>
              {message}
            </p>
          )}

          <div className="mt-4 space-y-2">
            {PREF_ROWS.map(({ key, label, hint }) => (
              <button
                key={key}
                type="button"
                role="switch"
                aria-checked={prefs[key]}
                aria-label={`${label}: ${prefs[key] ? 'bekapcsolva' : 'kikapcsolva'}`}
                onClick={() => void updatePrefs({ ...prefs, [key]: !prefs[key] })}
                className="flex min-h-11 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left"
                style={{ background: CREAM, border: `1px solid ${LINE}` }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{label}</span>
                  <span className="block text-xs" style={{ color: MUTED }}>{hint}</span>
                </span>
                <Switch on={prefs[key]} />
              </button>
            ))}

            <div className="rounded-2xl px-4 py-3" style={{ background: CREAM, border: `1px solid ${LINE}` }}>
              <label htmlFor="notification-email-digest" className="block text-sm font-bold">E-mail összefoglaló</label>
              <span className="mb-2 block text-xs" style={{ color: MUTED }}>
                Naponta egyszer reggel 8-kor, vagy hetente egyszer hétfő reggel 8-kor küldjük egy levélben összevonva. Push külön, eseményenként megy, ha bekapcsoltad. Reklámot sosem küldünk.
              </span>
              <select
                id="notification-email-digest"
                value={prefs.emailDigest}
                onChange={(e) => void updatePrefs({ ...prefs, emailDigest: e.target.value as NotificationPrefs['emailDigest'] })}
                className="min-h-11 w-full rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]/40"
                style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
              >
                <option value="off">Kikapcsolva</option>
                <option value="daily">Naponta egyszer</option>
                <option value="weekly">Hetente egyszer</option>
              </select>
            </div>

            <div className="rounded-2xl px-4 py-3" style={{ background: CREAM, border: `1px solid ${LINE}` }}>
              <span className="block text-sm font-bold">Push értesítés ezen az eszközön</span>
              <span className="mb-2 block text-xs" style={{ color: MUTED }}>
                {!user
                  ? 'Push értesítéshez jelentkezz be. Engedélyt csak a bekapcsolás gombra kattintva kérünk.'
                  : pushReadiness() === 'unsupported'
                    ? 'Ez a böngésző nem támogatja a push értesítést. iPhone-on a PiacPrót előbb add hozzá a kezdőképernyőhöz.'
                    : pushReadiness() === 'not-configured'
                      ? 'A push ezen az eszközön most nem kapcsolható be. Próbáld újra később, vagy iPhone-on add hozzá a PiacPrót a kezdőképernyőhöz.'
                      : pushReadiness() === 'denied'
                        ? 'Az értesítések le vannak tiltva ebben a böngészőben. A böngésző beállításaiban engedélyezheted újra.'
                        : 'Csak akkor küldünk, ha itt bekapcsolod, és a böngészőben is engedélyezed. Reklámot sosem küldünk.'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={pushOn}
                aria-label={`Push értesítés ${pushOn ? 'kikapcsolása' : 'bekapcsolása'}`}
                disabled={!user || pushBusy || (!pushOn && pushReadiness() !== 'ready')}
                onClick={() => void handlePushToggle()}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left disabled:opacity-50"
                style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
              >
                <span className="min-w-0 flex-1 text-sm font-semibold">
                  {pushBusy ? 'Folyamatban…' : pushOn ? 'Bekapcsolva' : 'Kikapcsolva'}
                </span>
                <Switch on={pushOn} />
              </button>
            </div>
          </div>

          <h3 className="mt-5 flex items-center gap-2 font-bold" style={{ fontFamily: SERIF }}>
            <Bookmark className="h-4 w-4" style={{ color: BURGUNDY }} aria-hidden="true" />
            Mentett kereséseim
          </h3>
          {searches.length ? (
            <ul className="mt-2 space-y-2">
              {searches.map((search) => (
                <li key={search.id} className="flex items-center gap-1.5 rounded-2xl px-3 py-2" style={{ background: CREAM, border: `1px solid ${LINE}`, opacity: search.notify ? 1 : 0.92 }}>
                  <button
                    type="button"
                    onClick={() => { setOpen(false); navigate(savedSearchUrl(search)); }}
                    className="min-h-11 min-w-0 flex-1 text-left"
                    style={{ background: 'transparent', color: INK }}
                    title={search.name}
                  >
                    <span className="block truncate text-sm font-semibold">{search.name}</span>
                    <span className="block text-xs" style={{ color: MUTED }}>
                      {search.paused ? 'Szünetel' : NOTIFICATION_FREQUENCY_LABELS[search.frequency]}
                      {search.minPrice || search.maxPrice
                        ? ` · ${search.minPrice ? `${formatPrice(search.minPrice)}-tól` : ''}${search.minPrice && search.maxPrice ? ' ' : ''}${search.maxPrice ? `${formatPrice(search.maxPrice)} alatt` : ''}`
                        : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={search.notify}
                    aria-label={`Jelzés ${search.notify ? 'kikapcsolása' : 'bekapcsolása'}: ${search.name}`}
                    disabled={busyId === search.id}
                    onClick={() => void handleToggleSearch(search)}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full disabled:opacity-50"
                    style={{ background: 'transparent', color: BURGUNDY }}
                  >
                    {search.notify
                      ? <Bell className="h-4 w-4" aria-hidden="true" />
                      : <BellOff className="h-4 w-4" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    aria-label={`Mentett keresés törlése: ${search.name}`}
                    disabled={busyId === search.id}
                    onClick={() => void handleRemoveSearch(search)}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full disabled:opacity-50"
                    style={{ background: 'transparent', color: BURGUNDY }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-2 rounded-2xl border border-dashed p-4" style={{ borderColor: LINE, background: CREAM }}>
              <p className="text-sm" style={{ color: MUTED }}>
                Még nincs mentett keresésed. A keresőoldalon a „Keresés mentése” gombbal tudsz menteni.
              </p>
              <button
                type="button"
                onClick={() => { setOpen(false); navigate('/search'); }}
                className="mt-2 min-h-11 rounded-full px-4 py-2 text-sm font-bold text-white"
                style={{ background: BURGUNDY }}
              >
                Keresés indítása
              </button>
            </div>
          )}

          <h3 className="mt-5 font-bold" style={{ fontFamily: SERIF }}>Árfigyeléseim</h3>
          {alerts.length ? (
            <ul className="mt-2 space-y-2">
              {alerts.map((alert) => (
                <li key={alert.id} className="flex items-center gap-1.5 rounded-2xl px-3 py-2" style={{ background: CREAM, border: `1px solid ${LINE}`, opacity: alert.active ? 1 : 0.92 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      navigate(alert.listingId
                        ? `/listing/${alert.listingId}`
                        : `/search?q=${encodeURIComponent(alert.query)}&maxPrice=${alert.targetPrice}`);
                    }}
                    className="min-h-11 min-w-0 flex-1 text-left"
                    style={{ background: 'transparent', color: INK }}
                    title={alert.title}
                  >
                    <span className="block truncate text-sm font-semibold">{alert.title}</span>
                    <span className="block text-xs" style={{ color: MUTED }}>
                      {alert.active ? NOTIFICATION_FREQUENCY_LABELS[alert.frequency] : 'Szünetel'} · szólj, ha {formatPrice(alert.targetPrice)} alá megy
                      {alert.lastSeenPrice != null ? ` · utoljára látott ár: ${formatPrice(alert.lastSeenPrice)}` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={!alert.active}
                    aria-label={`Árfigyelés ${alert.active ? 'szüneteltetése' : 'folytatása'}: ${alert.title}`}
                    disabled={busyId === alert.id}
                    onClick={() => void handleToggleAlert(alert)}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full disabled:opacity-50"
                    style={{ background: 'transparent', color: BURGUNDY }}
                  >
                    {alert.active
                      ? <Pause className="h-4 w-4" aria-hidden="true" />
                      : <Play className="h-4 w-4" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    aria-label={`Árfigyelés törlése: ${alert.title}`}
                    disabled={busyId === alert.id}
                    onClick={() => void handleRemoveAlert(alert)}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full disabled:opacity-50"
                    style={{ background: 'transparent', color: BURGUNDY }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-2 rounded-2xl border border-dashed p-4" style={{ borderColor: LINE, background: CREAM }}>
              <p className="text-sm" style={{ color: MUTED }}>
                Még nincs árfigyelésed. Keresésnél vagy egy hirdetés oldalán megadhatod, milyen ár alatt szóljunk.
              </p>
              <button
                type="button"
                onClick={() => { setOpen(false); navigate('/search'); }}
                className="mt-2 min-h-11 rounded-full px-4 py-2 text-sm font-bold text-white"
                style={{ background: BURGUNDY }}
              >
                Hirdetések böngészése
              </button>
            </div>
          )}

          <p className="mt-4 text-xs leading-relaxed" style={{ color: MUTED }}>
            A beállítások és mentések ezen az eszközön tárolódnak{user ? ', bejelentkezve a fiókodba is szinkronizáljuk őket' : ''}.
            {NOTIFICATION_DELIVERY_NOTICE}
          </p>
        </div>
      )}
    </>
  );
}
