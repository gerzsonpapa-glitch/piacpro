import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { PUBLIC_AUCTION_COLUMNS, PUBLIC_LISTING_COLUMNS } from '../lib/listingColumns';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Listing, AuctionBid, AuctionState } from '../lib/types';
import { auctionFromListing, formatPrice, formatRelativeTime, getOnlineStatus, getOnlineLabel, normalizeListingAuction , normalizeGalleryImages } from '../lib/utils';
import { deliveryLabel, deliverySummary, isPersonalOnly, DELIVERY_CLARIFICATION_SHORT } from '../lib/deliveryOptions';
import { runResilient, CORE_AUCTION_COLUMNS, CORE_LISTING_DETAIL_COLUMNS, CORE_PROFILE_COLUMNS, MINIMAL_AUCTION_COLUMNS, MINIMAL_LISTING_DETAIL_COLUMNS } from '../lib/resilientQuery';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import ReportModal from '../components/ReportModal';
import { resolveConversationOpenUrl } from '../lib/conversations';
import {
  Gavel, Timer, TrendingUp, MapPin, ArrowLeft, Truck,
  ChevronLeft, ChevronRight, Crown, AlertCircle, Tag, Clock,
  CheckCircle, XCircle, Zap, Flag, RefreshCw, Undo2, ShieldCheck, MessageCircle, Star
} from 'lucide-react';
import Avatar from '../components/Avatar';
import RankBadge from '../components/RankBadge';
import { resolveRank } from '../lib/rank';
import { useSEO } from '../lib/seo';
import ShareButton from '../components/ShareButton';
import PiacLogo from '../components/PiacLogo';
import { closedListingBanner, sanitizeListingContact } from '../lib/listingVisibility';
import { isAuctionTimerExpired } from '../lib/closedVisibility';
import { countListingView } from '../lib/listingViews';
import PageArtwork from '../components/PageArtwork';
import { DEFAULT_ARTWORK, isLegacyZoneImage } from '../lib/defaultArtwork';


function Countdown({ endsAt, timerStarted, extensionCount }: { endsAt: string; timerStarted: boolean; extensionCount: number }) {
  const calc = useCallback(() => {
    if (!timerStarted) return { h: 0, m: 0, s: 0, done: false, waiting: true, lastTwo: false };
    const diff = new Date(endsAt).getTime() - Date.now();
    if (diff <= 0) return { h: 0, m: 0, s: 0, done: true, waiting: false, lastTwo: false };
    return {
      h: Math.floor(diff / 3600000),
      m: Math.floor((diff % 3600000) / 60000),
      s: Math.floor((diff % 60000) / 1000),
      done: false, waiting: false,
      lastTwo: diff <= 2 * 60 * 1000,
    };
  }, [endsAt, timerStarted]);

  const [time, setTime] = useState(calc);
  useEffect(() => {
    const id = setInterval(() => setTime(calc()), 1000);
    return () => clearInterval(id);
  }, [calc]);

  if (time.waiting) return (
    <div className="flex items-center gap-2 text-[#6b5f52] text-sm">
      <Clock className="w-4 h-4 flex-shrink-0" />
      <span>Az első licit indítja el az időzítőt</span>
    </div>
  );
  if (time.done) return (
    <div className="flex items-center gap-2 text-[#b42318] font-semibold">
      <XCircle className="w-4 h-4" /><span>Lejárt</span>
    </div>
  );
  return (
    <div>
      <div className={`flex items-center gap-2 ${time.lastTwo ? 'text-[#b42318]' : 'text-[#8a5a00]'}`}>
        <Timer className={`w-4 h-4 ${time.lastTwo ? 'animate-pulse' : ''}`} />
        <span className="font-mono text-2xl font-bold tracking-tight">
          {String(time.h).padStart(2, '0')}:{String(time.m).padStart(2, '0')}:{String(time.s).padStart(2, '0')}
        </span>
      </div>
      {time.lastTwo && (
        <p className="text-xs text-[#b42318]/80 mt-1 flex items-center gap-1">
          <Zap className="w-3 h-3" />
          Utolsó 2 perc! Új licit esetén a határidő 2 perccel hosszabbodik.
          {extensionCount > 0 && ` (${extensionCount}× hosszabbítva)`}
        </p>
      )}
    </div>
  );
}

function UndoTimer({ seconds, onUndo }: { seconds: number; onUndo: () => void }) {
  const [left, setLeft] = useState(seconds);
  const counting = left > 0;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setLeft((p) => p - 1), 1000);
    return () => clearInterval(id);
  }, [counting]);
  if (left <= 0) return null;
  return (
    <div className="flex items-center justify-between bg-amber-500/10 border border-amber-500/25 text-[#8a5a00] px-4 py-3 rounded-2xl">
      <div className="flex items-center gap-2 text-sm">
        <Undo2 className="w-4 h-4" />
        <span>Visszavonható: <strong>{left}s</strong></span>
      </div>
      <button onClick={onUndo}
        className="min-h-[44px] text-xs bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-[#8a5a00] px-3 py-1.5 rounded-xl font-medium transition-colors">
        Visszavon
      </button>
    </div>
  );
}

const conditionLabels: Record<string, string> = {
  new: 'Új', 'like-new': 'Újszerű', used: 'Használt', fair: 'Közepes', poor: 'Rossz',
};

const statusConfig = {
  active: { label: 'Aktív', cls: 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b]', icon: CheckCircle },
  ended: { label: 'Lezárult', cls: 'bg-[#d8c8ab]/15 border border-[#d8c8ab]/30 text-[#6b5f52]', icon: XCircle },
  sold: { label: 'Elkelt', cls: 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b]', icon: CheckCircle },
  cancelled: { label: 'Visszavont', cls: 'bg-red-500/15 border border-red-500/30 text-[#b42318]', icon: XCircle },
};

const UNDO_WINDOW_SECONDS = 60;

function isMissingAuctionRpc(error: { code?: string; message?: string } | null | undefined): boolean {
  const text = `${error?.code ?? ''} ${error?.message ?? ''}`;
  return /PGRST202|42883|could not find the function|function .* does not exist/i.test(text);
}

export default function AuctionDetailPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useNotification();
  const { params, navigate, goBack } = useRouter();
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const auctionMissing = !loading && (!listing || !listing.auction || listing.status === 'deleted');

  useSEO({
    title: listing && !auctionMissing ? `Licit: ${listing.title}` : auctionMissing ? 'Az aukció nem található' : 'Licit',
    noindex: auctionMissing,
    description: listing
      ? `Licitálj most! ${listing.title} – jelenlegi ár: ${listing.auction?.current_price ? new Intl.NumberFormat('hu-HU').format(listing.auction.current_price) + ' Ft' : 'még nincs ajánlat'} | PiacPro Aukciók`
      : undefined,
    image: listing?.images?.find((url) => !isLegacyZoneImage(url)) || DEFAULT_ARTWORK.auction,
    path: `/auction/${params.id}`,
    type: 'product',
  });
  const [bids, setBids] = useState<AuctionBid[]>([]);
  const [bidAmount, setBidAmount] = useState('');
  const [bidError, setBidError] = useState('');
  const [bidLoading, setBidLoading] = useState(false);
  const [currentImage, setCurrentImage] = useState(0);
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
  const [bidsError, setBidsError] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [undoBid, setUndoBid] = useState<{ auctionId: string; placedAt: number } | null>(null);
  const [undoLoading, setUndoLoading] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [auctionState, setAuctionState] = useState<AuctionState | null>(null);
  const [auctionStateMissing, setAuctionStateMissing] = useState(false);
  const [reviews, setReviews] = useState<Array<{ id: string; reviewer_id: string; reviewed_id: string; score: number; comment: string; created_at: string; reviewerName: string }>>([]);
  const [reviewScore, setReviewScore] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [fulfillmentBusy, setFulfillmentBusy] = useState(false);
  const [auctionStateError, setAuctionStateError] = useState(false);
  const [reviewsError, setReviewsError] = useState(false);
  // Szerkesztés alatt a 10 mp-es poll nem írhatja felül az értékelést.
  const reviewDirtyRef = useRef(false);
  const [relistBusy, setRelistBusy] = useState(false);

  const prevLeadingRef = useRef<boolean | null>(null);
  const winnerToastRef = useRef<string | null>(null);
  const listingRef = useRef<Listing | null>(null);
  const viewCountedRef = useRef(new Set<string>());
  listingRef.current = listing;

  const id = params.id;

  const fetchListing = useCallback(async () => {
    try {
    // Ellenálló lekérdezés: egyetlen hiányzó/nem engedélyezett oszlop
    // vagy join-hiba ne adjon „nem található”-t (a lista már így működik).
    const loadByListingId = async (listingId: string) => {
      const result = await runResilient(
        (select) => supabase.from('listings').select(select).eq('id', listingId).maybeSingle(),
        `${PUBLIC_LISTING_COLUMNS}, seller:profiles(${PUBLIC_PROFILE_COLUMNS}), auction:auctions(${PUBLIC_AUCTION_COLUMNS})`,
        `${CORE_LISTING_DETAIL_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS}), auction:auctions(${CORE_AUCTION_COLUMNS})`,
        MINIMAL_LISTING_DETAIL_COLUMNS,
      );
      return result;
    };
    let { data, error } = await loadByListingId(id);
    if (!data && !error) {
      // Az URL aukció-azonosítót is hordozhat (admin/külső link):
      // ilyenkor az auctions sor listing_id-je adja a hirdetést.
      const { data: auctionRow } = await supabase
        .from('auctions').select('listing_id').eq('id', id).maybeSingle();
      if (auctionRow?.listing_id) {
        ({ data, error } = await loadByListingId(auctionRow.listing_id as string));
      }
    }
    let listingData = data as (Listing & { auction?: unknown }) | null;
    if (listingData && !listingData.auction) {
      // A beágyazott auctions üres lehet, ha az auctions tábla
      // nyilvánosan nem olvasható (adminban látszik, itt nem):
      // külön lekérdezés, végső esetben áthidaló megjelenítés a
      // nyilvános hirdetésből, licitálás nélkül.
      const auctionResult = await runResilient(
        (select) => supabase.from('auctions').select(select).eq('listing_id', listingData!.id).maybeSingle(),
        PUBLIC_AUCTION_COLUMNS, CORE_AUCTION_COLUMNS, MINIMAL_AUCTION_COLUMNS,
      );
      if (!auctionResult.error && auctionResult.data) {
        listingData = { ...listingData, auction: auctionResult.data };
      } else if (listingData.listing_type === 'auction' && listingData.status !== 'deleted') {
        listingData = auctionFromListing(listingData as Listing);
      }
    }
    setLoadError(Boolean(error) && !listingData);
    if (listingData) {
      // Lezárt aukciónál a kapcsolattartási adat nem kerül a felületre;
      // a nyertes–eladó üzenet a felületen belül marad (20261217210000).
      setListing(normalizeListingAuction(sanitizeListingContact(listingData, user?.id) as unknown as Listing));
      const viewKey = `${user?.id ?? 'anon'}:${listingData.id}`;
      if (listingData.status === 'active' && !viewCountedRef.current.has(viewKey)) {
        viewCountedRef.current.add(viewKey);
        // Nézőnként/naponta egyszer (listingViews.ts); saját aukciót a
        // szerver sem számol.
        void countListingView(listingData.id, user?.id ?? 'anon').then((views) => { if (typeof views === 'number') setListing((prev) => prev && prev.id === listingData.id ? { ...prev, views } : prev); });
      }
    }
    } catch {
      setLoadError(true);
    }
    setLoading(false);
  }, [id, user?.id]);

  const fetchBids = useCallback(async (auctionId: string) => {
    try {
      const { data, error } = await supabase.rpc('get_auction_bids', { p_auction_id: auctionId });
      if (!error) {
        setBidsError(false);
        setBids(((data || []) as AuctionBid[]).map((bid) => ({
          ...bid,
          auction_id: auctionId,
          amount: Number(bid.amount),
        })));
        return;
      }
      if (!isMissingAuctionRpc(error)) {
        setBidsError(true);
        return;
      }
      // SQL előtt is anonim marad a történet: azonosítót és nevet nem kérünk.
      const fallback = await supabase
        .from('auction_bids')
        .select('id,auction_id,amount,created_at')
        .eq('auction_id', auctionId)
        .order('amount', { ascending: false })
        .limit(50);
      setBidsError(Boolean(fallback.error));
      setBids(((fallback.data || []) as AuctionBid[]).map((bid) => ({
        ...bid,
        amount: Number(bid.amount),
        bidder_initial: '•',
        is_me: false,
        is_auto: false,
      })));
    } catch {
      setBidsError(true);
    }
  }, []);

  const fetchAuctionState = useCallback(async (auctionId: string) => {
    try {
      const { data, error } = await supabase.rpc('get_auction_state', { p_auction_id: auctionId });
      if (error) {
        if (isMissingAuctionRpc(error)) {
          setAuctionStateMissing(true);
          setAuctionState(null);
        } else setAuctionStateError(true);
        return;
      }
      setAuctionStateMissing(false);
      setAuctionStateError(false);
      if (!data) { setAuctionState(null); return; }
      const state = data as AuctionState;
      setAuctionState({
        ...state,
        my_max: state.my_max === null ? null : Number(state.my_max),
        reserve_price: state.reserve_price === null ? null : Number(state.reserve_price),
      });
      if (state.my_review && !reviewDirtyRef.current) {
        setReviewScore(state.my_review.score);
        setReviewComment(state.my_review.comment || '');
      }
    } catch {
      setAuctionStateError(true);
    }
  }, []);

  const fetchReviews = useCallback(async (auctionId: string) => {
    try {
      const { data, error } = await supabase
        .from('auction_reviews')
        .select('id,reviewer_id,reviewed_id,score,comment,created_at')
        .eq('auction_id', auctionId)
        .order('created_at', { ascending: true });
      if (error) { setReviewsError(true); return; }
      setReviewsError(false);
      if (!data?.length) { setReviews([]); return; }
      const reviewerIds = [...new Set(data.map((r) => r.reviewer_id as string))];
      const { data: profiles } = await supabase
        .from('profiles').select('id,username,full_name').in('id', reviewerIds);
      const names = new Map(((profiles || []) as Array<{ id: string; username?: string; full_name?: string }>)
        .map((profile) => [profile.id, profile.full_name || profile.username || 'Felhasználó']));
      setReviews(data.map((review) => ({
        id: review.id as string,
        reviewer_id: review.reviewer_id as string,
        reviewed_id: review.reviewed_id as string,
        score: Number(review.score),
        comment: (review.comment as string) || '',
        created_at: review.created_at as string,
        reviewerName: names.get(review.reviewer_id as string) || 'Felhasználó',
      })));
    } catch {
      setReviewsError(true);
    }
  }, []);

  useEffect(() => { if (id) fetchListing(); }, [id, fetchListing]);
  useEffect(() => {
    if (!listing?.auction?.id) return;
    void fetchBids(listing.auction.id);
    void fetchAuctionState(listing.auction.id);
    void fetchReviews(listing.auction.id);
  }, [listing?.auction?.id, user?.id, fetchBids, fetchAuctionState, fetchReviews]);

  // Túllicitálás/nyerés jelzése jogosultságos állapotból. Realtime táblacsatornát
  // szándékosan nem használunk, mert annak payloadja licitáló-/nyertesazonosítót
  // adhatna ki; a 10 másodperces frissítés és az outbox értesítés ezt kiváltja.
  useEffect(() => {
    if (!auctionState || !user) return;
    if (prevLeadingRef.current === true && !auctionState.is_leading
      && listing?.auction?.status === 'active') {
      showToast('outbid', 'Túllicitáltak!', 'Emeld a maximumodat, ha vissza szeretnéd szerezni a vezetést.');
    }
    prevLeadingRef.current = auctionState.is_leading;
    if (auctionState.is_winner && listing?.auction?.status !== 'active'
      && winnerToastRef.current !== auctionState.auction_id) {
      winnerToastRef.current = auctionState.auction_id;
      showToast('winner', 'Gratulálunk! Te nyerted az aukciót!', `Záró ár: ${formatPrice(listing?.auction?.current_price ?? 0)}`, 10000);
    }
  }, [auctionState, user, listing?.auction?.status, listing?.auction?.current_price, showToast]);

  // Azonnali lezárás, ha lejárt (cron mellett)
  const auctionId = listing?.auction?.id;
  const auctionStatus = listing?.auction?.status;
  const auctionEndsAt = listing?.auction?.ends_at;
  const auctionTimerStarted = listing?.auction?.timer_started;
  useEffect(() => {
    if (!auctionId) return;
    // El nem indult időzítőnél az ends_at helykitöltő: nem jár le, nem zárjuk.
    if (auctionStatus !== 'active' || !isAuctionTimerExpired({ status: auctionStatus, ends_at: auctionEndsAt, timer_started: auctionTimerStarted })) return;
    void supabase.rpc('finalize_auction_if_expired', { p_auction_id: auctionId }).then(() => {
      void fetchListing();
      void fetchBids(auctionId);
      void fetchAuctionState(auctionId);
    });
  }, [
    auctionId,
    auctionStatus,
    auctionEndsAt,
    auctionTimerStarted,
    fetchListing,
    fetchBids,
    fetchAuctionState,
  ]);

  useEffect(() => {
    if (!listing?.auction?.id) return;
    const auctionId = listing.auction.id;
    const iv = setInterval(async () => {
      await fetchListing();
      await fetchBids(auctionId);
      await fetchAuctionState(auctionId);
    }, 10000);
    return () => clearInterval(iv);
  }, [listing?.auction?.id, fetchListing, fetchBids, fetchAuctionState]);

  // Auto-clear undo after window
  useEffect(() => {
    if (!undoBid) return;
    const remaining = UNDO_WINDOW_SECONDS * 1000 - (Date.now() - undoBid.placedAt);
    if (remaining <= 0) { setUndoBid(null); return; }
    const t = setTimeout(() => setUndoBid(null), remaining);
    return () => clearTimeout(t);
  }, [undoBid]);

  async function placeBid(amount: number) {
    if (!user) { navigate(`/login?next=${encodeURIComponent(`/auction/${id}`)}`); return; }
    if (!listing?.auction?.id || bidLoading) return;
    setBidError('');
    if (listing.seller_id === user.id) { setBidError('Saját aukciódra nem licitálhatsz.'); return; }
    if (listing.auction.status !== 'active' || listing.status !== 'active') { setBidError('Az aukció már lezárult.'); return; }
    if (isAuctionTimerExpired(listing.auction)) { setBidError('Az aukció lejárt.'); return; }
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount)) { setBidError('Adj meg érvényes, egész forintösszeget.'); return; }

    const effectiveCount = Math.max(listing.auction.bid_count ?? 0, bids.length);
    const effectivePrice = Math.max(listing.auction.current_price, bids[0]?.amount ?? 0);
    const minRequired = auctionState?.is_leading && auctionState.my_max !== null
      ? auctionState.my_max + 1
      : effectiveCount > 0
        ? effectivePrice + listing.auction.min_bid_increment
        : listing.auction.starting_price;
    const maxAllowed = Math.min(listing.auction.starting_price * 100, 100_000_000);
    if (amount > maxAllowed) { setBidError(`A legnagyobb megadható maximum ${formatPrice(maxAllowed)}.`); return; }
    if (amount < minRequired) {
      setBidError(auctionState?.is_leading
        ? 'A maximumod csak a jelenlegi maximumodnál magasabb lehet.'
        : `A legkisebb megadható maximum ${formatPrice(minRequired)}.`);
      return;
    }

    setBidLoading(true);
    try {
      const auctionId = listing.auction.id;
      const { data, error } = await supabase.rpc('place_bid', {
        p_auction_id: auctionId,
        p_amount: amount,
      });
      if (error || !data?.success) {
        setBidError(typeof data?.error === 'string' && /[áéíóöőüű]/i.test(data.error) ? data.error : 'Hiba a licit leadásakor. Próbáld újra.');
        setBidLoading(false);
        return;
      }
      setBidAmount('');
      if (data.undoable) setUndoBid({ auctionId, placedAt: Date.now() });
      if (!auctionStateMissing) {
        showToast(data.leading ? 'success' : 'outbid',
          data.leading ? 'Te vezeted a licitet!' : 'A maximumod nem elég a vezetéshez',
          data.leading
            ? `Jelenlegi ár: ${formatPrice(Number(data.current_price ?? effectivePrice))}. A maximumod rejtve marad.`
            : 'A másik licitáló automatikus maximuma magasabb volt.');
      }
      await fetchBids(auctionId);
      await fetchListing();
      await fetchAuctionState(auctionId);
    } catch {
      setBidError('A licit leadása most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setBidLoading(false);
  }

  async function handleUndo() {
    if (!undoBid || !listing?.auction || !user || undoLoading) return;
    if (Date.now() - undoBid.placedAt > UNDO_WINDOW_SECONDS * 1000) {
      setBidError('A visszavonási idő (60 mp) lejárt.');
      setUndoBid(null);
      return;
    }
    setUndoLoading(true);
    let data: { success?: boolean; error?: string } | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data, error } = await supabase.rpc('undo_last_bid', { p_auction_id: undoBid.auctionId }));
    } catch {
      error = { message: 'network' };
    }
    if (error || !data?.success) {
      setBidError(typeof data?.error === 'string' && /[áéíóöőüű]/i.test(data.error) ? data.error : 'A licit visszavonása sikertelen.');
      setUndoLoading(false);
      return;
    }
    const auctionId = undoBid.auctionId;
    setUndoBid(null);
    await fetchListing();
    await fetchBids(auctionId);
    await fetchAuctionState(auctionId);
    setUndoLoading(false);
  }

  async function openAuctionChat() {
    if (!user || !listing?.auction || chatBusy) return;
    const winnerId = auctionState?.winner_id;
    const isAuctionOwner = user.id === listing.seller_id;
    if (!winnerId || (!isAuctionOwner && !auctionState?.is_winner)) return;
    const buyerId = isAuctionOwner ? winnerId : user.id;
    const sellerId = listing.seller_id;
    if (buyerId === sellerId) return;
    setChatBusy(true);
    let url: string | null = null;
    let error: string | null = null;
    try {
      ({ url, error } = await resolveConversationOpenUrl({
        buyerId,
        sellerId,
        context: { kind: 'listing', listingId: listing.id },
      }));
    } catch {
      error = 'Nem sikerült megnyitni a beszélgetést. Ellenőrizd a kapcsolatot, és próbáld újra.';
    }
    setChatBusy(false);
    if (error || !url) {
      setBidError(error || 'Nem sikerült megnyitni a beszélgetést.');
      return;
    }
    navigate(url);
  }

  async function setFulfillment(status: 'handed_over' | 'not_collected') {
    if (!listing?.auction?.id || fulfillmentBusy) return;
    setFulfillmentBusy(true);
    setBidError('');
    try {
      const { data, error } = await supabase.rpc('set_auction_fulfillment', {
        p_auction_id: listing.auction.id,
        p_status: status,
      });
      if (error || !data?.success) {
        setBidError(typeof data?.error === 'string' ? data.error : 'Az átvételi állapot mentése sikertelen.');
      } else {
        showToast('success', status === 'handed_over' ? 'Átadás rögzítve' : 'Nem átvétel rögzítve',
          'Most értékelhetitek egymást.');
        await fetchListing();
        await fetchAuctionState(listing.auction.id);
      }
    } catch {
      setBidError('Az átvételi állapot mentése sikertelen. Ellenőrizd a kapcsolatot.');
    }
    setFulfillmentBusy(false);
  }

  async function submitReview() {
    if (!listing?.auction?.id || reviewBusy) return;
    setReviewBusy(true);
    setBidError('');
    try {
      const { data, error } = await supabase.rpc('submit_auction_review', {
        p_auction_id: listing.auction.id,
        p_score: reviewScore,
        p_comment: reviewComment.trim(),
      });
      if (error || !data?.success) {
        const msg = typeof data?.error === 'string' ? data.error : 'Az értékelés mentése sikertelen. Próbáld újra.';
        setBidError(msg);
        showToast('error', 'Az értékelés nem mentődött el', msg);
      } else {
        showToast('success', 'Értékelés elmentve');
        reviewDirtyRef.current = false;
        await fetchAuctionState(listing.auction.id);
        await fetchReviews(listing.auction.id);
      }
    } catch {
      setBidError('Az értékelés mentése sikertelen. Ellenőrizd a kapcsolatot.');
      showToast('error', 'Az értékelés nem mentődött el', 'Ellenőrizd a kapcsolatot, majd próbáld újra.');
    }
    setReviewBusy(false);
  }

  async function relistAuction() {
    if (!listing?.auction?.id || relistBusy) return;
    setRelistBusy(true);
    setBidError('');
    try {
      const { data, error } = await supabase.rpc('relist_auction', {
        p_auction_id: listing.auction.id,
      });
      if (error || !data?.success || !data.listing_id) {
        setBidError(typeof data?.error === 'string' ? data.error : 'Az újraindítás sikertelen.');
      } else {
        showToast('success', 'Aukció újraindítva', 'A beállítások megmaradtak, új licit indul.');
        navigate(`/auction/${data.listing_id}?share=1`);
      }
    } catch {
      setBidError('Az újraindítás sikertelen. Ellenőrizd a kapcsolatot.');
    }
    setRelistBusy(false);
  }

  async function handleBidSubmit(e: React.FormEvent) {
    e.preventDefault();
    const val = Number(bidAmount);
    if (!bidAmount.trim() || !Number.isFinite(val)) {
      setBidError('Adj meg érvényes, egész forintösszeget.');
      return;
    }
    await placeBid(val);
  }

  if (loading || authLoading) {
    return (
      <div className="animate-pulse space-y-4 max-w-5xl mx-auto">
        <div className="h-10 bg-white/5 rounded-xl w-32" />
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 aspect-[4/3] piac-bubble rounded-3xl" />
          <div className="lg:col-span-2 space-y-4">
            <div className="h-48 piac-bubble rounded-3xl" />
            <div className="h-48 piac-bubble rounded-3xl" />
          </div>
        </div>
      </div>
    );
  }

  if (!listing || !listing.auction || listing.status === 'deleted') {
    return (
      <div className="text-center py-20 px-4">
        <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <p role={loadError ? 'alert' : undefined} className="text-lg font-medium">{loadError ? 'Az aukció betöltése nem sikerült.' : 'Aukció nem található'}</p>
        <p className="mt-1 text-sm text-[#6b5f52]">{loadError ? 'Ez betöltési hiba is lehet — próbáld újra.' : 'Lehet, hogy törölték vagy lejárt.'}</p>
        {loadError ? (
          <button type="button" onClick={fetchListing} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
        ) : (
          <button type="button" onClick={() => navigate('/auctions')} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Vissza az aukciókhoz</button>
        )}
      </div>
    );
  }

  const { auction } = listing;
  // Üres/whitespace/duplikált kép nem kerül galériába: ilyenkor az
  // üres-galéria fallback (PageArtwork) jelenik meg, nem törött kép.
  const images = normalizeGalleryImages(listing.images).filter((url) => !isLegacyZoneImage(url));
  const isOwner = !!user && user.id === listing.seller_id;
  const timerExpired = isAuctionTimerExpired(auction);
  // Üres auction.id = áthidaló megjelenítés (auctions nem olvasható):
  // licitálni ilyenkor nem lehet, kitalált azonosítóval nem próbálkozunk.
  const canBid = auction.status === 'active' && listing.status === 'active' && listing.moderation_status === 'active' && !isOwner && !!user && !timerExpired && Boolean(auction.id);
  const effectiveBidCount = Math.max(auction.bid_count ?? 0, bids.length);
  const effectiveCurrentPrice = Math.max(auction.current_price, bids[0]?.amount ?? 0);
  const hasBids = effectiveBidCount > 0;
  const minNextBid = auctionState?.is_leading && auctionState.my_max !== null
    ? auctionState.my_max + 1
    : hasBids ? effectiveCurrentPrice + auction.min_bid_increment : auction.starting_price;

  const maxBid = Math.min(auction.starting_price * 100, 100_000_000);
  const maxReached = minNextBid > maxBid;
  const quickBids = [
    { label: 'Minimum maximum', amount: minNextBid },
    { label: '+' + formatPrice(auction.min_bid_increment * 2), amount: minNextBid + auction.min_bid_increment * 2 },
    { label: '+' + formatPrice(auction.min_bid_increment * 5), amount: minNextBid + auction.min_bid_increment * 5 },
    { label: '+' + formatPrice(auction.min_bid_increment * 10), amount: minNextBid + auction.min_bid_increment * 10 },
  ];
  const hasReserve = auctionState?.has_reserve ?? auction.has_reserve ?? false;
  const reserveMet = auctionState?.reserve_met ?? auction.reserve_met ?? true;
  const fulfillmentStatus = auctionState?.fulfillment_status ?? auction.fulfillment_status ?? 'not_applicable';
  const fulfillmentLabel = {
    not_applicable: 'Nincs nyertes',
    awaiting_pickup: 'Átvételre vár',
    handed_over: 'Átadva',
    not_collected: 'Nem vette át',
  }[fulfillmentStatus];
  const isClosed = auction.status === 'ended' || auction.status === 'sold' || timerExpired;
  const canRelist = isOwner && (auction.status === 'ended' || auction.status === 'sold') && !auctionStateMissing
    && (!auctionState?.winner_id || fulfillmentStatus === 'not_collected');

  // Lejárt időzítő aktív státusszal is „Lezárult”-ként jelenik meg,
  // nem „Aktív”-ként (a szerveroldali véglegesítés késhet).
  const effectiveAuctionStatus = timerExpired && auction.status === 'active' ? 'ended' : auction.status;
  const sc = statusConfig[effectiveAuctionStatus] || statusConfig.active;
  const StatusIcon = sc.icon;
  const userIsWinning = !!user && (auctionState?.is_leading === true || bids[0]?.is_me === true);
  const undoSecondsLeft = undoBid
    ? Math.max(0, Math.round((UNDO_WINDOW_SECONDS * 1000 - (Date.now() - undoBid.placedAt)) / 1000))
    : 0;

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {showReport && (
        <ReportModal
          listingId={listing.id}
          userId={listing.seller_id}
          onClose={() => setShowReport(false)}
        />
      )}

      {/* Back */}
      <div className="flex items-center justify-between">
        <button onClick={() => goBack('/auctions')}
          className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" />Vissza
        </button>
        {!isOwner && (
        <button type="button" onClick={() => setShowReport(true)}
          className="flex min-h-[44px] items-center gap-2 piac-pill px-3 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] text-sm transition-colors">
          <Flag className="w-3.5 h-3.5" />Jelentés
        </button>)}
      </div>

      {bidError && !canBid && (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-red-500/25 bg-red-500/10 px-5 py-3 text-sm font-semibold text-[#b42318]">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span className="min-w-0 break-words">{bidError}</span>
        </div>
      )}
      {auctionStateError && !auctionStateMissing && (
        <p role="alert" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-5 py-3 text-sm text-[#8a5a00]">
          Az aukció állapota (saját maximum, nyertes, átvétel) most nem frissült — a megjelenített adatok elavultak lehetnek. Újra próbáljuk.
        </p>
      )}

      {listing.moderation_status !== 'active' && (
        <div role="status" className="rounded-2xl px-5 py-3 border border-amber-500/30 bg-amber-500/10 text-[#8a5a00]">
          <p className="text-sm font-medium">Ez az aukció ellenőrzés alatt áll. Licitálni jóváhagyás után lehet.</p>
        </div>
      )}

      {/* Lezárt aukció: egyértelmű Elkelt/Lezárult állapot felül is,
          licit már nem adható le (a nyertes–eladó üzenet megmarad). */}
      {closedListingBanner(listing.status, timerExpired && auction.status === 'active' ? 'ended' : auction.status, !!auctionState?.winner_id && (isOwner || auctionState.is_winner)) && (
        <div role="status" className="rounded-2xl px-5 py-3 flex items-center gap-3 border border-[#7a1f2b]/30 bg-[#7a1f2b]/10 text-[#7a1f2b]">
          <XCircle className="w-5 h-5 flex-shrink-0" />
          <p className="text-sm font-medium">{closedListingBanner(listing.status, timerExpired && auction.status === 'active' ? 'ended' : auction.status, !!auctionState?.winner_id && (isOwner || auctionState.is_winner))}</p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* LEFT: Images + Description + Bid history */}
        <div className="lg:col-span-3 space-y-4">
          {/* Gallery */}
          <div className="relative aspect-[4/3] piac-bubble rounded-3xl overflow-hidden bg-[#fffaf0]">
            {images.length > 0 ? (
              <>
                {images.map((src, i) => brokenImages.has(src) ? (
                  <div key={src} aria-hidden={i !== currentImage}
                    className={`absolute inset-0 flex h-full w-full flex-col items-center justify-center gap-3 bg-[#f7f1e7] transition-opacity duration-300 ${i === currentImage ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                    <PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" />
                    <span className="text-sm text-[#6b5f52]">Ez a kép nem tölthető be</span>
                  </div>
                ) : (
                  <img key={src} src={src} alt={listing.title}
                    onError={() => setBrokenImages((prev) => new Set(prev).add(src))}
                    className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${i === currentImage ? 'opacity-100' : 'opacity-0'}`} />
                ))}
                {images.length > 1 && (
                  <>
                    <button type="button" aria-label="Előző kép" onClick={() => setCurrentImage((currentImage - 1 + images.length) % images.length)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 h-11 w-11 piac-card rounded-full flex items-center justify-center hover:bg-white/20 transition-colors z-10">
                      <ChevronLeft className="w-5 h-5 text-white" />
                    </button>
                    <button type="button" aria-label="Következő kép" onClick={() => setCurrentImage((currentImage + 1) % images.length)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-11 w-11 piac-card rounded-full flex items-center justify-center hover:bg-white/20 transition-colors z-10">
                      <ChevronRight className="w-5 h-5 text-white" />
                    </button>
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 flex z-10">
                      {images.map((_, i) => (
                        <button key={i} type="button" aria-label={`${i + 1}. kép`} aria-current={i === currentImage} onClick={() => setCurrentImage(i)}
                          className="flex h-11 min-w-[44px] items-center justify-center">
                          <span aria-hidden="true" className={`h-2 rounded-full transition-all ${i === currentImage ? 'bg-white w-4' : 'w-2 bg-white/40'}`} />
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            ) : (
<PageArtwork variant="auction" label={listing.title} />
            )}
          </div>
          {images.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {images.map((url, i) => (
                <button key={i} type="button" aria-label={`${i + 1}. kép kiválasztása`} aria-current={i === currentImage} onClick={() => setCurrentImage(i)}
                  className={`flex-shrink-0 w-16 h-16 rounded-xl overflow-hidden transition-all ${i === currentImage ? 'ring-2 ring-[#7a1f2b]' : 'opacity-60 hover:opacity-100'}`}>
                  {brokenImages.has(url)
                    ? <span className="flex h-full w-full items-center justify-center bg-[#f7f1e7]"><PiacLogo variant="icon" alt="" className="h-8 w-8 rounded-lg object-cover" /></span>
                    : <img src={url} alt="" className="w-full h-full object-cover" onError={() => setBrokenImages((prev) => new Set(prev).add(url))} />}
                </button>
              ))}
            </div>
          )}

          {/* Description */}
          <div className="piac-card rounded-3xl p-5">
            <h3 className="font-semibold text-[#211d1a] mb-2 text-sm uppercase tracking-wide">Leírás</h3>
            <p className="text-[#6b5f52] whitespace-pre-wrap break-words leading-relaxed text-sm">
              {listing.description || 'Nincs leírás megadva.'}
            </p>
          </div>

          {/* Bid history */}
          <div className="piac-card rounded-3xl p-5">
            <h3 className="font-semibold mb-4 flex items-center gap-2 text-sm">
              <TrendingUp className="w-4 h-4 text-[#7a1f2b]" />
              Licitek
              <span className="ml-auto text-[#5c5145] font-normal">{effectiveBidCount} ajánlat</span>
            </h3>
            {bidsError && bids.length > 0 && (
              <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
                A licitek frissítése nem sikerült, a korábban betöltött lista látszik.
              </p>
            )}
            {(bids.length >= 50 || effectiveBidCount > bids.length) && bids.length > 0 && (
              <p className="mb-3 text-xs text-[#6b5f52]">
                Csak a legmagasabb {bids.length} ajánlat látszik (összesen {effectiveBidCount}).
              </p>
            )}
            {bids.length > 0 ? (
              <div className="space-y-2">
                {bids.map((bid, i) => (
                  <div key={bid.id}
                    className={`flex items-center justify-between px-4 py-3 rounded-2xl ${i === 0 ? 'bg-[#7a1f2b]/10 border border-[#7a1f2b]/20' : 'piac-subtle'}`}>
                    <div className="flex items-center gap-3">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold flex-shrink-0 ${i === 0 ? 'bg-amber-500/20 text-[#8a5a00]' : 'piac-bubble text-[#6b5f52]'}`}>
                        {i === 0 ? <Crown className="w-3.5 h-3.5" /> : i + 1}
                      </div>
                      <div>
                        <p className={`text-sm font-medium ${i === 0 ? 'text-[#7a1f2b]' : 'text-[#211d1a]'}`}>
                          Licitáló: {bid.bidder_initial || '•'}
                          {bid.is_me && (
                            <span className="ml-1.5 text-[10px] text-[#5c5145] font-normal">(Te)</span>
                          )}
                          {bid.is_auto && (
                            <span className="ml-1.5 text-[10px] text-[#5c5145] font-normal">automatikus</span>
                          )}
                        </p>
                        <p className="text-xs text-[#5c5145]">{formatRelativeTime(bid.created_at)}</p>
                      </div>
                    </div>
                    <p className={`font-bold tabular-nums ${i === 0 ? 'text-[#7a1f2b] text-base' : 'text-[#6b5f52] text-sm'}`}>
                      {formatPrice(Number(bid.amount))}
                    </p>
                  </div>
                ))}
              </div>
            ) : bidsError ? (
              <div role="alert" className="text-center py-8">
                <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
                <p className="text-sm font-medium">A licitek betöltése nem sikerült.</p>
                <button type="button" onClick={() => fetchBids(auction.id)} className="mt-3 min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
              </div>
            ) : (
              <div className="text-center py-8">
                <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
                <p className="text-[#5c5145] text-sm">Még senki nem licitált</p>
                <p className="text-[#211d1a] text-xs mt-1">Légy az első — az első licit indítja az aukciót!</p>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Info + Bid form */}
        <div className="lg:col-span-2 space-y-4">

          {/* Title + status + price */}
          <div className="piac-card rounded-3xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h1 className="text-xl font-bold leading-snug break-words min-w-0">{listing.title}</h1>
              <span className={`flex-shrink-0 flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-xl ${sc.cls}`}>
                <StatusIcon className="w-3 h-3" />{sc.label}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ShareButton target={{
                path: `/auction/${listing.id}`,
                title: `Aukció: ${listing.title}`,
                text: `Licitálj: ${listing.title} – jelenlegi ár ${formatPrice(effectiveCurrentPrice)}`,
              }} />
              {new URLSearchParams(window.location.search).get('share') === '1' && isOwner && (
                <p className="text-sm font-semibold text-[#7a1f2b]">Aukciód megjelent! Megosztod Facebook csoportba is?</p>
              )}
            </div>

            {userIsWinning && auction.status === 'active' && (
              <div className="bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] px-3 py-2.5 rounded-xl text-sm font-medium flex items-center gap-2">
                <Crown className="w-4 h-4" />Te vezeted a licitet!
              </div>
            )}

            {/* Winner banner — shown when auction ended and this user won */}
            {isClosed && auctionState?.is_winner && (
              <div className="bg-amber-500/15 border border-amber-500/30 text-[#8a5a00] px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2">
                <Crown className="w-4 h-4" />Gratulálunk! Te nyerted az aukciót!
              </div>
            )}

            {/* Seller banner — auction ended */}
            {(auction.status === 'ended' || auction.status === 'sold') && isOwner && (
              <div className="bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] px-4 py-3 rounded-xl text-sm flex items-center gap-2">
                <CheckCircle className="w-4 h-4" />
                {auctionState?.winner_id ? `Az aukció lezárult — nyertes: ${auctionState.winner_name || 'nyertes'}. Vedd fel vele a kapcsolatot.` : hasReserve && !reserveMet ? 'Az aukció lezárult — a minimálár nem teljesült, nem kelt el.' : 'Az aukció lejárt — nem volt nyertes.'}
              </div>
            )}

            {isClosed && auctionState?.winner_id && user && (
              (isOwner || auctionState.is_winner) && (
                <button
                  type="button"
                  onClick={openAuctionChat} disabled={chatBusy}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl font-semibold text-sm bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b] hover:bg-[#7a1f2b]/25 transition-colors disabled:opacity-60"
                >
                  <MessageCircle className="w-4 h-4" />
                  {chatBusy ? 'Megnyitás…' : isOwner ? 'Üzenet a nyertesnek' : 'Üzenet az eladónak'}
                </button>
              )
            )}

            {isClosed && auctionState?.winner_id && (
              <div className="space-y-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[#211d1a]">Átvételi állapot</p>
                  <span className="rounded-full bg-[#7a1f2b]/10 px-3 py-1 text-xs font-bold text-[#7a1f2b]">{fulfillmentLabel}</span>
                </div>
                <p className="text-xs text-[#6b5f52]">
                  A nyertes vállalja az átvételt és a személyes fizetést. Az állapotot az eladó vagy a nyertes rögzítheti; a nem átvételt az eladó jelöli.
                </p>
                {(isOwner || auctionState.is_winner) && fulfillmentStatus !== 'handed_over' && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={fulfillmentBusy} onClick={() => setFulfillment('handed_over')}
                      className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                      Átadva
                    </button>
                    {isOwner && fulfillmentStatus === 'awaiting_pickup' && (
                      <button type="button" disabled={fulfillmentBusy} onClick={() => setFulfillment('not_collected')}
                        className="min-h-[44px] rounded-full border border-red-300 bg-red-50 px-4 py-2 text-sm font-bold text-red-800 disabled:opacity-50">
                        Nem vette át
                      </button>
                    )}
                  </div>
                )}
                {auctionState.can_review && (
                  <div className="space-y-2 border-t border-[#e3d5bd] pt-3">
                    <p className="text-sm font-semibold text-[#211d1a]">
                      {isOwner ? 'Értékeld a nyertest' : 'Értékeld az eladót'}
                    </p>
                    <div className="flex gap-1" role="radiogroup" aria-label="Értékelés csillaggal">
                      {[1, 2, 3, 4, 5].map((score) => (
                        <button key={score} type="button" role="radio" aria-checked={reviewScore === score}
                          aria-label={`${score} csillag`} onClick={() => { reviewDirtyRef.current = true; setReviewScore(score); }}
                          className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-[#f7f1e7]">
                          <Star className={`h-6 w-6 ${score <= reviewScore ? 'fill-amber-400 text-amber-500' : 'text-[#6b5f52]'}`} />
                        </button>
                      ))}
                    </div>
                    <label htmlFor="auction-review-comment" className="block text-xs text-[#6b5f52]">Szöveges értékelés (nem kötelező)</label>
                    <textarea id="auction-review-comment" value={reviewComment}
                      onChange={(e) => { reviewDirtyRef.current = true; setReviewComment(e.target.value); }} rows={2} maxLength={1000}
                      className="w-full rounded-xl border border-[#e3d5bd] bg-white px-3 py-2 text-sm text-[#211d1a]"
                      placeholder="Milyen volt az átadás?" />
                    <button type="button" disabled={reviewBusy || reviewScore < 1} onClick={submitReview}
                      className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                      {auctionState.my_review ? 'Értékelés módosítása' : 'Értékelés elküldése'}
                    </button>
                  </div>
                )}
                {reviewsError && (
                  <p role="alert" className="border-t border-[#e3d5bd] pt-3 text-sm font-semibold text-red-800">
                    Az értékelések betöltése nem sikerült{reviews.length > 0 ? ', a korábban betöltöttek látszanak' : ''}.
                  </p>
                )}
                {reviews.length > 0 && (
                  <div className="space-y-2 border-t border-[#e3d5bd] pt-3">
                    <p className="text-sm font-semibold text-[#211d1a]">Aukciós értékelések</p>
                    {reviews.map((review) => (
                      <div key={review.id} className="rounded-xl bg-[#f7f1e7] px-3 py-2 text-sm">
                        <p className="font-semibold text-[#211d1a]">
                          {review.reviewerName} · {'★'.repeat(review.score)}{'☆'.repeat(5 - review.score)}
                        </p>
                        {review.comment && <p className="mt-1 break-words whitespace-pre-wrap text-[#5c5145]">{review.comment}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {canRelist && (
              <button type="button" disabled={relistBusy} onClick={relistAuction}
                className="w-full min-h-[44px] rounded-xl bg-[#7a1f2b] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
                {relistBusy ? 'Újraindítás…' : 'Újraindítom piszkozatból'}
              </button>
            )}

            {/* Current price */}
            <div className="piac-subtle rounded-2xl p-4">
              <p className="text-xs text-[#6b5f52] mb-1">{!hasBids ? 'Kikiáltási ár' : 'Jelenlegi legmagasabb ajánlat'}</p>
              <p className="text-3xl font-bold text-[#7a1f2b] tabular-nums">{formatPrice(effectiveCurrentPrice)}</p>
              <div className="flex items-center gap-3 mt-2 text-xs text-[#5c5145]">
                <span>Kikiáltási ár: {formatPrice(auction.starting_price)}</span>
                <span>·</span>
                <span>Min. lépés: {formatPrice(auction.min_bid_increment)}</span>
              </div>
              {hasReserve && (
                <p className={`mt-2 text-xs font-semibold ${reserveMet ? 'text-[#7a1f2b]' : 'text-[#8a5a00]'}`}>
                  {reserveMet ? 'Minimálár elérve' : 'Minimálár még nincs elérve'}
                  {isOwner && auctionState?.reserve_price !== null && auctionState?.reserve_price !== undefined
                    ? ` · a te minimálárad: ${formatPrice(auctionState.reserve_price)}` : ''}
                </p>
              )}
              {!hasBids && (
                <p className="text-xs text-[#8a5a00]/80 mt-2 flex items-center gap-1">
                  <Clock className="w-3 h-3" />Még nincs licit — az első indítja az órát
                </p>
              )}
            </div>

            {/* Timer */}
            <div className="piac-subtle rounded-2xl p-4">
              <p className="text-xs text-[#6b5f52] mb-2">{auction.timer_started ? 'Hátralévő idő' : 'Időzítő'}</p>
              <Countdown endsAt={auction.ends_at} timerStarted={auction.timer_started} extensionCount={auction.extension_count} />
              {auction.timer_started && (
                <p className="text-xs text-[#5c5145] mt-2">{auction.duration_hours} órás aukció · {effectiveBidCount} licit</p>
              )}
            </div>

            {/* Tags */}
            <div className="flex flex-wrap gap-2">
              {listing.condition && (
                <span className="flex items-center gap-1 piac-pill px-3 py-1.5 rounded-xl text-[#6b5f52] text-xs">
                  <Tag className="w-3 h-3" />{conditionLabels[listing.condition] || listing.condition}
                </span>
              )}
              <span className="flex items-center gap-1 piac-pill px-3 py-1.5 rounded-xl text-[#211d1a] text-xs font-semibold">
                <MapPin className="w-3 h-3" />{listing.settlement || listing.location || 'Település nincs megadva'}
              </span>
              <span className={`flex items-center gap-1 piac-pill px-3 py-1.5 rounded-xl text-xs ${isPersonalOnly(listing.delivery_options) ? 'font-bold text-[#8a5a00]' : 'text-[#6b5f52]'}`}>
                <Truck className="w-3 h-3" />{deliverySummary(listing.delivery_options)}
              </span>
            </div>
          </div>

          {/* Hol van + hogyan jut el a nyerteshez — licit előtt látszódjon */}
          <div className="piac-subtle rounded-2xl p-4 space-y-2">
            <p className="flex items-center gap-2 text-sm font-bold">
              <MapPin className="w-4 h-4 text-[#7a1f2b]" />
              {listing.settlement || listing.location || 'Település nincs megadva'}
              {listing.settlement && listing.location && listing.location !== listing.settlement ? <span className="font-normal text-[#6b5f52]">({listing.location})</span> : null}
            </p>
            <p className="flex items-start gap-2 text-sm">
              <Truck className="w-4 h-4 mt-0.5 shrink-0 text-[#7a1f2b]" />
              <span>
                {isPersonalOnly(listing.delivery_options)
                  ? <strong className="text-[#8a5a00]">Csak személyes átvétel</strong>
                  : <>{(listing.delivery_options ?? []).length ? listing.delivery_options.map(deliveryLabel).join(' · ') : 'Átvétel: egyeztetés szerint'}</>}
                <span className="block text-xs text-[#6b5f52] mt-0.5">Licitálás előtt számolj az átvétel vagy a szállítás költségével és idejével. {DELIVERY_CLARIFICATION_SHORT}</span>
              </span>
            </p>
          </div>

          {/* ── BID SECTION ── */}
          {canBid ? (
            <div className="piac-card rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold flex items-center gap-2">
                  <Gavel className="w-4 h-4 text-[#8a5a00]" />
                  {auctionStateMissing ? 'Licit leadása' : userIsWinning ? 'Maximum emelése' : 'Automatikus licit'}
                </h2>
                <span className="text-xs text-[#6b5f52]">Legalacsonyabb maximum: <span className="text-[#7a1f2b] font-semibold">{formatPrice(minNextBid)}</span></span>
              </div>

              {!auctionStateMissing && (
                <p className="rounded-xl bg-[#f7f1e7] px-3 py-2.5 text-xs leading-relaxed text-[#6b5f52]">
                  Add meg a legmagasabb összeget, amit még fizetnél. A PiacPro csak annyit léptet licitlépcsőnként, amennyi a vezetéshez kell; a maximumod másnak nem látszik.
                  {auctionState?.my_max !== null && auctionState?.my_max !== undefined && (
                    <> Jelenlegi saját maximumod: <strong>{formatPrice(auctionState.my_max)}</strong>.</>
                  )}
                </p>
              )}
              {!hasBids && (
                <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/20 text-[#8a5a00] text-xs px-3 py-2.5 rounded-xl">
                  <Clock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  Az első licit elindítja az aukciót. Ezután {auction.duration_hours} óra van lezárásig. Utolsó 2 percben új licit 2 perccel hosszabbít.
                </div>
              )}

              {maxReached && (
                <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-[#8a5a00]">
                  Elérte a megadható maximumot: {formatPrice(maxBid)} (a kikiáltási ár 100-szorosa, legfeljebb 100 000 000 Ft).
                  Ennél magasabb maximum nem adható meg, ezért további emelés nem lehetséges.
                </p>
              )}

              {/* Quick bid buttons */}
              <div>
                <p className="text-xs text-[#5c5145] mb-2">Gyors maximum (csak kitölti a mezőt)</p>
                <div className="grid grid-cols-2 gap-2">
                  {quickBids.map(({ label, amount }, i) => (
                    <button key={i} type="button"
                      disabled={amount > maxBid}
                      onClick={() => setBidAmount(String(amount))}
                      className={`py-2.5 px-3 rounded-xl text-sm font-medium transition-all border ${
                        bidAmount === String(amount)
                          ? 'bg-amber-500/20 border-amber-500/40 text-[#8a5a00]'
                          : 'piac-pill border-transparent text-[#211d1a] hover:border-[#d8c8ab]'
                      }`}>
                      <span className="block text-[10px] text-[#6b5f52] font-normal">{label}</span>
                      {formatPrice(amount)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Manual input + submit */}
              <form onSubmit={handleBidSubmit} className="space-y-3">
                <div>
                  <label htmlFor="bid-amount" className="block text-xs text-[#6b5f52] mb-1.5">{auctionStateMissing ? 'Licitösszeg (Ft)' : 'Maximum összeg (Ft) — másnak nem látszik'}</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <input
                        id="bid-amount" type="number" inputMode="numeric"
                        value={bidAmount}
                        onChange={(e) => setBidAmount(e.target.value)}
                        placeholder={String(minNextBid)}
                        min={minNextBid}
                        max={maxBid}
                        step={1}
                        disabled={maxReached}
                        className="w-full min-h-[44px] px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all font-semibold pr-10 disabled:opacity-60"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6b5f52] text-sm pointer-events-none">Ft</span>
                    </div>
                    <button aria-label="Licitálok"
                      type="submit"
                      disabled={bidLoading || !bidAmount || maxReached}
                      className="min-h-[44px] px-5 py-3 bg-[#7a1f2b] hover:bg-[#5f1620] disabled:bg-[#e3d5bd] disabled:text-[#6b5f52] text-white font-bold rounded-xl transition-all flex items-center gap-1.5 text-sm whitespace-nowrap">
                      {bidLoading
                        ? <RefreshCw className="w-4 h-4 animate-spin text-amber-800" />
                        : <><Zap className="w-4 h-4" />Licitálok</>}
                    </button>
                  </div>
                </div>
                {bidError && (
                  <div role="alert" className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 text-[#b42318] text-sm px-3 py-2.5 rounded-xl">
                    <AlertCircle className="w-4 h-4 flex-shrink-0" /><span className="min-w-0 break-words">{bidError}</span>
                  </div>
                )}
              </form>
            </div>
          ) : auction.status === 'active' ? (
            <div className="piac-card rounded-3xl p-6 text-center space-y-3">
              <Gavel className="w-8 h-8 text-[#5c5145] mx-auto" />
              {!user ? (
                <>
                  <p className="text-[#6b5f52] text-sm">Licitáláshoz be kell jelentkezned</p>
                  <button type="button" onClick={() => navigate(`/login?next=${encodeURIComponent(`/auction/${listing.id}`)}`)}
                    className="w-full py-3 bg-[#7a1f2b] hover:bg-[#5f1620] text-white font-bold rounded-xl transition-colors text-sm">
                    Bejelentkezés / Regisztráció
                  </button>
                </>
              ) : listing.moderation_status !== 'active' ? (
                <p className="text-[#6b5f52] text-sm">Az aukció ellenőrzés alatt áll, licitálni jóváhagyás után lehet.</p>
              ) : isOwner ? (
                <p className="text-[#6b5f52] text-sm">Ez a te aukciód — saját aukciódra nem licitálhatsz.</p>
              ) : !auction.id ? (
                <p className="text-[#6b5f52] text-sm">A licitálás átmenetileg nem elérhető ezen az aukción. Próbáld újra később, vagy írj az eladónak.</p>
              ) : timerExpired ? (
                <p className="text-[#6b5f52] text-sm">Az aukció lejárt.</p>
              ) : null}
            </div>
          ) : (
            <div className="piac-card rounded-3xl p-6 text-center">
              <XCircle className="w-8 h-8 text-[#5c5145] mx-auto mb-2" />
              <p className="text-[#6b5f52] text-sm font-medium">
                {auction.status === 'sold' ? 'Ez az aukció lezárult és el is kelt.' : 'Ez az aukció véget ért.'}
              </p>
              {auctionState?.is_winner && (
                <p className="text-[#7a1f2b] text-sm mt-2 font-semibold">Gratulálunk — te nyerted!</p>
              )}
            </div>
          )}

          {/* Undo banner */}
          {undoBid && undoSecondsLeft > 0 && (
            <UndoTimer seconds={undoSecondsLeft} onUndo={handleUndo} />
          )}
          {undoLoading && (
            <div className="flex items-center gap-2 piac-pill px-4 py-3 rounded-xl text-[#6b5f52] text-sm">
              <RefreshCw className="w-4 h-4 animate-spin" />Visszavonás...
            </div>
          )}

          {/* Seller */}
          {listing.seller && (
            <div className="piac-card rounded-3xl p-5">
              <h3 className="text-xs text-[#6b5f52] uppercase tracking-wide mb-3">Eladó</h3>
              <button onClick={() => navigate(`/profile/${listing.seller!.id}`)}
                className="flex items-center gap-3 w-full hover:bg-white/5 rounded-2xl p-2 -m-2 transition-colors">
                <div className="relative flex-shrink-0">
                  <Avatar src={listing.seller.avatar_url} name={listing.seller.full_name || listing.seller.username} size="md" rounded="xl" />
                  <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#050507] ${
                    getOnlineStatus(listing.seller.last_seen) === 'online' ? 'bg-[#7a1f2b]' :
                    getOnlineStatus(listing.seller.last_seen) === 'recently' ? 'bg-amber-400' : 'bg-[#b7a582]'
                  }`} />
                </div>
                <div className="min-w-0 text-left">
                  <div className="flex items-center gap-1.5">
                    <p className="break-words font-medium text-[#211d1a] text-sm">
                      {listing.seller.full_name || listing.seller.username || 'Felhasználó'}
                    </p>
                    {listing.seller.verified && <ShieldCheck className="w-3.5 h-3.5 text-[#7a1f2b]" />}
                    <RankBadge rank={resolveRank(listing.seller)} size="xs" />
                  </div>
                  <p className={`text-xs ${
                    getOnlineStatus(listing.seller.last_seen) === 'online' ? 'text-[#7a1f2b]' :
                    getOnlineStatus(listing.seller.last_seen) === 'recently' ? 'text-[#8a5a00]' : 'text-[#6b5f52]'
                  }`}>
                    {getOnlineLabel(listing.seller.last_seen)}
                  </p>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
