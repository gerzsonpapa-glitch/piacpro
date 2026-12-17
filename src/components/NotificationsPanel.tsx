import { useEffect, useState } from 'react';
import { Bell, Bookmark, Trash2, X } from 'lucide-react';
import {
  loadNotificationPrefs, saveNotificationPrefs, type NotificationPrefs,
} from '../lib/community';
import {
  listPriceAlerts, listSavedSearches, removePriceAlert, removeSavedSearch,
  savedSearchUrl, SAVED_SEARCH_EVENT, type PriceAlert, type SavedSearch,
} from '../lib/savedSearch';
import { formatPrice } from '../lib/utils';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';

const BURGUNDY = '#7a1f2b';
const INK = '#211d1a';
const LINE = '#e3d5bd';
const CREAM = '#f7f1e7';
const SERIF = "Georgia, 'Times New Roman', serif";

const PREF_ROWS: Array<{ key: keyof Omit<NotificationPrefs, 'emailDigest'>; label: string; hint: string }> = [
  { key: 'savedSearch', label: 'Mentett keresés találata', hint: 'Szólunk, ha új hirdetés érkezik a mentett keresésedre.' },
  { key: 'priceDrop', label: 'Árcsökkenés', hint: 'Szólunk, ha a figyelt hirdetés ára a célár alá megy.' },
  { key: 'messages', label: 'Új üzenet', hint: 'Értesítés új chatüzenetről.' },
  { key: 'community', label: 'Közösségi hirdetések', hint: 'Ingyenes, csere és segítség a környékeden.' },
];

/**
 * Értesítési alapok: beállítások + mentett keresések + áralertek egy helyen.
 * A beállítások egyelőre ezen az eszközön (localStorage) élnek; e-mail /
 * push küldés csak a Supabase-migráció és külön hozzájárulás után indul.
 */
export default function NotificationsPanel() {
  const { navigate } = useRouter();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs());
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);

  function refresh() {
    setSearches(listSavedSearches());
    setAlerts(listPriceAlerts());
  }

  useEffect(() => {
    refresh();
    window.addEventListener(SAVED_SEARCH_EVENT, refresh);
    return () => window.removeEventListener(SAVED_SEARCH_EVENT, refresh);
  }, []);

  useEffect(() => {
    if (!open) return;
    refresh();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  function updatePrefs(next: NotificationPrefs) {
    setPrefs(next);
    saveNotificationPrefs(next);
    // Best-effort szinkron; ha a migráció még nem futott, csendben kimarad.
    if (user) {
      void supabase.from('notification_preferences').upsert({
        user_id: user.id,
        saved_search: next.savedSearch,
        price_drop: next.priceDrop,
        messages: next.messages,
        community: next.community,
        email_digest: next.emailDigest,
        updated_at: new Date().toISOString(),
      });
    }
  }

  const badgeCount = searches.length + alerts.filter((a) => a.active).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={badgeCount ? `Értesítések és mentett keresések (${badgeCount})` : 'Értesítések és mentett keresések'}
        className="fixed bottom-[9.25rem] left-3 z-40 flex h-12 w-12 items-center justify-center rounded-full shadow-lg sm:bottom-20 sm:left-5"
        style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: BURGUNDY }}
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {badgeCount > 0 && (
          <span
            className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold text-white"
            style={{ background: BURGUNDY }}
          >
            {badgeCount > 9 ? '9+' : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Értesítések és mentett keresések"
          className="fixed bottom-[13.25rem] left-3 z-40 max-h-[min(68vh,calc(100dvh-14.25rem))] w-[min(92vw,390px)] overflow-y-auto rounded-3xl p-5 shadow-2xl sm:bottom-36 sm:left-5 sm:max-h-[min(68vh,calc(100dvh-10rem))]"
          style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
        >
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-xl" style={{ fontFamily: SERIF }}>Értesítések</h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Értesítések bezárása"
              className="rounded-full p-1.5"
              style={{ background: CREAM, color: '#5f1620' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {PREF_ROWS.map(({ key, label, hint }) => (
              <button
                key={key}
                type="button"
                role="switch"
                aria-checked={prefs[key]}
                onClick={() => updatePrefs({ ...prefs, [key]: !prefs[key] })}
                className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left"
                style={{ background: CREAM, border: `1px solid ${LINE}` }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold">{label}</span>
                  <span className="block text-xs" style={{ color: '#6b5f52' }}>{hint}</span>
                </span>
                <span
                  aria-hidden="true"
                  className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
                  style={{ background: prefs[key] ? BURGUNDY : '#d8c9a8' }}
                >
                  <span
                    className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
                    style={{ left: prefs[key] ? 22 : 2 }}
                  />
                </span>
              </button>
            ))}

            <label className="block rounded-2xl px-4 py-3" style={{ background: CREAM, border: `1px solid ${LINE}` }}>
              <span className="block text-sm font-bold">E-mail összefoglaló</span>
              <span className="mb-2 block text-xs" style={{ color: '#6b5f52' }}>
                Csak akkor küldünk e-mailt, ha itt bekapcsolod.
              </span>
              <select
                value={prefs.emailDigest}
                onChange={(e) => updatePrefs({ ...prefs, emailDigest: e.target.value as NotificationPrefs['emailDigest'] })}
                className="w-full rounded-xl px-3 py-2 text-sm focus:outline-none"
                style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: INK }}
              >
                <option value="off">Kikapcsolva</option>
                <option value="daily">Naponta egyszer</option>
                <option value="weekly">Hetente egyszer</option>
              </select>
            </label>
          </div>

          <h3 className="mt-5 flex items-center gap-2 font-bold" style={{ fontFamily: SERIF }}>
            <Bookmark className="h-4 w-4" style={{ color: BURGUNDY }} aria-hidden="true" />
            Mentett kereséseim
          </h3>
          {searches.length ? (
            <ul className="mt-2 space-y-2">
              {searches.map((search) => (
                <li key={search.id} className="flex items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: CREAM, border: `1px solid ${LINE}` }}>
                  <button
                    type="button"
                    onClick={() => { setOpen(false); navigate(savedSearchUrl(search)); }}
                    className="min-w-0 flex-1 truncate text-left text-sm font-semibold"
                    style={{ background: 'transparent', color: INK }}
                  >
                    {search.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`Mentett keresés törlése: ${search.name}`}
                    onClick={() => { void removeSavedSearch(search.id, user?.id).then(refresh); }}
                    className="rounded-full p-1.5"
                    style={{ background: 'transparent', color: BURGUNDY }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm" style={{ color: '#6b5f52' }}>
              Még nincs mentett keresésed. A keresőoldalon a „Keresés mentése” gombbal tudsz menteni.
            </p>
          )}

          <h3 className="mt-5 font-bold" style={{ fontFamily: SERIF }}>Árfigyeléseim</h3>
          {alerts.length ? (
            <ul className="mt-2 space-y-2">
              {alerts.map((alert) => (
                <li key={alert.id} className="flex items-center gap-2 rounded-2xl px-3 py-2.5" style={{ background: CREAM, border: `1px solid ${LINE}` }}>
                  <button
                    type="button"
                    disabled={!alert.listingId}
                    onClick={() => { if (alert.listingId) { setOpen(false); navigate(`/listing/${alert.listingId}`); } }}
                    className="min-w-0 flex-1 text-left text-sm"
                    style={{ background: 'transparent', color: INK }}
                  >
                    <span className="block truncate font-semibold">{alert.title}</span>
                    <span className="block text-xs" style={{ color: '#6b5f52' }}>
                      Szólj, ha {formatPrice(alert.targetPrice)} alá megy
                      {alert.lastSeenPrice != null ? ` · most: ${formatPrice(alert.lastSeenPrice)}` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Árfigyelés törlése: ${alert.title}`}
                    onClick={() => { void removePriceAlert(alert.id, user?.id).then(refresh); }}
                    className="rounded-full p-1.5"
                    style={{ background: 'transparent', color: BURGUNDY }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm" style={{ color: '#6b5f52' }}>
              Még nincs árfigyelésed. Keresésnél megadhatod, milyen ár alatt szóljunk.
            </p>
          )}

          <p className="mt-4 text-xs leading-relaxed" style={{ color: '#6b5f52' }}>
            A beállítások és mentések ezen az eszközön tárolódnak{user ? ', bejelentkezve a fiókodba is szinkronizáljuk őket' : ''}.
            Reklámot sosem küldünk.
          </p>
        </div>
      )}
    </>
  );
}
