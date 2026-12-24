import { useEffect, useState } from 'react';
import {
  Activity, Award, Bell, BellOff, Bookmark, CheckCircle, ChevronRight,
  ChevronDown, Eye, EyeOff, FileText, Gavel, Heart, Lightbulb, MapPin, MessageCircle,
  Package, Pause, Play, PlusCircle, Search, Settings, Shield, Star, Trash2,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  loadNotificationPrefs, saveNotificationPrefs, NOTIFICATION_PREFS_EVENT,
  NOTIFICATION_DELIVERY_NOTICE,
  type NotificationPrefs,
} from '../../lib/community';
import { RANK_LEVELS, type RankInfo } from '../../lib/rank';
import RankBadge from '../RankBadge';
import type { NotificationFrequency, PriceAlert, SavedSearch } from '../../lib/savedSearch';
import { NOTIFICATION_FREQUENCY_LABELS, savedSearchUrl } from '../../lib/savedSearch';
import type { ProfileActivityItem, ProfileActivityKind } from '../../lib/profileActivity';
import { formatPrice, formatRelativeTime } from '../../lib/utils';

export type ProfileListingTab = 'active' | 'sold' | 'auctions' | 'drafts' | 'all' | 'favorites';

interface ProfileOverviewProps {
  isOwnProfile: boolean;
  userId?: string | null;
  navigate: (path: string) => void;
  onEditProfile: () => void;
  onSelectListingTab: (tab: ProfileListingTab) => void;
  counts: {
    active: number;
    auctions: number;
    sold: number;
    favorites: number;
    ratings: number;
  };
  rank: RankInfo;
  rankHint: string | null;
  totalSales: number;
  totalReviews: number;
  positiveRatio: number;
  avgRating: number;
  /** Nyilvánosan látható helyszínfelirat (település csak engedéllyel). */
  locationLabel: string | null;
  /** Saját profilnál a település és láthatósága, magyarázattal. */
  ownLocationDetail?: string | null;
  settlementVisible?: boolean;
  savedSearches: SavedSearch[];
  priceAlerts: PriceAlert[];
  /** false: a fiókbeli szinkron nem elérhető, csak eszközön tárolt lista látszik. */
  savedSynced: boolean;
  onToggleSavedSearch: (search: SavedSearch) => Promise<void>;
  onUpdateSavedSearch: (search: SavedSearch, patch: Partial<SavedSearch>) => Promise<void>;
  onUpdatePriceAlert: (alert: PriceAlert, patch: Partial<PriceAlert>) => Promise<void>;
  onRemoveSavedSearch: (search: SavedSearch) => Promise<void>;
  onTogglePriceAlert: (alert: PriceAlert) => Promise<void>;
  onRemovePriceAlert: (alert: PriceAlert) => Promise<void>;
  activity: ProfileActivityItem[];
  aiQuotaText?: string | null;
  privateContact?: { phone?: string | null; email?: string | null };
}

const CARD = 'rounded-piac-lg border border-piac-line bg-piac-paper p-5 lg:px-6 lg:py-5 lg:rounded-2xl shadow-piac';
const MUTED = 'text-piac-muted';
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2';

const ACTIVITY_ICONS: Record<ProfileActivityKind, typeof Package> = {
  listing: Package,
  sold: CheckCircle,
  rating: Star,
  favorite: Heart,
  'saved-search': Bookmark,
  'price-alert': Bell,
  joined: Shield,
};

const PREF_ROWS: Array<{ key: keyof Omit<NotificationPrefs, 'emailDigest'>; label: string }> = [
  { key: 'savedSearch', label: 'Mentett keresés találata' },
  { key: 'priceDrop', label: 'Árcsökkenés' },
  { key: 'messages', label: 'Új üzenet' },
  { key: 'community', label: 'Közösségi hirdetések' },
];

export default function ProfileOverview(props: ProfileOverviewProps) {
  const {
    isOwnProfile, userId, navigate, onEditProfile,
    rank, rankHint, totalSales, totalReviews, positiveRatio,
    locationLabel, ownLocationDetail, settlementVisible,
    savedSearches, priceAlerts, savedSynced,
    onToggleSavedSearch, onUpdateSavedSearch, onUpdatePriceAlert, onRemoveSavedSearch, onTogglePriceAlert, onRemovePriceAlert,
    activity, aiQuotaText, privateContact,
  } = props;

  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAllSearches, setShowAllSearches] = useState(false);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs(userId));
  const [prefsMessage, setPrefsMessage] = useState('');
  // Beállítások és gyorslinkek alapból összecsukva, hogy ne foglaljon
  // sok helyet mobilon és PC-n; kattintásra nyílik, tartalom megmarad.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Minden másodlagos szakasz alapból összecsukva: a profil elején a
  // hirdetések vannak, ezek csak kérésre nyílnak (2. tervkép).
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});
  const sectionToggle = (key: string, label: string) => (
    <button
      type="button"
      aria-expanded={Boolean(openSections[key])}
      aria-controls={`profile-${key}-body`}
      aria-label={`${label} ${openSections[key] ? 'összecsukása' : 'megnyitása'}`}
      onClick={() => setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }))}
      className={`inline-flex min-h-[44px] lg:min-h-[38px] items-center gap-1 rounded-full px-3 text-xs font-bold text-piac-burgundy hover:bg-piac-ivory ${FOCUS}`}
    >
      {openSections[key] ? 'Összecsukás' : 'Megnyitás'}
      <ChevronDown className={`h-4 w-4 transition-transform duration-300 ${openSections[key] ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
  const [editingSearchId, setEditingSearchId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ name: '', query: '', location: '', minPrice: '', maxPrice: '' });

  useEffect(() => {
    const onPrefs = () => setPrefs(loadNotificationPrefs(userId));
    onPrefs();
    window.addEventListener(NOTIFICATION_PREFS_EVENT, onPrefs);
    return () => window.removeEventListener(NOTIFICATION_PREFS_EVENT, onPrefs);
  }, [userId]);

  async function runBusy(id: string, action: () => Promise<void>) {
    if (busyId) return;
    setBusyId(id);
    try {
      await action();
    } finally {
      setBusyId(null);
    }
  }

  async function updatePrefs(next: NotificationPrefs) {
    setPrefs(next);
    if (!saveNotificationPrefs(next, userId)) {
      setPrefsMessage('A beállítást nem sikerült tartósan elmenteni ezen az eszközön.');
      return;
    }
    if (!userId) {
      setPrefsMessage('');
      return;
    }
    let error: { message?: string } | null = null;
    try {
      ({ error } = await supabase.from('notification_preferences').upsert({
      user_id: userId,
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
    setPrefsMessage(error
      ? 'Ezen az eszközön elmentődött, a fiókodba most nem sikerült szinkronizálni.'
      : 'Beállítás elmentve.');
  }

  const visibleSearches = showAllSearches ? savedSearches : savedSearches.slice(0, 5);
  const visibleAlerts = showAllAlerts ? priceAlerts : priceAlerts.slice(0, 5);

  return (
    <div className="space-y-6 lg:space-y-4">
      <div className="grid items-start gap-6 lg:gap-4 lg:grid-cols-2">
        <div className="min-w-0 space-y-6 lg:space-y-4">
          {isOwnProfile && (
            <>
              {/* ── Mentett keresések ─────────────────────────────── */}
              <section id="profile-saved-searches" aria-labelledby="profile-saved-title" className={`${CARD} scroll-mt-24`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="profile-saved-title" className="flex items-center gap-2 font-serif text-xl lg:text-[17px] font-bold text-piac-graphite">
                      <Bookmark className="h-5 w-5 text-piac-burgundy" aria-hidden="true" />
                      Mentett kereséseim ({savedSearches.length})
                    </h2>
                    <p className={`mt-1 text-sm ${MUTED}`}>
                      {savedSynced
                        ? 'A fiókodban és ezen az eszközön is megvannak.'
                        : 'Ezen az eszközön tárolódnak; a fiókszinkron most nem elérhető.'}
                    </p>
                  </div>
                  {sectionToggle('saved-searches', 'Mentett kereséseim')}
                  {openSections['saved-searches'] && (
                  <button
                    type="button"
                    onClick={() => navigate('/search')}
                    className={`inline-flex min-h-[44px] lg:min-h-[38px] items-center gap-1.5 rounded-full border border-piac-line bg-piac-ivory px-4 py-2 text-sm font-bold text-piac-burgundy hover:bg-piac-honey ${FOCUS}`}
                  >
                    <Search className="h-4 w-4" aria-hidden="true" /> Új keresés
                  </button>
                  )}
                </div>

                <div id="profile-saved-searches-body" hidden={!openSections['saved-searches']}>
                {visibleSearches.length ? (
                  <ul className="mt-4 lg:mt-3 space-y-2">
                    {visibleSearches.map((search) => (
                      <li key={search.id} className="flex flex-wrap items-center gap-1 rounded-2xl border border-piac-line bg-piac-ivory px-3 py-2">
                        <button
                          type="button"
                          onClick={() => navigate(savedSearchUrl(search))}
                          className={`min-h-[44px] lg:min-h-[38px] min-w-0 flex-1 rounded-xl px-1 text-left ${FOCUS}`}
                          title={search.name}
                        >
                          <span className="block truncate text-sm font-semibold text-piac-graphite">{search.name}</span>
                          <span className={`block text-xs ${MUTED}`}>
                            {search.paused ? 'Szünetel' : NOTIFICATION_FREQUENCY_LABELS[search.frequency]} · mentve {formatRelativeTime(search.createdAt)}
                          </span>
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={search.notify}
                          aria-label={`Jelzés ${search.notify ? 'kikapcsolása' : 'bekapcsolása'}: ${search.name}`}
                          disabled={busyId === search.id}
                          onClick={() => void runBusy(search.id, () => onToggleSavedSearch(search))}
                          className={`flex min-h-[44px] lg:min-h-[38px] min-w-[44px] items-center justify-center rounded-full text-piac-burgundy disabled:opacity-50 ${FOCUS}`}
                        >
                          {search.notify ? <Bell className="h-4 w-4" aria-hidden="true" /> : <BellOff className="h-4 w-4" aria-hidden="true" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Mentett keresés törlése: ${search.name}`}
                          disabled={busyId === search.id}
                          onClick={() => void runBusy(search.id, () => onRemoveSavedSearch(search))}
                          className={`flex min-h-[44px] lg:min-h-[38px] min-w-[44px] items-center justify-center rounded-full text-piac-burgundy disabled:opacity-50 ${FOCUS}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="flex w-full flex-wrap items-center gap-2 px-1 pb-1">
                          <label className="text-xs font-semibold text-piac-muted">Értesítés
                            <select aria-label={`Értesítés gyakorisága: ${search.name}`} value={search.frequency}
                              onChange={(e) => void runBusy(search.id, () => onUpdateSavedSearch(search, { frequency: e.target.value as NotificationFrequency, notify: e.target.value !== 'off' }))}
                              className={`ml-2 min-h-[44px] lg:min-h-[38px] rounded-xl border border-piac-line bg-piac-paper px-2 text-sm ${FOCUS}`}>
                              <option value="immediate">Azonnal (e-mail és push, ha bekapcsoltad)</option><option value="daily">Másnap reggel (e-mail és push, ha bekapcsoltad)</option><option value="off">Ki</option>
                            </select></label>
                          <button type="button" onClick={() => void runBusy(search.id, () => onUpdateSavedSearch(search, { paused: !search.paused }))}
                            className={`min-h-[44px] lg:min-h-[38px] rounded-full px-3 text-sm font-bold text-piac-burgundy underline ${FOCUS}`}>{search.paused ? 'Folytatás' : 'Szüneteltetés'}</button>
                          <button type="button" aria-expanded={editingSearchId === search.id}
                            onClick={() => { setEditingSearchId(editingSearchId === search.id ? null : search.id); setEditDraft({ name: search.name, query: search.query, location: search.location, minPrice: search.minPrice, maxPrice: search.maxPrice }); }}
                            className={`min-h-[44px] lg:min-h-[38px] rounded-full px-3 text-sm font-bold text-piac-burgundy underline ${FOCUS}`}>Szerkesztés</button>
                        </span>
                        {editingSearchId === search.id && (
                          <span className="grid w-full gap-2 px-1 pb-2 sm:grid-cols-2">
                            {([['name','Név'],['query','Keresőszó'],['location','Település'],['minPrice','Minimum ár (Ft)'],['maxPrice','Maximum ár (Ft)']] as const).map(([key,label]) => (
                              <label key={key} className="text-xs font-semibold text-piac-muted">{label}
                                <input value={editDraft[key]} inputMode={key.includes('Price') ? 'numeric' : undefined}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, [key]: e.target.value }))}
                                  className={`mt-1 min-h-[44px] lg:min-h-[38px] w-full rounded-xl border border-piac-line bg-piac-paper px-3 text-sm text-piac-graphite ${FOCUS}`} /></label>
                            ))}
                            <button type="button" onClick={() => void runBusy(search.id, async () => { await onUpdateSavedSearch(search, editDraft); setEditingSearchId(null); })}
                              className={`min-h-[44px] lg:min-h-[38px] rounded-full bg-piac-burgundy px-4 text-sm font-bold text-white ${FOCUS}`}>Mentés</button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-4 lg:mt-3 rounded-2xl border border-dashed border-piac-line bg-piac-ivory p-4">
                    <p className={`text-sm ${MUTED}`}>Még nincs mentett keresésed. A keresőoldalon a „Keresés mentése” gombbal tudsz menteni, és jelezzük az új találatokat.</p>
                  </div>
                )}
                {savedSearches.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSearches((v) => !v)}
                    aria-expanded={showAllSearches}
                    className={`mt-3 min-h-[44px] lg:min-h-[38px] rounded-full px-3 text-sm font-bold text-piac-burgundy underline ${FOCUS}`}
                  >
                    {showAllSearches ? 'Kevesebb mutatása' : `Mind a ${savedSearches.length} mentett keresés mutatása`}
                  </button>
                )}
                </div>
              </section>

              {/* ── Árfigyelések ──────────────────────────────────── */}
              <section id="profile-price-alerts" aria-labelledby="profile-alerts-title" className={`${CARD} scroll-mt-24`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="profile-alerts-title" className="flex items-center gap-2 font-serif text-xl lg:text-[17px] font-bold text-piac-graphite">
                      <Bell className="h-5 w-5 text-piac-burgundy" aria-hidden="true" />
                      Árfigyeléseim ({priceAlerts.length})
                    </h2>
                    <p className={`mt-1 text-sm ${MUTED}`}>Szólunk a felületen, ha a figyelt ár a célár alá megy.</p>
                  </div>
                  {sectionToggle('price-alerts', 'Árfigyeléseim')}
                  {openSections['price-alerts'] && (
                  <button
                    type="button"
                    onClick={() => navigate('/search')}
                    className={`inline-flex min-h-[44px] lg:min-h-[38px] items-center gap-1.5 rounded-full border border-piac-line bg-piac-ivory px-4 py-2 text-sm font-bold text-piac-burgundy hover:bg-piac-honey ${FOCUS}`}
                  >
                    <Search className="h-4 w-4" aria-hidden="true" /> Hirdetések
                  </button>
                  )}
                </div>

                <div id="profile-price-alerts-body" hidden={!openSections['price-alerts']}>
                {visibleAlerts.length ? (
                  <ul className="mt-4 lg:mt-3 space-y-2">
                    {visibleAlerts.map((alert) => (
                      <li key={alert.id} className="flex flex-wrap items-center gap-1 rounded-2xl border border-piac-line bg-piac-ivory px-3 py-2">
                        <button
                          type="button"
                          onClick={() => navigate(alert.listingId
                            ? `/listing/${alert.listingId}`
                            : `/search?q=${encodeURIComponent(alert.query)}&maxPrice=${alert.targetPrice}`)}
                          className={`min-h-[44px] lg:min-h-[38px] min-w-0 flex-1 rounded-xl px-1 text-left ${FOCUS}`}
                          title={alert.title}
                        >
                          <span className="block truncate text-sm font-semibold text-piac-graphite">{alert.title}</span>
                          <span className={`block text-xs ${MUTED}`}>
                            {alert.active ? NOTIFICATION_FREQUENCY_LABELS[alert.frequency] : 'Szünetel'} · szólj, ha {formatPrice(alert.targetPrice)} alá megy
                            {alert.lastSeenPrice != null ? ` · utoljára látott ár: ${formatPrice(alert.lastSeenPrice)}` : ''}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={!alert.active}
                          aria-label={`Árfigyelés ${alert.active ? 'szüneteltetése' : 'folytatása'}: ${alert.title}`}
                          disabled={busyId === alert.id}
                          onClick={() => void runBusy(alert.id, () => onTogglePriceAlert(alert))}
                          className={`flex min-h-[44px] lg:min-h-[38px] min-w-[44px] items-center justify-center rounded-full text-piac-burgundy disabled:opacity-50 ${FOCUS}`}
                        >
                          {alert.active ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Árfigyelés törlése: ${alert.title}`}
                          disabled={busyId === alert.id}
                          onClick={() => void runBusy(alert.id, () => onRemovePriceAlert(alert))}
                          className={`flex min-h-[44px] lg:min-h-[38px] min-w-[44px] items-center justify-center rounded-full text-piac-burgundy disabled:opacity-50 ${FOCUS}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <label className="w-full px-1 pb-1 text-xs font-semibold text-piac-muted">Értesítés
                          <select aria-label={`Árfigyelés gyakorisága: ${alert.title}`} value={alert.frequency}
                            onChange={(e) => void runBusy(alert.id, () => onUpdatePriceAlert(alert, { frequency: e.target.value as NotificationFrequency }))}
                            className={`ml-2 min-h-[44px] lg:min-h-[38px] rounded-xl border border-piac-line bg-piac-paper px-2 text-sm ${FOCUS}`}>
                            <option value="immediate">Azonnal (e-mail és push, ha bekapcsoltad)</option><option value="daily">Másnap reggel (e-mail és push, ha bekapcsoltad)</option><option value="off">Ki</option>
                          </select></label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-4 lg:mt-3 rounded-2xl border border-dashed border-piac-line bg-piac-ivory p-4">
                    <p className={`text-sm ${MUTED}`}>Még nincs árfigyelésed. Keresésnél vagy egy hirdetés oldalán megadhatod, milyen ár alatt szóljunk.</p>
                  </div>
                )}
                {priceAlerts.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllAlerts((v) => !v)}
                    aria-expanded={showAllAlerts}
                    className={`mt-3 min-h-[44px] lg:min-h-[38px] rounded-full px-3 text-sm font-bold text-piac-burgundy underline ${FOCUS}`}
                  >
                    {showAllAlerts ? 'Kevesebb mutatása' : `Mind a ${priceAlerts.length} árfigyelés mutatása`}
                  </button>
                )}
                </div>
              </section>
            </>
          )}

          {/* ── Aktivitás ─────────────────────────────────────────── */}
          <section id="profile-activity" aria-labelledby="profile-activity-title" className={`${CARD} scroll-mt-24`}>
            <h2 id="profile-activity-title" className="flex items-center gap-2 font-serif text-xl lg:text-[17px] font-bold text-piac-graphite">
              <Activity className="h-5 w-5 text-piac-burgundy" aria-hidden="true" />
              {isOwnProfile ? 'Legutóbbi aktivitásom' : 'Legutóbbi aktivitás'}
              <span className="ml-auto">{sectionToggle('activity', 'Aktivitás')}</span>
            </h2>
            <div id="profile-activity-body" hidden={!openSections['activity']}>
            {activity.length ? (
              <ol className="mt-4 lg:mt-3 space-y-1">
                {activity.map((item) => {
                  const Icon = ACTIVITY_ICONS[item.kind];
                  const content = (
                    <>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-piac-burgundy/10 text-piac-burgundy">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-piac-graphite">{item.title}</span>
                        {item.detail && <span className={`block truncate text-xs ${MUTED}`}>{item.detail}</span>}
                      </span>
                      <span className={`shrink-0 text-xs ${MUTED}`}>{formatRelativeTime(item.at)}</span>
                    </>
                  );
                  return (
                    <li key={item.id}>
                      {item.path ? (
                        <button
                          type="button"
                          onClick={() => navigate(item.path!)}
                          className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-piac-ivory ${FOCUS}`}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className="flex min-h-[52px] items-center gap-3 px-2 py-2">{content}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className={`mt-3 text-sm ${MUTED}`}>Még nincs megjeleníthető aktivitás.</p>
            )}
            </div>
          </section>
        </div>

        <aside className="min-w-0 space-y-6 lg:space-y-4">
          {/* ── Helyszín ──────────────────────────────────────────── */}
          <section aria-labelledby="profile-location-title" className={CARD}>
            <h2 id="profile-location-title" className="flex items-center gap-2 font-serif text-xl lg:text-[17px] font-bold text-piac-graphite">
              <MapPin className="h-5 w-5 text-piac-burgundy" aria-hidden="true" />
              Helyszín
              <span className="ml-auto">{sectionToggle('location', 'Helyszín')}</span>
            </h2>
            <div id="profile-location-body" hidden={!openSections['location']}>
            {isOwnProfile ? (
              <>
                <p className="mt-3 flex items-start gap-2 text-sm text-piac-graphite">
                  {settlementVisible
                    ? <Eye className="mt-0.5 h-4 w-4 shrink-0 text-piac-burgundy" aria-hidden="true" />
                    : <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-piac-burgundy" aria-hidden="true" />}
                  <span>{ownLocationDetail ?? 'Még nem adtál meg települést.'}</span>
                </p>
                <p className={`mt-2 text-xs leading-relaxed ${MUTED}`}>
                  Mások legfeljebb a település nevét láthatják, ha bekapcsolod. Pontos címet
                  (utca, házszám) a PiacPro nem kér és nem tárol a profilban.
                </p>
                <button
                  type="button"
                  onClick={onEditProfile}
                  className={`mt-3 inline-flex min-h-[44px] lg:min-h-[38px] items-center gap-1.5 piac-btn-burgundy rounded-full bg-piac-burgundy px-4 py-2 text-sm font-bold text-white hover:bg-piac-burgundy-dark ${FOCUS}`}
                >
                  <Settings className="h-4 w-4" aria-hidden="true" /> Település beállítása
                </button>
              </>
            ) : (
              <p className={`mt-3 text-sm ${locationLabel ? 'text-piac-graphite' : MUTED}`}>
                {locationLabel ?? 'A felhasználó nem tett nyilvánossá helyszínt.'}
              </p>
            )}
            </div>
          </section>

          {/* ── Rang ──────────────────────────────────────────────── */}
          <section id="profile-rank" aria-labelledby="profile-rank-title" className={`${CARD} scroll-mt-24`}>
            <h2 id="profile-rank-title" className="flex items-center gap-2 font-serif text-xl lg:text-[17px] font-bold text-piac-graphite">
              <Award className="h-5 w-5 text-piac-burgundy" aria-hidden="true" />
              {rank.isOwner ? 'Tulajdonosi jelvény' : 'Rang és megbízhatóság'}
              <span className="ml-auto">{sectionToggle('rank', 'Rang és jelvény')}</span>
            </h2>
            <div id="profile-rank-body" hidden={!openSections['rank']}>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <RankBadge rank={rank} />
              <span className="inline-flex items-center gap-1 rounded-lg border border-piac-line bg-piac-ivory px-2.5 py-1 text-[#4a4239]">
                {totalSales} sikeres eladás
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg border border-piac-line bg-piac-ivory px-2.5 py-1 text-[#4a4239]">
                {totalReviews} értékelés
              </span>
              {positiveRatio > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-piac-line bg-piac-ivory px-2.5 py-1 text-[#4a4239]">
                  {Math.round(positiveRatio)}% pozitív
                </span>
              )}
            </div>
            <p className={`mt-3 text-sm leading-relaxed ${MUTED}`}>{rank.desc}</p>
            {rankHint && <p className="mt-2 text-sm font-medium text-[#5f1620]">{rankHint}</p>}
            {!rank.isOwner && <ol className="mt-4 lg:mt-3 space-y-2">
              {RANK_LEVELS.map((level) => {
                const current = level.level === rank.level;
                const reached = level.level < rank.level;
                return (
                  <li
                    key={level.level}
                    aria-current={current ? 'step' : undefined}
                    className={`rounded-2xl border px-3 py-2.5 ${
                      current
                        ? 'border-piac-burgundy/40 bg-piac-burgundy/[0.06]'
                        : 'border-piac-line bg-piac-ivory'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-piac-graphite">{level.level}. {level.title}</span>
                      {current && <span className="text-xs font-bold text-piac-burgundy">Jelenlegi</span>}
                      {reached && <CheckCircle className="h-4 w-4 text-piac-burgundy" aria-label="Elérve" />}
                    </span>
                    <span className={`mt-0.5 block text-xs ${MUTED}`}>{level.req}</span>
                  </li>
                );
              })}
            </ol>}
            </div>
          </section>

          {/* ── Beállítások (saját profil) ────────────────────────── */}
          {isOwnProfile && (
            <section id="profile-settings" aria-labelledby="profile-settings-title" className={`${CARD} scroll-mt-24`}>
              <h2 id="profile-settings-title" className="font-serif">
                <button
                  type="button"
                  aria-expanded={settingsOpen}
                  aria-controls="profile-settings-body"
                  onClick={() => setSettingsOpen((v) => !v)}
                  className={`flex min-h-[44px] lg:min-h-[38px] w-full items-center gap-2 rounded-2xl text-left text-xl lg:text-[17px] font-bold text-piac-graphite ${FOCUS}`}
                >
                  <Settings className="h-5 w-5 shrink-0 text-piac-burgundy" aria-hidden="true" />
                  <span className="flex-1">Beállítások és gyorslinkek</span>
                  <span className={`text-xs font-semibold ${MUTED}`}>{settingsOpen ? 'Összecsukás' : 'Megnyitás'}</span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-piac-burgundy transition-transform duration-300 ${settingsOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </h2>

              <div id="profile-settings-body" hidden={!settingsOpen}>
              {(privateContact?.phone || privateContact?.email || aiQuotaText) && (
                <div className="mt-4 lg:mt-3 rounded-2xl border border-piac-line bg-piac-ivory px-4 py-3 text-sm text-[#4a4239]">
                  <p className="font-bold text-piac-graphite">Csak te látod</p>
                  {privateContact?.phone && <p className="mt-1">Telefon: {privateContact.phone}</p>}
                  {privateContact?.email && <p className="mt-1 [overflow-wrap:anywhere]">Kapcsolati e-mail: {privateContact.email}</p>}
                  {aiQuotaText && <p className="mt-1 text-xs leading-relaxed text-piac-muted">{aiQuotaText}</p>}
                </div>
              )}
              <div className="mt-4 lg:mt-3 grid gap-2">
                {[
                  { label: 'Profil szerkesztése', detail: 'Név, bemutatkozás, település és láthatóság', Icon: Settings, action: onEditProfile },
                  { label: 'Üzeneteim', detail: 'Beszélgetések vevőkkel és eladókkal', Icon: MessageCircle, action: () => navigate('/messages') },
                  { label: 'Kedvenceim', detail: 'Mentett hirdetések külön oldalon', Icon: Heart, action: () => navigate('/favorites') },
                  { label: 'Új hirdetés', detail: 'Add fel, amit eladnál vagy keresel', Icon: PlusCircle, action: () => navigate('/create') },
                  { label: 'Aukció indítása', detail: 'Licit 24 vagy 48 órára', Icon: Gavel, action: () => navigate('/create-auction') },
                  { label: 'Ötletfal', detail: 'Hiba vagy ötlet jelzése', Icon: Lightbulb, action: () => navigate('/otletfal') },
                  { label: 'Adatvédelem', detail: 'Hogyan kezeljük az adataidat', Icon: Shield, action: () => navigate('/adatvedelem') },
                  { label: 'Szabályzat', detail: 'Közösségi és használati szabályok', Icon: FileText, action: () => navigate('/rules') },
                ].map(({ label, detail, Icon, action }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={action}
                    className={`flex min-h-[52px] items-center gap-3 rounded-2xl border border-piac-line bg-piac-ivory px-3 py-2 text-left hover:border-piac-burgundy/40 ${FOCUS}`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-piac-paper text-piac-burgundy">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-piac-graphite">{label}</span>
                      <span className={`block truncate text-xs ${MUTED}`}>{detail}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#a9824b]" aria-hidden="true" />
                  </button>
                ))}
              </div>

              <h3 className="mt-5 text-sm font-bold uppercase tracking-widest text-piac-muted">Értesítések</h3>
              <p className={`mt-1 text-xs ${MUTED}`}>{NOTIFICATION_DELIVERY_NOTICE}</p>
              <div className="mt-2 space-y-2">
                {PREF_ROWS.map(({ key, label }) => (
                  <button
                    key={key}
                    type="button"
                    role="switch"
                    aria-checked={prefs[key]}
                    aria-label={`${label}: ${prefs[key] ? 'bekapcsolva' : 'kikapcsolva'}`}
                    onClick={() => void updatePrefs({ ...prefs, [key]: !prefs[key] })}
                    className={`flex min-h-[44px] lg:min-h-[38px] w-full items-center gap-3 rounded-2xl border border-piac-line bg-piac-ivory px-4 py-2.5 text-left ${FOCUS}`}
                  >
                    <span className="min-w-0 flex-1 text-sm font-semibold text-piac-graphite">{label}</span>
                    <span
                      aria-hidden="true"
                      className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
                      style={{ background: prefs[key] ? '#7a1f2b' : '#d8c9a8' }}
                    >
                      <span
                        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
                        style={{ left: prefs[key] ? 22 : 2 }}
                      />
                    </span>
                  </button>
                ))}
                <div className="rounded-2xl border border-piac-line bg-piac-ivory px-4 py-3">
                  <label htmlFor="profile-email-digest" className="block text-sm font-semibold text-piac-graphite">
                    E-mail összefoglaló
                  </label>
                  <span className={`mb-2 block text-xs ${MUTED}`}>
                    Összefoglaló e-mailt csak bekapcsolt állapotban küldünk; a jelzés a felületen is megjelenik. Reklámot sosem küldünk.
                  </span>
                  <select
                    id="profile-email-digest"
                    value={prefs.emailDigest}
                    onChange={(e) => void updatePrefs({ ...prefs, emailDigest: e.target.value as NotificationPrefs['emailDigest'] })}
                    className={`min-h-[44px] lg:min-h-[38px] w-full rounded-xl border border-piac-line bg-piac-paper px-3 py-2 text-sm text-piac-graphite ${FOCUS}`}
                  >
                    <option value="off">Kikapcsolva</option>
                    <option value="daily">Naponta egyszer</option>
                    <option value="weekly">Hetente egyszer</option>
                  </select>
                </div>
                {prefsMessage && (
                  <p role="status" className="rounded-2xl border border-piac-line bg-piac-ivory px-4 py-3 text-sm font-medium text-[#5f1620]">
                    {prefsMessage}
                  </p>
                )}
              </div>
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
