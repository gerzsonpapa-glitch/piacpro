import { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { supabase } from '../lib/supabase';
import { SELLER_BADGE_COLUMNS } from '../lib/publicColumns';
import { PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY, fetchListingContact, mergeListingContact } from '../lib/listingColumns';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Listing, SellerBadge } from '../lib/types';
import { formatPrice, formatRelativeTime, getOnlineStatus, getImageSrcSet, getOnlineLabel, getOptimizedImageUrl , normalizeGalleryImages } from '../lib/utils';
import { resolveRank } from '../lib/rank';
import RankBadge from '../components/RankBadge';
import {
  Heart, MessageCircle, MapPin, Tag, Clock, ChevronLeft, ChevronRight,
  Shield, Phone, Mail, Pencil, Trash2,
  Star, CheckCircle, XCircle, ShieldCheck, ZoomIn, X, Play,
  Handshake, RefreshCw, Flag, BellRing, Pause
} from 'lucide-react';
import {
  addPriceAlert, findPriceAlertForListing, removePriceAlert, togglePriceAlertActive,
  SAVED_SEARCH_EVENT, type PriceAlert,
} from '../lib/savedSearch';
import Avatar from '../components/Avatar';
import ReportModal from '../components/ReportModal';
import { useSEO } from '../lib/seo';
import { resolveConversationOpenUrl, isRpcFallbackError } from '../lib/conversations';
import Breadcrumb from '../components/navigation/Breadcrumb';
import FlowInfoBar from '../components/navigation/FlowInfoBar';
import { markChecklistItem } from '../lib/userOnboarding';
import { userStorageKey, ACTIVE_USER_STORAGE_EVENT } from '../lib/userStorage';
import PiacLogo from '../components/PiacLogo';
import {
  communityCloseAction, communityPriceLabel, communityResolutionLabel, eventDateLabel,
  helpUrgencyLabel, isCommunityType,
} from '../lib/community';
import {
  canInteractWithListing, canToggleFavorite, closedListingBanner,
  sanitizeListingContact, shouldShowListingContact,
} from '../lib/listingVisibility';
import { countListingView } from '../lib/listingViews';
import ShareButton from '../components/ShareButton';
import ModalPortal from '../components/ModalPortal';
import { runResilient, CORE_LISTING_DETAIL_COLUMNS, MINIMAL_LISTING_DETAIL_COLUMNS, CORE_PROFILE_COLUMNS } from '../lib/resilientQuery';
import { swipeDirection, clampZoom, summarizePriceHistory, responseTimeLabel, safePickup, type PriceHistorySummary } from '../lib/listingDetail';
import PageArtwork from '../components/PageArtwork';
import { DEFAULT_ARTWORK, isLegacyZoneImage } from '../lib/defaultArtwork';

const RECENTLY_VIEWED_KEY = 'recently_viewed_listings';
const MAX_RECENTLY_VIEWED = 10;

function addToRecentlyViewed(id: string) {
  try {
    const existing: string[] = JSON.parse(localStorage.getItem(userStorageKey(RECENTLY_VIEWED_KEY)) || '[]');
    const filtered = existing.filter((x) => x !== id);
    const updated = [id, ...filtered].slice(0, MAX_RECENTLY_VIEWED);
    localStorage.setItem(userStorageKey(RECENTLY_VIEWED_KEY), JSON.stringify(updated));
  } catch {
    // ignore storage errors
  }
}

function RatingModal({ listingId, sellerId, sellerName, onClose, onSubmitted }: {
  listingId: string; sellerId: string; sellerName: string; onClose: () => void; onSubmitted: () => void;
}) {
  useEscapeClose(onClose);
  const { user } = useAuth();
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [submitError, setSubmitError] = useState('');

  async function submit() {
    if (!user || submitting || score < 1 || comment.trim().length < 3) return;
    setSubmitting(true);
    let error: { message?: string } | null = null;
    try {
      ({ error } = await supabase.from('listing_ratings').insert({
      listing_id: listingId,
      rater_id: user.id,
      rated_id: sellerId,
      score,
      comment: comment.trim(),
      }));
    } catch {
      error = { message: 'network' };
    }
    if (error) { setSubmitError('Az értékelés küldése nem sikerült. Kérjük, próbáld újra.'); setSubmitting(false); return; }
    setDone(true);
    setSubmitting(false);
    setTimeout(() => { onSubmitted(); onClose(); }, 1500);
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Eladó értékelése" className="piac-card rounded-3xl p-6 w-full max-w-sm space-y-5" onClick={(e) => e.stopPropagation()}>
        {done ? (
          <div className="text-center py-4">
            <CheckCircle className="w-12 h-12 text-[#7a1f2b] mx-auto mb-3" />
            <p className="font-semibold text-[#211d1a]">Értékelés elküldve!</p>
            <p className="text-[#6b5f52] text-sm mt-1">Köszönjük a visszajelzésedet.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#211d1a]">Értékeld az eladót</h3>
              <button type="button" aria-label="Értékelés bezárása" onClick={onClose} className="p-2 piac-pill rounded-xl text-[#6b5f52] hover:text-[#211d1a] transition-colors">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[#6b5f52] text-sm">
              <span className="font-medium text-[#211d1a]">{sellerName}</span> — milyen volt az élmény?
            </p>
            {submitError && <p role="alert" className="text-sm text-red-600">{submitError}</p>}
            <div className="flex justify-center gap-2">
              {[1, 2, 3, 4, 5].map((i) => (
                <button key={i} type="button" aria-label={`${i} csillag`} aria-pressed={score === i} onClick={() => setScore(i)}
                  className="p-1 transition-transform hover:scale-110">
                  <Star className={`w-8 h-8 transition-colors ${i <= score ? 'text-[#8a5a00] fill-amber-400' : 'text-[#5c5145]'}`} />
                </button>
              ))}
            </div>
            <label htmlFor="rating-comment" className="block text-sm font-medium">Megjegyzés (kötelező, legalább 3 karakter)</label>
            <textarea
              id="rating-comment"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              maxLength={300}
              placeholder="Opcionális megjegyzés…"
              className="w-full px-3 py-2.5 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm"
            />
            <div className="flex gap-2">
              <button onClick={submit} disabled={submitting || score < 1 || comment.trim().length < 3}
                className="flex-1 py-3 piac-pill-active text-white font-semibold rounded-xl transition-all hover:scale-[1.01] disabled:opacity-60 text-sm">
                {submitting ? 'Küldés…' : 'Értékelés küldése'}
              </button>
              <button onClick={onClose} className="px-4 py-3 piac-pill text-[#6b5f52] rounded-xl text-sm hover:text-[#211d1a] transition-colors">
                Mégse
              </button>
            </div>
          </>
        )}
      </div>
    </div></ModalPortal>
  );
}

const conditionLabels: Record<string, string> = {
  new: 'Új', 'like-new': 'Újszerű', used: 'Használt', fair: 'Közepes', poor: 'Rossz',
};

const statusConfig: Record<string, { label: string; className: string; icon: React.ElementType }> = {
  active: { label: 'Aktív', className: 'bg-[#7a1f2b] border border-[#7a1f2b] text-white', icon: CheckCircle },
  sold: { label: 'Elkelt', className: 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b]', icon: CheckCircle },
  ended: { label: 'Lezárult', className: 'bg-[#d8c8ab]/15 border border-[#d8c8ab]/30 text-[#6b5f52]', icon: XCircle },
  deleted: { label: 'Törölve', className: 'bg-red-500/15 border border-red-500/30 text-[#b42318]', icon: XCircle },
};

function BadgeDisplay({ badge }: { badge: SellerBadge }) {
  const config = {
    reliable: { label: 'Aktív PiacPro tag', color: 'text-[#7a1f2b]', bg: 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20', icon: '⭐' },
    neutral: { label: 'Semleges', color: 'text-[#6b5f52]', bg: 'bg-[#d8c8ab]/10 border-[#d8c8ab]/20', icon: '🔘' },
    low_reliability: { label: 'Alacsony megbízhatóság', color: 'text-[#b42318]', bg: 'bg-red-500/10 border-red-500/20', icon: '⚠️' },
  }[badge.badge_type];
  if (!config) return null;

  return (
    <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium ${config.bg} ${config.color}`}>
      <span>{config.icon}</span>
      <span>{config.label}</span>
      {badge.total_ratings > 0 && badge.avg_score != null && (
        <span className="opacity-70">({Number(badge.avg_score).toFixed(1).replace('.', ',')} · {badge.total_ratings} értékelés)</span>
      )}
    </div>
  );
}

export default function ListingDetailPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const { params, navigate, search } = useRouter();
  const { showToast } = useNotification();
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Nem létező / más számára törölt hirdetés: értelmes 404-állapot
  // noindexszel, hogy a kereső ne indexelje a hibaoldalt.
  const listingMissing = !loading && (!listing
    || (listing.status === 'deleted' && !authLoading && user?.id !== listing.seller_id));

  useSEO({
    title: listing && !listingMissing ? listing.title : listingMissing ? 'A hirdetés nem található' : 'Hirdetés',
    noindex: listingMissing,
    description: listing
      ? `${listing.title} – ${listing.price ? formatPrice(listing.price) : 'Ár egyeztetés'} | ${listing.settlement ?? ''} | PiacPro`
      : undefined,
    image: listing?.images?.find((url) => !isLegacyZoneImage(url)) || DEFAULT_ARTWORK.marketplace,
    path: `/listing/${params.id}`,
    type: 'product',
  });
  const [sellerBadge, setSellerBadge] = useState<SellerBadge | null>(null);
  const [isFavorited, setIsFavorited] = useState(false);
  const [currentImage, setCurrentImage] = useState(0);
  const [descExpanded, setDescExpanded] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [bumping, setBumping] = useState(false);
  const [bumpMessage, setBumpMessage] = useState('');
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [alreadyRated, setAlreadyRated] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const viewCountedRef = useRef(new Set<string>());
  const [priceAlert, setPriceAlert] = useState<PriceAlert | null>(null);
  const [targetPriceInput, setTargetPriceInput] = useState('');
  const [priceAlertMessage, setPriceAlertMessage] = useState('');
  const [priceAlertBusy, setPriceAlertBusy] = useState(false);
  const [priceHistory, setPriceHistory] = useState<PriceHistorySummary | null>(null);
  const [sellerStats, setSellerStats] = useState<{ median_minutes: number | null; answered_count: number; successful_sales: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const pinchRef = useRef<number | null>(null);
  const lightboxWheelRef = useRef(0);
  const [attendance, setAttendance] = useState<{ count: number; attending: boolean } | null>(null);
  const [attendanceError, setAttendanceError] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
  const imageFallback = (e: { currentTarget: HTMLImageElement }, src: string) => {
    const img = e.currentTarget;
    if (img.dataset.fallback !== '1' && img.src !== src) { img.dataset.fallback = '1'; img.removeAttribute('srcset'); img.src = src; return; }
    markImageBroken(src);
  };
  const markImageBroken = (src: string) => setBrokenImages((prev) => {
    if (prev.has(src)) return prev;
    const next = new Set(prev); next.add(src); return next;
  });
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [communityCloseBusy, setCommunityCloseBusy] = useState(false);

  // Árfigyelés állapota ezen az eszközön (a harang panelből is módosítható).
  useEffect(() => {
    if (!params.id) return;
    const refresh = () => setPriceAlert(findPriceAlertForListing(params.id, user?.id));
    refresh();
    window.addEventListener(SAVED_SEARCH_EVENT, refresh);
    window.addEventListener(ACTIVE_USER_STORAGE_EVENT, refresh);
    return () => {
      window.removeEventListener(SAVED_SEARCH_EVENT, refresh);
      window.removeEventListener(ACTIVE_USER_STORAGE_EVENT, refresh);
    };
  }, [params.id, user?.id]);

  useEffect(() => {
    if (!listing) return;
    setTargetPriceInput((prev) => prev || String(
      priceAlert?.targetPrice ?? Math.max(1, Math.floor(Number(listing.price) * 0.9)),
    ));
    // Csak betöltéskor töltjük elő; a felhasználó gépelését nem írjuk felül.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing?.id]);

  useEffect(() => {
    // Meglévő figyelés célárát mutatjuk, nem a javasolt értéket.
    if (priceAlert) setTargetPriceInput(String(priceAlert.targetPrice));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceAlert?.id]);

  // Képnézegető: Escape zár, nyilak lapoznak, háttér nem görgethető.
  const lightboxImageCount = normalizeGalleryImages(listing?.images).filter((url) => !isLegacyZoneImage(url)).length;
  useEffect(() => {
    if (!lightboxOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setLightboxOpen(false); setZoom(1); }
      if (e.key === 'ArrowRight') setLightboxIndex((prev) => (prev + 1) % Math.max(1, lightboxImageCount));
      if (e.key === 'ArrowLeft') setLightboxIndex((prev) => (prev - 1 + lightboxImageCount) % Math.max(1, lightboxImageCount));
    };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prevOverflow; window.removeEventListener('keydown', onKey); };
  }, [lightboxOpen, lightboxImageCount]);

  // Hirdetésváltásnál a galéria indexe nem mutathat a lista mögé.
  useEffect(() => {
    setCurrentImage((prev) => (lightboxImageCount === 0 ? 0 : Math.min(prev, lightboxImageCount - 1)));
    setLightboxIndex((prev) => (lightboxImageCount === 0 ? 0 : Math.min(prev, lightboxImageCount - 1)));
  }, [lightboxImageCount, listing?.id]);

  const id = params.id;

  useEffect(() => {
    if (id) {
      fetchListing();
      addToRecentlyViewed(id);
    }
  }, [id, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const listingId = listing?.id;
  const listingType = listing?.listing_type;
  useEffect(() => {
    if (!listingId || listingType !== 'event') { setAttendance(null); setAttendanceError(false); return; }
    let cancelled = false;
    setAttendanceError(false);
    supabase.rpc('get_event_attendance', { p_listing_id: listingId })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) { setAttendanceError(true); return; }
        const row = Array.isArray(data) ? data[0] : data;
        if (row) setAttendance({ count: Number(row.attendee_count ?? 0), attending: row.attending === true });
        else setAttendanceError(true);
      }, () => { if (!cancelled) setAttendanceError(true); });
    return () => { cancelled = true; };
  }, [listingId, listingType, user?.id]);

  async function toggleAttendance() {
    if (!listing) return;
    if (!user) { navigate(`/login?next=${encodeURIComponent(`/listing/${listing.id}`)}`); return; }
    if (attendanceBusy) return;
    setAttendanceBusy(true);
    let data: unknown = null;
    let error: { message?: string } | null = null;
    try {
      ({ data, error } = await supabase.rpc('toggle_event_attendance', { p_listing_id: listing.id }));
    } catch {
      error = { message: 'network' };
    } finally {
      setAttendanceBusy(false);
    }
    if (error || !data) {
      showToast('error', 'Nem sikerült menteni', 'Az „Ott leszek” jelölés az adatbázis-frissítés után aktiválódik, vagy próbáld újra.');
      return;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { attendee_count?: number; attending?: boolean };
    setAttendanceError(false);
    setAttendance({ count: Number(row.attendee_count ?? 0), attending: row.attending === true });
    showToast('success', row.attending ? 'Ott leszel — jeleztük' : 'Jelölés visszavonva');
  }

  async function closeCommunityListing() {
    if (!listing || communityCloseBusy) return;
    const action = communityCloseAction(listing.listing_type);
    if (!action) return;
    setCommunityCloseBusy(true);
    let data: unknown = null;
    let error: { message?: string } | null = null;
    try {
      ({ data, error } = await supabase.rpc('close_community_listing', {
        p_listing_id: listing.id, p_resolution: action.value,
      }));
    } catch {
      error = { message: 'network' };
    } finally {
      setCommunityCloseBusy(false);
    }
    if (error || !data) {
      showToast('error', 'Lezárás nem sikerült', 'A közösségi zárás az adatbázis-frissítés után aktiválódik, vagy próbáld újra.');
      return;
    }
    const now = new Date().toISOString();
    setListing((prev) => prev ? {
      ...prev, status: 'ended', ended_at: now,
      community_resolution: action.value, community_resolved_at: now,
    } : prev);
    showToast('success', `${action.label}!`, 'A siker 24 óráig látszik a PiacPrón.');
  }

  async function fetchListing() {
    setLoading(true); setLoadError(false);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) { setListing(null); setLoading(false); return; }
    try {
    const sellerColumns = 'seller:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,is_piacpro_owner,public_badge_role,created_at,updated_at)';
    // Kapcsolattartó adat csak az azonosítótól függ: a fő lekérdezéssel
    // párhuzamosan fut, nem utána sorban.
    const contactPromise = fetchListingContact(supabase, id);
    // Teljes -> core (egyszerű eladó-join) -> minimális (join nélkül):
    // SQL-sor közben hiányzó/visszavont oszlop vagy join-hiba nem adhat
    // betöltési hibát meglévő hirdetésre. Üres eredmény hibajelzés nélkül
    // továbbra is „nem található” állapot.
    const { data, error } = await runResilient(
      (select) => supabase.from('listings').select(select).eq('id', id).maybeSingle(),
      `${PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY}, ${sellerColumns}`,
      `${CORE_LISTING_DETAIL_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS})`,
      MINIMAL_LISTING_DETAIL_COLUMNS,
    ) as { data: Record<string, unknown> & { id: string; seller_id: string; status: string; price: number } | null; error: { message?: string; code?: string } | null };

    if (error) setLoadError(true);
    if (data) {
      const listingData = data as typeof data & { seller?: unknown };
      if (!listingData.seller && listingData.seller_id) {
        const { data: seller } = await supabase.from('profiles')
          .select('id,username,full_name,avatar_url,location,verified')
          .eq('id', listingData.seller_id).maybeSingle();
        if (seller) listingData.seller = seller;
      }
      const { contact } = await contactPromise;
      setListing(sanitizeListingContact(mergeListingContact(listingData, contact), user?.id) as unknown as Listing);
      // Tartalom azonnal látszik; jelvény/ártörténet/válaszidő/kedvenc
      // párhuzamosan, háttérben töltődik, nem tartja vissza az oldalt.
      setLoading(false);
      markChecklistItem('browsedListings');
      const viewKey = `${user?.id ?? 'anon'}:${id}`;
      if (listingData.status === 'active' && listingData.seller_id !== user?.id && !viewCountedRef.current.has(viewKey)) {
        viewCountedRef.current.add(viewKey);
        void countListingView(id, user?.id ?? 'anon').then((views) => { if (typeof views === 'number') setListing((prev) => prev && prev.id === id ? { ...prev, views } : prev); });
      }
      void Promise.allSettled([
        supabase.from('seller_badges').select(SELLER_BADGE_COLUMNS)
          .eq('seller_id', listingData.seller_id).maybeSingle()
          .then(({ data: badge }) => setSellerBadge(badge)),
        supabase.from('listing_price_history')
          .select('price,created_at').eq('listing_id', listingData.id).order('created_at')
          .then(({ data: history }) => setPriceHistory(summarizePriceHistory(history, Number(listingData.price)))),
        supabase.rpc('get_seller_response_stats', { p_seller_id: listingData.seller_id })
          .then(({ data: stats }) => {
            const row = Array.isArray(stats) ? stats[0] : stats;
            if (row) setSellerStats(row as { median_minutes: number | null; answered_count: number; successful_sales: number });
          }),
        user
          ? Promise.all([
              supabase.from('favorites').select('id').eq('user_id', user.id).eq('listing_id', id).maybeSingle(),
              supabase.from('listing_ratings').select('id').eq('listing_id', id).eq('rater_id', user.id).maybeSingle(),
            ]).then(([favRes, ratingRes]) => {
              setIsFavorited(!!favRes.data);
              setAlreadyRated(!!ratingRes.data);
            })
          : Promise.resolve(),
      ]);
    }
    } catch {
      setLoadError(true);
    }
    setLoading(false);
  }

  async function bumpListing() {
    if (!listing || !user || bumping) return;
    // 24 órás korlát a feladás és az utolsó frissítés közül a későbbitől;
    // a szerver (bump_listing RPC + guard trigger) ugyanezt kényszeríti ki.
    const lastActivity = Math.max(
      Date.parse(listing.created_at) || 0,
      listing.bumped_at ? Date.parse(listing.bumped_at) || 0 : 0,
    );
    const hoursSince = (Date.now() - lastActivity) / 3600000;
    if (hoursSince < 24) {
      setBumpMessage(`Következő frissítés ${Math.ceil(24 - hoursSince)} óra múlva lehetséges`);
      setTimeout(() => setBumpMessage(''), 4000);
      return;
    }
    setBumping(true);
    try {
      const { data, error } = await supabase.rpc('bump_listing', { p_listing_id: listing.id });
      const result = data as { success?: boolean; bumped_at?: string } | null;
      if (!error && result?.success && result.bumped_at) {
        const bumpedAt = result.bumped_at;
        setListing((prev) => prev ? { ...prev, bumped_at: bumpedAt } : prev);
        setBumpMessage('A hirdetés frissült, és a legújabbak között jelenhet meg.');
        return;
      }
      if (error && !isRpcFallbackError(error)) {
        setBumpMessage(/[áéíóöőüű]/i.test(error.message ?? '')
          ? error.message
          : 'A frissítés nem sikerült. Kérjük, próbáld újra.');
        return;
      }
      // Tartalék út az SQL lefutásáig: csak bumped_at, created_at sosem
      // íródik felül (a hirdetés kora nem hamisítható).
      const nowIso = new Date().toISOString();
      const { data: updated } = await supabase.from('listings')
        .update({ bumped_at: nowIso })
        .eq('id', listing.id).eq('seller_id', user.id).eq('status', 'active')
        .select('id,bumped_at').maybeSingle();
      if (updated) {
        setListing((prev) => prev ? { ...prev, bumped_at: nowIso } : prev);
        setBumpMessage('A hirdetés frissült, és a legújabbak között jelenhet meg.');
      } else {
        setBumpMessage('A frissítés nem sikerült. Kérjük, próbáld újra.');
      }
    } catch {
      setBumpMessage('A frissítés nem sikerült. Kérjük, próbáld újra.');
    } finally {
      setBumping(false);
      setTimeout(() => setBumpMessage(''), 4000);
    }
  }

  const [favBusy, setFavBusy] = useState(false);
  async function toggleFavorite() {
    if (!user) { navigate(`/login?next=${encodeURIComponent(`/listing/${id}`)}`); return; }
    if (!listing || favBusy) return;
    if (listing.seller_id === user.id) { showToast('error', 'Saját hirdetésedet nem mentheted kedvencnek.'); return; }
    if (!canToggleFavorite(listing.status, false, isFavorited)) {
      showToast('error', 'Lezárt hirdetést már nem menthetsz kedvencnek.');
      return;
    }
    setFavBusy(true);
    const next = !isFavorited;
    let error: { message?: string } | null = null;
    try {
      ({ error } = next
        ? await supabase.from('favorites').upsert({ user_id: user.id, listing_id: listing.id }, { onConflict: 'user_id,listing_id', ignoreDuplicates: true })
        : await supabase.from('favorites').delete().eq('user_id', user.id).eq('listing_id', listing.id));
    } catch {
      error = { message: 'network' };
    }
    setFavBusy(false);
    if (error) { showToast('error', 'Kedvenc mentése sikertelen', 'A kedvenc nem mentődött el. Kérjük, próbáld újra.'); return; }
    setIsFavorited(next);
    showToast('success', next ? 'Mentve a kedvencekhez' : 'Eltávolítva a kedvencekből', next ? 'A Profilod Kedvencek fülén és a Kedvencek oldalon is megtalálod.' : '');
    if (next) markChecklistItem('savedFavorite');
  }

  const [convBusy, setConvBusy] = useState(false);
  async function startConversation() {
    if (!user || !listing || convBusy) return;
    if (!canInteractWithListing(listing.status, user.id === listing.seller_id)) return;
    setConvBusy(true);
    let url: string | null = null;
    let error: string | null = null;
    try {
      // Puszta megnyitás nem hoz létre üres szálat: draft nyílik, a sor
      // az első üzenetnél jön létre.
      ({ url, error } = await resolveConversationOpenUrl({
        buyerId: user.id,
        sellerId: listing.seller_id,
        context: { kind: 'listing', listingId: listing.id },
      }));
    } catch {
      error = 'A beszélgetés megnyitása sikertelen. Ellenőrizd a kapcsolatot, és próbáld újra.';
    }
    setConvBusy(false);
    if (error || !url) {
      showToast('error', 'Hiba', error ?? 'A beszélgetés megnyitása sikertelen.');
      return;
    }
    navigate(url);
  }

  async function deleteListing() {
    if (!user || !listing || deleting) return;
    setDeleting(true);
    let deletedRows: { id: string }[] | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data: deletedRows, error } = await supabase.from('listings').update({ status: 'deleted' }).eq('id', listing.id).eq('seller_id', user.id).select('id'));
    } catch {
      error = { message: 'network' };
    }
    if (error || !deletedRows?.length) { setDeleting(false); showToast('error', 'Hiba', 'A törlés nem történt meg. Kérjük, próbáld újra.'); return; }
    navigate('/');
  }

  if (loading) {
    // A skeleton a valódi elrendezést tükrözi (morzsamenü + galéria +
    // oldalsáv), hogy betöltéskor ne ugorjon a tartalom.
    return (
      <div role="status" aria-label="Hirdetés betöltése" className="mx-auto max-w-5xl">
        <p className="sr-only">Hirdetés betöltése…</p>
        <div aria-hidden="true" className="piac-skeleton mb-4 h-5 w-48 rounded-full" />
        <div aria-hidden="true" className="grid grid-cols-1 gap-8 lg:grid-cols-5">
          <div className="space-y-3 lg:col-span-3">
            <div className="piac-skeleton aspect-[4/3] rounded-3xl" />
            <div className="flex gap-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="piac-skeleton h-16 w-16 rounded-2xl" />
              ))}
            </div>
            <div className="piac-skeleton h-32 rounded-3xl" />
          </div>
          <div className="space-y-3 lg:col-span-2">
            <div className="piac-skeleton h-8 w-3/4 rounded-xl" />
            <div className="piac-skeleton h-10 w-1/2 rounded-xl" />
            <div className="piac-skeleton h-24 rounded-3xl" />
            <div className="piac-skeleton h-12 rounded-2xl" />
            <div className="piac-skeleton h-12 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (!listing || (listing.status === 'deleted' && !authLoading && user?.id !== listing.seller_id)) {
    return (
      <div className="text-center py-20 px-4">
        <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <p role={loadError ? 'alert' : undefined} className="text-lg font-medium">{loadError ? 'A hirdetés betöltése nem sikerült.' : '404 – A hirdetés nem található'}</p>
        <p className="mt-1 text-sm text-[#6b5f52]">{loadError ? 'Ez betöltési hiba is lehet — próbáld újra.' : 'Lehet, hogy törölték vagy lejárt.'}</p>
        {loadError ? (
          <button type="button" onClick={fetchListing} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
        ) : (
          <button type="button" onClick={() => navigate('/search')} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Hirdetések böngészése</button>
        )}
      </div>
    );
  }

  // Üres/whitespace/duplikált kép nem kerül galériába: ilyenkor az
  // üres-galéria fallback (PageArtwork) jelenik meg, nem törött kép.
  const images = normalizeGalleryImages(listing.images).filter((url) => !isLegacyZoneImage(url));
  const isOwner = !!user && user.id === listing.seller_id;
  const resolutionLabel = communityResolutionLabel(listing);
  const baseStatus = statusConfig[listing.status] || statusConfig.active;
  const status = resolutionLabel
    ? { ...baseStatus, label: resolutionLabel, icon: CheckCircle }
    : baseStatus;
  const StatusIcon = status.icon;
  const eventLabel = listing.listing_type === 'event' ? eventDateLabel(listing) : null;
  const urgencyLabel = helpUrgencyLabel(listing);
  const moderationPending = Boolean(listing.moderation_status && listing.moderation_status !== 'active');
  const canBuy = !isOwner && listing.status === 'active' && !moderationPending && user;

  function openLightbox(index: number) {
    setLightboxIndex(index);
    setZoom(1);
    setLightboxOpen(true);
  }

  const pickup = safePickup(listing, profile?.settlement);
  function lightboxWheel(e: React.WheelEvent) {
    if (images.length < 2 || zoom > 1) return;
    const now = Date.now();
    if (now - lightboxWheelRef.current < 400 || Math.abs(e.deltaY) < 24) return;
    lightboxWheelRef.current = now;
    const step = e.deltaY > 0 ? 1 : -1;
    setLightboxIndex((prev) => (prev + step + images.length) % images.length);
  }
  function galleryTouchStart(e: React.TouchEvent) {
    if (e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]];
      pinchRef.current = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    } else {
      touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  }
  function galleryTouchMove(e: React.TouchEvent) {
    if (e.touches.length === 2 && pinchRef.current) {
      const [a, b] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      setZoom((z) => clampZoom(z * (dist / (pinchRef.current || dist))));
      pinchRef.current = dist;
    }
  }
  function galleryTouchEnd(e: React.TouchEvent, lightbox: boolean) {
    pinchRef.current = null;
    if (!touchRef.current || zoom > 1) { touchRef.current = null; return; }
    const t = e.changedTouches[0];
    const dir = swipeDirection(t.clientX - touchRef.current.x, t.clientY - touchRef.current.y);
    touchRef.current = null;
    if (!dir || images.length < 2) return;
    const step = dir === 'next' ? 1 : -1;
    if (lightbox) setLightboxIndex((prev) => (prev + step + images.length) % images.length);
    else setCurrentImage((prev) => (prev + step + images.length) % images.length);
  }
  const sellerName = listing.seller?.full_name || listing.seller?.username || 'Eladó';

  // Árfigyelés csak valós áras, aktív, nem saját hirdetésnél értelmes
  // (közösségi típusoknál az ár keret/jutalom/belépő, nem eladási ár).
  const showPriceAlert = !isOwner && listing.status === 'active' && Number(listing.price) > 0
    && ['regular', 'service', 'shop', 'producer'].includes(listing.listing_type ?? 'regular');

  async function handleSavePriceAlert() {
    const target = Math.round(Number(targetPriceInput));
    if (!Number.isFinite(target) || target <= 0) {
      setPriceAlertMessage('Adj meg érvényes, nullánál nagyobb célárat.');
      return;
    }
    if (target >= Number(listing!.price)) {
      setPriceAlertMessage(`A célár legyen a mostani ár (${formatPrice(listing!.price)}) alatt, különben már most teljesülne.`);
      return;
    }
    setPriceAlertBusy(true);
    try {
      const { alert, synced, duplicate, persisted } = await addPriceAlert({
        listingId: listing!.id,
        title: listing!.title,
        targetPrice: target,
        lastSeenPrice: Number(listing!.price),
      }, user?.id);
      setPriceAlert(alert);
      setPriceAlertMessage(!persisted
        ? 'Az árfigyelést nem sikerült elmenteni ezen az eszközön (a böngésző tárhelye nem elérhető).'
        : duplicate
          ? `Árfigyelés frissítve: szólunk a felületen, ha ${formatPrice(target)} alá megy${synced ? ' (a fiókodban is)' : ' ezen az eszközön'}.`
          : `Árfigyelés beállítva: szólunk a felületen, ha ${formatPrice(target)} alá megy${synced ? ' (a fiókodban is)' : ' ezen az eszközön'}.`);
    } catch (err) {
      setPriceAlertMessage(err instanceof Error ? err.message : 'Az árfigyelés beállítása nem sikerült.');
    }
    setPriceAlertBusy(false);
  }

  async function handleTogglePriceAlert() {
    if (!priceAlert) return;
    setPriceAlertBusy(true);
    let alert: PriceAlert | null = null;
    let synced = false;
    let persisted = false;
    try {
      ({ alert, synced, persisted } = await togglePriceAlertActive(priceAlert.id, !priceAlert.active, user?.id));
    } catch {
      setPriceAlertBusy(false);
      setPriceAlertMessage('Az árfigyelés módosítása nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    if (alert) setPriceAlert(alert);
    setPriceAlertMessage(!persisted
      ? 'A módosítást nem sikerült tartósan elmenteni ezen az eszközön.'
      : user && !synced
        ? 'Ezen az eszközön kész, a fiókodba most nem sikerült szinkronizálni.'
        : alert?.active ? 'Árfigyelés folytatva.' : 'Árfigyelés szüneteltetve.');
    setPriceAlertBusy(false);
  }

  async function handleRemovePriceAlert() {
    if (!priceAlert) return;
    setPriceAlertBusy(true);
    let synced = false;
    let persisted = false;
    try {
      ({ synced, persisted } = await removePriceAlert(priceAlert.id, user?.id));
    } catch {
      setPriceAlertBusy(false);
      setPriceAlertMessage('Az árfigyelés törlése nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    setPriceAlert(null);
    setPriceAlertMessage(!persisted
      ? 'A törlést nem sikerült tartósan elmenteni ezen az eszközön.'
      : user && !synced
        ? 'Ezen az eszközön törölve, a fiókodba most nem sikerült szinkronizálni.'
        : 'Árfigyelés törölve.');
    setPriceAlertBusy(false);
  }


  return (
    <div className="max-w-5xl mx-auto">
      {moderationPending && (
        <div role="status" className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
          Ez a hirdetés még ellenőrzésre vár, ezért nem nyilvános: csak a feladó és a moderálásra jogosultak látják. Jóváhagyás után mindenki számára elérhető lesz.
        </div>
      )}
      {showReport && (
        <ReportModal
          listingId={listing.id}
          userId={listing.seller_id}
          onClose={() => setShowReport(false)}
        />
      )}
      {showRatingModal && listing.seller && (
        <RatingModal
          listingId={listing.id}
          sellerId={listing.seller_id}
          sellerName={sellerName}
          onClose={() => setShowRatingModal(false)}
          onSubmitted={() => setAlreadyRated(true)}
        />
      )}

      {/* Lightbox: portálban, középen nyíló ablak (nem teljes képernyő),
          hogy az oldal filter-e ne tolja el és vezérlők mindig látszódjanak. */}
      {lightboxOpen && images.length > 0 && createPortal(
        <div className="fixed inset-0 z-[240] bg-black/80 flex items-center justify-center p-3 sm:p-6"
          role="dialog" aria-modal="true" aria-label="Képnézegető"
          onClick={() => { setLightboxOpen(false); setZoom(1); }}>
          <div className="relative flex w-full max-w-4xl max-h-[94dvh] flex-col overflow-hidden rounded-3xl bg-[#211d1a] shadow-2xl"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
              <span className="text-sm font-semibold" aria-live="polite">{lightboxIndex + 1} / {images.length}</span>
              <button type="button" aria-label="Képnézegető bezárása" className="w-11 h-11 shrink-0 bg-white/15 rounded-full flex items-center justify-center text-white hover:bg-white/25 active:scale-95 touch-manipulation transition"
                onClick={() => { setLightboxOpen(false); setZoom(1); }}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative w-full overflow-hidden touch-none"
              onWheel={lightboxWheel}
              onTouchStart={galleryTouchStart} onTouchMove={galleryTouchMove} onTouchEnd={(e) => galleryTouchEnd(e, true)}
              onDoubleClick={() => setZoom((z) => z > 1 ? 1 : 2)}>
              {images.map((src, i) => brokenImages.has(src) ? (
                <div key={src} className={i === lightboxIndex ? 'relative flex min-h-[240px] w-full flex-col items-center justify-center gap-3 bg-[#f7f1e7]' : 'hidden'}>
                  <PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" />
                  <span className="text-sm text-[#6b5f52]">Ez a kép nem tölthető be</span>
                </div>
              ) : (
                <img key={src} src={getOptimizedImageUrl(src,1920)} srcSet={getImageSrcSet(src,[960,1440,1920])} sizes="(max-width: 896px) 95vw, 896px" alt={listing?.title}
                  onError={(e) => imageFallback(e, src)}
                  className={`object-contain transition-opacity duration-300 ${i === lightboxIndex ? 'opacity-100 relative block w-full h-auto max-h-[calc(94dvh-8.5rem)]' : 'opacity-0 absolute inset-0 h-full w-full pointer-events-none'}`} style={i === lightboxIndex ? { transform: `scale(${zoom})` } : undefined} />
              ))}
              {images.length > 1 && (
                <>
                  <button type="button" aria-label="Előző kép" className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 w-12 h-12 bg-black/45 backdrop-blur rounded-full flex items-center justify-center text-white hover:bg-black/65 active:scale-95 touch-manipulation transition z-20"
                    onClick={(e) => { e.stopPropagation(); setZoom(1); setLightboxIndex((prev) => (prev - 1 + images.length) % images.length); }}>
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                  <button type="button" aria-label="Következő kép" className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 w-12 h-12 bg-black/45 backdrop-blur rounded-full flex items-center justify-center text-white hover:bg-black/65 active:scale-95 touch-manipulation transition z-20"
                    onClick={(e) => { e.stopPropagation(); setZoom(1); setLightboxIndex((prev) => (prev + 1) % images.length); }}>
                    <ChevronRight className="w-6 h-6" />
                  </button>
                </>
              )}
            </div>
            {images.length > 1 && (
              <div className="flex items-center justify-center gap-1 px-4 py-3">
                {images.map((_, i) => (
                  <button key={i} type="button" aria-label={`${i + 1}. kép`} aria-current={i === lightboxIndex}
                    onClick={(e) => { e.stopPropagation(); setZoom(1); setLightboxIndex(i); }}
                    className="flex h-11 w-11 items-center justify-center touch-manipulation">
                    <span className={`block h-2 w-2 rounded-full transition-colors ${i === lightboxIndex ? 'bg-white' : 'bg-white/30'}`} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}

      <Breadcrumb items={[
        { label: 'Főoldal', path: '/' },
        { label: 'Hirdetések', path: '/search' },
        { label: listing.title },
      ]} />

      {/* Sold / Ended banner: lezárt hirdetés nyilvánosan is megnyitható,
          de egyértelmű állapottal és letiltott akciókkal. */}
      {listing.status !== 'active' && (
        <div role="status" className={`rounded-2xl px-5 py-3 mb-4 flex items-center gap-3 border ${status.className}`}>
          <StatusIcon className="w-5 h-5 flex-shrink-0" />
          <p className="text-sm font-medium">
            {resolutionLabel
              ? `${resolutionLabel} — köszönjük, hogy jelezted. A siker 24 óráig látszik.`
              : closedListingBanner(listing.status)
                ?? (listing.status === 'deleted' ? 'Ez a hirdetés törölve lett.' : 'Ez a hirdetés már nem aktív.')}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
        {/* Images */}
        <div className="lg:col-span-3">
          <div className="relative aspect-[4/3] piac-bubble rounded-3xl overflow-hidden bg-[#f3e7cf] group/img touch-pan-y" onTouchStart={galleryTouchStart} onTouchEnd={(e) => galleryTouchEnd(e, false)}>
            {images.length > 0 ? (
              <>
                {images.map((src, i) => brokenImages.has(src) ? (
                  <div key={src} aria-hidden={i !== currentImage}
                    className={`absolute inset-0 flex h-full w-full flex-col items-center justify-center gap-3 bg-[#f7f1e7] transition-opacity duration-300 ${i === currentImage ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                    <PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" />
                    <span className="text-sm text-[#6b5f52]">Ez a kép nem tölthető be</span>
                  </div>
                ) : (
                  <img key={src} src={getOptimizedImageUrl(src,1440)} srcSet={getImageSrcSet(src,[720,1080,1440])} sizes="(max-width:1024px) 100vw, 60vw" alt={listing.title}
                    className={`absolute inset-0 w-full h-full object-cover cursor-zoom-in transition-opacity duration-300 ${i === currentImage ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
                    onError={(e) => imageFallback(e, src)}
                    onClick={() => openLightbox(currentImage)} />
                ))}
                <button type="button" aria-label="Kép nagyítása"
                  onClick={() => openLightbox(currentImage)}
                  className="absolute top-3 right-3 w-11 h-11 bg-black/55 backdrop-blur rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-black/70 active:scale-95 touch-manipulation transition z-20">
                  <ZoomIn className="w-4 h-4" />
                </button>
                {(listing.status === 'sold' || listing.status === 'ended') && (
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center pointer-events-none">
                    <span className="text-[#7a1f2b] font-bold text-3xl border-4 border-[#7a1f2b] px-6 py-3 rounded-2xl rotate-[-15deg] uppercase tracking-wider bg-[#fffdf8]/85">
                      {resolutionLabel ?? (listing.status === 'sold' ? 'Elkelt' : 'Lezárult')}
                    </span>
                  </div>
                )}
                {images.length > 1 && (
                  <>
                    <button type="button" aria-label="Előző kép" onClick={(e) => { e.stopPropagation(); setCurrentImage((prev) => (prev - 1 + images.length) % images.length); }}
                      className="absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 w-11 h-11 shrink-0 bg-black/55 backdrop-blur rounded-full flex items-center justify-center text-white shadow-lg hover:bg-black/75 active:scale-95 touch-manipulation transition z-20">
                      <ChevronLeft className="w-5 h-5 text-white" />
                    </button>
                    <button type="button" aria-label="Következő kép" onClick={(e) => { e.stopPropagation(); setCurrentImage((prev) => (prev + 1) % images.length); }}
                      className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 w-11 h-11 shrink-0 bg-black/55 backdrop-blur rounded-full flex items-center justify-center text-white shadow-lg hover:bg-black/75 active:scale-95 touch-manipulation transition z-20">
                      <ChevronRight className="w-5 h-5 text-white" />
                    </button>
                    <div aria-live="polite" className="absolute bottom-3 right-3 z-20 rounded-full bg-black/65 px-2.5 py-1 text-xs font-bold text-white">{currentImage + 1} / {images.length}</div>
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 flex z-10">
                      {images.map((_, i) => (
                        <button key={i} type="button" aria-label={`${i + 1}. kép`} aria-current={i === currentImage} onClick={() => setCurrentImage(i)}
                          className="flex h-11 min-w-[44px] items-center justify-center touch-manipulation">
                          <span className={`block h-2 rounded-full transition-all ${i === currentImage ? 'w-5 bg-[#7a1f2b] ring-2 ring-white' : 'w-2.5 bg-white ring-1 ring-[#7a1f2b]/70'}`} />
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
              <PageArtwork variant="marketplace" label={listing.title} />
            )}
          </div>
          {images.length > 1 && (
            <div className="flex gap-2 mt-3 overflow-x-auto pb-2">
              {images.map((url, i) => (
                <button key={i} type="button" aria-label={`${i + 1}. kép kiválasztása`} aria-current={i === currentImage}
                  onClick={() => { setCurrentImage(i); }}
                  onDoubleClick={() => openLightbox(i)}
                  className={`flex-shrink-0 w-16 h-16 rounded-xl overflow-hidden transition-all hover:opacity-90 ${i === currentImage ? 'ring-2 ring-[#7a1f2b] ring-offset-2 ring-offset-[#f7f1e7]' : 'ring-1 ring-[#d8c9ae]'}`}>
                  {brokenImages.has(url)
                    ? <span className="flex h-full w-full items-center justify-center bg-[#f7f1e7]"><PiacLogo variant="icon" alt="" className="h-8 w-8 rounded-lg object-cover" /></span>
                    : <img src={getOptimizedImageUrl(url,240)} srcSet={getImageSrcSet(url,[160,240])} sizes="64px" alt="" className="w-full h-full object-cover" onError={(e) => imageFallback(e, url)} />}
                </button>
              ))}
              <button type="button" aria-label="Kép nagyítása"
                onClick={() => openLightbox(currentImage)}
                className="flex-shrink-0 w-16 h-16 rounded-xl piac-bubble flex items-center justify-center text-[#7a1f2b] hover:text-[#5f1620] transition-colors border border-[#d8c9ae]">
                <ZoomIn className="w-5 h-5" />
              </button>
            </div>
          )}

          {/* Video Player */}
          {listing.video_url && (
            <div className="mt-4">
              <div className="flex items-center gap-2 mb-2">
                <Play className="w-4 h-4 text-[#7a1f2b]" />
                <span className="text-sm font-medium text-[#211d1a]">Videó</span>
              </div>
              <div className="relative rounded-2xl overflow-hidden piac-bubble">
                <video
                  src={listing.video_url}
                  controls
                  className="w-full rounded-2xl max-h-72 object-contain bg-[#f3e7cf]"
                  preload="metadata"
                />
              </div>
            </div>
          )}
        </div>

        {/* Details */}
        <div className="lg:col-span-2 space-y-4">
          <div className="piac-card rounded-3xl p-6">
            <div className="flex items-start justify-between gap-3 mb-1">
              <h1 className="text-2xl font-bold leading-snug break-words min-w-0">{listing.title}</h1>
              <span className={`flex-shrink-0 flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-xl ${status.className}`}>
                <StatusIcon className="w-3 h-3" />{status.label}
              </span>
            </div>
            <div className="flex items-center gap-3 mt-2 flex-wrap">
              <p className="text-3xl font-bold text-[#7a1f2b]">{isCommunityType(listing.listing_type) ? communityPriceLabel(listing.listing_type, listing.price, formatPrice) : formatPrice(listing.price)}</p>
              {listing.negotiable && (
                <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[#8a5a00] text-xs font-semibold">
                  <Handshake className="w-3.5 h-3.5" />Alkuképes
                </span>
              )}
            </div>

            {priceHistory?.isDrop && (
              <div className="mt-2 text-sm">
                <span className="font-bold text-[#7a1f2b]">Árcsökkenés: {formatPrice(priceHistory.dropAmount)} ({priceHistory.dropPercent}%)</span>
                <span className="text-[#6b5f52]"> · korábban {formatPrice(priceHistory.originalPrice)}</span>
                <span className="block text-xs text-[#6b5f52] mt-0.5">
                  Ártörténet: {priceHistory.points.map((pt) => `${new Date(pt.created_at).toLocaleDateString('hu-HU')} ${formatPrice(pt.price)}`).join(' → ')}
                </span>
              </div>
            )}
            <div className="flex flex-wrap gap-2 mt-4 text-sm">
              {listing.condition && (
                <span className="flex items-center gap-1.5 piac-pill px-3 py-1.5 rounded-xl text-[#211d1a]">
                  <Tag className="w-3.5 h-3.5" />{conditionLabels[listing.condition] || listing.condition}
                </span>
              )}
              {pickup && (
                <span className="flex items-center gap-1.5 piac-pill px-3 py-1.5 rounded-xl text-[#211d1a]">
                  <MapPin className="w-3.5 h-3.5" />{pickup.settlement}{pickup.distanceLabel ? ` · ${pickup.distanceLabel}` : ''}
                </span>
              )}
              <span className="flex items-center gap-1.5 piac-pill px-3 py-1.5 rounded-xl text-[#211d1a]">
                <Clock className="w-3.5 h-3.5" />{formatRelativeTime(listing.created_at)}
              </span>
              <span className="flex items-center gap-1.5 piac-pill px-3 py-1.5 rounded-xl text-[#211d1a]">
                <Shield className="w-3.5 h-3.5" />{`${listing.views ?? 0} megtekintés`}
              </span>
            </div>


            {/* Description: korán, cím/ár/fő adatok után, hogy ne kelljen sokat görgetni */}
            <section aria-label="Leírás" className="mt-5 border-t border-white/5 pt-4">
              <h2 className="font-semibold text-[#211d1a] mb-2">Leírás</h2>
              <p className={`text-[#6b5f52] whitespace-pre-wrap leading-relaxed text-sm ${!descExpanded && (listing.description?.length ?? 0) > 280 ? 'line-clamp-4' : ''}`}>
                {listing.description || 'Nincs leírás'}
              </p>
              {(listing.description?.length ?? 0) > 280 && (
                <button type="button" onClick={() => setDescExpanded((v) => !v)} aria-expanded={descExpanded}
                  className="mt-2 min-h-[44px] text-sm font-semibold text-[#7a1f2b] hover:underline">
                  {descExpanded ? 'Kevesebb' : 'Tovább olvasom'}
                </button>
              )}
            </section>

            {(eventLabel || listing.event_place || urgencyLabel) && (
              <div className="mt-4 rounded-2xl p-4" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
                {urgencyLabel && <p className="font-bold text-[#7a1f2b]">{urgencyLabel}</p>}
                {eventLabel && <p className="font-semibold text-[#211d1a]">{eventLabel}</p>}
                {listing.event_place && <p className="mt-1 text-sm text-[#6b5f52]">Helyszín: {listing.event_place}</p>}
                {listing.listing_type === 'event' && listing.status === 'active' && !isOwner && (
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button type="button" onClick={toggleAttendance} disabled={attendanceBusy}
                      aria-pressed={attendance?.attending === true}
                      className="min-h-[44px] rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                      style={{ background: attendance?.attending ? '#5f1620' : '#7a1f2b' }}>
                      {attendanceBusy ? 'Mentés…' : attendance?.attending ? 'Ott leszek ✓ (visszavonás)' : 'Ott leszek'}
                    </button>
                    <span role={attendanceError && !attendance ? 'alert' : undefined} className="text-sm font-semibold text-[#6b5f52]">
                      {attendance ? `${attendance.count} ember jelezte, hogy ott lesz`
                        : attendanceError ? 'A résztvevők száma most nem tölthető be.'
                        : 'Résztvevők betöltése…'}
                    </span>
                  </div>
                )}
                {listing.listing_type === 'event' && isOwner && attendance && (
                  <p className="mt-2 text-sm font-semibold text-[#6b5f52]">{attendance.count} ember jelezte, hogy ott lesz</p>
                )}
                {listing.listing_type === 'event' && isOwner && !attendance && attendanceError && (
                  <p role="alert" className="mt-2 text-sm font-semibold text-[#6b5f52]">A résztvevők száma most nem tölthető be.</p>
                )}
              </div>
            )}

            {new URLSearchParams(search).get('share') === '1' && isOwner && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
                <p className="text-sm font-semibold text-[#211d1a]">
                  Hirdetésed megjelent! Megosztod Facebook csoportba is?
                  <span className="block text-xs font-normal text-[#6b5f52]">Így többen látják, és a PiacPrót is hirdeted vele.</span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <ShareButton target={{
                    path: `/listing/${listing.id}`,
                    title: listing.title,
                    text: `${listing.title}${listing.price ? ` – ${formatPrice(listing.price)}` : ''}${pickup ? ` (${pickup.settlement})` : ''}`,
                  }} />
                  <button type="button" onClick={() => navigate(`/listing/${listing.id}`)}
                    className="min-h-[44px] px-4 rounded-xl piac-pill text-sm font-semibold">
                    Most kihagyom
                  </button>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <FlowInfoBar variant="listing" />
            <div className="flex gap-2 mt-3 flex-wrap">
              {canBuy && (
                <button onClick={() => navigate(`/checkout/${listing.id}`)}
                  className="flex items-center gap-2 px-5 py-3 bg-[#7a1f2b]/20 border border-[#7a1f2b]/30 text-[#7a1f2b] font-semibold rounded-xl transition-all hover:scale-[1.02]">
                  <MessageCircle className="w-4 h-4" />Átvétel egyeztetése
                </button>
              )}
              {!isOwner && listing.status === 'active' && user && (
                <button onClick={startConversation} disabled={convBusy}
                  className="flex items-center gap-2 px-4 py-3 piac-pill text-[#211d1a] rounded-xl transition-all hover:bg-white/10 disabled:opacity-60">
                  <MessageCircle className="w-4 h-4" />{convBusy ? 'Megnyitás…' : 'Üzenet írása'}
                </button>
              )}
              {!isOwner && listing.status === 'active' && !user && (
                <button onClick={() => navigate(`/login?next=${encodeURIComponent(`/listing/${listing.id}`)}`)}
                  className="flex items-center gap-2 px-5 py-3 bg-[#7a1f2b]/20 border border-[#7a1f2b]/30 text-[#7a1f2b] font-semibold rounded-xl transition-all hover:scale-[1.02]">
                  <MessageCircle className="w-4 h-4" />Üzenet az eladónak
                </button>
              )}
              <button onClick={toggleFavorite} disabled={favBusy || !canToggleFavorite(listing.status, isOwner, isFavorited)}
                title={!canToggleFavorite(listing.status, isOwner, isFavorited) && !isOwner ? 'Lezárt hirdetés már nem menthető kedvencnek' : undefined}
                aria-label={isFavorited ? 'Eltávolítás a kedvencekből' : 'Mentés a kedvencekhez'} aria-pressed={isFavorited}
                className={`flex items-center gap-2 px-4 py-3 rounded-xl font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed ${isFavorited ? 'bg-[#7a1f2b] text-white border border-[#7a1f2b]' : 'piac-pill text-[#211d1a]'}`}>
                <Heart className={`w-4 h-4 ${isFavorited ? 'fill-white' : ''}`} />{isFavorited ? 'Mentve' : 'Kedvenc'}
              </button>
              <ShareButton target={{
                path: `/listing/${listing.id}`,
                title: listing.title,
                text: `${listing.title}${listing.price ? ` – ${formatPrice(listing.price)}` : ''}${pickup ? ` (${pickup.settlement})` : ''}`,
              }} />
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => setShowReport(true)}
                  aria-label="Hirdetés jelentése"
                  className="flex items-center gap-2 px-4 py-3 piac-pill rounded-xl text-[#6b5f52] hover:text-[#211d1a] text-sm transition-colors"
                >
                  <Flag className="w-4 h-4" />Jelentés
                </button>
              )}
            </div>

            {showPriceAlert && (
              <div className="mt-4 rounded-2xl p-4" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
                <p className="flex items-center gap-2 text-sm font-bold" style={{ color: '#7a1f2b' }}>
                  <BellRing className="h-4 w-4" aria-hidden="true" /> Árfigyelés
                </p>
                <p className="mt-1 text-sm" style={{ color: '#6b5f52' }}>
                  {priceAlert
                    ? `${priceAlert.active ? 'Aktív figyelés' : 'Szünetelő figyelés'}: jelezzük a felületen, ha az ár ${formatPrice(priceAlert.targetPrice)} alá megy.`
                    : 'Jelezzük a felületen, ha az ár a célárad alá megy. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.'}
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div className="min-w-[9rem] flex-1">
                    <label htmlFor="listing-target-price" className="mb-1 block text-xs font-semibold" style={{ color: '#6b5f52' }}>
                      Célár (Ft)
                    </label>
                    <input
                      id="listing-target-price"
                      type="number"
                      min="1"
                      inputMode="numeric"
                      value={targetPriceInput}
                      onChange={(e) => setTargetPriceInput(e.target.value)}
                      aria-describedby={priceAlertMessage ? 'listing-price-alert-message' : undefined}
                      className="min-h-11 w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                      style={{ background: '#fffdf8', border: '1px solid #e3d5bd', color: '#211d1a' }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSavePriceAlert}
                    disabled={priceAlertBusy}
                    className="min-h-11 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                    style={{ background: '#7a1f2b' }}
                  >
                    {priceAlert ? 'Célár frissítése' : 'Figyelés beállítása'}
                  </button>
                  {priceAlert && (
                    <>
                      <button
                        type="button"
                        onClick={handleTogglePriceAlert}
                        disabled={priceAlertBusy}
                        aria-pressed={!priceAlert.active}
                        aria-label={`Árfigyelés ${priceAlert.active ? 'szüneteltetése' : 'folytatása'}`}
                        className="flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold disabled:opacity-60"
                        style={{ background: '#fffdf8', border: '1px solid #e3d5bd', color: '#7a1f2b' }}
                      >
                        {priceAlert.active
                          ? <><Pause className="h-4 w-4" aria-hidden="true" /> Szünet</>
                          : <><Play className="h-4 w-4" aria-hidden="true" /> Folytatás</>}
                      </button>
                      <button
                        type="button"
                        onClick={handleRemovePriceAlert}
                        disabled={priceAlertBusy}
                        aria-label="Árfigyelés törlése"
                        className="flex min-h-11 min-w-11 items-center justify-center rounded-xl px-3 py-2.5 disabled:opacity-60"
                        style={{ background: '#fffdf8', border: '1px solid #e3d5bd', color: '#7a1f2b' }}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
                {priceAlertMessage && (
                  <p id="listing-price-alert-message" role="status" className="mt-2 text-sm font-medium" style={{ color: '#5f1620' }}>
                    {priceAlertMessage}
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 rounded-2xl border border-[#7a1f2b]/25 bg-[#7a1f2b]/5 p-4 text-sm text-[#211d1a]">
              <p className="font-bold text-[#7a1f2b]">Biztonságos átvétel{pickup ? ` · ${pickup.settlement}` : ''}</p>
              {pickup && (
                <div aria-hidden="true" className="relative mt-3 h-24 overflow-hidden rounded-2xl" style={{ background: 'linear-gradient(135deg,#f7f1e7,#efe3cf)' }}>
                  <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-dashed border-[#7a1f2b]/50 bg-[#7a1f2b]/10">
                    <MapPin className="h-6 w-6 text-[#7a1f2b]" />
                  </span>
                  <span className="absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#fffdf8] px-2.5 py-0.5 text-xs font-bold text-[#211d1a]">
                    {pickup.settlement}{pickup.distanceLabel ? ` · ${pickup.distanceLabel}` : ''}
                  </span>
                </div>
              )}
              <p className="mt-2">Pontos címet sosem mutatunk, csak települést{pickup?.distanceLabel ? ' és távolságot' : ''}. Találkozz nyilvános helyen, nézd meg a terméket fizetés előtt, és ne utalj előre ismeretlennek.</p>
            </div>
            {/* Owner controls */}
            {isOwner && (
              <div className="mt-4 pt-4 border-t border-white/5 space-y-2">
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => navigate(`/edit-listing/${listing.id}`)}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 piac-pill text-[#211d1a] rounded-xl hover:bg-white/10 transition-colors text-sm font-medium">
                    <Pencil className="w-4 h-4" />Szerkesztés
                  </button>
                  {!deleteConfirm ? (
                    <button onClick={() => setDeleteConfirm(true)}
                      className="flex items-center justify-center gap-2 px-4 py-2.5 bg-red-500/10 border border-red-500/20 text-[#b42318] rounded-xl hover:bg-red-500/20 transition-colors text-sm font-medium">
                      <Trash2 className="w-4 h-4" />Törlés
                    </button>
                  ) : (
                    <div className="flex gap-1.5">
                      <button onClick={deleteListing} disabled={deleting}
                        className="px-3 py-2.5 bg-red-500/20 border border-red-500/30 text-[#b42318] rounded-xl text-xs font-medium hover:bg-red-500/30 transition-colors">
                        {deleting ? 'Törlés…' : 'Igen, törlöm'}
                      </button>
                      <button onClick={() => setDeleteConfirm(false)}
                        className="px-3 py-2.5 piac-pill text-[#6b5f52] rounded-xl text-xs hover:text-[#211d1a] transition-colors">
                        Mégse
                      </button>
                    </div>
                  )}
                  {listing.status === 'active' && isCommunityType(listing.listing_type) && (
                    <button type="button" onClick={closeCommunityListing} disabled={communityCloseBusy}
                      className="flex min-h-[44px] items-center justify-center gap-1.5 px-3 py-2.5 bg-[#7a1f2b] text-white rounded-xl text-sm font-bold disabled:opacity-60">
                      <CheckCircle className="w-4 h-4" />
                      {communityCloseBusy ? 'Lezárás…' : communityCloseAction(listing.listing_type)?.button}
                    </button>
                  )}
                  {listing.status === 'active' && listing.listing_type !== 'auction' && !isCommunityType(listing.listing_type) && (
                    <button onClick={async () => {
                      let soldRows: { id: string }[] | null = null;
                      let error: { message?: string } | null = null;
                      try {
                        ({ data: soldRows, error } = await supabase.from('listings').update({ status: 'sold', sold_at: new Date().toISOString() }).eq('id', listing.id).eq('seller_id', user!.id).select('id'));
                      } catch {
                        error = { message: 'network' };
                      }
                      if (error || !soldRows?.length) { showToast('error', 'Hiba', 'Az elkeltként jelölés nem történt meg. Kérjük, próbáld újra.'); return; }
                      setListing((p) => p ? { ...p, status: 'sold' } : p);
                    }}
                      className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] rounded-xl text-sm font-medium hover:bg-[#7a1f2b]/20 transition-colors">
                      <Star className="w-4 h-4" />Elkeltként jelölöm
                    </button>
                  )}
                </div>
                {listing.status === 'active' && listing.listing_type !== 'auction' && (
                  <div>
                    <button onClick={bumpListing} disabled={bumping}
                      className="w-full flex items-center justify-center gap-2 py-2.5 bg-amber-500/10 border border-amber-500/20 text-[#8a5a00] rounded-xl hover:bg-amber-500/20 transition-colors text-sm font-medium disabled:opacity-60">
                      <RefreshCw className={`w-4 h-4 ${bumping ? 'animate-spin' : ''}`} />
                      {bumping ? 'Frissítés…' : 'Hirdetés frissítése (naponta egyszer)'}
                    </button>
                    {bumpMessage && (
                      <p className="text-xs text-center mt-1.5 text-[#8a5a00]/80">{bumpMessage}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Rating button for buyer on sold listing */}
            {!isOwner && listing.status === 'sold' && user && listing.seller && (
              <div className="mt-4 pt-4 border-t border-white/5">
                {alreadyRated ? (
                  <div className="flex items-center gap-2 text-sm text-[#6b5f52] justify-center py-2">
                    <CheckCircle className="w-4 h-4 text-[#7a1f2b]" />
                    Már értékelted ezt az eladót
                  </div>
                ) : (
                  <button onClick={() => setShowRatingModal(true)}
                    className="w-full flex items-center justify-center gap-2 py-2.5 bg-amber-500/10 border border-amber-500/20 text-[#8a5a00] rounded-xl hover:bg-amber-500/20 transition-colors text-sm font-medium">
                    <Star className="w-4 h-4" />Értékelem az eladót
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Seller Info */}
          {listing.seller && (
            <div className="piac-card rounded-3xl p-6">
              <h3 className="font-semibold text-[#211d1a] mb-3">Eladó</h3>
              <button onClick={() => navigate(`/profile/${listing.seller!.id}`)}
                className="flex items-center gap-3 piac-pill p-3 rounded-xl transition-colors w-full hover:bg-white/10 mb-3">
                <div className="relative">
                  <Avatar src={listing.seller.avatar_url} name={listing.seller.full_name || listing.seller.username} size="lg" rounded="2xl" />
                  {(() => {
                    const status = getOnlineStatus(listing.seller.last_seen);
                    return (
                      <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#050507] ${
                        status === 'online' ? 'bg-[#7a1f2b]' :
                        status === 'recently' ? 'bg-amber-400' : 'bg-[#b7a582]'
                      }`} />
                    );
                  })()}
                </div>
                <div className="text-left flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="font-medium text-[#211d1a] [overflow-wrap:anywhere]">
                      {listing.seller.full_name || listing.seller.username || 'Felhasználó'}
                    </p>
                    {listing.seller.verified && (
                      <ShieldCheck className="w-3.5 h-3.5 text-[#7a1f2b] flex-shrink-0" />
                    )}
                    <RankBadge rank={resolveRank(listing.seller)} size="xs" />
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <p className={`text-xs ${
                      getOnlineStatus(listing.seller.last_seen) === 'online' ? 'text-[#7a1f2b]' :
                      getOnlineStatus(listing.seller.last_seen) === 'recently' ? 'text-[#8a5a00]' : 'text-[#6b5f52]'
                    }`}>
                      {getOnlineLabel(listing.seller.last_seen)}
                    </p>
                    {(listing.seller.avg_rating ?? 0) > 0 && (
                      <span className="flex items-center gap-0.5 text-xs text-[#8a5a00]">
                        <Star className="w-3 h-3 fill-amber-400" />
                        {(listing.seller.avg_rating ?? 0).toFixed(1)}
                        <span className="text-[#5c5145]">({listing.seller.total_reviews ?? 0})</span>
                      </span>
                    )}
                  </div>
                </div>
              </button>
              {sellerBadge && <BadgeDisplay badge={sellerBadge} />}
              <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                <div className="piac-pill rounded-xl px-3 py-2.5">
                  <p className="text-base font-bold text-[#211d1a]">{sellerStats?.successful_sales ?? listing.seller.total_sales ?? 0}</p>
                  <p className="text-xs text-[#6b5f52]">sikeres eladás</p>
                </div>
                <div className="piac-pill rounded-xl px-3 py-2.5">
                  <p className="text-sm font-bold text-[#211d1a]">{responseTimeLabel(sellerStats?.median_minutes, listing.seller.response_speed)}</p>
                  <p className="text-xs text-[#6b5f52]">válaszidő{sellerStats?.answered_count ? ` · ${sellerStats.answered_count} válasz alapján` : ''}</p>
                </div>
              </div>
            </div>
          )}

          {/* Contact Info: lezárt hirdetésnél nem mutatjuk (tulajdonosnak igen) */}
          {shouldShowListingContact(listing.status, isOwner) && (listing.phone || listing.contact_email || listing.has_phone || listing.has_email) && (
            <div className="piac-card rounded-3xl p-6">
              <h3 className="font-semibold text-[#211d1a] mb-3">Elérhetőség</h3>
              {user ? (
                <div className="space-y-2">
                  {listing.phone && (
                    <a href={`tel:${listing.phone}`}
                      className="flex min-h-[44px] items-center gap-3 piac-pill p-3 rounded-xl text-[#211d1a] hover:text-[#7a1f2b] transition-colors">
                      <div className="w-10 h-10 shrink-0 piac-bubble rounded-full flex items-center justify-center">
                        <Phone className="w-4 h-4 text-[#7a1f2b]" />
                      </div>
                      <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{listing.phone}</span>
                    </a>
                  )}
                  {listing.contact_email && (
                    <a href={`mailto:${listing.contact_email}`}
                      className="flex min-h-[44px] items-center gap-3 piac-pill p-3 rounded-xl text-[#211d1a] hover:text-[#7a1f2b] transition-colors">
                      <div className="w-10 h-10 shrink-0 piac-bubble rounded-full flex items-center justify-center">
                        <Mail className="w-4 h-4 text-[#7a1f2b]" />
                      </div>
                      <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{listing.contact_email}</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {(listing.phone || listing.has_phone) && (
                    <div className="flex items-center gap-3 piac-pill p-3 rounded-xl">
                      <div className="w-10 h-10 piac-bubble rounded-full flex items-center justify-center">
                        <Phone className="w-4 h-4 text-[#5c5145]" />
                      </div>
                      <span className="text-sm text-[#5c5145]">Telefonszám bejelentkezés után látható</span>
                    </div>
                  )}
                  {(listing.contact_email || listing.has_email) && (
                    <div className="flex items-center gap-3 piac-pill p-3 rounded-xl">
                      <div className="w-10 h-10 piac-bubble rounded-full flex items-center justify-center">
                        <Mail className="w-4 h-4 text-[#5c5145]" />
                      </div>
                      <span className="text-sm text-[#5c5145]">E-mail-cím bejelentkezés után látható</span>
                    </div>
                  )}
                  <button onClick={() => navigate(`/login?next=${encodeURIComponent(`/listing/${listing.id}`)}`)}
                    className="w-full mt-1 py-2.5 text-sm text-[#7a1f2b] hover:text-[#7a1f2b] transition-colors text-center font-medium">
                    Bejelentkezés az elérhetőség megtekintéséhez
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
