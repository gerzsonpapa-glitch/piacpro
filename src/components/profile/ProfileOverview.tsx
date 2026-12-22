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
}

const CARD = 'rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 shadow-[0_14px_36px_rgba(90,60,30,0.08)]';
const MUTED = 'text-[#6b5f52]';
const SERIF = { fontFamily: "Georgia, 'Times New Roman', serif" } as const;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2';

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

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
    isOwnProfile, userId, navigate, onEditProfile, onSelectListingTab, counts,
    rank, rankHint, totalSales, totalReviews, positiveRatio, avgRating,
    locationLabel, ownLocationDetail, settlementVisible,
    savedSearches, priceAlerts, savedSynced,
    onToggleSavedSearch, onUpdateSavedSearch, onUpdatePriceAlert, onRemoveSavedSearch, onTogglePriceAlert, onRemovePriceAlert,
    activity,
  } = props;

  const [busyId, setBusyId] = useState<string | null>(null);
  const [showAllSearches, setShowAllSearches] = useState(false);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs(userId));
  const [prefsMessage, setPrefsMessage] = useState('');
  // Beállítások és gyorslinkek alapból összecsukva, hogy ne foglaljon
  // sok helyet mobilon és PC-n; kattintásra nyílik, tartalom megmarad.
  const [settingsOpen, setSettingsOpen] = useState(false);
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

  const overviewCards: Array<{
    key: string;
    label: string;
    value: string;
    detail: string;
    Icon: typeof Package;
    onClick: () => void;
  }> = [
    {
      key: 'active', label: isOwnProfile ? 'Saját hirdetéseim' : 'Aktív hirdetések',
      value: String(counts.active), detail: 'jelenleg elérhető', Icon: Package,
      onClick: () => { onSelectListingTab('active'); scrollToId('profile-listings'); },
    },
    {
      key: 'auctions', label: 'Aukciók', value: String(counts.auctions),
      detail: 'futó licit', Icon: Gavel,
      onClick: () => { onSelectListingTab('auctions'); scrollToId('profile-listings'); },
    },
    {
      key: 'sold', label: 'Eladott', value: String(counts.sold),
      detail: 'eladott hirdetés + átadott rendelés', Icon: CheckCircle,
      onClick: () => { onSelectListingTab('sold'); scrollToId('profile-listings'); },
    },
    ...(isOwnProfile ? [
      {
        key: 'favorites', label: 'Kedvencek', value: String(counts.favorites),
        detail: 'mentett hirdetés', Icon: Heart,
        onClick: () => { onSelectListingTab('favorites'); scrollToId('profile-listings'); },
      },
      {
        key: 'saved', label: 'Mentett keresések', value: String(savedSearches.length),
        detail: `${savedSearches.filter((s) => s.notify && !s.paused).length} jelzéssel`, Icon: Bookmark,
        onClick: () => scrollToId('profile-saved-searches'),
      },
      {
        key: 'alerts', label: 'Árfigyelések', value: String(priceAlerts.length),
        detail: `${priceAlerts.filter((a) => a.active).length} aktív`, Icon: Bell,
        onClick: () => scrollToId('profile-price-alerts'),
      },
    ] : []),
    {
      key: 'ratings', label: 'Értékelések',
      value: avgRating > 0 ? avgRating.toFixed(1).replace('.', ',') : '—',
      detail: counts.ratings ? `${counts.ratings} vélemény` : 'még nincs vélemény', Icon: Star,
      onClick: () => scrollToId('profile-ratings'),
    },
    {
      key: 'rank', label: 'Rang', value: `${rank.level}.`,
      detail: rank.title, Icon: Award,
      onClick: () => scrollToId('profile-rank'),
    },
  ];

  const visibleSearches = showAllSearches ? savedSearches : savedSearches.slice(0, 5);
  const visibleAlerts = showAllAlerts ? priceAlerts : priceAlerts.slice(0, 5);

  return (
    <div className="space-y-6">
      {/* ── Áttekintő kártyák ─────────────────────────────────────── */}
      <nav aria-label="Profil áttekintése" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {overviewCards.map(({ key, label, value, detail, Icon, onClick }) => (
          <button
            key={key}
            type="button"
            onClick={onClick}
            className={`min-h-[104px] rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-left shadow-[0_10px_28px_rgba(90,60,30,0.07)] transition hover:border-[#7a1f2b]/40 hover:bg-[#f7f1e7] ${FOCUS}`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#7a1f2b]/10 text-[#7a1f2b]">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <ChevronRight className="h-4 w-4 text-[#a9824b]" aria-hidden="true" />
            </span>
            <span className="mt-2 block text-2xl font-bold leading-none text-[#211d1a]" style={SERIF}>{value}</span>
            <span className="mt-1 block text-sm font-semibold text-[#211d1a]">{label}</span>
            <span className={`block text-xs ${MUTED}`}>{detail}</span>
          </button>
        ))}
      </nav>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(320px,1fr)]">
        <div className="min-w-0 space-y-6">
          {isOwnProfile && (
            <>
              {/* ── Mentett keresések ─────────────────────────────── */}
              <section id="profile-saved-searches" aria-labelledby="profile-saved-title" className={`${CARD} scroll-mt-24`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="profile-saved-title" className="flex items-center gap-2 text-xl font-bold text-[#211d1a]" style={SERIF}>
                      <Bookmark className="h-5 w-5 text-[#7a1f2b]" aria-hidden="true" />
                      Mentett kereséseim
                    </h2>
                    <p className={`mt-1 text-sm ${MUTED}`}>
                      {savedSynced
                        ? 'A fiókodban és ezen az eszközön is megvannak.'
                        : 'Ezen az eszközön tárolódnak; a fiókszinkron most nem elérhető.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/search')}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#e3d5bd] bg-[#f7f1e7] px-4 py-2 text-sm font-bold text-[#7a1f2b] hover:bg-[#f3e7cf] ${FOCUS}`}
                  >
                    <Search className="h-4 w-4" aria-hidden="true" /> Új keresés
                  </button>
                </div>

                {visibleSearches.length ? (
                  <ul className="mt-4 space-y-2">
                    {visibleSearches.map((search) => (
                      <li key={search.id} className="flex flex-wrap items-center gap-1 rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] px-3 py-2">
                        <button
                          type="button"
                          onClick={() => navigate(savedSearchUrl(search))}
                          className={`min-h-[44px] min-w-0 flex-1 rounded-xl px-1 text-left ${FOCUS}`}
                          title={search.name}
                        >
                          <span className="block truncate text-sm font-semibold text-[#211d1a]">{search.name}</span>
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
                          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#7a1f2b] disabled:opacity-50 ${FOCUS}`}
                        >
                          {search.notify ? <Bell className="h-4 w-4" aria-hidden="true" /> : <BellOff className="h-4 w-4" aria-hidden="true" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Mentett keresés törlése: ${search.name}`}
                          disabled={busyId === search.id}
                          onClick={() => void runBusy(search.id, () => onRemoveSavedSearch(search))}
                          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#7a1f2b] disabled:opacity-50 ${FOCUS}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="flex w-full flex-wrap items-center gap-2 px-1 pb-1">
                          <label className="text-xs font-semibold text-[#6b5f52]">Értesítés
                            <select aria-label={`Értesítés gyakorisága: ${search.name}`} value={search.frequency}
                              onChange={(e) => void runBusy(search.id, () => onUpdateSavedSearch(search, { frequency: e.target.value as NotificationFrequency, notify: e.target.value !== 'off' }))}
                              className={`ml-2 min-h-[44px] rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-2 text-sm ${FOCUS}`}>
                              <option value="immediate">Azonnal (e-mail és push, ha bekapcsoltad)</option><option value="daily">Másnap reggel (e-mail és push, ha bekapcsoltad)</option><option value="off">Ki</option>
                            </select></label>
                          <button type="button" onClick={() => void runBusy(search.id, () => onUpdateSavedSearch(search, { paused: !search.paused }))}
                            className={`min-h-[44px] rounded-full px-3 text-sm font-bold text-[#7a1f2b] underline ${FOCUS}`}>{search.paused ? 'Folytatás' : 'Szüneteltetés'}</button>
                          <button type="button" aria-expanded={editingSearchId === search.id}
                            onClick={() => { setEditingSearchId(editingSearchId === search.id ? null : search.id); setEditDraft({ name: search.name, query: search.query, location: search.location, minPrice: search.minPrice, maxPrice: search.maxPrice }); }}
                            className={`min-h-[44px] rounded-full px-3 text-sm font-bold text-[#7a1f2b] underline ${FOCUS}`}>Szerkesztés</button>
                        </span>
                        {editingSearchId === search.id && (
                          <span className="grid w-full gap-2 px-1 pb-2 sm:grid-cols-2">
                            {([['name','Név'],['query','Keresőszó'],['location','Település'],['minPrice','Minimum ár (Ft)'],['maxPrice','Maximum ár (Ft)']] as const).map(([key,label]) => (
                              <label key={key} className="text-xs font-semibold text-[#6b5f52]">{label}
                                <input value={editDraft[key]} inputMode={key.includes('Price') ? 'numeric' : undefined}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, [key]: e.target.value }))}
                                  className={`mt-1 min-h-[44px] w-full rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 text-sm text-[#211d1a] ${FOCUS}`} /></label>
                            ))}
                            <button type="button" onClick={() => void runBusy(search.id, async () => { await onUpdateSavedSearch(search, editDraft); setEditingSearchId(null); })}
                              className={`min-h-[44px] rounded-full bg-[#7a1f2b] px-4 text-sm font-bold text-white ${FOCUS}`}>Mentés</button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-4 rounded-2xl border border-dashed border-[#e3d5bd] bg-[#f7f1e7] p-4">
                    <p className={`text-sm ${MUTED}`}>Még nincs mentett keresésed. A keresőoldalon a „Keresés mentése” gombbal tudsz menteni, és jelezzük az új találatokat.</p>
                  </div>
                )}
                {savedSearches.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSearches((v) => !v)}
                    aria-expanded={showAllSearches}
                    className={`mt-3 min-h-[44px] rounded-full px-3 text-sm font-bold text-[#7a1f2b] underline ${FOCUS}`}
                  >
                    {showAllSearches ? 'Kevesebb mutatása' : `Mind a ${savedSearches.length} mentett keresés mutatása`}
                  </button>
                )}
              </section>

              {/* ── Árfigyelések ──────────────────────────────────── */}
              <section id="profile-price-alerts" aria-labelledby="profile-alerts-title" className={`${CARD} scroll-mt-24`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 id="profile-alerts-title" className="flex items-center gap-2 text-xl font-bold text-[#211d1a]" style={SERIF}>
                      <Bell className="h-5 w-5 text-[#7a1f2b]" aria-hidden="true" />
                      Árfigyeléseim
                    </h2>
                    <p className={`mt-1 text-sm ${MUTED}`}>Szólunk a felületen, ha a figyelt ár a célár alá megy.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/search')}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#e3d5bd] bg-[#f7f1e7] px-4 py-2 text-sm font-bold text-[#7a1f2b] hover:bg-[#f3e7cf] ${FOCUS}`}
                  >
                    <Search className="h-4 w-4" aria-hidden="true" /> Hirdetések
                  </button>
                </div>

                {visibleAlerts.length ? (
                  <ul className="mt-4 space-y-2">
                    {visibleAlerts.map((alert) => (
                      <li key={alert.id} className="flex flex-wrap items-center gap-1 rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] px-3 py-2">
                        <button
                          type="button"
                          onClick={() => navigate(alert.listingId
                            ? `/listing/${alert.listingId}`
                            : `/search?q=${encodeURIComponent(alert.query)}&maxPrice=${alert.targetPrice}`)}
                          className={`min-h-[44px] min-w-0 flex-1 rounded-xl px-1 text-left ${FOCUS}`}
                          title={alert.title}
                        >
                          <span className="block truncate text-sm font-semibold text-[#211d1a]">{alert.title}</span>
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
                          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#7a1f2b] disabled:opacity-50 ${FOCUS}`}
                        >
                          {alert.active ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Árfigyelés törlése: ${alert.title}`}
                          disabled={busyId === alert.id}
                          onClick={() => void runBusy(alert.id, () => onRemovePriceAlert(alert))}
                          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#7a1f2b] disabled:opacity-50 ${FOCUS}`}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <label className="w-full px-1 pb-1 text-xs font-semibold text-[#6b5f52]">Értesítés
                          <select aria-label={`Árfigyelés gyakorisága: ${alert.title}`} value={alert.frequency}
                            onChange={(e) => void runBusy(alert.id, () => onUpdatePriceAlert(alert, { frequency: e.target.value as NotificationFrequency }))}
                            className={`ml-2 min-h-[44px] rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-2 text-sm ${FOCUS}`}>
                            <option value="immediate">Azonnal (e-mail és push, ha bekapcsoltad)</option><option value="daily">Másnap reggel (e-mail és push, ha bekapcsoltad)</option><option value="off">Ki</option>
                          </select></label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-4 rounded-2xl border border-dashed border-[#e3d5bd] bg-[#f7f1e7] p-4">
                    <p className={`text-sm ${MUTED}`}>Még nincs árfigyelésed. Keresésnél vagy egy hirdetés oldalán megadhatod, milyen ár alatt szóljunk.</p>
                  </div>
                )}
                {priceAlerts.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllAlerts((v) => !v)}
                    aria-expanded={showAllAlerts}
                    className={`mt-3 min-h-[44px] rounded-full px-3 text-sm font-bold text-[#7a1f2b] underline ${FOCUS}`}
                  >
                    {showAllAlerts ? 'Kevesebb mutatása' : `Mind a ${priceAlerts.length} árfigyelés mutatása`}
                  </button>
                )}
              </section>
            </>
          )}

          {/* ── Aktivitás ─────────────────────────────────────────── */}
          <section id="profile-activity" aria-labelledby="profile-activity-title" className={`${CARD} scroll-mt-24`}>
            <h2 id="profile-activity-title" className="flex items-center gap-2 text-xl font-bold text-[#211d1a]" style={SERIF}>
              <Activity className="h-5 w-5 text-[#7a1f2b]" aria-hidden="true" />
              {isOwnProfile ? 'Legutóbbi aktivitásom' : 'Legutóbbi aktivitás'}
            </h2>
            {activity.length ? (
              <ol className="mt-4 space-y-1">
                {activity.map((item) => {
                  const Icon = ACTIVITY_ICONS[item.kind];
                  const content = (
                    <>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#7a1f2b]/10 text-[#7a1f2b]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-[#211d1a]">{item.title}</span>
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
                          className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-[#f7f1e7] ${FOCUS}`}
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
          </section>
        </div>

        <aside className="min-w-0 space-y-6">
          {/* ── Helyszín ──────────────────────────────────────────── */}
          <section aria-labelledby="profile-location-title" className={CARD}>
            <h2 id="profile-location-title" className="flex items-center gap-2 text-xl font-bold text-[#211d1a]" style={SERIF}>
              <MapPin className="h-5 w-5 text-[#7a1f2b]" aria-hidden="true" />
              Helyszín
            </h2>
            {isOwnProfile ? (
              <>
                <p className="mt-3 flex items-start gap-2 text-sm text-[#211d1a]">
                  {settlementVisible
                    ? <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#7a1f2b]" aria-hidden="true" />
                    : <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-[#7a1f2b]" aria-hidden="true" />}
                  <span>{ownLocationDetail ?? 'Még nem adtál meg települést.'}</span>
                </p>
                <p className={`mt-2 text-xs leading-relaxed ${MUTED}`}>
                  Mások legfeljebb a település nevét láthatják, ha bekapcsolod. Pontos címet
                  (utca, házszám) a PiacPro nem kér és nem tárol a profilban.
                </p>
                <button
                  type="button"
                  onClick={onEditProfile}
                  className={`mt-3 inline-flex min-h-[44px] items-center gap-1.5 piac-btn-burgundy rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white hover:bg-[#5f1620] ${FOCUS}`}
                >
                  <Settings className="h-4 w-4" aria-hidden="true" /> Település beállítása
                </button>
              </>
            ) : (
              <p className={`mt-3 text-sm ${locationLabel ? 'text-[#211d1a]' : MUTED}`}>
                {locationLabel ?? 'A felhasználó nem tett nyilvánossá helyszínt.'}
              </p>
            )}
          </section>

          {/* ── Rang ──────────────────────────────────────────────── */}
          <section id="profile-rank" aria-labelledby="profile-rank-title" className={`${CARD} scroll-mt-24`}>
            <h2 id="profile-rank-title" className="flex items-center gap-2 text-xl font-bold text-[#211d1a]" style={SERIF}>
              <Award className="h-5 w-5 text-[#7a1f2b]" aria-hidden="true" />
              Rang és megbízhatóság
            </h2>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold ${rank.bg} ${rank.border} ${rank.color}`}>
                <Award className="h-3.5 w-3.5" aria-hidden="true" /> {rank.level}. rang · {rank.title}
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#e3d5bd] bg-[#f7f1e7] px-2.5 py-1 text-[#4a4239]">
                {totalSales} sikeres eladás
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg border border-[#e3d5bd] bg-[#f7f1e7] px-2.5 py-1 text-[#4a4239]">
                {totalReviews} értékelés
              </span>
              {positiveRatio > 0 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#e3d5bd] bg-[#f7f1e7] px-2.5 py-1 text-[#4a4239]">
                  {Math.round(positiveRatio)}% pozitív
                </span>
              )}
            </div>
            <p className={`mt-3 text-sm leading-relaxed ${MUTED}`}>{rank.desc}</p>
            {rankHint && <p className="mt-2 text-sm font-medium text-[#5f1620]">{rankHint}</p>}
            <ol className="mt-4 space-y-2">
              {RANK_LEVELS.map((level) => {
                const current = level.level === rank.level;
                const reached = level.level < rank.level;
                return (
                  <li
                    key={level.level}
                    aria-current={current ? 'step' : undefined}
                    className={`rounded-2xl border px-3 py-2.5 ${
                      current
                        ? 'border-[#7a1f2b]/40 bg-[#7a1f2b]/[0.06]'
                        : 'border-[#e3d5bd] bg-[#f7f1e7]'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#211d1a]">{level.level}. {level.title}</span>
                      {current && <span className="text-xs font-bold text-[#7a1f2b]">Jelenlegi</span>}
                      {reached && <CheckCircle className="h-4 w-4 text-[#7a1f2b]" aria-label="Elérve" />}
                    </span>
                    <span className={`mt-0.5 block text-xs ${MUTED}`}>{level.req}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          {/* ── Beállítások (saját profil) ────────────────────────── */}
          {isOwnProfile && (
            <section id="profile-settings" aria-labelledby="profile-settings-title" className={`${CARD} scroll-mt-24`}>
              <h2 id="profile-settings-title" style={SERIF}>
                <button
                  type="button"
                  aria-expanded={settingsOpen}
                  aria-controls="profile-settings-body"
                  onClick={() => setSettingsOpen((v) => !v)}
                  className={`flex min-h-[44px] w-full items-center gap-2 rounded-2xl text-left text-xl font-bold text-[#211d1a] ${FOCUS}`}
                >
                  <Settings className="h-5 w-5 shrink-0 text-[#7a1f2b]" aria-hidden="true" />
                  <span className="flex-1">Beállítások és gyorslinkek</span>
                  <span className={`text-xs font-semibold ${MUTED}`}>{settingsOpen ? 'Összecsukás' : 'Megnyitás'}</span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 text-[#7a1f2b] transition-transform duration-300 ${settingsOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </h2>

              <div id="profile-settings-body" hidden={!settingsOpen}>
              <div className="mt-4 grid gap-2">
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
                    className={`flex min-h-[52px] items-center gap-3 rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] px-3 py-2 text-left hover:border-[#7a1f2b]/40 ${FOCUS}`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#fffdf8] text-[#7a1f2b]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-[#211d1a]">{label}</span>
                      <span className={`block truncate text-xs ${MUTED}`}>{detail}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#a9824b]" aria-hidden="true" />
                  </button>
                ))}
              </div>

              <h3 className="mt-5 text-sm font-bold uppercase tracking-widest text-[#6b5f52]">Értesítések</h3>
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
                    className={`flex min-h-[44px] w-full items-center gap-3 rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] px-4 py-2.5 text-left ${FOCUS}`}
                  >
                    <span className="min-w-0 flex-1 text-sm font-semibold text-[#211d1a]">{label}</span>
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
                <div className="rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] px-4 py-3">
                  <label htmlFor="profile-email-digest" className="block text-sm font-semibold text-[#211d1a]">
                    E-mail összefoglaló
                  </label>
                  <span className={`mb-2 block text-xs ${MUTED}`}>
                    Összefoglaló e-mailt csak bekapcsolt állapotban küldünk; a jelzés a felületen is megjelenik. Reklámot sosem küldünk.
                  </span>
                  <select
                    id="profile-email-digest"
                    value={prefs.emailDigest}
                    onChange={(e) => void updatePrefs({ ...prefs, emailDigest: e.target.value as NotificationPrefs['emailDigest'] })}
                    className={`min-h-[44px] w-full rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-3 py-2 text-sm text-[#211d1a] ${FOCUS}`}
                  >
                    <option value="off">Kikapcsolva</option>
                    <option value="daily">Naponta egyszer</option>
                    <option value="weekly">Hetente egyszer</option>
                  </select>
                </div>
                {prefsMessage && (
                  <p role="status" className="rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] px-4 py-3 text-sm font-medium text-[#5f1620]">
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
