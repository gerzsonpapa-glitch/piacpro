import { useEffect, useState, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Profile, Listing, SellerBadge, ListingRating } from '../lib/types';
import ListingCard from '../components/ListingCard';
import { formatRelativeTime, HUNGARIAN_COUNTIES, getOnlineStatus, getOnlineLabel } from '../lib/utils';
import { resolveRank, nextRankHint } from '../lib/rank';
import { User, MapPin, Calendar, Save, X, Phone, Mail, Star, Shield, ShieldCheck, Award, MessageCircle, TrendingUp, Package, CheckCircle, AlertTriangle, UserX, Camera, CreditCard as Edit3, FileText, Gavel, Settings, ThumbsUp, Heart } from 'lucide-react';
import OnboardingChecklist from '../components/onboarding/OnboardingChecklist';
import PiacLogo from '../components/PiacLogo';
import { IMAGE_ACCEPT, MB, imageExtension, validateImageFile } from '../lib/uploadValidation';

// ─── helpers ────────────────────────────────────────────────────────────────


function StarRating({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`w-3.5 h-3.5 ${i <= Math.round(score) ? 'text-[#7a1f2b] fill-[#7a1f2b]' : 'text-zinc-600'}`} />
      ))}
    </div>
  );
}

function AvatarImage({ src, size = 'lg', name }: { src?: string | null; size?: 'sm' | 'md' | 'lg' | 'xl'; name?: string | null }) {
  const [err, setErr] = useState(false);
  const dim = { sm: 'w-8 h-8', md: 'w-10 h-10', lg: 'w-20 h-20', xl: 'w-24 h-24' }[size];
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
        className={`${dim} object-cover rounded-2xl`}
      />
    );
  }
  if (initials) {
    return (
      <div className={`${dim} glass-bubble rounded-2xl flex items-center justify-center font-bold text-[#7a1f2b] select-none`}
        style={{ fontSize: size === 'lg' || size === 'xl' ? '1.25rem' : '0.7rem' }}>
        {initials}
      </div>
    );
  }
  return (
    <div className={`${dim} glass-bubble rounded-2xl flex items-center justify-center`}>
      <User className={`${iconDim} text-[#7a1f2b]`} />
    </div>
  );
}

type ListingTab = 'active' | 'sold' | 'auctions' | 'all' | 'favorites';

// ─── main component ──────────────────────────────────────────────────────────

export default function ProfilePage() {
  const { user, loading: authLoading, signOut } = useAuth();
  const { showToast } = useNotification();
  const { params, navigate } = useRouter();
  const profileId = params.id || user?.id;
  const isOwnProfile = !!user && !!profileId && user.id === profileId;

  const [profile, setProfile] = useState<Profile | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [badge, setBadge] = useState<SellerBadge | null>(null);
  const [ratings, setRatings] = useState<ListingRating[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [listingTab, setListingTab] = useState<ListingTab>('active');
  const [favorites, setFavorites] = useState<Listing[]>([]);
  const [listingsError, setListingsError] = useState(false);

  // edit state
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [usernameError, setUsernameError] = useState('');

  const avatarInputRef = useRef<HTMLInputElement>(null);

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

  async function fetchAll() {
    try {
    const [profileRes, listingsRes, badgeRes, ratingsRes, reviewsRes] = await Promise.all([
      (!!user && user.id === profileId ? supabase.rpc('get_my_profile').then(async (r: any) => r.error || !r.data ? supabase.from('profiles').select('*').eq('id', profileId).maybeSingle() : { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: null }) : supabase.from('profiles').select('id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at').eq('id', profileId).maybeSingle()),
      supabase.from('listings').select('*, seller:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at)')
        .eq('seller_id', profileId).neq('status', 'deleted').order('created_at', { ascending: false }),
      supabase.from('seller_badges').select('*').eq('seller_id', profileId).maybeSingle(),
      supabase.from('listing_ratings').select('*, rater:profiles(id, username, full_name, avatar_url)')
        .eq('rated_id', profileId).order('created_at', { ascending: false }).limit(20),
      supabase.from('listing_reviews').select('*, reviewer:profiles(id, username, full_name, avatar_url), listing:listings(id, title)')
        .eq('reviewed_id', profileId).order('created_at', { ascending: false }).limit(30),
    ]);

    setLoadError(Boolean(profileRes.error));
    if (!profileRes.data && !profileRes.error) {
      setNotFound(true);
    } else if (profileRes.data) {
      setProfile(profileRes.data);
    }
    setListings(listingsRes.data || []);
    setListingsError(Boolean(listingsRes.error));
    setBadge(badgeRes.data);

    // Fetch favorites only for own profile
    if (!!user && user.id === profileId) {
      const { data: favData, error: favError } = await supabase
        .from('favorites').select('listing_id, created_at')
        .eq('user_id', profileId).order('created_at', { ascending: false });
      if (favError) setListingsError(true);
      const favIds = (favData || []).map((d: any) => d.listing_id).filter(Boolean);
      if (favIds.length) {
        const { data: favRows } = await supabase.from('listings').select('*, seller:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at)').in('id', favIds).neq('status','deleted');
        const byId = new Map((favRows || []).map((l: any) => [l.id, l]));
        setFavorites(favIds.map((id: string) => byId.get(id)).filter(Boolean).map((l: any) => ({ ...l, is_favorited: true })));
      } else setFavorites([]);
    }

    // Merge both rating sources, deduplicate by id, sort by date
    const legacyRatings = (ratingsRes.data || []).map((r: ListingRating) => ({ ...r, _source: 'legacy' as const }));
    const newReviews = (reviewsRes.data || []).map((r: import('../lib/types').ListingReview) => ({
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
    setLoading(false);
    } catch {
      // Hálózati hiba esetén se maradjon örökre a betöltő állapot.
      setLoadError(true);
      setLoading(false);
    }
  }

  function startEditing() {
    if (!profile || !isOwnProfile) return;
    setEditName(profile.full_name || '');
    setEditUsername(profile.username || '');
    setEditBio(profile.bio || '');
    setEditLocation(profile.location || '');
    setEditPhone(profile.phone || '');
    setEditEmail(profile.contact_email || '');
    setAvatarPreview(null);
    setUsernameError('');
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setAvatarPreview(null);
    setUsernameError('');
  }

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user || !isOwnProfile) return;

    const validationError = validateImageFile(file, { maxSizeBytes: 2 * MB });
    if (validationError) {
      showToast('error', validationError);
      e.target.value = '';
      return;
    }

    setUploadingAvatar(true);
    try {
    const ext = imageExtension(file);
    const path = `${user.id}/avatar.${ext}`;

    const { error } = await supabase.storage.from('avatars').upload(path, file, { upsert: true });
    if (error) {
      showToast('error', 'Kép feltöltése sikertelen.', 'Próbáld újra pár perc múlva.');
      setUploadingAvatar(false);
      return;
    }

    const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(path);
    // add cache-bust so the browser refreshes the image
    const url = `${urlData.publicUrl}?t=${Date.now()}`;
    setAvatarPreview(url);

    const { error: profileError } = await supabase.from('profiles').update({ avatar_url: urlData.publicUrl, updated_at: new Date().toISOString() }).eq('id', user.id);
    setUploadingAvatar(false);
    e.target.value = '';
    if (profileError) { showToast('error', 'A profilkép mentése sikertelen.', 'Próbáld újra pár perc múlva.'); return; }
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
    if (editName.trim().length < 2 || editName.trim().length > 80) { showToast('error', 'A teljes név 2–80 karakter legyen.'); return; }
    if (editBio.trim().length > 300) { showToast('error', 'A bemutatkozás legfeljebb 300 karakter lehet.'); return; }
    if (editEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim())) { showToast('error', 'Adj meg érvényes kapcsolati e-mail-címet, vagy hagyd üresen.'); return; }
    if (editPhone.trim() && !/^[+0-9][0-9 \-/()]{6,24}$/.test(editPhone.trim())) { showToast('error', 'Adj meg érvényes telefonszámot, vagy hagyd üresen.'); return; }

    if (editUsername.trim() && !/^[a-zA-Z0-9_.-]{3,30}$/.test(editUsername.trim())) {
      setUsernameError('A felhasználónév 3–30 karakter lehet: betű, szám, pont, kötőjel vagy aláhúzás.');
      return;
    }
    // Username uniqueness check (exclude own record)
    if (editUsername.trim()) {
      const { data: existing, error: usernameCheckError } = await supabase
        .from('profiles')
        .select('id')
        .eq('username', editUsername.trim())
        .neq('id', user.id)
        .maybeSingle();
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
    const { error } = await supabase.from('profiles').update({
      full_name: editName.trim(),
      username: editUsername.trim() || null,
      bio: editBio.trim(),
      location: editLocation,
      phone: editPhone.trim(),
      contact_email: editEmail.trim(),
      updated_at: new Date().toISOString(),
    }).eq('id', user.id);

    if (error) {
      if (/username|duplicate|unique/i.test(error.message || '')) setUsernameError('Ez a felhasználónév már foglalt.');
      else showToast('error', 'Mentés sikertelen.', 'Kérjük, ellenőrizd az adatokat, és próbáld újra.');
    } else {
      setProfile((prev) => prev ? {
        ...prev,
        full_name: editName.trim(),
        username: editUsername.trim() || null,
        bio: editBio.trim(),
        location: editLocation,
        phone: editPhone.trim(),
        contact_email: editEmail.trim(),
      } : prev);
      showToast('success', 'Profil mentve!');
      setEditing(false);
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
      profil: supabase.rpc('get_my_profile').then(async (r: any) => r.error || !r.data
        ? supabase.from('profiles').select('*').eq('id', uid)
        : { data: r.data, error: null }),
      hirdetesek: supabase.from('listings').select('*').eq('seller_id', uid),
      kedvencek: supabase.from('favorites').select('*').eq('user_id', uid),
      beszelgetesek: supabase.from('conversations').select('*').or(`buyer_id.eq.${uid},seller_id.eq.${uid}`),
      uzenetek: supabase.from('messages').select('*').eq('sender_id', uid),
      licitek: supabase.from('auction_bids').select('*').eq('bidder_id', uid),
      allashirdetesek: supabase.from('jobs').select('*').eq('poster_id', uid),
      allaskereso_hirdetesek: supabase.from('job_seeker_ads').select('*').eq('user_id', uid),
      termeloi_profil: supabase.from('producers').select('*').eq('user_id', uid),
      vallalkozas: supabase.from('local_businesses').select('*').eq('owner_id', uid),
      visszajelzesek: supabase.from('feedback').select('*').eq('user_id', uid),
      bejelentesek: supabase.from('reports').select('*').eq('reporter_id', uid),
      aukciok: supabase.from('auctions').select('*').eq('seller_id', uid),
      ertekelesek_adott: supabase.from('listing_reviews').select('*').eq('reviewer_id', uid),
      ertekelesek_kapott: supabase.from('listing_reviews').select('*').eq('reviewed_id', uid),
      mentett_keresesek: supabase.from('saved_searches').select('*').eq('user_id', uid),
      arfigyelesek: supabase.from('price_alerts').select('*').eq('user_id', uid),
      elado_kovetesek: supabase.from('seller_follows').select('*').eq('follower_id', uid),
      hirdetes_hozzaszolasok: supabase.from('listing_comments').select('*').eq('user_id', uid),
      csoport_uzenetek: supabase.from('group_messages').select('*').eq('sender_id', uid),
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
    let data: { success?: boolean } | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data, error } = await supabase.rpc('delete_my_account'));
    } catch {
      error = { message: 'network' };
    }
    if (!error && (data == null || data?.success !== false)) {
      showToast('success', 'Fiókod törölve');
      await signOut();
      navigate('/');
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
      <div role="status" aria-label="Profil betöltése" className="max-w-4xl mx-auto space-y-6 animate-pulse">
        <div className="h-64 glass-bubble rounded-3xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-56 glass-bubble rounded-2xl" />)}
        </div>
      </div>
    );
  }

  if (notFound || loadError) {
    return (
      <div className="max-w-md mx-auto text-center py-24 px-4 space-y-5">
        <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-20 w-20 rounded-3xl object-cover" /></div>
        <div>
          <h2 className="text-xl font-bold mb-2">{loadError ? 'A profil betöltése nem sikerült' : 'Felhasználó nem található'}</h2>
          <p role={loadError ? 'alert' : undefined} className="text-zinc-500 text-sm leading-relaxed">
            {loadError ? 'Ez betöltési hiba is lehet — próbáld újra.' : 'Ez a profil nem létezik, vagy törölték.'}
          </p>
        </div>
        {loadError
          ? <button type="button" onClick={() => { setLoading(true); fetchAll(); }} className="rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">Újrapróbálom</button>
          : <button type="button" onClick={() => navigate('/search')} className="rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">Hirdetések böngészése</button>}
      </div>
    );
  }

  if (!profile) return null;

  const activeListings   = listings.filter((l) => l.status === 'active' && l.listing_type !== 'auction');
  const auctionListings  = listings.filter((l) => l.listing_type === 'auction' && l.status === 'active');
  const soldListings     = listings.filter((l) => l.status === 'sold');
  const displayedListings =
    listingTab === 'active'    ? activeListings :
    listingTab === 'sold'      ? soldListings :
    listingTab === 'auctions'  ? auctionListings :
    listingTab === 'favorites' ? favorites :
    listings;

  const rank = resolveRank(profile);
  const rankHint = nextRankHint(profile);
  const onlineStatus = getOnlineStatus(profile.last_seen);
  const displayName = profile.full_name || profile.username || 'Névtelen felhasználó';

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {isOwnProfile && <OnboardingChecklist />}

      {/* ── PROFILE HEADER ─────────────────────────────────────────── */}
      <div className="world-identity-card glass rounded-3xl overflow-hidden">
        {/* Cover gradient — digitális identitás */}
        <div className="h-32 relative" style={{ background: 'linear-gradient(135deg,#f3e7cf 0%,#f7f1e7 55%,rgba(122,31,43,.14) 100%)' }}>
          <div className="absolute inset-x-0 bottom-0 h-px" style={{ background: '#e3d5bd' }} />
          <div className="absolute right-6 top-6 hidden sm:block text-[11px] font-semibold uppercase tracking-[.22em] text-[#7a1f2b]/70">PiacPro · magyar közösség</div>
        </div>

        <div className="px-4 sm:px-6 pb-6 -mt-14 relative">
          <div className="flex items-end justify-between gap-4 flex-wrap">
            {/* Avatar */}
            <div className="relative group">
              <div className="w-24 h-24 rounded-2xl ring-4 ring-[#fffdf8] overflow-hidden">
                <AvatarImage
                  src={avatarPreview || profile.avatar_url}
                  size="xl"
                  name={displayName}
                />
              </div>

              {/* Online dot */}
              <span className={`absolute bottom-1 right-1 w-4 h-4 rounded-full border-2 border-[#fffdf8] ${
                onlineStatus === 'online' ? 'bg-[#7a1f2b]' :
                onlineStatus === 'recently' ? 'bg-amber-400' : 'bg-zinc-600'
              }`} />

              {/* Verified badge */}
              {profile.verified && (
                <div className="absolute -top-1.5 -right-1.5 w-6 h-6 bg-[#7a1f2b] rounded-full flex items-center justify-center border-2 border-[#fffdf8]">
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
                  className="absolute inset-0 rounded-2xl bg-black/60 flex items-center justify-center opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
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

            {/* Actions */}
            <div className="flex flex-wrap gap-2 pb-1">
              {isOwnProfile ? (
                editing ? (
                  <>
                    <button onClick={saveProfile} disabled={saving}
                      className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 glass-pill-active text-white text-sm font-medium rounded-xl transition-all disabled:opacity-60 hover:scale-[1.02]">
                      <Save className="w-4 h-4" />{saving ? 'Mentés…' : 'Mentés'}
                    </button>
                    <button onClick={cancelEditing}
                      className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 glass-pill text-zinc-400 text-sm font-medium rounded-xl hover:text-zinc-200 transition-colors">
                      <X className="w-4 h-4" />Mégse
                    </button>
                  </>
                ) : (
                  <button onClick={startEditing}
                    className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 glass-pill text-zinc-300 text-sm font-medium rounded-xl hover:bg-white/10 transition-colors">
                    <Settings className="w-4 h-4 text-[#7a1f2b]" />Profil szerkesztése
                  </button>
                )
              ) : user && (
                <button onClick={() => navigate('/messages')}
                  className="flex items-center gap-1.5 min-h-[44px] px-4 py-2 glass-pill text-zinc-300 text-sm font-medium rounded-xl hover:bg-white/10 transition-colors">
                  <MessageCircle className="w-4 h-4 text-[#7a1f2b]" />Üzenetek megnyitása
                </button>
              )}
            </div>
          </div>

          {/* Name + badges */}
          <div className="mt-4">
            {editing ? (
              /* ── EDIT FORM ─────────────────────────────────────── */
              <div className="space-y-4">
                <div>
                  <p className="text-xs text-zinc-500 mb-1 flex items-center gap-1.5">
                    <Camera className="w-3 h-3" />Profilkép módosításához kattints a képre
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Teljes név</label>
                    <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)}
                      placeholder="Pl. Kovács János" aria-label="Teljes név" maxLength={80}
                      className="w-full px-3 min-h-[44px] py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1">Felhasználónév</label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 text-sm">@</span>
                      <input type="text" value={editUsername} onChange={(e) => { setEditUsername(e.target.value); setUsernameError(''); }}
                        placeholder="felhasznalonev" aria-label="Felhasználónév" maxLength={30}
                        className={`w-full pl-7 pr-3 min-h-[44px] py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm ${usernameError ? 'ring-1 ring-red-500/50' : ''}`} />
                    </div>
                    {usernameError && <p className="text-xs text-red-400 mt-1">{usernameError}</p>}
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1 flex items-center gap-1.5">
                    <FileText className="w-3 h-3" />Bemutatkozás
                  </label>
                  <textarea value={editBio} onChange={(e) => setEditBio(e.target.value)}
                    rows={3} maxLength={300} placeholder="Írj pár szót magadról, mit árulsz, hogyan kommunikálsz…" aria-label="Bemutatkozás"
                    className="w-full px-3 min-h-[44px] py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none resize-none text-sm leading-relaxed" />
                  <p className="text-right text-[10px] text-zinc-600 mt-0.5">{editBio.length}/300</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1 flex items-center gap-1.5">
                      <MapPin className="w-3 h-3" />Helyszín
                    </label>
                    <select value={editLocation} onChange={(e) => setEditLocation(e.target.value)}
                      className="w-full px-3 min-h-[44px] py-2.5 glass-input rounded-xl text-zinc-100 focus:outline-none text-sm">
                      <option value="">Válassz megyét</option>
                      {editLocation && !(HUNGARIAN_COUNTIES as readonly string[]).includes(editLocation) && (
                        <option value={editLocation}>{editLocation} (jelenlegi)</option>
                      )}
                      {HUNGARIAN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1 flex items-center gap-1.5">
                      <Phone className="w-3 h-3" />Telefon
                    </label>
                    <input type="tel" value={editPhone} onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="+36 30 000 0000" aria-label="Telefonszám"
                      className="w-full px-3 min-h-[44px] py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1 flex items-center gap-1.5">
                      <Mail className="w-3 h-3" />Kapcsolati email
                    </label>
                    <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="email@pelda.hu" aria-label="E-mail-cím"
                      className="w-full px-3 min-h-[44px] py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm" />
                  </div>
                </div>

                <p className="text-xs text-zinc-600 leading-relaxed">
                  A telefonszám és email csak akkor látható mások számára, ha azt a hirdetéseidben is megadod.
                </p>
              </div>
            ) : (
              /* ── VIEW MODE ─────────────────────────────────────── */
              <>
                <div className="flex items-start gap-3 flex-wrap">
                  <div className="flex-1 min-w-0">
                    <h1 className="text-3xl font-bold text-[#211d1a] leading-tight" style={{fontFamily:"Georgia, 'Times New Roman', serif"}}>{displayName}</h1>
                    {profile.username && profile.full_name && (
                      <p className="text-zinc-500 text-sm mt-0.5">@{profile.username}</p>
                    )}
                  </div>
                </div>

                {/* Badges row */}
                <div className="flex flex-wrap gap-2 mt-3">
                  <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold ${rank.bg} ${rank.border} ${rank.color}`} title="Rang a sikeres eladások és értékelések alapján">
                    <Award className="w-3.5 h-3.5" />{rank.level}. rang · {rank.title}
                  </div>
                  {profile.verified && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]">
                      <ShieldCheck className="w-3.5 h-3.5" />Ellenőrzött
                    </div>
                  )}
                  {/* Online status */}
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${
                    onlineStatus === 'online'   ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
                    onlineStatus === 'recently' ? 'bg-amber-500/10 border-amber-500/20 text-[#7a1f2b]' :
                                                  'glass-pill text-zinc-500'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                      onlineStatus === 'online' ? 'bg-[#7a1f2b] animate-pulse' :
                      onlineStatus === 'recently' ? 'bg-amber-400' : 'bg-zinc-600'
                    }`} />
                    {getOnlineLabel(profile.last_seen)}
                  </span>
                </div>

                {/* Bio */}
                {profile.bio && (
                  <p className="mt-3 text-zinc-300 text-sm leading-relaxed max-w-xl">{profile.bio}</p>
                )}

                {/* Meta chips */}
                <div className="flex flex-wrap gap-2 mt-3">
                  {profile.location && (
                    <span className="flex items-center gap-1 glass-pill px-3 py-1 rounded-lg text-xs text-zinc-400">
                      <MapPin className="w-3 h-3 text-[#7a1f2b]" />{profile.location}
                    </span>
                  )}
                  <span className="flex items-center gap-1 glass-pill px-3 py-1 rounded-lg text-xs text-zinc-400">
                    <Calendar className="w-3 h-3 text-[#7a1f2b]" />{formatRelativeTime(profile.created_at)} óta tag
                  </span>
                  {isOwnProfile && profile.phone && (
                    <a href={`tel:${profile.phone}`} className="inline-flex min-h-[44px] items-center gap-1 glass-pill px-3 py-1 rounded-lg text-xs text-[#4a4239] hover:text-[#7a1f2b] transition-colors [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                      <Phone className="w-3 h-3 text-[#7a1f2b]" />{profile.phone}
                    </a>
                  )}
                  {isOwnProfile && profile.contact_email && (
                    <a href={`mailto:${profile.contact_email}`} className="inline-flex min-h-[44px] items-center gap-1 glass-pill px-3 py-1 rounded-lg text-xs text-[#4a4239] hover:text-[#7a1f2b] transition-colors [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                      <Mail className="w-3 h-3 text-[#7a1f2b]" />{profile.contact_email}
                    </a>
                  )}
                </div>

                {/* Rang haladás — valós statisztika alapján */}
                <div className="mt-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-widest text-[#6b5f52]">Rang</span>
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold ${rank.bg} ${rank.border} ${rank.color}`}>
                      <Award className="w-3.5 h-3.5" />{rank.level}. rang · {rank.title}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#e3d5bd] bg-[#f7f1e7] text-xs text-[#4a4239]">
                      <Package className="w-3 h-3" />{profile.total_sales ?? 0} sikeres eladás
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#e3d5bd] bg-[#f7f1e7] text-xs text-[#4a4239]">
                      <Star className="w-3 h-3" />{profile.total_reviews ?? 0} értékelés
                    </span>
                    {(profile.positive_ratio ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#e3d5bd] bg-[#f7f1e7] text-xs text-[#4a4239]">
                        <ThumbsUp className="w-3 h-3 text-[#7a1f2b]" />{Math.round(profile.positive_ratio)}% pozitív
                      </span>
                    )}
                  </div>
                  <div className="mt-2.5 h-1.5 rounded-full bg-[#f0e4cf]" aria-hidden>
                    <div className="h-full rounded-full bg-[#7a1f2b]" style={{ width: `${rank.level * 20}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-[#6b5f52]">{rankHint ?? 'Elérted a legmagasabb rangot. Köszönjük, hogy a közösség megbízható tagja vagy!'}</p>
                </div>
                {/* A régi seller-badge szándékosan nem jelenik meg: a rang az egyetlen jelvény. */}
              </>
            )}
          </div>

          {/* Stats */}
          {!editing && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-white/5">
              <div className="glass-subtle rounded-2xl p-3 text-center">
                <p className="text-2xl font-bold text-[#7a1f2b]">{activeListings.length}</p>
                <p className="text-xs text-zinc-500 mt-0.5">Aktív hirdetés</p>
              </div>
              <div className="glass-subtle rounded-2xl p-3 text-center">
                <p className="text-2xl font-bold text-[#7a1f2b]">{soldListings.length}</p>
                <p className="text-xs text-zinc-500 mt-0.5">Eladott</p>
              </div>
              <div className="glass-subtle rounded-2xl p-3 text-center">
                <p className="text-2xl font-bold text-[#7a1f2b]" style={{fontFamily:"Georgia, serif"}}>{auctionListings.length}</p>
                <p className="text-xs text-zinc-500 mt-0.5">Aukciók</p>
              </div>
              <div className="glass-subtle rounded-2xl p-3 text-center">
                {(profile?.avg_rating ?? 0) > 0 || (badge && badge.total_ratings > 0) ? (
                  <>
                    <div className="flex items-center justify-center gap-1">
                      <p className="text-2xl font-bold text-[#7a1f2b]" style={{fontFamily:"Georgia, serif"}}>
                        {Number(profile?.avg_rating ?? badge?.avg_score ?? 0).toFixed(1).replace('.', ',')}
                      </p>
                      <Star className="w-4 h-4 text-[#7a1f2b] fill-[#7a1f2b] mb-0.5" />
                    </div>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {(profile?.total_reviews ?? badge?.total_ratings ?? 0)} értékelés
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-2xl font-bold text-zinc-600">—</p>
                    <p className="text-xs text-zinc-600 mt-0.5">Nincs értékelés</p>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── LISTINGS ───────────────────────────────────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <h2 className="text-lg font-bold">Hirdetések</h2>
          <div className="flex flex-wrap gap-1.5">
            {([
              { key: 'active',   label: 'Aktív',      count: activeListings.length },
              { key: 'auctions', label: 'Aukciók',    count: auctionListings.length },
              { key: 'sold',     label: 'Eladott',    count: soldListings.length },
              { key: 'all',      label: 'Mind',       count: listings.length },
              ...(isOwnProfile ? [{ key: 'favorites', label: 'Kedvencek', count: favorites.length }] : []),
            ] as { key: ListingTab; label: string; count: number }[]).map(({ key, label, count }) => (
              <button key={key} type="button" aria-pressed={listingTab === key} onClick={() => setListingTab(key)}
                className={`flex min-h-[44px] items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 ${
                  listingTab === key ? 'glass-pill-active text-white' : 'glass-pill text-[#4a4239] hover:text-[#7a1f2b]'
                }`}>
                {key === 'favorites' && <Heart className="w-3 h-3" />}
                {label}
                {count > 0 && <span className="opacity-60 ml-0.5">({count})</span>}
              </button>
            ))}
          </div>
        </div>

        {listingsError && (
          <div role="alert" className="mb-4 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">
            A hirdetések vagy kedvencek betöltése nem sikerült.{' '}
            <button type="button" onClick={() => { setLoading(true); fetchAll(); }} className="inline-flex min-h-[44px] items-center px-2 font-bold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Újrapróbálom</button>
          </div>
        )}
        {displayedListings.length > 0 ? (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
            {displayedListings.map((listing, i) => (
              <ListingCard key={listing.id} listing={listing} priority={i < 2} />
            ))}
          </div>
        ) : (
          <div className="text-center py-14 px-4 glass rounded-3xl">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
            <p className="text-[#6b5f52] text-sm">
              {listingTab === 'active'    ? 'Nincs aktív hirdetés' :
               listingTab === 'sold'      ? 'Nincs eladott hirdetés' :
               listingTab === 'auctions'  ? 'Nincs aukció' :
               listingTab === 'favorites' ? 'Még nincs kedvenc hirdetés' :
               'Nincs hirdetés'}
            </p>
            {isOwnProfile && (
              <button onClick={() => navigate(listingTab === 'auctions' ? '/create-auction' : listingTab === 'favorites' ? '/search' : '/create')}
                className="mt-4 min-h-[44px] px-5 py-2.5 bg-[#7a1f2b] text-white text-sm font-semibold rounded-full transition-all hover:bg-[#5f1620]">
                {listingTab === 'auctions' ? 'Aukció indítása' : listingTab === 'favorites' ? 'Hirdetések böngészése' : '+ Hirdetés feladása'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── GDPR ───────────────────────────────────────────────────── */}
      {isOwnProfile && (
        <section aria-labelledby="gdpr-title" className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 space-y-4">
          <div>
            <h2 id="gdpr-title" className="font-serif text-xl font-bold text-[#211d1a]">Adataid és fiókod</h2>
            <p className="mt-1 text-sm text-[#6b5f52]">Letöltheted a fiókodhoz tartozó adataidat, vagy végleg törölheted a fiókodat.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exportMyData} disabled={exporting}
              className="rounded-full bg-[#7a1f2b] min-h-[44px] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
              {exporting ? 'Export készül…' : 'Adataim letöltése (JSON)'}
            </button>
            <button type="button" onClick={() => setDeleteOpen((v) => !v)} aria-expanded={deleteOpen}
              className="rounded-full border border-red-300 bg-red-50 min-h-[44px] px-5 py-2.5 text-sm font-bold text-red-800">
              Fiókom törlése
            </button>
          </div>
          {deleteOpen && (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4 space-y-3">
              <p className="text-sm text-red-900">
                A törlés végleges: a profilod, hirdetéseid és kedvenceid törlődnek, és nem tudsz többé
                bejelentkezni ezzel a fiókkal. A már létrejött üzenetváltások a másik félnél megmaradhatnak.
                Ha biztos vagy benne, írd be: <strong>TÖRLÉS</strong>
              </p>
              <label htmlFor="delete-confirm" className="block text-sm font-semibold text-red-900">Megerősítés</label>
              <input id="delete-confirm" type="text" value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)} autoComplete="off"
                placeholder="TÖRLÉS"
                className="w-full min-h-[44px] rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm text-[#211d1a] focus:outline-none" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={deleteMyAccount}
                  disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'TÖRLÉS'}
                  className="rounded-full bg-red-700 min-h-[44px] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">
                  {deletingAccount ? 'Törlés…' : 'Végleg törlöm a fiókom'}
                </button>
                <button type="button" onClick={() => { setDeleteOpen(false); setDeleteConfirmText(''); }}
                  className="rounded-full border border-[#e3d5bd] bg-white min-h-[44px] px-5 py-2.5 text-sm font-bold text-[#6b5f52]">
                  Mégse
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ── RATINGS ────────────────────────────────────────────────── */}
      {ratings.length > 0 && (
        <div>
          <h2 className="text-lg font-bold mb-4 flex items-center gap-2">
            Értékelések
            <span className="text-sm font-normal text-zinc-500">({ratings.length})</span>
            {(profile?.avg_rating ?? 0) > 0 && (
              <div className="ml-auto flex items-center gap-1.5">
                <StarRating score={profile?.avg_rating ?? 0} />
                <span className="text-sm font-semibold text-[#7a1f2b]">{Number(profile?.avg_rating ?? 0).toFixed(1).replace('.', ',')}</span>
              </div>
            )}
          </h2>
          <div className="space-y-3">
            {ratings.map((rating) => {
              const recommended = (rating as ListingRating & { recommended?: boolean }).recommended;
              return (
                <div key={rating.id} className="glass rounded-2xl p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <AvatarImage
                        src={rating.rater?.avatar_url}
                        size="sm"
                        name={rating.rater?.full_name || rating.rater?.username}
                      />
                      <div>
                        <p className="font-medium text-sm text-[#211d1a] truncate">
                          {rating.rater?.full_name || rating.rater?.username || 'Névtelen'}
                        </p>
                        <div className="flex items-center gap-2">
                          <StarRating score={rating.score} />
                          {recommended === true && (
                            <span className="flex items-center gap-0.5 text-[10px] text-[#7a1f2b] font-medium">
                              <ThumbsUp className="w-2.5 h-2.5" />Ajánlott
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs text-[#6b5f52] flex-shrink-0">{formatRelativeTime(rating.created_at)}</span>
                  </div>
                  {rating.comment && (
                    <p className="text-[#4a4239] text-sm mt-2.5 leading-relaxed pl-11 [overflow-wrap:anywhere]">{rating.comment}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

    </div>
  );
}
