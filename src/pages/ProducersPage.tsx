import { useCallback, useEffect, useRef, useState } from 'react';
import { appendUniqueById, boundingBox, hasMorePages, ilikeOrFilter, pageRange, remainingCount, sanitizeSearchTerm } from '../lib/pagination';
import { PRODUCER_CATEGORIES } from '../lib/categoryTree';
import { supabase } from '../lib/supabase';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import type { Producer } from '../lib/types';
import { MapPin, Star, CheckCircle2, Leaf, Search, Map, Grid2x2 as Grid, Sprout, MessageCircle, User, Store, Clock, Award, Navigation, LocateFixed, AlertCircle, ChevronRight } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { useSEO, SEO_PAGES } from '../lib/seo';
import { useNotification } from '../contexts/NotificationContext';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import RealMap from '../components/RealMap';
import { producerColumns } from '../lib/publicColumns';
import { runResilient, CORE_PRODUCER_COLUMNS, MINIMAL_PRODUCER_COLUMNS } from '../lib/resilientQuery';
import { initialUrlParams, useUrlFilterSync } from '../lib/urlFilters';
import { roundedPoint } from '../lib/coordinates';

type GeoState = 'idle' | 'loading' | 'granted' | 'denied' | 'unsupported';

// Szerveroldali lapozás: oldalanként PAGE_SIZE sor + exact count.
// Elérhető/jóváhagyott szűrő és név/helyszín keresés szerveren fut.
// Két szűrő nem fejezhető ki egyetlen PostgREST lekérdezésben (OR a
// termelő saját kategóriája és a terméke kategóriája / terméknév között,
// RPC/view nélkül): ezekhez előbb korlátozott számú termelő-id-t kérünk
// a producer_products táblából, és id.in.(...) ággal OR-oljuk a fő
// lekérdezésbe. Korlát: legfeljebb PRODUCT_MATCH_ID_CAP termelő
// termék-egyezése számít bele (a saját kategória/név egyezés korlátlan).
// A közeli nézet befoglaló téglalappal szűr szerveren, a pontos
// távolságot a korlátozott (NEARBY_CAP) halmazon számoljuk kliensen.
const PAGE_SIZE = 48;
const PRODUCT_MATCH_ID_CAP = 100;
const NEARBY_CAP = 200;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}


function StarRow({ rating, count }: { rating: number; count: number }) {
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`w-3 h-3 ${i <= Math.round(rating) ? 'text-amber-400 fill-amber-400' : 'text-zinc-600'}`} />
      ))}
      <span className="text-xs text-zinc-500 ml-0.5">({count})</span>
    </div>
  );
}

function ProducerCard({ producer, onChat }: { producer: Producer; onChat: () => void }) {
  const { navigate } = useRouter();
  const sampleProducts = (producer.products ?? []).slice(0, 3).map((p) => p.name);

  return (
    <div className="glass rounded-2xl overflow-hidden group hover:ring-1 hover:ring-[#7a1f2b]/30 transition-all duration-300 flex flex-col">
      {/* Cover */}
      <div className="relative h-36 rounded-t-2xl bg-gradient-to-br from-[#f7f1e7] to-[#e9dcc3]">
        {producer.cover_url ? (
          <img src={producer.cover_url} alt="" onError={(e)=>{e.currentTarget.style.display='none';}} className="w-full h-full rounded-t-2xl object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <Leaf className="w-12 h-12 text-[#7a1f2b]/50" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#211d1a]/25 to-transparent" />
        {/* Badges */}
        <div className="absolute top-2 left-2 flex flex-wrap gap-1">
          {producer.is_verified && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#7a1f2b]/90 text-white font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-2.5 h-2.5" /> Csak jóváhagyottak
            </span>
          )}
          {producer.is_local_favorite && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/90 text-white font-semibold flex items-center gap-1">
              <Award className="w-2.5 h-2.5" /> Helyi kedvenc
            </span>
          )}
        </div>
        {producer.is_available_today && (
          <span className="absolute top-2 right-2 text-[10px] px-2 py-0.5 rounded-full bg-[#7a1f2b] text-white font-semibold flex items-center gap-1">
            <Clock className="w-2.5 h-2.5" /> Ma elérhető
          </span>
        )}
        {/* Avatar */}
        <div className="absolute -bottom-5 left-4">
          <div className="w-10 h-10 rounded-full border-2 border-[#fffdf8] overflow-hidden bg-[#f7f1e7]">
            {producer.avatar_url
              ? <img src={producer.avatar_url} alt={producer.name} className="w-full h-full object-cover" />
              : <div className="w-full h-full flex items-center justify-center"><User className="w-5 h-5 text-zinc-500" /></div>
            }
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="p-4 pt-7 flex flex-col flex-1 gap-3">
        <div>
          <h3 className="font-semibold text-zinc-100 text-sm leading-snug">{producer.name}</h3>
          <div className="flex items-center gap-1 mt-0.5 text-zinc-500 text-xs">
            <MapPin className="w-3 h-3" /> {producer.location ? producer.location.charAt(0).toUpperCase()+producer.location.slice(1) : 'Ismeretlen helyszín'}
          </div>
        </div>
        {producer.avg_rating != null && producer.avg_rating > 0 && <StarRow rating={producer.avg_rating} count={producer.review_count} />}
        {sampleProducts.length > 0 && (
          <p className="text-xs text-zinc-500 leading-snug">{sampleProducts.join(', ')}{(producer.products?.length ?? 0) > 3 ? ' …' : ''}</p>
        )}
        <div className="flex gap-2 mt-auto pt-1">
          <button
            onClick={() => navigate(`/producers/${producer.id}`)}
            className="flex-1 py-2 rounded-xl glass-bubble text-zinc-300 text-xs font-medium hover:text-[#7a1f2b] transition-colors flex items-center justify-center gap-1.5"
          >
            <Store className="w-3.5 h-3.5" /> Termelő megnyitása
          </button>
          <button
            onClick={onChat}
            className="flex-1 py-2 rounded-xl glass-pill-active text-white text-xs font-medium transition-all hover:scale-[1.02] flex items-center justify-center gap-1.5"
          >
            <MessageCircle className="w-3.5 h-3.5" /> Üzenet
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ProducersPage() {
  useSEO(SEO_PAGES.producers);
  const { navigate } = useRouter();
  const { user } = useAuth();
  const { showToast } = useNotification();
  const [producers, setProducers] = useState<Producer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [fetchedCount, setFetchedCount] = useState(0);
  const [allCount, setAllCount] = useState<number | null>(null);
  const [nearby, setNearby] = useState<Array<Producer & { distKm: number }>>([]);
  const [nearbyHasCoords, setNearbyHasCoords] = useState(0);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyVisible, setNearbyVisible] = useState(PAGE_SIZE);
  const requestSeq = useRef(0);
  const nearbySeq = useRef(0);
  const chatBusyRef = useRef(false);
  const [initialParams] = useState(initialUrlParams);
  const [search, setSearch] = useState(() => initialParams.get('q') || '');
  const [activeCategory, setActiveCategory] = useState<string | null>(() => initialParams.get('category'));
  const [viewMode, setViewMode] = useState<'grid' | 'map'>(() => initialParams.get('view') === 'map' ? 'map' : 'grid');
  const [filterAvailable, setFilterAvailable] = useState(() => initialParams.get('available') === '1');
  const [filterVerified, setFilterVerified] = useState(() => initialParams.get('verified') === '1');
  const [geoState, setGeoState] = useState<GeoState>('idle');
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [radiusKm, setRadiusKm] = useState(() => {
    const radius = Number(initialParams.get('radius') || 25);
    return [5, 10, 25, 50, 100].includes(radius) ? radius : 25;
  });

  // Szűrés megosztható linkben; a felhasználó koordinátája sosem kerül URL-be.
  useUrlFilterSync('/producers', {
    q: search.trim() || undefined,
    category: activeCategory || undefined,
    view: viewMode === 'map' ? 'map' : undefined,
    available: filterAvailable || undefined,
    verified: filterVerified || undefined,
    radius: viewMode === 'map' && radiusKm !== 25 ? radiusKm : undefined,
  });

  function requestLocation() {
    if (!navigator.geolocation) { setGeoState('unsupported'); return; }
    setGeoState('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords(roundedPoint(pos.coords.latitude, pos.coords.longitude));
        setGeoState('granted');
      },
      () => setGeoState('denied'),
      { timeout: 10000, enableHighAccuracy: false }
    );
  }

  // Szűrőváltáskor az első oldalról indulunk (keresés debounce-szal).
  useEffect(() => {
    const t = setTimeout(() => fetchProducers(0), search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, activeCategory, filterAvailable, filterVerified, user?.id]);

  useEffect(() => {
    supabase.from('producers').select('id', { count: 'exact', head: true }).eq('is_active', true)
      .then(({ count, error }) => { if (!error) setAllCount(count ?? 0); });
  }, []);

  // Közeli nézet: csak térkép módban, megadott koordinátával töltünk.
  useEffect(() => {
    if (viewMode === 'map' && geoState === 'granted' && userCoords) fetchNearby();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, geoState, userCoords, radiusKm, search, activeCategory, filterAvailable, filterVerified]);

  // Termék-egyezéses termelő-id-k (korlátozott): keresésnél terméknév,
  // kategóriánál termék-kategória alapján. null = lekérdezési hiba.
  async function productMatchIds(): Promise<{ searchIds: string[]; categoryIds: string[] } | null> {
    const term = sanitizeSearchTerm(search);
    type ProductIdQuery = {
      ilike: (column: string, pattern: string) => ProductIdQuery;
      eq: (column: string, value: string) => ProductIdQuery;
      limit: (count: number) => PromiseLike<{ data: { producer_id: string }[] | null; error: unknown }>;
    };
    const fetchIds = async (apply: (q: ProductIdQuery) => ProductIdQuery): Promise<string[] | null> => {
      const { data, error } = await apply(
        supabase.from('producer_products').select('producer_id') as unknown as ProductIdQuery,
      ).limit(PRODUCT_MATCH_ID_CAP * 3);
      if (error) return null;
      return [...new Set((data || []).map((r) => r.producer_id).filter(Boolean))]
        .slice(0, PRODUCT_MATCH_ID_CAP);
    };
    const searchIds = term
      ? await fetchIds((q) => q.ilike('name', `%${term}%`))
      : [];
    if (searchIds === null) return null;
    const categoryIds = activeCategory
      ? await fetchIds((q) => q.eq('category_tag', activeCategory))
      : [];
    if (categoryIds === null) return null;
    return { searchIds, categoryIds };
  }

  type ProducerFilterQuery = {
    eq: (column: string, value: boolean) => ProducerFilterQuery;
    or: (filter: string) => ProducerFilterQuery;
  };
  function applyProducerFilters<T>(query: T, match: { searchIds: string[]; categoryIds: string[] }): T {
    let q = query as ProducerFilterQuery;
    q = q.eq('is_active', true);
    if (filterAvailable) q = q.eq('is_available_today', true);
    if (filterVerified) q = q.eq('is_verified', true);
    const term = sanitizeSearchTerm(search);
    if (term) {
      const branches = [ilikeOrFilter(['name', 'location'], term)];
      if (match.searchIds.length) branches.push(`id.in.(${match.searchIds.join(',')})`);
      q = q.or(branches.join(','));
    }
    if (activeCategory) {
      const branches = [`categories.cs.{${activeCategory}}`];
      if (match.categoryIds.length) branches.push(`id.in.(${match.categoryIds.join(',')})`);
      q = q.or(branches.join(','));
    }
    return q as T;
  }

  function producerListQuery(match: { searchIds: string[]; categoryIds: string[] }, select?: string, core = false, minimal = false) {
    const full = `${producerColumns(Boolean(user))}, products:producer_products(id, name, category_tag, is_available, price, unit, is_fresh_harvest)`;
    // Minimal módban szűrő nélkül (is_verified/categories/search-or egy
    // hiányzó oszloppal az egész listát eldöntené), csak id rendezés.
    let q = minimal
      ? supabase.from('producers').select(select ?? full)
      : applyProducerFilters(
        supabase.from('producers').select(select ?? full, { count: 'exact' }),
        core ? { searchIds: [], categoryIds: [] } : match,
      );
    if (!core) q = q.order('is_verified', { ascending: false })
      .order('avg_rating', { ascending: false, nullsFirst: false });
    if (minimal) return q; // nincs rendezés-oszlop függés
    q = q.order('id', { ascending: true });
    return core ? q : q.limit(4, { referencedTable: 'products' });
  }

  /** offset=0: első oldal (szűrőváltás); offset>0: következő oldal hozzáfűzése. */
  const fetchProducers = useCallback(async (offset = 0) => {
    const seq = ++requestSeq.current;
    const append = offset > 0;
    if (append) { setLoadingMore(true); setLoadMoreError(false); }
    else setLoading(true);
    let match;
    try {
      match = await productMatchIds();
    } catch {
      if (seq !== requestSeq.current) return;
      if (append) setLoadMoreError(true);
      else { setLoadError(true); setProducers([]); setTotalCount(0); setFetchedCount(0); }
      setLoading(false); setLoadingMore(false);
      return;
    }
    if (seq !== requestSeq.current) return;
    // Termék-egyezés hibája nem döntheti el a termelőlistát.
    if (!match) match = { searchIds: [], categoryIds: [] };
    const { from, to } = pageRange(offset, PAGE_SIZE);
    let data, error, count;
    try {
      ({ data, error, count } = await runResilient((sel, core, minimal) => producerListQuery(match, sel, core, minimal).range(from, to), `${producerColumns(Boolean(user))}, products:producer_products(id, name, category_tag, is_available, price, unit, is_fresh_harvest)`, CORE_PRODUCER_COLUMNS, MINIMAL_PRODUCER_COLUMNS));
    } catch {
      if (seq !== requestSeq.current) return;
      if (append) setLoadMoreError(true);
      else { setLoadError(true); setProducers([]); setTotalCount(0); setFetchedCount(0); }
      setLoading(false); setLoadingMore(false);
      return;
    }
    if (seq !== requestSeq.current) return; // elavult válasz
    if (error) {
      if (append) setLoadMoreError(true);
      else { setLoadError(true); setProducers([]); setTotalCount(0); setFetchedCount(0); }
      setLoading(false); setLoadingMore(false);
      return;
    }
    const rows = (data ?? []) as unknown as Producer[];
    setLoadError(false);
    setTotalCount(count ?? offset + rows.length);
    setFetchedCount(offset + rows.length);
    setProducers((prev) => (append ? appendUniqueById(prev, rows) : rows));
    setLoading(false); setLoadingMore(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, activeCategory, filterAvailable, filterVerified]);

  // Közeli termelők: befoglaló téglalap szerveroldalon, pontos távolság
  // és sugár-szűrés a korlátozott halmazon kliensen.
  async function fetchNearby() {
    if (!userCoords) return;
    const seq = ++nearbySeq.current;
    setNearbyLoading(true);
    setNearbyVisible(PAGE_SIZE);
    let match;
    try {
      match = await productMatchIds();
    } catch {
      if (seq === nearbySeq.current) { setNearby([]); setNearbyHasCoords(0); setNearbyLoading(false); }
      return;
    }
    if (seq !== nearbySeq.current) return;
    if (!match) { setNearby([]); setNearbyHasCoords(0); setNearbyLoading(false); return; }
    const box = boundingBox(userCoords.lat, userCoords.lng, radiusKm);
    let nearbyQuery = producerListQuery(match)
      .gte('lat', box.minLat).lte('lat', box.maxLat)
      .gte('lng', box.minLng).lte('lng', box.maxLng);
    if (user) nearbyQuery = nearbyQuery.neq('user_id', user.id);
    let coordsQuery = applyProducerFilters(
      supabase.from('producers').select('id', { count: 'exact', head: true }),
      match,
    ).not('lat', 'is', null).not('lng', 'is', null);
    if (user) coordsQuery = coordsQuery.neq('user_id', user.id);
    let data, error, coordsCount;
    try {
      [{ data, error }, { count: coordsCount }] = await Promise.all([
        nearbyQuery.range(0, NEARBY_CAP - 1),
        coordsQuery,
      ]);
    } catch {
      if (seq === nearbySeq.current) { setNearby([]); setNearbyLoading(false); }
      return;
    }
    if (seq !== nearbySeq.current) return;
    setNearbyHasCoords(coordsCount ?? 0);
    if (error) { setNearby([]); setNearbyLoading(false); return; }
    const withDist = ((data ?? []) as unknown as Producer[])
      .filter((prod) => prod.lat && prod.lng)
      .map((prod) => ({ ...prod, distKm: haversineKm(userCoords.lat, userCoords.lng, prod.lat!, prod.lng!) }))
      .filter((prod) => prod.distKm <= radiusKm)
      .sort((a, b) => a.distKm - b.distKm);
    setNearby(withDist);
    setNearbyLoading(false);
  }

  async function startChat(producer: Producer) {
    if (!user) { navigate('/login?next=/producers'); return; }
    if (user.id === producer.user_id) { navigate(`/producers/${producer.id}`); return; }
    if (chatBusyRef.current) return; // dupla kattintásra ne induljon két insert
    chatBusyRef.current = true;
    try {
    const { data: existing, error: existingError } = await supabase
      .from('conversations')
      .select('id')
      .eq('buyer_id', user.id)
      .eq('seller_id', producer.user_id)
      .is('listing_id', null)
      .is('shop_product_id', null)
      .maybeSingle();
    if (existingError) { showToast('error', 'Hiba', 'A beszélgetés megnyitása sikertelen. Próbáld újra.'); return; }
    if (existing) {
      navigate(`/chat/${existing.id}`);
    } else {
      const { data: newConv, error: insertError } = await supabase
        .from('conversations')
        .insert({ buyer_id: user.id, seller_id: producer.user_id, listing_id: null })
        .select('id').maybeSingle();
      if (insertError || !newConv) { showToast('error', 'Hiba', 'A beszélgetés megnyitása sikertelen. Próbáld újra.'); return; }
      navigate(`/chat/${newConv.id}`);
    }
    } catch {
      showToast('error', 'Hiba', 'A beszélgetés megnyitása sikertelen. Próbáld újra.');
    } finally {
      chatBusyRef.current = false;
    }
  }

  const filtered = producers;
  const hasMore = hasMorePages(fetchedCount, totalCount);

  return (
    <div className="w-full space-y-8">
      <WorldZonePageHeader
        zoneId="producers"
        title="Termelők"
        subtitle="Helyi termelők és termékeik egy helyen"
        meta={[{ label: 'termelő', value: allCount ?? '…' }]}
        showLiveCount={false}
        actions={
          <button
            onClick={() => navigate('/producers/apply')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:scale-[1.03] whitespace-nowrap glass-pill-active text-white"
          >
            <Sprout className="w-4 h-4" />
            Termelői profil
          </button>
        }
      />

      {/* Search + toolbar */}
      <div className="flex gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Keresés név vagy helyszín alapján…" aria-label="Keresés a termelők között"
            className="w-full pl-9 pr-4 py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 text-sm focus:outline-none"
          />
        </div>
        <button
          type="button" aria-pressed={filterAvailable}
          onClick={() => setFilterAvailable(!filterAvailable)}
          className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-all ${filterAvailable ? 'glass-pill-active text-white' : 'glass-bubble text-zinc-400 hover:text-zinc-200'}`}
        >
          <Clock className="w-3.5 h-3.5" /> Ma elérhető
        </button>
        <button
          type="button" aria-pressed={filterVerified}
          onClick={() => setFilterVerified(!filterVerified)}
          className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium transition-all ${filterVerified ? 'glass-pill-active text-white' : 'glass-bubble text-zinc-400 hover:text-zinc-200'}`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" /> Csak jóváhagyottak
        </button>
        <div className="flex rounded-xl overflow-hidden glass-bubble">
          <button
            type="button" aria-label="Rács nézet" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')}
            className={`px-3 py-2.5 transition-colors ${viewMode === 'grid' ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            <Grid className="w-4 h-4" />
          </button>
          <button
            type="button" aria-label="Térkép nézet" aria-pressed={viewMode === 'map'} onClick={() => setViewMode('map')}
            className={`px-3 py-2.5 transition-colors ${viewMode === 'map' ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            <Map className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Category filters */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
        <button
          type="button" aria-pressed={activeCategory === null}
          onClick={() => setActiveCategory(null)}
          className={`flex-shrink-0 px-4 py-2 rounded-xl text-sm font-medium transition-all ${activeCategory === null ? 'glass-pill-active text-white' : 'glass-bubble text-zinc-400 hover:text-zinc-200'}`}
        >
          Összes
        </button>
        {PRODUCER_CATEGORIES.map(({ key, label }) => { const Icon = Sprout; return (
          <button
            key={key}
            type="button" aria-pressed={activeCategory === key}
            onClick={() => setActiveCategory(activeCategory === key ? null : key)}
            className={`flex-shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all ${activeCategory === key ? 'glass-pill-active text-white' : 'glass-bubble text-zinc-400 hover:text-zinc-200'}`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        );})}
      </div>

      {/* Map view */}
      {viewMode === 'map' && (
        <div className="glass rounded-3xl overflow-hidden border border-white/5">
          {/* Idle / denied / unsupported states */}
          {(geoState === 'idle' || geoState === 'denied' || geoState === 'unsupported') && (
            <div className="flex flex-col items-center justify-center gap-5 py-16 px-6 text-center">
              <div className="relative">
                <div className="w-20 h-20 rounded-full bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 flex items-center justify-center">
                  <Navigation className="w-9 h-9 text-[#7a1f2b]" />
                </div>
                {geoState === 'idle' && (
                  <span className="absolute -top-1 -right-1 flex h-4 w-4">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#7a1f2b] opacity-50" />
                    <span className="relative inline-flex rounded-full h-4 w-4 bg-[#7a1f2b]" />
                  </span>
                )}
              </div>

              {geoState === 'idle' && (
                <>
                  <div className="space-y-1.5">
                    <p className="text-base font-semibold text-zinc-200">Keress termelőket a közeledben</p>
                    <p className="text-sm text-zinc-500 max-w-sm">Kapcsold be a helymeghatározást, és megmutatjuk a hozzád legközelebb lévő kistermelőket távolsággal együtt.</p>
                  </div>
                  <button
                    onClick={requestLocation}
                    className="flex items-center gap-2.5 px-6 py-3 rounded-2xl bg-[#7a1f2b] hover:bg-[#7a1f2b] text-white font-semibold text-sm shadow-lg shadow-[#7a1f2b]/40 transition-all hover:scale-[1.03]"
                  >
                    <LocateFixed className="w-4 h-4" />
                    Helymeghatározás bekapcsolása
                  </button>
                  <p className="text-xs text-zinc-600">Az adatot nem tároljuk, csak a böngésződben használjuk fel.</p>
                </>
              )}

              {geoState === 'denied' && (
                <>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-center gap-2 text-amber-400">
                      <AlertCircle className="w-5 h-5" />
                      <p className="font-semibold">Helymeghatározás megtagadva</p>
                    </div>
                    <p className="text-sm text-zinc-500 max-w-sm">Engedélyezd a helymeghatározást a böngésző beállításaiban, majd próbáld újra.</p>
                  </div>
                  <button
                    onClick={requestLocation}
                    className="flex items-center gap-2 px-5 py-2.5 rounded-xl glass-bubble text-zinc-300 hover:text-[#7a1f2b] text-sm font-medium transition-all"
                  >
                    <LocateFixed className="w-4 h-4" /> Újra megpróbálom
                  </button>
                </>
              )}

              {geoState === 'unsupported' && (
                <div className="space-y-1.5">
                  <p className="font-semibold text-zinc-300">Helymeghatározás nem támogatott</p>
                  <p className="text-sm text-zinc-500">A böngésződ nem támogatja a helymeghatározást.</p>
                </div>
              )}
            </div>
          )}

          {/* Loading */}
          {geoState === 'loading' && (
            <div className="flex flex-col items-center justify-center gap-4 py-16">
              <div className="w-16 h-16 rounded-full border-2 border-[#7a1f2b]/30 border-t-[#7a1f2b] animate-spin" />
              <p className="text-sm text-zinc-400">Helymeghatározás folyamatban...</p>
            </div>
          )}

          {/* Granted — show nearby producers */}
          {geoState === 'granted' && userCoords && (() => {
            const hasCoords = nearbyHasCoords;

            return (
              <div className="p-5 space-y-5">
                {/* Header */}
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-2">
                    <LocateFixed className="w-4 h-4 text-[#7a1f2b]" />
                    <span className="text-sm font-semibold text-zinc-200">Termelők a közeledben</span>
                    <span className="text-xs px-2 py-0.5 rounded-lg bg-[#7a1f2b]/15 text-[#7a1f2b] border border-[#7a1f2b]/20">{nearby.length} db</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-zinc-500">Sugár:</span>
                    {[10, 25, 50, 100].map((km) => (
                      <button
                        key={km}
                        onClick={() => setRadiusKm(km)}
                        className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${radiusKm === km ? 'bg-[#7a1f2b]/20 text-[#7a1f2b] border border-[#7a1f2b]/30' : 'glass-bubble text-zinc-500 hover:text-zinc-300'}`}
                      >
                        {km} km
                      </button>
                    ))}
                    <button
                      onClick={() => { setGeoState('idle'); setUserCoords(null); }}
                      className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors ml-1"
                    >
                      Kikapcsolás
                    </button>
                  </div>
                </div>

                {!nearbyLoading && nearby.length > 0 && (
                  <RealMap
                    center={userCoords}
                    radiusKm={radiusKm}
                    points={nearby.filter((x) => x.lat && x.lng).map((x) => ({
                      id: x.id, lat: x.lat!, lng: x.lng!, title: x.name,
                      subtitle: `${x.location ?? ''} · kb. ${x.distKm.toFixed(1).replace('.', ',')} km${x.is_available_today ? ' · Ma elérhető' : ''}`,
                    }))}
                    onOpen={(pt) => navigate(`/producers/${pt.id}`)}
                  />
                )}

                {nearbyLoading ? (
                  <p role="status" className="py-10 text-center text-sm text-zinc-500">Közeli termelők betöltése…</p>
                ) : hasCoords === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <MapPin className="w-8 h-8 text-zinc-700 mx-auto" />
                    <p className="text-sm text-zinc-500">Még egyetlen termelőnek sincs rögzített koordinátája. A teljes listában így is megtalálod őket.</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button type="button" onClick={() => setViewMode('grid')} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Összes termelő</button>
                      <button type="button" onClick={() => navigate('/producers/apply')} className="min-h-[44px] rounded-full border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">Termelői profil létrehozása</button>
                    </div>
                  </div>
                ) : nearby.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <MapPin className="w-8 h-8 text-zinc-700 mx-auto" />
                    <p className="text-sm text-zinc-500">Nincs termelő {radiusKm} km-es körzetben.</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button type="button" onClick={() => setRadiusKm(100)} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Bővítsd 100 km-re</button>
                      <button type="button" onClick={() => setViewMode('grid')} className="min-h-[44px] rounded-full border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">Összes termelő</button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {nearby.slice(0, nearbyVisible).map((p) => (
                      <button
                        key={p.id}
                        onClick={() => navigate(`/producers/${p.id}`)}
                        className="w-full flex items-center gap-4 p-3.5 rounded-2xl glass-bubble hover:ring-1 hover:ring-[#7a1f2b]/30 transition-all text-left group"
                      >
                        <div className="w-11 h-11 rounded-xl overflow-hidden flex-shrink-0 bg-[#f7f1e7]">
                          {p.avatar_url
                            ? <img src={p.avatar_url} alt={p.name} className="w-full h-full object-cover" />
                            : <div className="w-full h-full flex items-center justify-center"><Leaf className="w-5 h-5 text-zinc-600" /></div>
                          }
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-semibold text-zinc-200 text-sm group-hover:text-[#7a1f2b] transition-colors truncate">{p.name}</p>
                            {p.is_verified && <CheckCircle2 className="w-3.5 h-3.5 text-[#7a1f2b] flex-shrink-0" />}
                          </div>
                          <p className="text-xs text-zinc-500 truncate">{p.location}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1 flex-shrink-0">
                          <span className="text-sm font-bold text-[#7a1f2b]">{p.distKm < 1 ? 'kb. 1 km' : `kb. ${p.distKm.toFixed(1).replace('.', ',')} km`}</span>
                          {p.is_available_today && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#7a1f2b]/10 text-[#7a1f2b] border border-[#7a1f2b]/25">Ma elérhető</span>
                          )}
                        </div>
                        <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-[#7a1f2b] transition-colors flex-shrink-0" />
                      </button>
                    ))}
                    {nearby.length > nearbyVisible && (
                      <div className="pt-2 text-center">
                        <button type="button" onClick={() => setNearbyVisible((c) => c + PAGE_SIZE)} className="rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white">
                          További termelők ({nearby.length - nearbyVisible} maradt)
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Grid view */}
      {viewMode === 'grid' && (
        <>
          {loading ? (
            <div role="status" aria-label="Termelők betöltése" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="glass rounded-2xl h-72 animate-pulse" />
              ))}
            </div>
          ) : loadError ? (
            <div role="alert" className="glass rounded-3xl p-8 sm:p-12 text-center space-y-3">
              <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
              <p className="text-zinc-400 font-medium">Nem sikerült betölteni a termelőket</p>
              <p className="text-zinc-600 text-sm">Ez betöltési hiba, nem azt jelenti, hogy nincs termelő.</p>
              <button onClick={() => fetchProducers(0)} className="glass-pill-active px-5 py-2.5 rounded-xl text-sm font-semibold">Újrapróbálom</button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="glass rounded-3xl p-8 sm:p-12 text-center space-y-3">
              <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
              <p className="text-zinc-400 font-medium">Nincs termelő ezzel a szűréssel</p>
              <p className="text-zinc-600 text-sm">Próbáld lazítani a szűrőket: közelben vagy másik kategóriában lehet termelő. Vagy legyél te az első helyi termelő.</p>
              <div className="flex flex-wrap justify-center gap-2">
                {(search || activeCategory || filterAvailable || filterVerified) && (
                  <button type="button" onClick={() => { setSearch(''); setActiveCategory(null); setFilterAvailable(false); setFilterVerified(false); }} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">Szűrők törlése – minden termelő</button>
                )}
                <button type="button" onClick={() => navigate('/helyi-vallalkozasok')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">Helyi vállalkozások</button>
                <button onClick={() => navigate('/producers/apply')} className="glass-pill-active min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold">Termelői profil létrehozása</button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filtered.map((p) => (
                  <ProducerCard key={p.id} producer={p} onChat={() => startChat(p)} />
                ))}
              </div>
              {loadMoreError && (
                <p role="alert" className="mt-6 text-center text-sm text-[#7a1f2b]">A további termelők betöltése nem sikerült — próbáld újra a gombbal.</p>
              )}
              {hasMore && (
                <div className="mt-6 text-center">
                  <button type="button" disabled={loadingMore} onClick={() => fetchProducers(fetchedCount)} className="rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                    {loadingMore ? 'Betöltés…' : `További termelők (${remainingCount(fetchedCount, totalCount)} maradt)`}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
