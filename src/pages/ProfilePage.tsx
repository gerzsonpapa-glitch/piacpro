import { useEffect, useState, useRef } from 'react';
import { hideTestData, isTestDataRecord } from '../lib/testData';
import { supabase } from '../lib/supabase';
import { PUBLIC_AUCTION_COLUMNS, PUBLIC_LISTING_COLUMNS, PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY, fetchMyListingContacts } from '../lib/listingColumns';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Profile, Listing, SellerBadge, ListingRating } from '../lib/types';
import ListingCard from '../components/ListingCard';
import ContentMap, { MapAccessButton } from '../components/ContentMap';
import { formatRelativeTime, HUNGARIAN_COUNTIES, getOnlineStatus, getOnlineLabel } from '../lib/utils';
import { formatPersonName, normalizeDisplayText } from '../lib/displayText';
import { resolveRank, nextRankHint } from '../lib/rank';
import { aiQuotaForProfile, aiQuotaTableText } from '../lib/aiQuota';
import { isPubliclyVisibleListing } from '../lib/closedVisibility';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import { runResilient, withTimeout, QUERY_TIMEOUT_MS, CORE_LISTING_COLUMNS, CORE_PROFILE_COLUMNS, MINIMAL_LISTING_COLUMNS } from '../lib/resilientQuery';
import {
  countyForSettlement, locationVisibilityPreview, normalizeSettlement,
  publicLocationLabel, validateSettlement,
} from '../lib/profileLocation';
import { SETTLEMENTS } from '../lib/settlements';
import {
  loadPriceAlerts, loadSavedSearches, removePriceAlert, removeSavedSearch,
  savedSearchUrl, togglePriceAlertActive, toggleSavedSearchNotify, updatePriceAlert, updateSavedSearch,
  type PriceAlert, type SavedSearch,
} from '../lib/savedSearch';
import { buildProfileActivity } from '../lib/profileActivity';
import ProfileOverview from '../components/profile/ProfileOverview';
import RankBadge from '../components/RankBadge';
import ProfileInsights from '../components/profile/ProfileInsights';
import FollowButton from '../components/profile/FollowButton';
import FollowedFavoritesSection, { loadFollowedFavorites } from '../components/profile/FollowedFavorites';
import ShareButton from '../components/ShareButton';
import { profileCompleteness } from '../lib/profileCompleteness';
import {
  loadMyListingStats, loadSuccessTimeline,
  type ListingStat, type SuccessTimelineItem,
} from '../lib/profileFollow';
import { User, MapPin, Calendar, Save, X, Phone, Mail, Star, ShieldCheck, MessageCircle, Package, Camera, FileText, Settings, ThumbsUp, Heart, Eye, EyeOff, Leaf, Store, Pencil, ChevronRight, Activity } from 'lucide-react';
import OnboardingChecklist from '../components/onboarding/OnboardingChecklist';
import PiacLogo from '../components/PiacLogo';
import { IMAGE_ACCEPT, validateImageFile } from '../lib/uploadValidation';
import { prepareImageForUpload } from '../lib/imageUpload';
import { resolveConversationOpenUrl } from '../lib/conversations';

// ─── helpers ────────────────────────────────────────────────────────────────


function StarRating({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`w-3.5 h-3.5 ${i <= Math.round(score) ? 'text-piac-burgundy fill-[#7a1f2b]' : 'text-[#5c5145]'}`} />
      ))}
    </div>
  );
}

function AvatarImage({ src, size = 'lg', name }: { src?: string | null; size?: 'sm' | 'md' | 'lg' | 'xl'; name?: string | null }) {
  const [err, setErr] = useState(false);
  const dim = { sm: 'w-8 h-8', md: 'w-10 h-10', lg: 'w-20 h-20', xl: 'w-24 h-24 lg:w-16 lg:h-16' }[size];
  const iconDim = { sm: 'w-4 h-4', md: 'w-5 h-5', lg: 'w-10 h-10', xl: 'w-12 h-12' }[size];

  // initials fallback
  const initials = name
    ? name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2)
    : null;

  if (src && !err) {
    return (
      <img
        src={src}
        alt={name || 'Profilkép'}
        decoding="async"
        width={96}
        height={96}
        onError={() => setErr(true)}
        className={`${dim} object-cover rounded-full`}
      />
    );
  }
  if (initials) {
    return (
      <div className={`${dim} piac-bubble rounded-full flex items-center justify-center font-bold text-piac-burgundy select-none`}
        style={{ fontSize: size === 'lg' || size === 'xl' ? '1.25rem' : '0.7rem' }}>
        {initials}
      </div>
    );
  }
  return (
    <div className={`${dim} piac-bubble rounded-full flex items-center justify-center`}>
      <User className={`${iconDim} text-piac-burgundy`} />
    </div>
  );
}

type ListingTab = 'active' | 'sold' | 'auctions' | 'drafts' | 'all' | 'favorites';

// ─── main component ──────────────────────────────────────────────────────────

export default function ProfilePage() {
  const { user, loading: authLoading, signOut } = useAuth();
  const { showToast } = useNotification();
  const { params, navigate } = useRouter();
  const profileId = params.id || user?.id;
  const isOwnProfile = !!user && !!profileId && user.id === profileId;
  async function submitProfileReview() {
    if (!user) { navigate('/login'); return; }
    if (!profileId || isOwnProfile || reviewScore < 1 || reviewBusy) return;
    setReviewBusy(true);
    try {
      const { data: tx, error: txError } = await supabase.from('transactions').select('id,listing_id')
        .eq('buyer_id', user.id).eq('seller_id', profileId).eq('status', 'completed')
        .order('created_at', { ascending: false }).limit(10);
      if (txError) { showToast('error', 'Az értékelhetőség ellenőrzése sikertelen', 'Próbáld újra később.'); return; }
      let target: { id: string; listing_id: string } | null = null;
      for (const row of tx ?? []) {
        const { data: existing, error: existingError } = await supabase.from('listing_reviews').select('id')
          .eq('transaction_id', row.id).eq('reviewer_id', user.id).maybeSingle();
        // Hiba esetén nem feltételezzük, hogy nincs még értékelés:
        // különben duplikált értékelés próbálkozna félrevezető hibával.
        if (existingError) { showToast('error', 'A meglévő értékelés ellenőrzése sikertelen', 'Próbáld újra később, az értékelés nem mentődött el.'); return; }
        if (!existing) { target = row; break; }
      }
      if (!target) { showToast('error', 'Értékelés még nem elérhető', 'Értékelni lezárt vásárlás után lehet, tranzakciónként egyszer.'); return; }
      const { error } = await supabase.from('listing_reviews').insert({
        transaction_id: target.id, listing_id: target.listing_id, reviewer_id: user.id,
        reviewed_id: profileId, score: reviewScore, comment: reviewComment.trim(), recommended: reviewScore >= 4,
      });
      if (error) { showToast('error', 'Az értékelés nem mentődött el', /[áéíóöőüű]/i.test(error.message) ? error.message : 'Próbáld újra.'); return; }
      showToast('success', 'Köszönjük az értékelést!'); setReviewScore(0); setReviewComment('');
    } catch {
      showToast('error', 'Az értékelés nem mentődött el', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setReviewBusy(false);
    }
  }

  const [profile, setProfile] = useState<Profile | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [badge, setBadge] = useState<SellerBadge | null>(null);
  const [ratings, setRatings] = useState<ListingRating[]>([]);
  const [soldCount, setSoldCount] = useState<number | null>(null);
  // Pontos számlálók: a listák limitáltak (200 hirdetés/kedvenc,
  // 20+30 értékelés), ezért a darabszám nem a betöltött sorok hossza.
  const [exactCounts, setExactCounts] = useState<{ active: number | null; auctions: number | null; favorites: number | null; ratings: number | null }>(
    { active: null, auctions: null, favorites: null, ratings: null },
  );
  const [reviewScore, setReviewScore] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [listingTab, setListingTab] = useState<ListingTab>('active');
  const [favorites, setFavorites] = useState<Listing[]>([]);
  const [favoriteDates, setFavoriteDates] = useState<Record<string, string>>({});
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>([]);
  const [savedSynced, setSavedSynced] = useState(false);
  const [listingsError, setListingsError] = useState(false);
  const [favoritesError, setFavoritesError] = useState(false);
  const [relistingId, setRelistingId] = useState<string | null>(null);
  // Részleges saját profil (kontaktmezők nélkül töltött be): mentéskor
  // a nem ismert mezőket nem írjuk felül üres értékkel.
  const [profilePartial, setProfilePartial] = useState(false);
  const [openingChat, setOpeningChat] = useState(false);
  const [successes, setSuccesses] = useState<SuccessTimelineItem[]>([]);
  // Termelői/vállalkozói profil elérhetősége: csak meglévő joggal és
  // aktív profillal jelenik meg, különben a kártya nem látszik.
  const [roleProfiles, setRoleProfiles] = useState<{
    producer: { id: string; slug: string | null; name: string } | null;
    business: { id: string; slug: string | null; name: string } | null;
  }>({ producer: null, business: null });
  const [followedFavCount, setFollowedFavCount] = useState(0);
  const [listingStats, setListingStats] = useState<ListingStat[] | null>(null);
  const fetchSeqRef = useRef(0);

  // Eladott számláló: hook feltétel nélkül, korai return előtt (React #310 ellen).
  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    void supabase.rpc('get_profile_sold_count', { p_profile_id: profileId }).then(({ data, error }) => {
      if (!cancelled && !error && typeof data === 'number') setSoldCount(data);
    });
    return () => { cancelled = true; };
  }, [profileId]);

  useEffect(() => {
    if (!profileId) return;
    let cancelled = false;
    const head = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });
    const countOf = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
      try {
        const { count, error } = await query;
        return error ? null : count ?? 0;
      } catch { return null; }
    };
    void (async () => {
      const [active, auctions, favorites, reviewCount, ratingCount] = await Promise.all([
        countOf(head('listings').eq('seller_id', profileId).eq('status', 'active').neq('listing_type', 'auction')),
        countOf(head('listings').eq('seller_id', profileId).eq('status', 'active').eq('listing_type', 'auction')),
        user && user.id === profileId
          ? countOf(head('favorites').eq('user_id', profileId))
          : Promise.resolve(null),
        countOf(head('listing_reviews').eq('reviewed_id', profileId)),
        countOf(head('listing_ratings').eq('rated_id', profileId)),
      ]);
      if (cancelled) return;
      setExactCounts({
        active, auctions, favorites,
        ratings: reviewCount === null && ratingCount === null ? null : (reviewCount ?? 0) + (ratingCount ?? 0),
      });
    })();
    return () => { cancelled = true; };
  }, [profileId, user]);


  // edit state
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [bioExpanded, setBioExpanded] = useState(false);
  const [editLocation, setEditLocation] = useState('');
  const [editSettlement, setEditSettlement] = useState('');
  const [editSettlementVisible, setEditSettlementVisible] = useState(false);
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [usernameError, setUsernameError] = useState('');
  const [settlementError, setSettlementError] = useState('');

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);
  const editFormRef = useRef<HTMLDivElement>(null);
  const editNameRef = useRef<HTMLInputElement>(null);

  function scrollToEditForm() {
    editFormRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    window.setTimeout(() => editNameRef.current?.focus({ preventScroll: true }), 350);
  }
  useEffect(() => { if (editing) scrollToEditForm(); }, [editing]);
  useEffect(() => { setBioExpanded(false); }, [profileId]);

  function keepBioVisible() {
    // iOS/Brave billentyűzet nyitása után a visualViewport mérete változik;
    // két késleltetett igazítás kell, hogy a mező ne a fejléc vagy a
    // billentyűzet mögé kerüljön.
    [120, 420].forEach((delay) => {
      window.setTimeout(() => bioRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), delay);
    });
  }

  useEffect(() => {
    if (authLoading) return;
    if (!profileId) { navigate('/login?next=/profile'); return; }
    if (profileId) {
      setLoading(true);
      setNotFound(false);
      setProfile(null);
      setEditing(false);
      fetchAll();
    }
  }, [profileId, authLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchProfileRow(): Promise<{ data: Profile | null; error: unknown; partial: boolean }> {
    // Minden fokozat időkorlátos és oszlop-fokozatos: korábban egyetlen
    // elakadt RPC / select('*') örökre skeletonban tartotta a saját
    // (tulajdonosi) profilt, grant-hibánál pedig egyáltalán nem töltött be.
    const timed = (promise: PromiseLike<{ data: unknown; error: { message?: string } | null }>) =>
      withTimeout(promise, 8_000, { data: null, error: { message: 'timeout' } });
    const resilientRow = async (full: string) => {
      const result = await runResilient(
        (select) => supabase.from('profiles').select(select).eq('id', profileId).limit(1),
        full,
        PUBLIC_PROFILE_COLUMNS,
        'id,username,full_name,avatar_url',
      );
      const rows = (result.data as unknown as Array<Record<string, unknown>> | null) ?? [];
      return { row: rows[0] ?? null, error: result.error };
    };
    if (!!user && user.id === profileId) {
      // Saját profil: minden mező, a rejtett településbeállítással együtt.
      const rpc = await timed(supabase.rpc('get_my_profile'));
      if (!rpc.error && rpc.data) {
        const row = (Array.isArray(rpc.data) ? rpc.data[0] ?? null : rpc.data) as Profile | null;
        if (row) return { data: row, error: null, partial: false };
      }
      const fallback = await timed(supabase.from('profiles').select('*').eq('id', profileId).maybeSingle());
      if (!fallback.error && fallback.data) {
        return { data: fallback.data as Profile, error: null, partial: false };
      }
      const { row, error } = await resilientRow(
        `${PUBLIC_PROFILE_COLUMNS},phone,contact_email,settlement,settlement_visible,is_admin,is_super_admin,is_banned,role`,
      );
      return {
        data: row as unknown as Profile | null,
        error: row ? null : error ?? fallback.error,
        // Kontaktmezők nélkül a mentés nem írhatja felül őket üresre.
        partial: Boolean(row) && !('phone' in (row as object) && 'contact_email' in (row as object)),
      };
    }
    // Nyilvános profil: a település csak akkor érkezik, ha a tulajdonos
    // láthatóvá tette (get_public_profile). Migráció előtt a közvetlen
    // nyilvános oszloplista a tartalék — abban település sosem szerepel.
    const rpc = await timed(supabase.rpc('get_public_profile', { p_profile_id: profileId }));
    if (!rpc.error) {
      return {
        data: (Array.isArray(rpc.data) ? rpc.data[0] ?? null : rpc.data) as Profile | null,
        error: null,
        partial: false,
      };
    }
    const { row, error } = await resilientRow(PUBLIC_PROFILE_COLUMNS);
    return { data: row as unknown as Profile | null, error: row ? null : error, partial: false };
  }

  async function fetchAll() {
    const seq = ++fetchSeqRef.current;
    // 1) A profil önmagában dönti el a betöltő állapotot. Korábban a
    // hirdetések/jelvény/értékelések/kedvencek Promise.all-ban vártak
    // együtt, így egyetlen elakadt melléklekérdezés az egész profilt
    // beragasztotta, hiába volt meg maga a profil.
    let profileRes: { data: Profile | null; error: unknown; partial: boolean };
    try {
      profileRes = await fetchProfileRow();
    } catch {
      profileRes = { data: null, error: { message: 'network' }, partial: false };
    }
    if (seq !== fetchSeqRef.current) return;
    setLoadError(Boolean(profileRes.error));
    setProfilePartial(profileRes.partial);
    if (!profileRes.data && !profileRes.error) {
      setNotFound(true);
    } else if (profileRes.data) {
      setProfile(profileRes.data);
    }
    setLoading(false);
    if (!profileRes.data) return;
    // Szerepprofilok + kedvenc termelők/vállalkozók száma (best-effort).
    void (async () => {
      try {
        const [producerRes, businessRes] = await Promise.all([
          supabase.from('producers').select('id,slug,name,is_active').eq('user_id', profileId).limit(1),
          supabase.from('local_businesses').select('id,slug,name,is_active,is_approved').eq('owner_id', profileId).limit(1),
        ]);
        if (seq !== fetchSeqRef.current) return;
        const producer = (producerRes.data?.[0] ?? null) as { id: string; slug: string | null; name: string; is_active?: boolean } | null;
        const business = (businessRes.data?.[0] ?? null) as { id: string; slug: string | null; name: string; is_active?: boolean; is_approved?: boolean } | null;
        setRoleProfiles({
          producer: producer && producer.is_active !== false ? { id: producer.id, slug: producer.slug, name: producer.name } : null,
          business: business && business.is_active !== false && business.is_approved !== false ? { id: business.id, slug: business.slug, name: business.name } : null,
        });
      } catch { /* szerepkártya nélkül is teljes a profil */ }
      if (!!user && user.id === profileId) {
        const followed = await loadFollowedFavorites(profileId as string);
        if (seq === fetchSeqRef.current) setFollowedFavCount(followed.length);
      }
    })();

    // 2) Mellékadatok best-effort, időkorláttal: hibájuk legfeljebb
    // üres listát / hibajelzést okoz, beragadást nem.
    const timed = <T,>(promise: PromiseLike<T>, fallback: unknown): Promise<T> =>
      withTimeout(promise, QUERY_TIMEOUT_MS, fallback as T);
    const empty = { data: null, error: { message: 'timeout' } };
    const [listingsRes, badgeRes, ratingsRes, reviewsRes] = await Promise.all([
      runResilient((select) => supabase.from('listings').select(select)
        .eq('seller_id', profileId).neq('status', 'deleted').order('created_at', { ascending: false }).limit(200),
        `${PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY}, seller:profiles(${PUBLIC_PROFILE_COLUMNS})`,
        `${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS})`, MINIMAL_LISTING_COLUMNS),
      timed(supabase.from('seller_badges').select('*').eq('seller_id', profileId).maybeSingle(), empty),
      timed(supabase.from('listing_ratings').select('*, rater:profiles(id, username, full_name, avatar_url)')
        .eq('rated_id', profileId).order('created_at', { ascending: false }).limit(20), empty),
      runResilient((select) => supabase.from('listing_reviews').select(select)
        .eq('reviewed_id', profileId).order('created_at', { ascending: false }).limit(30),
        '*, reviewer:profiles(id, username, full_name, avatar_url), listing:listings(id, title)',
        '*', 'id, reviewer_id, reviewed_id, score, comment, created_at'),
    ]);
    if (seq !== fetchSeqRef.current) return;
    setListings(((listingsRes.data || []) as unknown as Listing[]));
    setListingsError(Boolean(listingsRes.error));
    setBadge(badgeRes.data as SellerBadge | null);

    // Kedvencek, mentett keresések és árfigyelések csak saját profilnál —
    // ezek magánadatok, nyilvános profilon sosem jelennek meg.
    if (!!user && user.id === profileId) {
      const [favRes, savedRes, alertsRes] = await Promise.all([
        timed(supabase
          .from('favorites').select('listing_id, created_at')
          .eq('user_id', profileId).order('created_at', { ascending: false }).limit(200), empty),
        timed(loadSavedSearches(user.id), { searches: [], synced: false }),
        timed(loadPriceAlerts(user.id), { alerts: [], synced: false }),
      ]);
      if (seq !== fetchSeqRef.current) return;
      setSavedSearches(savedRes.searches);
      setPriceAlerts(alertsRes.alerts);
      setSavedSynced(savedRes.synced && alertsRes.synced);
      setFavoritesError(Boolean(favRes.error));
      const favRowsMeta = ((favRes.data || []) as Array<{ listing_id: string | null; created_at: string }>)
        .filter((d): d is { listing_id: string; created_at: string } => Boolean(d.listing_id));
      setFavoriteDates(Object.fromEntries(
        favRowsMeta.map((d) => [d.listing_id, d.created_at]),
      ));
      const favIds = favRowsMeta.map((d) => d.listing_id);
      if (favIds.length) {
        const favListings = await timed(supabase
          .from('listings')
          .select(`${PUBLIC_LISTING_COLUMNS}, seller:profiles(${PUBLIC_PROFILE_COLUMNS})`)
          .in('id', favIds).neq('status', 'deleted'), empty);
        if (seq !== fetchSeqRef.current) return;
        if (favListings.error) setFavoritesError(true);
        const byId = new Map(((favListings.data || []) as unknown as Listing[]).map((l) => [l.id, l]));
        setFavorites(
          favIds
            .map((id) => byId.get(id))
            .filter((l): l is Listing => Boolean(l))
            .map((l) => ({ ...l, is_favorited: true })),
        );
      } else setFavorites([]);
    } else {
      setFavorites([]);
      setFavoriteDates({});
      setSavedSearches([]);
      setPriceAlerts([]);
      setSavedSynced(false);
    }

    // Merge both rating sources, deduplicate by id, sort by date
    const legacyRatings = ((ratingsRes.data || []) as ListingRating[]).map((r) => ({ ...r, _source: 'legacy' as const }));
    const newReviews = ((reviewsRes.data || []) as unknown as import('../lib/types').ListingReview[]).map((r) => ({
      id: r.id,
      listing_id: r.listing_id || '',
      rater_id: r.reviewer_id,
      rated_id: r.reviewed_id,
      score: r.score,
      comment: r.comment,
      created_at: r.created_at,
      rater: r.reviewer,
      recommended: r.recommended,
      _source: 'new' as const,
    }));
    const merged = [...legacyRatings, ...newReviews].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
    setRatings(merged as ListingRating[]);

    // Sikerek idővonala és saját statisztika best-effort: SQL előtt
    // a sikerek a már betöltött eladásokból/értékelésekből állnak össze
    // személyes adat nélkül, a statisztika jelzi, hogy hamarosan jön.
    const [timeline, stats] = await Promise.all([
      profileId ? loadSuccessTimeline(profileId) : Promise.resolve(null),
      user && user.id === profileId ? loadMyListingStats() : Promise.resolve(null),
    ]);
    if (seq !== fetchSeqRef.current) return;
    if (timeline) {
      setSuccesses([...timeline].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20));
    } else {
      const fallback: SuccessTimelineItem[] = [
        ...((listingsRes.data || []) as unknown as Listing[])
          .filter((l) => l.status === 'sold')
          .map((l) => ({
            id: `sold-${l.id}`, kind: 'sold' as const, title: 'Sikeres eladás',
            detail: l.title, at: l.sold_at || l.updated_at || l.created_at,
            path: `/listing/${l.id}`,
          })),
        ...merged.map((r) => ({
          id: `rating-${r.id}`, kind: 'rating' as const, title: 'Új értékelés',
          detail: `${Number(r.score).toFixed(0)} csillag`, at: r.created_at, path: null,
        })),
      ];
      setSuccesses(fallback.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 20));
    }
    setListingStats(stats);
  }

  // Piszkozat újraközzététele: másolat készül, az eredeti eladott/
  // lezárt előzmény megmarad. Aukciónál a licitlépés, időtartam és
  // minimálár is megmarad; SQL előtt a régi 48 órás út marad tartaléknak.
  async function relistDraft(listing: Listing) {
    if (!isOwnProfile || !user || relistingId) return;
    setRelistingId(listing.id);
    try {
      if (listing.listing_type === 'auction') {
        const rpc = await supabase.rpc('relist_auction', { p_auction_id: listing.id });
        if (!rpc.error && rpc.data?.success && rpc.data.listing_id) {
          showToast('success', 'Aukció újraindítva', 'A piszkozat beállításai megmaradtak.');
          navigate(`/auction/${rpc.data.listing_id}?share=1`);
          return;
        }
        const rpcText = `${rpc.error?.code ?? ''} ${rpc.error?.message ?? ''}`;
        if (!/PGRST202|42883|could not find the function|function .* does not exist/i.test(rpcText)) {
          throw new Error(typeof rpc.data?.error === 'string' ? rpc.data.error : 'relist');
        }
      }
      const payload = {
        seller_id: user.id,
        title: listing.title,
        description: listing.description,
        price: listing.price,
        category_id: listing.category_id || null,
        condition: listing.condition,
        location: listing.location,
        settlement: listing.settlement,
        images: listing.images || [],
        listing_type: listing.listing_type,
        status: 'active',
        moderation_status: 'active',
        currency: listing.currency || 'HUF',
        negotiable: listing.negotiable,
        delivery_options: listing.delivery_options,
        ...(listing.listing_type === 'event' ? {
          event_starts_at: listing.event_starts_at ?? null,
          event_ends_at: listing.event_ends_at ?? null,
          event_place: listing.event_place ?? null,
        } : {}),
      };
      let { data: created, error } = await supabase.from('listings').insert(payload).select('id').single();
      if (error && /42703|pgrst204|column|schema cache/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
        const { moderation_status: _m, currency: _c, settlement: _s, delivery_options: _d, ...base } = payload;
        ({ data: created, error } = await supabase.from('listings').insert(base).select('id').single());
      }
      if (error || !created) throw error || new Error('relist');
      if (listing.listing_type === 'auction') {
        const price = Number(listing.price) || 0;
        const { error: auctionError } = await supabase.from('auctions').insert({
          listing_id: created.id, seller_id: user.id,
          starting_price: price, current_price: price, min_bid_increment: 500,
          duration_hours: 48, ends_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
          status: 'active',
        });
        if (auctionError) {
          await supabase.from('listings').update({ status: 'deleted' }).eq('id', created.id).eq('seller_id', user.id);
          throw auctionError;
        }
        showToast('success', 'Aukció újraindítva', '48 órás aukcióként közzétéve a piszkozatból.');
        navigate(`/auction/${created.id}`);
      } else {
        showToast('success', 'Újra közzétéve', 'A piszkozat másolata aktív hirdetésként megjelent.');
        navigate(`/listing/${created.id}`);
      }
    } catch {
      showToast('error', 'Az újraközzététel nem sikerült', 'Próbáld újra pár perc múlva.');
    } finally {
      setRelistingId(null);
    }
  }

  // ── Mentett keresések / árfigyelések (saját profil) ─────────────────────
  function savedSyncToast(synced: boolean, persisted: boolean, doneMessage: string) {
    if (!persisted) {
      showToast('error', 'Nem sikerült tartósan elmenteni ezen az eszközön.');
    } else if (user && !synced) {
      showToast('success', doneMessage, 'Ezen az eszközön kész, a fiókodba most nem sikerült szinkronizálni.');
      setSavedSynced(false);
    } else {
      showToast('success', doneMessage);
    }
  }

  async function handleToggleSavedSearch(search: SavedSearch) {
    if (!isOwnProfile) return;
    let updated: SavedSearch | null = null;
    let synced = false;
    let persisted = false;
    try {
      ({ search: updated, synced, persisted } = await toggleSavedSearchNotify(search.id, !search.notify, user?.id));
    } catch {
      showToast('error', 'A módosítás nem sikerült', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    if (updated) {
      setSavedSearches((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    }
    savedSyncToast(synced, persisted, updated?.notify ? 'Jelzés bekapcsolva' : 'Jelzés kikapcsolva');
  }

  async function handleUpdateSavedSearch(search: SavedSearch, patch: Partial<SavedSearch>) {
    if (!isOwnProfile) return;
    try {
      const { search: updated, synced, persisted } = await updateSavedSearch(search.id, patch, user?.id);
      if (updated) setSavedSearches((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      savedSyncToast(synced, persisted, patch.paused ? 'Mentett keresés szünetel' : 'Mentett keresés frissítve');
    } catch { showToast('error', 'A módosítás nem sikerült', 'Próbáld újra.'); }
  }

  async function handleRemoveSavedSearch(search: SavedSearch) {
    if (!isOwnProfile) return;
    let synced = false;
    let persisted = false;
    try {
      ({ synced, persisted } = await removeSavedSearch(search.id, user?.id));
    } catch {
      showToast('error', 'A törlés nem sikerült', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    setSavedSearches((prev) => prev.filter((s) => s.id !== search.id));
    savedSyncToast(synced, persisted, 'Mentett keresés törölve');
  }

  async function handleTogglePriceAlert(alert: PriceAlert) {
    if (!isOwnProfile) return;
    let updated: PriceAlert | null = null;
    let synced = false;
    let persisted = false;
    try {
      ({ alert: updated, synced, persisted } = await togglePriceAlertActive(alert.id, !alert.active, user?.id));
    } catch {
      showToast('error', 'A módosítás nem sikerült', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    if (updated) {
      setPriceAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    }
    savedSyncToast(synced, persisted, updated?.active ? 'Árfigyelés folytatva' : 'Árfigyelés szünetel');
  }

  async function handleUpdatePriceAlert(alert: PriceAlert, patch: Partial<PriceAlert>) {
    if (!isOwnProfile) return;
    try {
      const { alert: updated, synced, persisted } = await updatePriceAlert(alert.id, patch, user?.id);
      if (updated) setPriceAlerts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      savedSyncToast(synced, persisted, 'Árfigyelés frissítve');
    } catch { showToast('error', 'A módosítás nem sikerült', 'Próbáld újra.'); }
  }

  async function handleRemovePriceAlert(alert: PriceAlert) {
    if (!isOwnProfile) return;
    let synced = false;
    let persisted = false;
    try {
      ({ synced, persisted } = await removePriceAlert(alert.id, user?.id));
    } catch {
      showToast('error', 'A törlés nem sikerült', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
      return;
    }
    setPriceAlerts((prev) => prev.filter((a) => a.id !== alert.id));
    savedSyncToast(synced, persisted, 'Árfigyelés törölve');
  }

  function startEditing() {
    if (!profile || !isOwnProfile) return;
    setEditName(profile.full_name || '');
    setEditUsername(profile.username || '');
    setEditBio(profile.bio || '');
    setEditLocation(profile.location || '');
    setEditSettlement(profile.settlement || '');
    setEditSettlementVisible(profile.settlement_visible === true);
    setEditPhone(profile.phone || '');
    setEditEmail(profile.contact_email || '');
    setAvatarPreview(null);
    setUsernameError('');
    setSettlementError('');
    setEditing(true); // görgetés+fókusz az editing-effectben, az űrlaphoz
  }

  function cancelEditing() {
    setEditing(false);
    setAvatarPreview(null);
    setUsernameError('');
    setSettlementError('');
  }

  function handleSettlementChange(value: string) {
    setEditSettlement(value);
    setSettlementError('');
    // Ismert településnél a megyét automatikusan kitöltjük.
    const county = countyForSettlement(value);
    if (county) setEditLocation(county);
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user || !isOwnProfile) return;

    const validationError = validateImageFile(file);
    if (validationError) {
      showToast('error', validationError);
      e.target.value = '';
      return;
    }

    setUploadingAvatar(true);
    try {
    const prepared = await prepareImageForUpload(file, 'profile');
    const path = `${user.id}/avatar.${prepared.ext}`;

    const { error } = await supabase.storage.from('avatars').upload(path, prepared.blob, { upsert: true, contentType: prepared.contentType });
    if (error) {
      showToast('error', 'Kép feltöltése sikertelen.', 'Próbáld újra pár perc múlva.');
      setUploadingAvatar(false);
      return;
    }

    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
    // add cache-bust so the browser refreshes the image
    const url = `${urlData.publicUrl}?t=${Date.now()}`;
    setAvatarPreview(url);

    const { data: avatarRows, error: profileError } = await supabase.from('profiles').update({ avatar_url: urlData.publicUrl, updated_at: new Date().toISOString() }).eq('id', user.id).select('id');
    setUploadingAvatar(false);
    e.target.value = '';
    if (profileError || !avatarRows?.length) { setAvatarPreview(null); showToast('error', 'A profilkép mentése nem történt meg.', 'Próbáld újra pár perc múlva.'); return; }
    setProfile((prev) => prev ? { ...prev, avatar_url: urlData.publicUrl } : prev);
    showToast('success', 'Profilkép frissítve!');
    } catch {
      showToast('error', 'Kép feltöltése sikertelen.', 'Próbáld újra pár perc múlva.');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  }

  async function saveProfile() {
    if (!user || !isOwnProfile || profile?.id !== user.id || saving) return;
    setUsernameError('');
    setSettlementError('');
    if (editName.trim().length < 2 || editName.trim().length > 80) { showToast('error', 'A teljes név 2–80 karakter legyen.'); return; }
    if (editBio.trim().length > 1000) { showToast('error', 'A bemutatkozás legfeljebb 1000 karakter lehet.'); return; }
    if (editEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim())) { showToast('error', 'Adj meg érvényes kapcsolati e-mail-címet, vagy hagyd üresen.'); return; }
    if (editPhone.trim() && !/^[+0-9][0-9 \-/()]{6,24}$/.test(editPhone.trim())) { showToast('error', 'Adj meg érvényes telefonszámot, vagy hagyd üresen.'); return; }
    // Település: csak név menthető, pontos cím soha.
    const settlementValidationError = validateSettlement(editSettlement);
    if (settlementValidationError) {
      setSettlementError(settlementValidationError);
      showToast('error', settlementValidationError);
      return;
    }
    const settlement = normalizeSettlement(editSettlement);
    const settlementVisible = Boolean(settlement) && editSettlementVisible;
    const county = countyForSettlement(settlement) || editLocation || null;

    if (editUsername.trim() && !/^[a-zA-Z0-9_.-]{3,30}$/.test(editUsername.trim())) {
      setUsernameError('A felhasználónév 3–30 karakter lehet: betű, szám, pont, kötőjel vagy aláhúzás.');
      return;
    }
    // Username uniqueness check (exclude own record)
    if (editUsername.trim()) {
      let existing: { id: string } | null = null;
      let usernameCheckError: { message?: string } | null = null;
      try {
        ({ data: existing, error: usernameCheckError } = await supabase
        .from('profiles')
        .select('id')
        .eq('username', editUsername.trim())
        .neq('id', user.id)
        .maybeSingle());
      } catch {
        usernameCheckError = { message: 'network' };
      }
      if (usernameCheckError) {
        showToast('error', 'A felhasználónév ellenőrzése nem sikerült.', 'Próbáld újra pár perc múlva.');
        return;
      }
      if (existing) {
        setUsernameError('Ez a felhasználónév már foglalt.');
        return;
      }
    }

    setSaving(true);
    try {
    const basePayload = {
      full_name: editName.trim(),
      username: editUsername.trim() || null,
      bio: editBio.trim(),
      location: county,
      ...(!profilePartial || editPhone.trim() ? { phone: editPhone.trim() } : {}),
      ...(!profilePartial || editEmail.trim() ? { contact_email: editEmail.trim() } : {}),
      updated_at: new Date().toISOString(),
    };
    // Csak változott településbeállítást küldünk: migráció előtt így a
    // változatlan (üres/rejtett) állapot nem okoz részleges mentést.
    const settlementChanged =
      normalizeSettlement(profile?.settlement) !== settlement ||
      (profile?.settlement_visible === true) !== settlementVisible;
    let { data: updatedRows, error } = await supabase.from('profiles').update({
      ...basePayload,
      ...(settlementChanged ? { settlement, settlement_visible: settlementVisible } : {}),
    }).eq('id', user.id).select('id');

    // Migráció előtt a settlement-oszlopok még hiányozhatnak: ilyenkor a
    // többi adatot elmentjük, de a településbeállítást nem hallgatjuk el —
    // a szerkesztő nyitva marad, hogy a beállítás ne vesszen el.
    let settlementPending = false;
    if (settlementChanged && error && /settlement|column|schema cache/i.test(error.message || '')) {
      const retry = await supabase.from('profiles').update(basePayload).eq('id', user.id).select('id');
      error = retry.error;
      updatedRows = retry.data;
      settlementPending = !retry.error && Boolean(retry.data?.length);
    }

    if (error || !updatedRows?.length) {
      if (error && /username|duplicate|unique/i.test(error.message || '')) setUsernameError('Ez a felhasználónév már foglalt.');
      else showToast('error', 'A mentés nem történt meg.', 'Kérjük, ellenőrizd az adatokat, és próbáld újra.');
    } else {
      setProfile((prev) => prev ? {
        ...prev,
        full_name: editName.trim(),
        username: editUsername.trim() || null,
        bio: editBio.trim(),
        location: county,
        ...(settlementPending ? {} : { settlement, settlement_visible: settlementVisible }),
        phone: editPhone.trim(),
        contact_email: editEmail.trim(),
      } : prev);
      if (settlementPending) {
        setSettlementError('A többi adatod elmentődött. A településbeállítás az adatbázis-frissítés után lesz menthető — addig a településed nem jelenik meg nyilvánosan.');
        showToast('error', 'Profil mentve, település még nem', 'A településbeállítás az adatbázis-frissítés után menthető.');
      } else {
        showToast('success', 'Profil mentve!');
        setEditing(false);
      }
    }
    } catch {
      showToast('error', 'Mentés sikertelen.', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setSaving(false);
    }
  }

  // ── GDPR: adatexport + fióktörlés (csak saját profil) ─────────────────────
  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  async function exportMyData() {
    if (!user || !isOwnProfile || exporting) return;
    setExporting(true);
    const uid = user.id;
    const queries: Record<string, PromiseLike<{ data: unknown; error: unknown }>> = {
      profil: supabase.rpc('get_my_profile').then(async (r: { data: unknown; error: unknown }) => r.error || !r.data
        ? supabase.from('profiles').select('*').eq('id', uid)
        : { data: r.data, error: null }),
      hirdetesek: supabase.from('listings').select(PUBLIC_LISTING_COLUMNS).eq('seller_id', uid),
      hirdetes_elerhetosegek: fetchMyListingContacts(supabase, uid),
      kedvencek: supabase.from('favorites').select('*').eq('user_id', uid),
      beszelgetesek: supabase.from('conversations').select('*').or(`buyer_id.eq.${uid},seller_id.eq.${uid}`),
      uzenetek: supabase.from('messages').select('*').eq('sender_id', uid),
      licitek: supabase.rpc('get_my_auction_bids'),
      allashirdetesek: supabase.from('jobs').select('*').eq('poster_id', uid),
      allaskereso_hirdetesek: supabase.from('job_seeker_ads').select('id,user_id,title,description,category,type,location,remote,expected_salary_min,expected_salary_max,salary_currency,experience,photo_url,cover_url,shift,work_hours,suitable_for_student,suitable_for_retired,skill_tags,languages,certificates,has_driving_licence,has_own_car,available_immediately,available_from,travel_radius_km,preferred_settlements,found_job_at,status,moderation_status,expires_at,created_at,updated_at').eq('user_id', uid),
      termeloi_profil: supabase.from('producers').select('*').eq('user_id', uid),
      vallalkozas: supabase.from('local_businesses').select('*').eq('owner_id', uid),
      visszajelzesek: supabase.from('feedback').select('id,user_id,category,type,title,message,status,votes,page_url,page_path,rating,admin_notes,created_at,updated_at').eq('user_id', uid),
      bejelentesek: supabase.from('reports').select('*').eq('reporter_id', uid),
      aukciok: supabase.from('auctions').select(PUBLIC_AUCTION_COLUMNS).eq('seller_id', uid),
      aukcios_ertekelesek_adott: supabase.from('auction_reviews').select('*').eq('reviewer_id', uid),
      aukcios_ertekelesek_kapott: supabase.from('auction_reviews').select('*').eq('reviewed_id', uid),
      ertekelesek_adott: supabase.from('listing_reviews').select('*').eq('reviewer_id', uid),
      ertekelesek_kapott: supabase.from('listing_reviews').select('*').eq('reviewed_id', uid),
      mentett_keresesek: supabase.from('saved_searches').select('*').eq('user_id', uid),
      arfigyelesek: supabase.from('price_alerts').select('*').eq('user_id', uid),
      // Valós táblák: seller_follows/listing_comments/group_messages nem
      // létezik, miattuk az export mindig részlegesnek jelződött.
      kovetesek: supabase.from('profile_follows').select('*').eq('follower_id', uid),
      forum_temak: supabase.from('forum_threads').select('*').eq('author_id', uid),
      forum_hozzaszolasok: supabase.from('forum_replies').select('*').eq('author_id', uid),
      allas_jelentkezesek: supabase.from('job_applications').select('*').eq('applicant_id', uid),
      allas_ertekelesek: supabase.from('job_reviews').select('*').eq('reviewer_id', uid),
      arajanlatkeresek: supabase.from('business_quote_requests').select('*').eq('requester_id', uid),
      kedvenc_mappak: supabase.from('favorite_folders').select('*').eq('user_id', uid),
      ertesitesi_beallitasok: supabase.from('notification_preferences').select('*').eq('user_id', uid),
    };
    const result: Record<string, unknown> = {
      exportalt: new Date().toISOString(),
      felhasznalo: { id: uid, email: user.email ?? null },
    };
    const failed: string[] = [];
    try {
    for (const [key, query] of Object.entries(queries)) {
      try {
        const { data, error } = await query;
        if (error) { failed.push(key); result[key] = null; }
        else result[key] = data;
      } catch { failed.push(key); result[key] = null; }
    }
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `piacpro-adataim-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    if (failed.length) showToast('error', 'Az export részleges', `Ezek nem töltődtek be: ${failed.join(', ')}. Próbáld újra később a teljes exporthoz.`);
    else showToast('success', 'Adataid letöltve', 'A JSON fájl tartalmazza a fiókodhoz tartozó adatokat.');
    } catch {
      showToast('error', 'Az export nem sikerült', 'Próbáld újra később. Ha továbbra sem megy, jelezd a „Hiba vagy ötlet?” gombbal.');
    } finally {
      setExporting(false);
    }
  }

  async function deleteMyAccount() {
    if (!user || !isOwnProfile || deletingAccount) return;
    if (deleteConfirmText.trim().toUpperCase() !== 'TÖRLÉS') {
      showToast('error', 'A törléshez írd be pontosan: TÖRLÉS');
      return;
    }
    setDeletingAccount(true);
    let data: { success?: boolean; error?: string } | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data, error } = await supabase.rpc('delete_my_account'));
    } catch {
      error = { message: 'network' };
    }
    if (!error && data?.success === true) {
      showToast('success', 'Fiókod törölve');
      await signOut();
      navigate('/');
      return;
    }
    if (!error && data?.success === false) {
      // Az RPC kifejezetten elutasította (pl. szuperadmin): nem rögzítünk
      // törlési kérelmet és nem jelentkeztetünk ki hamis sikerrel.
      setDeletingAccount(false);
      showToast('error', 'A fiók nem törölhető innen', data.error && /[áéíóöőüű]/i.test(data.error) ? data.error : 'Próbáld újra később, vagy jelezd a „Hiba vagy ötlet?” gombbal.');
      return;
    }
    // Ha az RPC még nincs telepítve: rögzített törlési kérelem, amit az
    // üzemeltető legkésőbb 30 napon belül teljesít (GDPR).
    let requestError: { message?: string; code?: string } | null = null;
    try {
      ({ error: requestError } = await supabase
        .from('account_deletion_requests')
        .insert({ user_id: user.id, email: user.email ?? null, status: 'pending' }));
    } catch {
      requestError = { message: 'network' };
    }
    setDeletingAccount(false);
    if (requestError && !/duplicate|unique|already/i.test(requestError.message || '')) {
      showToast('error', 'A törlés most nem indítható el', 'Próbáld újra később. Ha továbbra sem megy, jelezd a „Hiba vagy ötlet?” gombbal, vagy postai úton az üzemeltető címén (Szabályzat oldal).');
      return;
    }
    if (requestError) {
      showToast('success', 'Törlési kérelmed már rögzítve van', 'Fiókodat és adataidat legkésőbb 30 napon belül töröljük. Most kijelentkeztetünk.');
      await signOut();
      navigate('/');
      return;
    }
    showToast('success', 'Törlési kérelmed rögzítve', 'Fiókodat és adataidat legkésőbb 30 napon belül töröljük. Most kijelentkeztetünk.');
    await signOut();
    navigate('/');
  }

  // ── loading / not-found states ─────────────────────────────────────────────

  if (loading || authLoading) {
    return (
      <div role="status" aria-label="Profil betöltése" className="profile-unified mx-auto w-full max-w-6xl space-y-4">
        <div className="flex min-h-40 flex-col items-center justify-center rounded-piac-lg border border-piac-line bg-piac-paper px-5 text-center">
          <p className="font-serif text-xl font-bold text-piac-graphite">Profil betöltése…</p>
          <p className="mt-1 text-sm text-piac-muted">Egy pillanat, a profil adatai érkeznek.</p>
        </div>
        <div aria-hidden="true" className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="rounded-2xl border border-piac-line bg-piac-paper p-4">
              <div className="h-4 w-2/3 animate-pulse rounded bg-piac-honey" />
              <div className="mt-3 h-3 w-1/3 animate-pulse rounded bg-piac-honey" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (notFound || loadError) {
    return (
      <div className="max-w-md mx-auto text-center py-24 px-4 space-y-5">
        <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-20 w-20 rounded-piac-lg object-cover" /></div>
        <div>
          <h2 className="text-xl font-bold mb-2">{loadError ? 'A profil betöltése nem sikerült' : 'Felhasználó nem található'}</h2>
          <p role={loadError ? 'alert' : undefined} className="text-piac-muted text-sm leading-relaxed">
            {loadError ? 'Ez betöltési hiba is lehet — próbáld újra.' : 'Ez a profil nem létezik, vagy törölték.'}
          </p>
        </div>
        {loadError
          ? <button type="button" onClick={() => { setLoading(true); fetchAll(); }} className="rounded-full bg-piac-burgundy px-6 py-3 font-bold text-white">Újrapróbálom</button>
          : <button type="button" onClick={() => navigate('/search')} className="rounded-full bg-piac-burgundy px-6 py-3 font-bold text-white">Hirdetések böngészése</button>}
      </div>
    );
  }

  if (!profile) return null;

  // Tesztadat más profilján nem jelenik meg (nem törlődik); saját
  // profilján a tulajdonos továbbra is látja, ne higgye töröltnek.
  const visibleListings = isOwnProfile ? listings : hideTestData(listings);
  const activeListings   = visibleListings.filter((l) => l.status === 'active' && l.listing_type !== 'auction');
  const auctionListings  = visibleListings.filter((l) => l.listing_type === 'auction' && l.status === 'active');
  // Elkelt/lezárt 24 óráig nyilvános; utána csak a tulajdonosnak
  // marad meg piszkozatként a saját profilján.
  // Profilról üzenet: valódi beszélgetést nyitunk (korábban csak az üres
  // Üzenetek oldalra vitt, ahol nem volt hova írni).
  async function openProfileChat() {
    if (!user || !profileId || isOwnProfile || openingChat) return;
    setOpeningChat(true);
    try {
      const { url, error } = await resolveConversationOpenUrl({
        buyerId: user.id, sellerId: profileId, context: { kind: 'general', tag: 'profile' },
      });
      if (url) navigate(url);
      else showToast('error', 'A beszélgetés megnyitása nem sikerült', error ?? 'Próbáld újra.');
    } catch {
      showToast('error', 'A beszélgetés megnyitása nem sikerült', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setOpeningChat(false);
    }
  }

  const soldListings     = visibleListings.filter((l) => l.status === 'sold' && (isOwnProfile || isPubliclyVisibleListing(l)));
  const draftListings    = isOwnProfile
    ? visibleListings.filter((l) => (l.status === 'sold' || l.status === 'ended') && !isPubliclyVisibleListing(l))
    : [];
  const allListings = [...activeListings, ...auctionListings, ...soldListings,
    ...(isOwnProfile ? draftListings.filter((l) => !soldListings.some((x) => x.id === l.id)) : [])];
  const displayedListings =
    listingTab === 'active'    ? activeListings :
    listingTab === 'sold'      ? soldListings :
    listingTab === 'auctions'  ? auctionListings :
    listingTab === 'drafts'    ? draftListings :
    listingTab === 'favorites' ? favorites :
    allListings;

  // Adategyezés: ha a lista teljesen betöltött (nem érte el a 200-as
  // korlátot és nincs hiba), a számláló a megjelenített listából jön,
  // nem külön lekérdezésből — így szám és lista sosem tér el.
  const listingsComplete = !listingsError && listings.length < 200;
  const activeCount = listingsComplete ? activeListings.length : (exactCounts.active ?? activeListings.length);
  const auctionCount = listingsComplete ? auctionListings.length : (exactCounts.auctions ?? auctionListings.length);
  const favoriteCount = (favoritesError ? (exactCounts.favorites ?? favorites.length) : favorites.length) + followedFavCount;
  const avgRating = Number(profile.avg_rating) > 0 ? Number(profile.avg_rating) : Number(badge?.avg_score) > 0 ? Number(badge?.avg_score) : ratings.length ? ratings.reduce((a, r) => a + Number(r.score || 0), 0) / ratings.length : 0;
  const ratingCount = exactCounts.ratings ?? ratings.length;
  const effectiveTotalSales = Math.max(profile.total_sales ?? 0, soldListings.length);
  const rank = resolveRank({ ...profile, total_sales: effectiveTotalSales });
  const rankHint = nextRankHint({ ...profile, total_sales: effectiveTotalSales, total_reviews: Math.max(profile.total_reviews ?? 0, ratingCount) });
  const onlineStatus = getOnlineStatus(profile.last_seen);
  const displayName = formatPersonName(profile.full_name) || normalizeDisplayText(profile.username) || 'Névtelen felhasználó';
  // Nyilvános helyszín: település csak látható beállításnál (az RPC is így adja).
  const locationLabel = publicLocationLabel(profile);
  const ownSettlement = normalizeSettlement(profile.settlement);
  const ownLocationDetail = isOwnProfile
    ? ownSettlement
      ? profile.settlement_visible
        ? `${ownSettlement} — nyilvánosan látszik a profilodon${profile.location ? ` (${profile.location})` : ''}.`
        : `${ownSettlement} — csak te látod, másoknak ${profile.location ? `csak a megye (${profile.location})` : 'nem jelenik meg helyszín'}.`
      : profile.location
        ? `Település nincs megadva; mások a megyét látják (${profile.location}).`
        : 'Még nem adtál meg települést vagy megyét.'
    : null;
  const activity = buildProfileActivity({
    listings,
    ratings,
    joinedAt: profile.created_at,
    // Magánesemények kizárólag saját profilnál kerülnek az aktivitásba.
    favorites: isOwnProfile
      ? favorites.map((listing) => ({ listing, favoritedAt: favoriteDates[listing.id] }))
      : undefined,
    savedSearches: isOwnProfile
      ? savedSearches.map((search) => ({
          id: search.id, name: search.name, createdAt: search.createdAt, path: savedSearchUrl(search),
        }))
      : undefined,
    priceAlerts: isOwnProfile
      ? priceAlerts.map((alert) => ({
          id: alert.id,
          title: alert.title,
          createdAt: alert.createdAt,
          path: alert.listingId
            ? `/listing/${alert.listingId}`
            : `/search?q=${encodeURIComponent(alert.query)}&maxPrice=${alert.targetPrice}`,
        }))
      : undefined,
    limit: 8,
  });

  return (
    <div data-hide-chat-launcher="true" className="mx-auto w-full max-w-6xl space-y-6 pb-4 pt-2 lg:max-w-[1240px] lg:space-y-3 lg:pt-0">
      {isOwnProfile && <OnboardingChecklist />}

      {/* ── PROFILE HEADER ─────────────────────────────────────────── */}
      <div className="world-identity-card piac-card !p-0 scroll-mt-[calc(var(--piac-sticky-header-h,120px)+16px)] rounded-piac-lg overflow-hidden">
        {/* Borító: elefántcsont alap, bordó kiemelés, vékony magyar minta */}
        <div className="relative h-12 sm:h-16 lg:h-[32px]" style={{ background: 'linear-gradient(135deg,#f3e7cf 0%,#f7f1e7 55%,rgba(122,31,43,.16) 100%)' }}>
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-2 opacity-35"
            style={{
              background:
                'repeating-linear-gradient(45deg, rgba(122,31,43,.28) 0 1px, transparent 1px 12px), repeating-linear-gradient(-45deg, rgba(169,130,75,.28) 0 1px, transparent 1px 12px)',
            }}
          />
          <div className="absolute right-6 top-3 hidden text-[11px] font-semibold uppercase tracking-[.22em] text-piac-burgundy/70 sm:block">PiacPro · magyar közösség</div>
        </div>

        <div className="profile-header-inner relative -mt-6 flex flex-col px-4 pb-5 sm:px-6 lg:-mt-6 lg:block lg:px-7 lg:pb-3">
          <div className="order-1 flex justify-center lg:justify-start">
            {/* Avatar */}
            <div className="relative group">
              <div className="h-[104px] w-[104px] lg:w-16 lg:h-16 rounded-full ring-2 ring-[#c9a227] shadow-[0_0_0_4px_#fffdf8,0_10px_24px_rgba(90,60,30,0.16)] overflow-hidden">
                <AvatarImage
                  src={avatarPreview || profile.avatar_url}
                  size="xl"
                  name={displayName}
                />
              </div>

              {/* Online dot */}
              <span className={`absolute bottom-1 left-1 lg:left-auto lg:bottom-0 lg:right-0 w-4 h-4 lg:w-3.5 lg:h-3.5 rounded-full border-2 border-[#fffdf8] ${
                onlineStatus === 'online' ? 'bg-emerald-500' :
                onlineStatus === 'recently' ? 'bg-amber-400' : 'bg-[#b7a582]'
              }`} />

              {/* Verified badge */}
              {profile.verified && (
                <div className="absolute -top-1.5 -right-1.5 w-6 h-6 bg-piac-burgundy rounded-full flex items-center justify-center border-2 border-[#fffdf8]">
                  <ShieldCheck className="w-3.5 h-3.5 text-white" />
                </div>
              )}

              {/* Avatar upload overlay — own profile only */}
              {isOwnProfile && editing && (
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={uploadingAvatar}
                  aria-label="Profilkép módosítása"
                  className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                >
                  {uploadingAvatar
                    ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    : <Camera className="w-6 h-6 text-white" />
                  }
                </button>
              )}
              <input
                ref={avatarInputRef}
                type="file"
                accept={IMAGE_ACCEPT}
                className="hidden"
                onChange={handleAvatarChange}
              />
            </div>
          </div>

            {/* Actions: mobilon név/bio alatt Megosztás + Szerkesztés, PC-n jobb felül */}
            <div className="profile-actions order-3 mt-4 grid w-full grid-cols-2 gap-3 lg:absolute lg:right-7 lg:top-9 lg:mt-0 lg:flex lg:w-auto lg:gap-2">
              <ShareButton
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-piac-burgundy/50 bg-piac-paper px-4 py-2.5 text-sm font-semibold text-piac-burgundy transition-colors hover:bg-piac-burgundy/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy lg:min-h-[44px] lg:w-auto"
                showQr
                qrTitle={`${displayName} – PiacPro profil`}
                target={{
                  path: `/profile/${profile.id}`,
                  title: `${displayName} – PiacPro profil`,
                  text: `${displayName} profilja a PiacPrón${locationLabel ? ` (${locationLabel})` : ''}`,
                }}
              />
              {!isOwnProfile && (
                <FollowButton
                  targetType="profile"
                  targetId={profile.id}
                  targetUserId={profile.id}
                  targetName={displayName}
                />
              )}
              {isOwnProfile ? (
                editing ? (
                  <>
                    <button onClick={saveProfile} disabled={saving}
                      className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 piac-pill-active text-white text-sm font-medium rounded-xl transition-all disabled:opacity-60 hover:scale-[1.02]">
                      <Save className="w-4 h-4" />{saving ? 'Mentés…' : 'Mentés'}
                    </button>
                    <button onClick={cancelEditing}
                      className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 piac-pill text-piac-muted text-sm font-medium rounded-xl hover:text-piac-graphite transition-colors">
                      <X className="w-4 h-4" />Mégse
                    </button>
                  </>
                ) : (
                  <button onClick={startEditing}
                    className="flex min-h-[48px] w-full items-center justify-center gap-1.5 rounded-xl border border-piac-burgundy bg-piac-burgundy px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-piac-burgundy-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2 lg:min-h-[44px] lg:w-auto">
                    <Pencil className="w-4 h-4 text-white" aria-hidden="true" /><span className="lg:hidden">Szerkesztés</span><span className="hidden lg:inline">Profil szerkesztése</span>
                  </button>
                )
              ) : user && (
                <button onClick={() => void openProfileChat()} disabled={openingChat}
                  className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 piac-pill text-piac-graphite text-sm font-medium rounded-xl hover:bg-white/10 transition-colors disabled:opacity-60">
                  <MessageCircle className="w-4 h-4 text-piac-burgundy" />{openingChat ? 'Megnyitás…' : 'Üzenetküldés'}
                </button>
              )}
            </div>

          {/* Name + badges */}
          <div className="order-2 mt-3 w-full text-center lg:mt-1 lg:text-left">
            {editing ? (
              /* ── EDIT FORM ─────────────────────────────────────── */
              <div ref={editFormRef} className="profile-edit-form scroll-mt-36 space-y-4 pb-24 sm:pb-4">
                <div>
                  <p className="text-xs text-piac-muted mb-1 flex items-center gap-1.5">
                    <Camera className="w-3 h-3" />Profilkép módosításához kattints a képre
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-piac-muted mb-1">Teljes név</label>
                    <input ref={editNameRef} type="text" value={editName} onChange={(e) => setEditName(e.target.value)}
                      placeholder="Pl. Kovács János" aria-label="Teljes név" maxLength={80}
                      className="w-full px-3 min-h-[44px] py-2.5 piac-input rounded-xl text-piac-graphite placeholder-[#8a7a68] focus:outline-none text-base sm:text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-piac-muted mb-1">Felhasználónév</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-piac-muted text-sm">@</span>
                      <input type="text" value={editUsername} onChange={(e) => { setEditUsername(e.target.value); setUsernameError(''); }}
                        placeholder="felhasznalonev" aria-label="Felhasználónév" maxLength={30}
                        className={`w-full pl-7 pr-3 min-h-[44px] py-2.5 piac-input rounded-xl text-piac-graphite placeholder-[#8a7a68] focus:outline-none text-base sm:text-sm ${usernameError ? 'ring-1 ring-red-500/50' : ''}`} />
                    </div>
                    {usernameError && <p className="text-xs text-red-400 mt-1">{usernameError}</p>}
                  </div>
                </div>

                <div>
                  <label htmlFor="profile-bio" className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-piac-graphite">
                    <FileText className="h-4 w-4 text-piac-burgundy" aria-hidden="true" />Bemutatkozás
                  </label>
                  <textarea ref={bioRef} id="profile-bio" value={editBio} onChange={(e) => setEditBio(e.target.value)}
                    onFocus={keepBioVisible}
                    rows={7} maxLength={1000} placeholder="Írj pár szót magadról, mit árulsz, hogyan kommunikálsz…" aria-label="Bemutatkozás"
                    className="profile-bio-textarea w-full scroll-mb-40 scroll-mt-32 px-4 py-3 piac-input rounded-2xl text-piac-graphite placeholder-[#8a7a68] focus:outline-none resize-y text-base leading-relaxed" />
                  <p className="mt-1 text-right text-xs text-[#5c5145]">{editBio.length}/1000</p>
                </div>

                {/* Település + láthatóság — pontos cím sosem kérünk */}
                <fieldset className="rounded-2xl border border-piac-line bg-piac-ivory p-4">
                  <legend className="flex items-center gap-1.5 px-1 text-sm font-bold text-piac-graphite">
                    <MapPin className="h-4 w-4 text-piac-burgundy" aria-hidden="true" />
                    Település és láthatóság
                  </legend>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="profile-settlement" className="mb-1 block text-xs font-semibold text-piac-muted">
                        Település (csak a neve)
                      </label>
                      <input
                        id="profile-settlement"
                        type="text"
                        value={editSettlement}
                        onChange={(e) => handleSettlementChange(e.target.value)}
                        placeholder="Pl. Kesztölc"
                        maxLength={80}
                        autoComplete="address-level2"
                        list="piacpro-profile-settlements"
                        aria-invalid={Boolean(settlementError)}
                        aria-describedby="profile-settlement-help"
                        className={`min-h-[44px] w-full rounded-xl px-3 py-2.5 text-base sm:text-sm piac-input focus:outline-none ${settlementError ? 'ring-1 ring-red-500/60' : ''}`}
                      />
                      <datalist id="piacpro-profile-settlements">
                        {SETTLEMENTS.map((settlement) => (
                          <option key={settlement.name} value={settlement.name} label={settlement.county} />
                        ))}
                      </datalist>
                      <p id="profile-settlement-help" className="mt-1 text-xs leading-relaxed text-piac-muted">
                        Utcát, házszámot vagy irányítószámot ne írj be — pontos címet a PiacPro nem kér és nem tárol.
                      </p>
                      {settlementError && (
                        <p role="alert" className="mt-1 text-xs font-semibold text-red-700">{settlementError}</p>
                      )}
                    </div>
                    <div>
                      <label htmlFor="profile-county" className="mb-1 block text-xs font-semibold text-piac-muted">
                        Megye (nyilvánosan látszik)
                      </label>
                      <select
                        id="profile-county"
                        value={editLocation}
                        onChange={(e) => setEditLocation(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl px-3 py-2.5 text-base sm:text-sm piac-input focus:outline-none"
                      >
                        <option value="">Válassz megyét</option>
                        {editLocation && !(HUNGARIAN_COUNTIES as readonly string[]).includes(editLocation) && (
                          <option value={editLocation}>{editLocation} (jelenlegi)</option>
                        )}
                        {HUNGARIAN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <p className="mt-1 text-xs leading-relaxed text-piac-muted">
                        Ismert településnél a megyét automatikusan kitöltjük.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={editSettlementVisible}
                    aria-label={`Település láthatósága mások számára: ${editSettlementVisible ? 'bekapcsolva' : 'kikapcsolva'}`}
                    onClick={() => setEditSettlementVisible((v) => !v)}
                    className="mt-3 flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-piac-line bg-piac-paper px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2"
                  >
                    {editSettlementVisible
                      ? <Eye className="h-5 w-5 shrink-0 text-piac-burgundy" aria-hidden="true" />
                      : <EyeOff className="h-5 w-5 shrink-0 text-piac-burgundy" aria-hidden="true" />}
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-piac-graphite">
                        {editSettlementVisible ? 'A településem látszik másoknak' : 'A településem rejtve van mások elől'}
                      </span>
                      <span className="block text-xs text-piac-muted">
                        {editSettlementVisible
                          ? 'Csak a település neve jelenik meg, pontos cím soha.'
                          : 'Mások legfeljebb a megyét láthatják.'}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="relative h-6 w-11 shrink-0 rounded-full transition-colors"
                      style={{ background: editSettlementVisible ? '#7a1f2b' : '#d8c9a8' }}
                    >
                      <span
                        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
                        style={{ left: editSettlementVisible ? 22 : 2 }}
                      />
                    </span>
                  </button>

                  <p className="mt-3 rounded-xl bg-piac-paper px-3 py-2 text-sm text-[#4a4239]" aria-live="polite">
                    <span className="font-bold text-piac-graphite">Mások ezt látják:</span>{' '}
                    {locationVisibilityPreview(
                      editSettlement,
                      countyForSettlement(editSettlement) || editLocation,
                      editSettlementVisible,
                    )}
                  </p>
                </fieldset>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs text-piac-muted">
                      <Phone className="h-3 w-3" aria-hidden="true" />Telefon
                    </label>
                    <input type="tel" value={editPhone} onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="+36 30 000 0000" aria-label="Telefonszám"
                      className="min-h-[44px] w-full rounded-xl px-3 py-2.5 text-base sm:text-sm piac-input placeholder-[#8a7a68] focus:outline-none" />
                  </div>
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs text-piac-muted">
                      <Mail className="h-3 w-3" aria-hidden="true" />Kapcsolati email
                    </label>
                    <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="email@pelda.hu" aria-label="E-mail-cím"
                      className="min-h-[44px] w-full rounded-xl px-3 py-2.5 text-base sm:text-sm piac-input placeholder-[#8a7a68] focus:outline-none" />
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[#5c5145]">
                  Ez nem a belépési e-mail-címed. A kapcsolati e-mail opcionális: hirdetés feladásakor előtöltjük, és csak akkor látható másoknak, ha a hirdetésben is megadod. A telefonszámra ugyanez vonatkozik.
                </p>
                <div className="profile-edit-actions sticky bottom-3 z-30 flex gap-2 rounded-2xl border border-piac-line bg-piac-paper/95 p-2 shadow-xl backdrop-blur">
                  <button type="button" onClick={saveProfile} disabled={saving}
                    className="flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-piac-burgundy px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">
                    <Save className="h-4 w-4" aria-hidden="true" />{saving ? 'Mentés…' : 'Mentés'}
                  </button>
                  <button type="button" onClick={cancelEditing}
                    className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-piac-line bg-white px-4 py-2.5 text-sm font-semibold text-piac-graphite">
                    <X className="h-4 w-4" aria-hidden="true" />Mégse
                  </button>
                </div>
              </div>
            ) : (
              /* ── VIEW MODE ─────────────────────────────────────── */
              <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_260px] lg:gap-10">
               <div className="min-w-0">
                <div className="flex items-start gap-3 flex-wrap">
                  <div className="flex-1 min-w-0">
                    <h1 className="font-serif pt-1 text-[32px] lg:text-[25px] font-bold text-piac-graphite leading-[1.2] [overflow-wrap:anywhere]">{displayName}</h1>
                    {profile.username && profile.full_name && (
                      <p className="text-piac-muted text-sm mt-0.5">@{profile.username}</p>
                    )}
                  </div>
                </div>

                {/* Badges row */}
                <div className="flex flex-wrap items-center justify-center gap-2 mt-3 lg:mt-1.5 lg:justify-start">
                  <RankBadge rank={rank} />
                  {profile.verified && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold bg-piac-burgundy/10 border-piac-burgundy/20 text-piac-burgundy">
                      <ShieldCheck className="w-3.5 h-3.5" />Ellenőrzött
                    </div>
                  )}
                  {/* Online status */}
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${
                    onlineStatus === 'online'   ? 'bg-emerald-500/10 border-emerald-600/25 text-emerald-800' :
                    onlineStatus === 'recently' ? 'bg-amber-500/10 border-amber-500/20 text-piac-burgundy' :
                                                  'piac-pill text-piac-muted'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                      onlineStatus === 'online' ? 'bg-emerald-500 animate-pulse' :
                      onlineStatus === 'recently' ? 'bg-amber-400' : 'bg-[#b7a582]'
                    }`} />
                    {getOnlineLabel(profile.last_seen)}
                  </span>
                </div>

                {/* Bio: hosszú bemutatkozás alapból rövidítve, lenyitható */}
                {profile.bio && (() => {
                  const bioIsLong = profile.bio.trim().length > 280 || profile.bio.split('\n').length > 4;
                  return (
                    <div className="mx-auto mt-3 max-w-xl lg:mx-0 lg:mt-1.5 lg:max-w-none">
                      <p
                        id="profile-bio-text"
                        className={`whitespace-pre-line text-center text-sm leading-relaxed lg:text-left text-piac-graphite [overflow-wrap:anywhere] ${bioIsLong && !bioExpanded ? 'line-clamp-4 lg:line-clamp-2' : ''}`}
                      >
                        {normalizeDisplayText(bioIsLong && !bioExpanded ? profile.bio.replace(/\s+/g, ' ') : profile.bio)}
                      </p>
                      {bioIsLong && (
                        <button
                          type="button"
                          onClick={() => setBioExpanded((v) => !v)}
                          aria-expanded={bioExpanded}
                          aria-controls="profile-bio-text"
                          className="mt-1 inline-flex min-h-[44px] lg:min-h-[28px] items-center rounded-lg px-1 text-sm font-semibold text-piac-burgundy underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy"
                        >
                          {bioExpanded ? 'Kevesebb' : 'Tovább olvasom'}
                        </button>
                      )}
                    </div>
                  );
                })()}

               </div>
               <div className="min-w-0 lg:pt-2">
                {/* Meta chips */}
                <div className="flex flex-wrap justify-center gap-2 mt-3 lg:mt-0 lg:flex-col lg:items-start lg:justify-start">
                  {isOwnProfile && ownSettlement ? (
                    <span className="flex items-center gap-1 piac-pill px-3 py-1 lg:py-1.5 rounded-lg text-xs leading-snug text-[#4a4239]">
                      <MapPin className="w-3 h-3 shrink-0 text-piac-burgundy" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block break-words">{ownSettlement}{profile.location ? ` · ${profile.location}` : ''}</span>
                        <span className="mt-0.5 block font-semibold text-piac-burgundy lg:text-[11px]">
                          {profile.settlement_visible ? 'Nyilvánosan látszik' : 'Csak te látod'}
                        </span>
                      </span>
                    </span>
                  ) : locationLabel ? (
                    <span className="flex items-center gap-1 piac-pill px-3 py-1 rounded-lg text-xs text-piac-muted">
                      <MapPin className="w-3 h-3 text-piac-burgundy" aria-hidden="true" />{locationLabel}
                    </span>
                  ) : null}
                  <span className="flex items-center gap-1 piac-pill px-3 py-1 rounded-lg text-xs text-piac-muted">
                    <Calendar className="w-3 h-3 text-piac-burgundy" />{formatRelativeTime(profile.created_at)} óta tag
                  </span>
                </div>

                {/* Értékelés egy sorban; a jelvény csak egyszer, a név mellett látszik */}
                {ratingCount > 0 && avgRating > 0 && (
                  <div className="mt-3 lg:mt-2 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
                    <StarRating score={avgRating} />
                    <span className="text-sm font-bold text-piac-graphite">{avgRating.toFixed(1).replace('.', ',')}</span>
                    <span className="text-sm text-piac-muted">({ratingCount} értékelés)</span>
                    {(profile.positive_ratio ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-piac-burgundy">
                        <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />{Math.round(profile.positive_ratio)}% pozitív
                      </span>
                    )}
                  </div>
                )}
                {/* A régi seller-badge szándékosan nem jelenik meg: a rang az egyetlen jelvény. */}
               </div>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* ── ELÉRÉSEK + STATISZTIKA: PC-n egy sorban, mobilon egymás alatt ── */}
      <div className={`space-y-6 lg:grid lg:items-stretch lg:gap-3 lg:space-y-0 ${(profile.is_producer_approved && roleProfiles.producer) || (profile.is_business_owner && roleProfiles.business) ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]' : 'lg:grid-cols-1'}`}>
      {(() => {
        const cards: Array<{ key: string; label: string; detail: string; Icon: typeof Package; tile: string; onClick: () => void }> = [
          ...(profile.is_producer_approved && roleProfiles.producer ? [{
            key: 'producer', label: 'Termelői profil', detail: 'Alapadatok és bemutatkozás', Icon: Leaf, tile: 'bg-[#f7e8e9] text-piac-burgundy',
            onClick: () => navigate(`/producers/${roleProfiles.producer!.slug || roleProfiles.producer!.id}`),
          }] : []),
          ...(profile.is_business_owner && roleProfiles.business ? [{
            key: 'business', label: 'Vállalkozói profil', detail: 'Cég és elérhetőségek', Icon: Store, tile: 'bg-[#f7e8e9] text-piac-burgundy',
            onClick: () => navigate(`/helyi-vallalkozasok/${roleProfiles.business!.slug || roleProfiles.business!.id}`),
          }] : []),
          {
            key: 'listings', label: isOwnProfile ? 'Hirdetéseim' : 'Hirdetések',
            detail: 'Aktív és lezárt hirdetések', Icon: FileText, tile: 'bg-[#f7e8e9] text-piac-burgundy',
            onClick: () => { setListingTab('active'); document.getElementById('profile-listings')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
          },
        ];
        const cols = cards.length >= 3 ? 'grid-cols-3' : cards.length === 2 ? 'grid-cols-2' : 'grid-cols-1';
        const roleCount = cards.filter((c) => c.key === 'producer' || c.key === 'business').length;
        return (
          <nav aria-label="Profil elérései" className={`grid ${cols} gap-2 sm:gap-3 lg:h-full ${roleCount === 0 ? 'lg:hidden' : roleCount === 1 ? 'lg:grid-cols-1' : 'lg:grid-cols-2'}`}>
            {cards.map(({ key, label, detail, Icon, tile, onClick }) => (
              <button
                key={key}
                type="button"
                onClick={onClick}
                className={`group relative flex min-h-[132px] lg:min-h-[64px] flex-col ${key === 'listings' || key === 'favorites' ? 'lg:hidden' : ''} items-center justify-center gap-1 rounded-piac-lg lg:rounded-2xl border border-piac-line bg-piac-paper px-2 py-3 lg:py-2 text-center shadow-piac transition hover:border-piac-burgundy/40 hover:bg-piac-ivory focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2`}
              >
                <span className={`flex h-11 w-11 lg:h-8 lg:w-8 items-center justify-center rounded-full lg:rounded-xl ${tile}`}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="font-serif text-[15px] font-bold leading-tight text-piac-graphite lg:font-sans lg:text-sm">{label}</span>
                <span className="text-[11px] leading-tight text-piac-muted sm:text-xs">{detail}</span>
                <ChevronRight className="absolute bottom-2 right-2 h-4 w-4 text-piac-burgundy lg:hidden" aria-hidden="true" />
              </button>
            ))}
          </nav>
        );
      })()}

      {/* ── STATISZTIKA SÁV (2. terv): 4 szám ── */}
      <div className="grid grid-cols-4 overflow-hidden rounded-piac-lg lg:rounded-2xl border border-piac-line bg-piac-paper py-4 lg:h-full lg:items-center lg:py-1.5 shadow-piac" aria-label="Profil statisztika">
        {[
          { label: 'Hirdetések', value: activeCount, onClick: () => { setListingTab('active'); document.getElementById('profile-listings')?.scrollIntoView({ behavior: 'smooth' }); } },
          { label: 'Eladott', value: soldCount ?? soldListings.length, onClick: () => { setListingTab('sold'); document.getElementById('profile-listings')?.scrollIntoView({ behavior: 'smooth' }); } },
          ...(isOwnProfile
            ? [
                { label: 'Kedvencek', value: favoriteCount, onClick: () => { setListingTab('favorites'); document.getElementById('profile-listings')?.scrollIntoView({ behavior: 'smooth' }); } },
                { label: 'Mentett keresés', value: savedSearches.length, onClick: () => document.getElementById('profile-saved-searches')?.scrollIntoView({ behavior: 'smooth' }) },
              ]
            : [
                { label: 'Értékelések', value: ratingCount, onClick: () => document.getElementById('profile-ratings')?.scrollIntoView({ behavior: 'smooth' }) },
                { label: 'Aukciók', value: auctionCount, onClick: () => { setListingTab('auctions'); document.getElementById('profile-listings')?.scrollIntoView({ behavior: 'smooth' }); } },
              ]),
        ].map(({ label, value, onClick }) => (
          <button key={label} type="button" onClick={onClick} className="min-w-0 border-l border-piac-line px-0.5 text-center first:border-l-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-piac-burgundy">
            <span className="block font-serif text-2xl font-bold leading-none text-piac-graphite sm:text-3xl lg:text-[22px]">{value}</span>
            <span className="mt-1 block break-words px-0.5 text-[10px] leading-[1.15] text-piac-muted sm:text-xs">{label}</span>
          </button>
        ))}
      </div>
      </div>

      {/* ── LISTINGS ───────────────────────────────────────────────── */}
      <section id="profile-listings" aria-labelledby="profile-listings-title" className="scroll-mt-24">
        <div className="flex items-center justify-between mb-4 lg:mb-1.5 flex-wrap gap-3 lg:gap-2">
          <div>
            <h2 id="profile-listings-title" className="font-serif text-xl lg:text-lg font-bold text-piac-graphite">
              {listingTab === 'favorites' && isOwnProfile ? 'Kedvenceim' : isOwnProfile ? 'Hirdetéseim' : 'Hirdetések'}
            </h2>
            <p className="mt-0.5 text-sm lg:hidden text-piac-muted">
              {`${activeCount} aktív · ${auctionCount} aukció · ${soldCount ?? soldListings.length} eladott/teljesített${isOwnProfile ? ` · ${draftListings.length} piszkozat · ${favoriteCount} kedvenc` : ''}`}
            </p>
          </div>
          {isOwnProfile && listingTab === 'favorites' && (
            <MapAccessButton targetId="profil-kedvencterkep" />
          )}
          <div className="flex max-w-full gap-1.5 overflow-x-auto pb-1 [-webkit-overflow-scrolling:touch]">
            {([
              { key: 'active',   label: 'Aktív',      count: activeCount },
              ...(auctionCount > 0 ? [{ key: 'auctions' as const, label: 'Aukciók', count: auctionCount }] : []),
              ...((soldCount ?? soldListings.length) > 0 ? [{ key: 'sold' as const, label: 'Eladott', count: soldCount ?? soldListings.length }] : []),
              ...(isOwnProfile && draftListings.length > 0 ? [{ key: 'drafts' as const, label: 'Piszkozatok', count: draftListings.length }] : []),
              ...(isOwnProfile ? [{ key: 'favorites' as const, label: 'Kedvencek', count: favoriteCount }] : []),
            ] as { key: ListingTab; label: string; count: number }[]).map(({ key, label, count }) => (
              <button key={key} type="button" aria-pressed={listingTab === key} onClick={() => setListingTab(key)}
                className={`flex min-h-[44px] lg:min-h-[32px] shrink-0 items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2 ${
                  listingTab === key ? 'piac-pill-active text-white' : 'piac-pill text-[#4a4239] hover:text-piac-burgundy'
                }`}>
                {key === 'favorites' && <Heart className="h-4 w-4 shrink-0" aria-hidden="true" />}
                {label}
                {count > 0 && <span className="ml-0.5 font-semibold opacity-90">({count})</span>}
              </button>
            ))}
          </div>
        </div>

        {listingsError && (
          <div role="alert" className="mb-4 rounded-2xl border border-piac-line bg-piac-paper p-4 text-sm text-piac-burgundy">
            A hirdetések betöltése nem sikerült.{' '}
            <button type="button" onClick={() => { setLoading(true); fetchAll(); }} className="inline-flex min-h-[44px] items-center px-2 font-bold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2">Újrapróbálom</button>
          </div>
        )}
        {favoritesError && isOwnProfile && listingTab === 'favorites' && (
          <div role="alert" className="mb-4 rounded-2xl border border-piac-line bg-piac-paper p-4 text-sm text-piac-burgundy">A kedvencek betöltése nem sikerült. <button type="button" onClick={() => { setLoading(true); fetchAll(); }} className="inline-flex min-h-[44px] items-center px-2 font-bold underline">Újrapróbálom</button></div>
        )}
        {listingTab === 'drafts' && (
          <p className="mb-4 rounded-2xl border border-piac-line bg-piac-paper p-4 text-sm text-piac-muted">
            Az elkelt hirdetés és lezárt aukció 24 óra után eltűnik a nyilvános listákból,
            de itt piszkozatként megmarad neked. Az „Újra közzéteszem” gomb másolatként
            teszi közzé újra (aukciónál a licitlépés, időtartam és minimálár megmarad), az eredeti előzmény megmarad.
          </p>
        )}
        {isOwnProfile && listingTab === 'favorites' && user && (
          <div className="mb-6">
            <FollowedFavoritesSection userId={user.id} onCountChange={setFollowedFavCount} />
          </div>
        )}
        {displayedListings.length > 0 ? (
          <div className="profile-listings-grid grid grid-cols-3 gap-2 sm:gap-4 lg:grid-cols-4 lg:gap-4">
            {displayedListings.map((listing, i) => (
              <div key={listing.id} className="flex min-w-0 flex-col gap-2">
                <ListingCard listing={listing} priority={i < 2} showTestData={isOwnProfile && isTestDataRecord(listing)} />
                {listingTab === 'drafts' && isOwnProfile && (
                  <button type="button" disabled={relistingId === listing.id}
                    onClick={() => relistDraft(listing)}
                    className="min-h-[44px] rounded-full bg-piac-burgundy px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                    {relistingId === listing.id ? 'Közzététel…' : 'Újra közzéteszem'}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : listingTab === 'favorites' && followedFavCount > 0 ? null : (
          <div className="text-center py-14 px-4 piac-card rounded-piac-lg">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
            <p className="text-piac-muted text-sm">
              {listingTab === 'active'    ? 'Nincs aktív hirdetés' :
               listingTab === 'sold'      ? ((soldCount ?? 0) > soldListings.length ? `${(soldCount ?? 0) - soldListings.length} teljesített termelői rendelés a Sikereim alatt látható, eladott hirdetés nincs.` : 'Nincs eladott hirdetés') :
               listingTab === 'auctions'  ? 'Nincs aukció' :
               listingTab === 'drafts'    ? 'Nincs piszkozat — a 24 óránál régebben elkelt/lezárt posztjaid itt maradnak meg' :
               listingTab === 'favorites' ? 'Még nincs kedvenc hirdetés, termelő vagy vállalkozó' :
               'Nincs hirdetés'}
            </p>
            {isOwnProfile && (
              <button onClick={() => navigate(listingTab === 'auctions' ? '/create-auction' : listingTab === 'favorites' ? '/search' : '/create')}
                className="mt-4 min-h-[44px] px-5 py-2.5 bg-piac-burgundy text-white text-sm font-semibold rounded-full transition-all hover:bg-piac-burgundy-dark">
                {listingTab === 'auctions' ? 'Aukció indítása' : listingTab === 'favorites' ? 'Hirdetések böngészése' : '+ Hirdetés feladása'}
              </button>
            )}
          </div>
        )}
        {isOwnProfile && listingTab === 'favorites' && (
          <div className="mt-5">
            <ContentMap
              id="profil-kedvencterkep"
              title="Kedvenceid térképen"
              loading={loading}
              error={favoritesError && favorites.length === 0}
              onRetry={() => { setLoading(true); fetchAll(); }}
              emptyText="A mentett hirdetéseid között még nincs térképre tehető, helyadattal rendelkező találat."
              note="Ugyanaz a térkép, mint a Kedvencek oldalon, a profilodban betöltött kedvencekből."
              items={favorites.map((listing) => ({
                id: listing.id,
                kind: listing.listing_type === 'auction' ? 'auction' as const : 'favorite' as const,
                title: listing.title,
                settlement: listing.settlement, location: listing.location,
                lat: listing.lat, lng: listing.lng,
                href: listing.listing_type === 'auction' ? `/auction/${listing.id}` : `/listing/${listing.id}`, imageUrl: listing.images?.[0] ?? null,
              }))}
            />
          </div>
        )}
      </section>

      {/* ── Mobil gyors sorok a referencia szerint ── */}
      <nav aria-label="Profil gyorsmenü" className="overflow-hidden rounded-piac-lg border border-piac-line bg-piac-paper shadow-piac lg:hidden">
        {[
          { label: 'Értékelések', detail: ratingCount > 0 ? `${avgRating.toFixed(1).replace('.', ',')} · ${ratingCount} értékelés` : 'Még nincs értékelés', Icon: Star, target: 'profile-ratings' },
          ...(isOwnProfile ? [{ label: 'Beállítások', detail: 'Értesítések, adatvédelem', Icon: Settings, target: 'profile-settings' }] : []),
          { label: 'Aktivitás', detail: 'Megtekintések és statisztikák', Icon: Activity, target: 'profile-activity' },
        ].map(({ label, detail, Icon, target }, i) => (
          <button key={label} type="button"
            onClick={() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className={`flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-piac-burgundy ${i > 0 ? 'border-t border-[#f0e4cf]' : ''}`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f7e8e9] text-piac-burgundy"><Icon className="h-5 w-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block font-serif text-[16px] font-bold leading-tight text-piac-graphite">{label}</span>
              <span className="block truncate text-xs text-piac-muted">{detail}</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-piac-burgundy" aria-hidden="true" />
          </button>
        ))}
      </nav>

      {/* ── ÁTTEKINTÉS: mentések, rang, aktivitás, beállítások ─────── */}
      <ProfileOverview
        isOwnProfile={isOwnProfile}
        userId={user?.id}
        navigate={navigate}
        onEditProfile={() => {
          if (editing) scrollToEditForm();
          else startEditing();
        }}
        onSelectListingTab={setListingTab}
        counts={{
          active: activeCount,
          auctions: auctionCount,
          sold: soldCount ?? soldListings.length,
          favorites: favoriteCount,
          ratings: ratingCount,
        }}
        rank={rank}
        rankHint={rankHint}
        totalSales={effectiveTotalSales}
        totalReviews={Math.max(profile.total_reviews ?? 0, ratingCount)}
        positiveRatio={profile.positive_ratio ?? 0}
        avgRating={avgRating}
        locationLabel={locationLabel}
        ownLocationDetail={ownLocationDetail}
        settlementVisible={profile.settlement_visible === true}
        savedSearches={savedSearches}
        priceAlerts={priceAlerts}
        savedSynced={savedSynced}
        onToggleSavedSearch={handleToggleSavedSearch}
        onUpdateSavedSearch={handleUpdateSavedSearch}
        onUpdatePriceAlert={handleUpdatePriceAlert}
        onRemoveSavedSearch={handleRemoveSavedSearch}
        onTogglePriceAlert={handleTogglePriceAlert}
        onRemovePriceAlert={handleRemovePriceAlert}
        activity={activity}
        privateContact={isOwnProfile ? { phone: profile.phone, email: profile.contact_email } : undefined}
        aiQuotaText={isOwnProfile ? `AI hirdetéskitöltés: ${aiQuotaForProfile(profile).unlimited ? 'korlátlan (admin/tulajdonos)' : aiQuotaForProfile(profile).eligible ? `heti ${aiQuotaForProfile(profile).quota} alkalom a rangoddal` : 'Újoncként egy ingyen AI próba jár az első hirdetésre, utána Aktív PiacPro tag rangtól heti 1 alkalom'}. ${aiQuotaTableText()}` : null}
      />

      <ProfileInsights
        isOwnProfile={isOwnProfile}
        completeness={isOwnProfile ? profileCompleteness(profile) : null}
        successes={successes}
        stats={isOwnProfile ? listingStats : null}
        onEditProfile={() => {
          if (editing) scrollToEditForm();
          else startEditing();
        }}
        navigate={navigate}
      />

      {/* ── RATINGS ────────────────────────────────────────────────── */}
      {!(isOwnProfile && ratingCount === 0) && (
      <section id="profile-ratings" aria-labelledby="profile-ratings-title" className="scroll-mt-24">
          <h2 id="profile-ratings-title" className="mb-4 lg:mb-3 flex flex-wrap items-center gap-2 font-serif text-xl lg:text-lg font-bold text-piac-graphite">
            Értékelések
            <span className="text-sm font-normal text-piac-muted">({ratingCount})</span>
            {(profile?.avg_rating ?? 0) > 0 && (
              <div className="ml-auto flex items-center gap-1.5">
                <StarRating score={profile?.avg_rating ?? 0} />
                <span className="text-sm font-semibold text-piac-burgundy">{Number(profile?.avg_rating ?? 0).toFixed(1).replace('.', ',')}</span>
              </div>
            )}
          </h2>
          {!isOwnProfile && (
            <div className="mb-4 rounded-piac-lg border border-piac-line bg-piac-paper p-5">
              <h3 className="font-bold text-piac-graphite">Értékelem ezt a felhasználót</h3>
              <p className="mt-1 text-sm text-piac-muted">Értékelés lezárt vásárlás után küldhető, tranzakciónként egyszer.</p>
              <div className="mt-3 flex gap-1" role="radiogroup" aria-label="Értékelés csillagokkal">
                {[1,2,3,4,5].map((star)=>(<button key={star} type="button" role="radio" aria-checked={reviewScore===star} aria-label={`${star} csillag`} onClick={()=>setReviewScore(star)} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg"><Star className={`h-7 w-7 ${star<=reviewScore?'fill-amber-400 text-amber-400':'text-[#c9b48c]'}`} /></button>))}
              </div>
              <textarea value={reviewComment} onChange={(e)=>setReviewComment(e.target.value)} rows={3} maxLength={1000} placeholder="Milyen volt a vásárlás és a kommunikáció?" aria-label="Értékelés szövege" className="mt-2 w-full rounded-xl border border-piac-line bg-white p-3 text-base" />
              <button type="button" disabled={reviewBusy || reviewScore<1} onClick={()=>void submitProfileReview()} className="mt-3 min-h-[44px] rounded-full bg-piac-burgundy px-5 py-2 text-sm font-bold text-white disabled:opacity-50">{reviewBusy?'Küldés…':user?'Értékelés elküldése':'Belépek és értékelek'}</button>
            </div>
          )}
          {ratings.length === 0 ? (
            <div className="rounded-piac-lg lg:rounded-2xl border border-dashed border-piac-line bg-piac-paper p-6 lg:p-4 text-center">
              <Star className="mx-auto h-6 w-6 text-piac-burgundy" aria-hidden="true" />
              <p className="mt-2 text-sm text-piac-muted">
                {isOwnProfile
                  ? 'Még nem kaptál értékelést. Az első sikeres eladások és a pontos kommunikáció alapozzák meg a rangodat.'
                  : 'Ez a felhasználó még nem kapott értékelést.'}
              </p>
            </div>
          ) : (
          <div className="grid gap-3 lg:gap-4 lg:grid-cols-2">
            {ratings.map((rating) => {
              const recommended = (rating as ListingRating & { recommended?: boolean }).recommended;
              return (
                <div key={rating.id} className="piac-card rounded-2xl p-4 lg:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <AvatarImage
                        src={rating.rater?.avatar_url}
                        size="sm"
                        name={rating.rater?.full_name || rating.rater?.username}
                      />
                      <div>
                        <p className="font-medium text-sm text-piac-graphite truncate">
                          {rating.rater?.full_name || rating.rater?.username || 'Névtelen'}
                        </p>
                        <div className="flex items-center gap-2">
                          <StarRating score={rating.score} />
                          {recommended === true && (
                            <span className="flex items-center gap-0.5 text-[10px] text-piac-burgundy font-medium">
                              <ThumbsUp className="w-2.5 h-2.5" />Ajánlott
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-piac-muted flex-shrink-0">{formatRelativeTime(rating.created_at)}</span>
                  </div>
                  {rating.comment && (
                    <p className="text-[#4a4239] text-sm mt-2.5 leading-relaxed pl-11 [overflow-wrap:anywhere]">{rating.comment}</p>
                  )}
                </div>
              );
            })}
          </div>
          )}
      </section>
      )}

      {/* ── GDPR ───────────────────────────────────────────────────── */}
      {isOwnProfile && (
        <section aria-labelledby="gdpr-title" className="rounded-piac-lg lg:rounded-2xl border border-piac-line bg-piac-paper p-5 lg:px-6 lg:py-5 space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-x-8 lg:space-y-0">
          <div>
            <h2 id="gdpr-title" className="font-serif text-xl lg:text-lg font-bold text-piac-graphite">Adataid és fiókod</h2>
            <p className="mt-1 text-sm text-piac-muted">Letöltheted a fiókodhoz tartozó adataidat, vagy végleg törölheted a fiókodat.</p>
            <p className="mt-2 hidden flex-wrap gap-1.5 text-[11px] font-semibold text-piac-muted lg:flex"><span className="rounded-md bg-piac-ivory px-2 py-1">Export: profil · hirdetések · kedvencek</span><span className="rounded-md bg-piac-ivory px-2 py-1">Törlés: végleges, megerősítéssel</span></p>
          </div>
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <button type="button" onClick={exportMyData} disabled={exporting}
              className="rounded-full bg-piac-burgundy min-h-[44px] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
              {exporting ? 'Export készül…' : 'Adataim letöltése (JSON)'}
            </button>
            <button type="button" onClick={() => setDeleteOpen((v) => !v)} aria-expanded={deleteOpen}
              className="rounded-full border border-red-300 bg-red-50 min-h-[44px] px-5 py-2.5 text-sm font-bold text-red-800">
              Fiókom törlése
            </button>
          </div>
          {deleteOpen && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4 space-y-3 lg:col-span-2">
              <p className="text-sm text-red-900">
                A törlés végleges: a profilod, hirdetéseid és kedvenceid törlődnek, és nem tudsz többé
                bejelentkezni ezzel a fiókkal. A már létrejött üzenetváltások a másik félnél megmaradhatnak.
                Ha biztos vagy benne, írd be: <strong>TÖRLÉS</strong>
              </p>
              <label htmlFor="delete-confirm" className="block text-sm font-semibold text-red-900">Megerősítés</label>
              <input id="delete-confirm" type="text" value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)} autoComplete="off"
                placeholder="TÖRLÉS"
                className="w-full min-h-[44px] rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm text-piac-graphite focus:outline-none" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={deleteMyAccount}
                  disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'TÖRLÉS'}
                  className="rounded-full bg-red-700 min-h-[44px] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                  {deletingAccount ? 'Törlés…' : 'Végleg törlöm a fiókom'}
                </button>
                <button type="button" onClick={() => { setDeleteOpen(false); setDeleteConfirmText(''); }}
                  className="rounded-full border border-piac-line bg-white min-h-[44px] px-5 py-2.5 text-sm font-bold text-piac-muted">
                  Mégse
                </button>
              </div>
            </div>
          )}
        </section>
      )}

    </div>
  );
}
