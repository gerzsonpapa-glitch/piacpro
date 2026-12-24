import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { PUBLIC_AUCTION_COLUMNS, PUBLIC_LISTING_COLUMNS } from '../lib/listingColumns';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import { runResilient, CORE_LISTING_COLUMNS, CORE_PROFILE_COLUMNS, CORE_AUCTION_COLUMNS, MINIMAL_AUCTION_COLUMNS, MINIMAL_LISTING_COLUMNS } from '../lib/resilientQuery';
import { useRouter } from '../lib/router';
import { spaLinkClick } from '../lib/cardLink';
import { useAuth } from '../contexts/AuthContext';
import type { Listing } from '../lib/types';
import { auctionFromListing, formatPrice, normalizeGalleryImages, normalizeListingAuction } from '../lib/utils';
import { hideTestData } from '../lib/testData';
import {
  Clock, TrendingUp, Plus, MapPin, Timer, Flame,
  SlidersHorizontal, ChevronDown, Users, Zap, Truck
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import PiacLogo from '../components/PiacLogo';
import ListSearchField from '../components/ui/ListSearchField';
import ContentMap, { MapAccessButton } from '../components/ContentMap';
import { activeAuctionOrFilter, auctionClosedAt, closedAuctionOrFilter, isActiveAuction, isAuctionClosed, isRecentlyClosedAuction, publicListingOrFilter } from '../lib/closedVisibility';
import { appendUniqueById, boundingBox, hasMorePages, ilikeOrFilter, pageRange, remainingCount } from '../lib/pagination';
import { DELIVERY_OPTIONS, deliverySummary, isPersonalOnly } from '../lib/deliveryOptions';
import { SETTLEMENTS, distanceKm, findSettlement } from '../lib/settlements';
import { initialUrlParams, useUrlFilterSync } from '../lib/urlFilters';
import PageArtwork from '../components/PageArtwork';
import { isLegacyZoneImage } from '../lib/defaultArtwork';

// Szerveroldali lapozás: az auctions tábla az elsődleges (így a státusz,
// lejárat, licitszám és licitár szerinti szűrés/rendezés natív oszlopokon
// megy), a hirdetés !inner beágyazással kapcsolódik. Oldalanként
// PAGE_SIZE sor + exact count; a keresés a beágyazott hirdetés
// cím/helyszín/leírás mezőire szűr szerveroldalon. A fül-számlálók és a
// kiemelt sor külön, korlátozott lekérdezésből jönnek.
const PAGE_SIZE = 48;

function useCountdown(endsAt: string, timerStarted: boolean) {
  const calc = useCallback(() => {
    if (!timerStarted) return { h: 0, m: 0, s: 0, total: 0, done: false, waiting: true };
    const diff = new Date(endsAt).getTime() - Date.now();
    if (diff <= 0) return { h: 0, m: 0, s: 0, total: 0, done: true, waiting: false };
    return {
      h: Math.floor(diff / 3600000),
      m: Math.floor((diff % 3600000) / 60000),
      s: Math.floor((diff % 60000) / 1000),
      total: diff,
      done: false,
      waiting: false,
    };
  }, [endsAt, timerStarted]);

  const [time, setTime] = useState(calc);
  useEffect(() => {
    const id = setInterval(() => setTime(calc()), 1000);
    return () => clearInterval(id);
  }, [calc]);
  return time;
}

function AuctionCard({ listing, featured }: { listing: Listing; featured?: boolean }) {
  const { navigate } = useRouter();
  const auction = listing.auction;
  const countdown = useCountdown(
    auction?.ends_at || new Date().toISOString(),
    auction?.timer_started ?? false
  );
  const image = normalizeGalleryImages(listing.images).find((url) => !isLegacyZoneImage(url));
  const isLastHour = !countdown.waiting && !countdown.done && countdown.total < 3600000;
  const isLastFiveMin = !countdown.waiting && !countdown.done && countdown.total < 300000;
  const bidCount = auction?.bid_count ?? 0;
  const isClosed = auction ? isAuctionClosed(auction) || auction.status === 'cancelled' : false;
  const closedLabel = auction?.status === 'cancelled' ? 'Visszavont'
    : auction?.status === 'sold' ? 'Elkelt' : 'Lezárult';
  const closedAt = auction ? auctionClosedAt(auction) : null;
  const priceRise = auction && auction.starting_price > 0 && auction.current_price > auction.starting_price
    ? Math.round(((auction.current_price - auction.starting_price) / auction.starting_price) * 100)
    : 0;

  if (featured) {
    return (
      <a
        href={`/auction/${listing.id}`}
        onClick={(e) => spaLinkClick(e, navigate, `/auction/${listing.id}`)}
        className="piac-list-card group relative block w-full overflow-hidden text-left"
      >
        <div className="relative aspect-[16/9] overflow-hidden">
          {image ? (
            <img src={image} alt={listing.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
          ) : (
<PageArtwork variant="auction" label={listing.title} />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#211d1a]/70 via-[#211d1a]/15 to-transparent" />
          {isClosed && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#211d1a]/35">
              <span className="font-semibold px-4 py-2 rounded-xl text-sm text-white" style={{ background: '#7a1f2b' }}>{closedLabel}</span>
            </div>
          )}
          {isLastFiveMin && (
            <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-red-500/90 px-3 py-1.5 rounded-xl text-white text-xs font-bold animate-pulse">
              <Flame className="w-3.5 h-3.5" /> Utolsó percek!
            </div>
          )}
          {!isLastFiveMin && isLastHour && (
            <div className="absolute top-3 left-3 flex items-center gap-1.5 bg-amber-500/90 px-3 py-1.5 rounded-xl text-white text-xs font-bold">
              <Timer className="w-3.5 h-3.5" /> Utolsó óra
            </div>
          )}
          {priceRise > 0 && (
            <div className="absolute top-3 right-3 flex items-center gap-1 piac-pill px-2.5 py-1 rounded-xl text-xs font-semibold text-[#7a1f2b]">
              <TrendingUp className="w-3 h-3" /> +{priceRise}%
            </div>
          )}
          <div className="absolute bottom-0 left-0 right-0 p-4">
            <h3 className="font-bold text-white text-lg leading-tight mb-1 transition-colors break-words line-clamp-2">
              {listing.title}
            </h3>
            <p className="text-[#f3e7cf] text-xs mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{listing.settlement || listing.location || 'Település nincs megadva'}</span>
              <span className="flex items-center gap-1"><Truck className="w-3 h-3" />{deliverySummary(listing.delivery_options)}</span>
            </p>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-[#f3e7cf] text-xs mb-0.5">{bidCount > 0 ? 'Jelenlegi ajánlat' : 'Kikiáltási ár'}</p>
                <p className="text-white font-bold text-2xl">{formatPrice(auction?.current_price ?? listing.price)}</p>
                {auction?.has_reserve && (
                  <p className="text-[#f3e7cf] text-xs mt-1">{auction.reserve_met ? 'Minimálár elérve' : 'Minimálár még nincs elérve'}</p>
                )}
                {auction?.duration_hours && auction.duration_hours <= 6 && (
                  <p className="text-[#f3e7cf] text-xs mt-1">Villámlicit · {auction.duration_hours} óra</p>
                )}
              </div>
              <div className="text-right">
                {countdown.waiting ? (
                  <span className="text-[#f3e7cf] text-sm font-medium">Első licit indítja a visszaszámlálást</span>
                ) : countdown.done ? (
                  <span className="text-[#b42318] text-sm font-semibold">Lezárult</span>
                ) : (
                  <div className="flex items-center gap-1.5 piac-card px-3 py-1.5 rounded-xl">
                    <Timer className={`w-4 h-4 ${isLastHour ? 'text-[#b42318]' : 'text-[#8a5a00]'}`} />
                    <span className={`font-mono font-bold text-lg ${isLastHour ? 'text-[#b42318]' : 'text-[#8a5a00]'}`}>
                      {String(countdown.h).padStart(2, '0')}:{String(countdown.m).padStart(2, '0')}:{String(countdown.s).padStart(2, '0')}
                    </span>
                  </div>
                )}
                {bidCount > 0 && (
                  <p className="text-[#f3e7cf] text-xs mt-1 flex items-center justify-end gap-1">
                    <Users className="w-3 h-3" /> {bidCount} licit
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </a>
    );
  }

  return (
    <a
      href={`/auction/${listing.id}`}
      onClick={(e) => spaLinkClick(e, navigate, `/auction/${listing.id}`)}
      className="piac-list-card group block w-full overflow-hidden text-left"
    >
      <div className="relative aspect-[4/3] overflow-hidden">
        {image ? (
          <img src={image} alt={listing.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
        ) : (
<PageArtwork variant="auction" label={listing.title} compact />
        )}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#f7f1e7]/35 to-transparent" />
        {isLastFiveMin && (
          <div className="absolute top-2 left-2 flex items-center gap-1 bg-red-500/85 px-2 py-1 rounded-lg text-white text-[10px] font-bold animate-pulse">
            <Flame className="w-3 h-3" /> Utolsó percek!
          </div>
        )}
        {auction?.status === 'active' && !isClosed && (
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-center gap-1.5 piac-card rounded-xl px-2 py-1.5">
            <Timer className={`w-3 h-3 ${isLastHour ? 'text-[#b42318]' : 'text-[#8a5a00]'}`} />
            {countdown.waiting ? (
              <span className="text-xs text-[#6b5f52]">Első licit indítja a visszaszámlálást</span>
            ) : countdown.done ? (
              <span className="text-xs text-[#b42318]">Lezárult</span>
            ) : (
              <span className={`text-xs font-mono font-bold ${isLastHour ? 'text-[#b42318]' : 'text-[#8a5a00]'}`}>
                {String(countdown.h).padStart(2, '0')}:{String(countdown.m).padStart(2, '0')}:{String(countdown.s).padStart(2, '0')}
              </span>
            )}
          </div>
        )}
        {isClosed && (
          <div className="absolute inset-0 bg-[#211d1a]/45 flex items-center justify-center">
            <span className="font-semibold px-4 py-2 rounded-xl text-sm text-white" style={{ background: '#7a1f2b' }}>{closedLabel}</span>
          </div>
        )}
      </div>
      <div className="p-4">
        <h3 className="font-semibold text-[#211d1a] break-words line-clamp-2 group-hover:text-[#7a1f2b] transition-colors text-sm">
          {listing.title}
        </h3>
        <div className="flex items-center justify-between mt-2">
          <div>
            <p className="text-[10px] text-[#6b5f52]">{isClosed ? (bidCount > 0 ? 'Záró ajánlat' : 'Kikiáltási ár') : (bidCount > 0 ? 'Jelenlegi ajánlat' : 'Kikiáltási ár')}</p>
            <p className="text-[#7a1f2b] font-bold">{formatPrice(auction?.current_price ?? listing.price)}</p>
          </div>
          <div className="text-right">
            {priceRise > 0 && (
              <p className="text-[10px] text-[#7a1f2b] flex items-center gap-0.5 justify-end">
                <TrendingUp className="w-3 h-3" /> +{priceRise}%
              </p>
            )}
            {bidCount > 0 && (
              <p className="text-[10px] text-[#5c5145] flex items-center gap-0.5 justify-end mt-0.5">
                <Users className="w-3 h-3" /> {bidCount} licit
              </p>
            )}
          </div>
        </div>
        {auction?.has_reserve && (
          <p className={`text-[10px] mt-1.5 font-semibold ${auction.reserve_met ? 'text-[#7a1f2b]' : 'text-[#8a5a00]'}`}>
            {auction.reserve_met ? 'Minimálár elérve' : 'Minimálár még nincs elérve'}
          </p>
        )}
        {auction?.duration_hours && auction.duration_hours <= 6 && (
          <p className="text-[10px] text-[#5c5145] mt-1">Villámlicit · {auction.duration_hours} óra</p>
        )}
        <p className="text-xs font-semibold text-[#211d1a] mt-2 flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5 shrink-0 text-[#7a1f2b]" /> {listing.settlement || listing.location || 'Település nincs megadva'}
        </p>
        <p className={`text-xs mt-1 flex items-center gap-1 ${isPersonalOnly(listing.delivery_options) ? 'font-bold text-[#8a5a00]' : 'text-[#6b5f52]'}`}>
          <Truck className="w-3.5 h-3.5 shrink-0" /> {deliverySummary(listing.delivery_options)}
        </p>
        {isClosed && closedAt && (
          <p className="text-[10px] text-[#5c5145] mt-1 flex items-center gap-1">
            <Clock className="w-3 h-3" /> {`${closedLabel}: ${new Date(closedAt).toLocaleDateString('hu-HU')}`}
          </p>
        )}
        {auction?.status === 'active' && auction?.timer_started && auction?.ends_at && !countdown.done && (
          <p className="text-[10px] text-[#5c5145] mt-1 flex items-center gap-1">
            <Clock className="w-3 h-3" /> {`Lejárat: ${new Date(auction.ends_at).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
          </p>
        )}
      </div>
    </a>
  );
}

export default function AuctionsPage() {
  useSEO(SEO_PAGES.auctions);
  const { navigate } = useRouter();
  const { user } = useAuth();
  const [auctions, setAuctions] = useState<Listing[]>([]);
  const [featured, setFeatured] = useState<Listing[]>([]);
  const [initialParams] = useState(initialUrlParams);
  const [tab, setTab] = useState<'active' | 'ended'>(() => initialParams.get('tab') === 'ended' ? 'ended' : 'active');
  const [search, setSearch] = useState(() => initialParams.get('q') || '');
  const [place, setPlace] = useState(() => initialParams.get('place') || '');
  const [delivery, setDelivery] = useState(() => initialParams.get('delivery') || '');
  const [radiusKm, setRadiusKm] = useState(() => { const r = Number(initialParams.get('radius') || 0); return [10, 25, 50, 100].includes(r) ? r : 0; });
  const [sortBy, setSortBy] = useState<'newest' | 'ending_soon' | 'most_bids' | 'lowest_price'>(() => {
    const sort = initialParams.get('sort');
    return sort === 'newest' || sort === 'most_bids' || sort === 'lowest_price' ? sort : 'ending_soon';
  });

  useUrlFilterSync('/auctions', {
    tab: tab !== 'active' ? tab : undefined,
    q: search.trim() || undefined,
    place: place.trim() || undefined,
    delivery: delivery || undefined,
    radius: radiusKm || undefined,
    sort: sortBy !== 'ending_soon' ? sortBy : undefined,
  });
  const [showSort, setShowSort] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  // Szerverről eddig lekért sorok száma (duplikált aukciósor esetén is
  // ez az offset, különben a lapozás ugyanazt az oldalt kérné újra).
  const [fetchedCount, setFetchedCount] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [endedCount, setEndedCount] = useState(0);
  const [countsLoaded, setCountsLoaded] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);
  const requestSeq = useRef(0);
  // A 30 mp-es háttérfrissítés a legfrissebb szűrőket használja.
  const filtersRef = useRef({ tab, search, sortBy, place, delivery, radiusKm });
  filtersRef.current = { tab, search, sortBy, place, delivery, radiusKm };
  const loadedRef = useRef(0);
  loadedRef.current = auctions.length;

  type SortKey = 'newest' | 'ending_soon' | 'most_bids' | 'lowest_price';

  // Aktív = status active és nem járt le az ELINDULT időzítő (az óra csak
  // az első licittel indul, timer_started=false/null esetén az ends_at
  // helykitöltő, nincs lejárat). Lezárult = ended/sold, vagy aktív
  // státuszú, de elindult és lejárt időzítőjű — a zárástól 24 óráig.
  // A hirdetés státusza fülönként eltér: lezárult aukciónál a hirdetés
  // sold/ended, ezért ott nem szűrhetünk listing.status='active'-ra
  // (ez korábban üresre szűrte a Lezárult fület és a számlálóját).
  type AuctionTabQuery = {
    eq: (column: string, value: string) => AuctionTabQuery;
    in: (column: string, values: string[]) => AuctionTabQuery;
    or: (filter: string, options?: { referencedTable: string }) => AuctionTabQuery;
  };
  const tabFilter = useCallback(function tabFilter<T>(query: T, forTab: 'active' | 'ended', nowIso: string): T {
    const q = query as AuctionTabQuery;
    return q.or(forTab === 'active'
      ? activeAuctionOrFilter(Date.parse(nowIso))
      : closedAuctionOrFilter(Date.parse(nowIso))) as T;
  }, []);
  const listingTabFilter = useCallback(function listingTabFilter<T>(query: T, forTab: 'active' | 'ended', withModeration: boolean): T {
    let q = query as AuctionTabQuery;
    q = forTab === 'active'
      ? q.eq('listing.status', 'active')
      : q.in('listing.status', ['active', 'sold', 'ended']);
    if (withModeration) {
      // Nyilvánosan csak jóváhagyott; a feladó saját függő aukciója
      // SAJÁT kártyaként látszik, és a számláló is ugyanezt számolja.
      q = user?.id
        ? q.or(`moderation_status.eq.active,seller_id.eq.${user.id}`, { referencedTable: 'listing' })
        : q.eq('listing.moderation_status', 'active');
    }
    return q as T;
  }, [user?.id]);

  const buildQuery = useCallback(function buildQuery(forTab: 'active' | 'ended', term: string, sort: SortKey, nowIso: string, select: string, core: boolean, minimal = false, placeFilter = '', deliveryFilter = '', radiusFilter = 0) {
    let query = minimal
      ? supabase.from('auctions').select(select)
      : supabase.from('auctions').select(select, { count: 'exact' });
    // Join-szűrő teljes és core módban (core-ban moderációs oszlop nélkül);
    // minimal módban join nincs, de a fül-szemantika ott is érvényes.
    // A listing_type nem feltétel: az auctions sor léte az irányadó,
    // régi/eltérő típusjelölésű hirdetés se essen ki a listából.
    if (!minimal) query = listingTabFilter(query, forTab, !core);
    query = tabFilter(query, forTab, nowIso);
    const searchFilter = core ? null : ilikeOrFilter(['title', 'location', 'settlement', 'description'], term);
    if (searchFilter) query = query.or(searchFilter, { referencedTable: 'listing' });
    if (!minimal && placeFilter.trim()) {
      const center = radiusFilter > 0 ? findSettlement(placeFilter.trim()) : undefined;
      // Sugárnál a távolság szűr, nem a településnév.
      if (!center) {
        const placeOr = ilikeOrFilter(['settlement', 'location'], placeFilter.trim());
        if (placeOr) query = query.or(placeOr, { referencedTable: 'listing' });
      }
      if (center) {
        const box = boundingBox(center.lat, center.lng, radiusFilter);
        query = query.gte('listing.lat', box.minLat).lte('listing.lat', box.maxLat)
          .gte('listing.lng', box.minLng).lte('listing.lng', box.maxLng);
      }
    }
    if (!minimal && deliveryFilter) query = query.contains('listing.delivery_options', [deliveryFilter]);
    if (minimal) return query; // rendezés-oszlop függés nélkül, fül-szűrővel
    switch (sort) {
      case 'ending_soon':
        query = core ? query.order('ends_at', { ascending: true })
          : query.order('timer_started', { ascending: false }).order('ends_at', { ascending: true });
        break;
      case 'most_bids':
        query = core ? query.order('created_at', { ascending: false })
          : query.order('bid_count', { ascending: false }).order('created_at', { ascending: false });
        break;
      case 'lowest_price':
        query = query.order('current_price', { ascending: true }).order('created_at', { ascending: false });
        break;
      default:
        query = query.order('created_at', { ascending: false });
    }
    // Másodlagos rendezés: oldalak között ne duplikálódjon/maradjon ki sor.
    return query.order('id', { ascending: true });
  }, [listingTabFilter, tabFilter]);

  function toListing(row: Record<string, unknown> & { listing: Listing }): Listing {
    const { listing, ...auction } = row;
    return normalizeListingAuction({ ...listing, auction } as unknown as Listing);
  }

  /** offset=0: első oldal (szűrőváltás/frissítés); offset>0: hozzáfűzés. */
  const fetchPage = useCallback(async (offset: number, replaceCount = PAGE_SIZE, silent = false) => {
    const seq = ++requestSeq.current;
    const append = offset > 0;
    const { tab: forTab, search: term, sortBy: sort, place: placeFilter, delivery: deliveryFilter, radiusKm: radiusFilter } = filtersRef.current;
    if (append) { setLoadingMore(true); setLoadMoreError(false); }
    // Háttérfrissítésnél nincs skeleton: a meglévő lista marad a helyén.
    else if (!silent) setLoading(true);
    const { from, to } = pageRange(offset, append ? PAGE_SIZE : replaceCount);
    let data, error, count;
    try {
      ({ data, error, count } = await runResilient((s, core, minimal) => buildQuery(forTab, term, sort, new Date().toISOString(), s, core, minimal, placeFilter, deliveryFilter, radiusFilter).range(from, to), `${PUBLIC_AUCTION_COLUMNS}, listing:listings!inner(${PUBLIC_LISTING_COLUMNS}, seller:profiles(${PUBLIC_PROFILE_COLUMNS}))`, `${CORE_AUCTION_COLUMNS}, listing:listings!inner(${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS}))`, MINIMAL_AUCTION_COLUMNS));
    } catch {
      // Hálózati reject esetén se maradjon beragadt loading.
      if (seq !== requestSeq.current) return;
      if (append) setLoadMoreError(true);
      else if (silent && loadedRef.current > 0) setRefreshError(true);
      else { setLoadError(true); setAuctions([]); setTotalCount(0); setFetchedCount(0); }
      setLoading(false); setLoadingMore(false);
      return;
    }
    if (seq !== requestSeq.current) return; // elavult válasz
    if (error) {
      // Áthidalás csak lekérdezési hibánál (pl. auctions RLS): üres
      // joinos eredmény valóban üres lista, különben a számláló és a
      // lista szétcsúszna (árva aukció rejtett hirdetéssel).
      if (!append) {
        try {
          const fallback = await runResilient((s, _core, minimal) => {
            let q = supabase.from('listings').select(s, { count: 'exact' })
              .eq('listing_type', 'auction');
            q = forTab === 'active' ? q.eq('status', 'active') : q.or(publicListingOrFilter()).in('status', ['sold', 'ended']);
            q = user?.id ? q.or(`moderation_status.eq.active,seller_id.eq.${user.id}`) : q.eq('moderation_status', 'active');
            const searchFilter = ilikeOrFilter(['title', 'location', 'settlement', 'description'], term);
            if (searchFilter) q = q.or(searchFilter);
            if (placeFilter.trim()) {
              const center = radiusFilter > 0 ? findSettlement(placeFilter.trim()) : undefined;
              if (!center) {
                const placeOr = ilikeOrFilter(['settlement', 'location'], placeFilter.trim());
                if (placeOr) q = q.or(placeOr);
              }
              if (center) { const box = boundingBox(center.lat, center.lng, radiusFilter); q = q.gte('lat', box.minLat).lte('lat', box.maxLat).gte('lng', box.minLng).lte('lng', box.maxLng); }
            }
            if (deliveryFilter) q = q.contains('delivery_options', [deliveryFilter]);
            return q.order(minimal ? 'id' : 'created_at', { ascending: false }).range(from, to);
          }, `${PUBLIC_LISTING_COLUMNS}, seller:profiles(${PUBLIC_PROFILE_COLUMNS})`,
            `${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS})`,
            MINIMAL_LISTING_COLUMNS);
          if (seq !== requestSeq.current) return;
          if (!fallback.error && fallback.data) {
            const allRows = (fallback.data as unknown as Listing[]).map((l) => auctionFromListing(l))
              .filter((l) => forTab !== 'ended' || !l.auction || isRecentlyClosedAuction(l.auction));
            // Tesztadat rejtve (nem törölve); számláló a megjelenítettel egyezik.
            const rows = hideTestData(allRows, user?.id);
            setLoadError(false); setRefreshError(false);
            setTotalCount(Math.max(rows.length, (fallback.count ?? allRows.length) - (allRows.length - rows.length)));
            setFetchedCount(offset + rows.length);
            setAuctions(rows);
            setLoading(false); setLoadingMore(false);
            return;
          }
        } catch { /* hibajelzés következik */ }
      }
      if (append) setLoadMoreError(true);
      else if (silent && loadedRef.current > 0) setRefreshError(true);
      else { setLoadError(true); setAuctions([]); setTotalCount(0); setFetchedCount(0); }
      setLoading(false); setLoadingMore(false);
      return;
    }
    let rawRows = (data || []) as unknown as (Record<string, unknown> & { listing?: Listing })[];
    if (rawRows.some((r) => !r.listing)) {
      // Minimal mód: join nélkül jöttek az aukciók, a hirdetéseket
      // külön, egyszerű lekérdezéssel töltjük hozzájuk.
      const ids = rawRows.map((r) => r.listing_id).filter(Boolean) as string[];
      const { data: listingRows } = ids.length
        ? await supabase.from('listings').select(MINIMAL_LISTING_COLUMNS).in('id', ids)
        : { data: [] };
      const byId = new Map(((listingRows || []) as unknown as Listing[]).map((l) => [l.id, l]));
      rawRows = rawRows
        .map((r) => ({ ...r, listing: byId.get(r.listing_id as string) }))
        .filter((r) => r.listing && r.listing.status !== 'deleted' && (r.listing.moderation_status === 'active' || (!!user?.id && r.listing.seller_id === user.id)));
      if (term.trim()) {
        const t = term.trim().toLowerCase();
        rawRows = rawRows.filter((r) => `${r.listing?.title ?? ''} ${r.listing?.location ?? ''}`.toLowerCase().includes(t));
      }
    }
    const rawCount = rawRows.length;
    let rows = (rawRows as (Record<string, unknown> & { listing: Listing })[]).map(toListing);
    // Pontos távolság: a befoglaló téglalap sarkai kiesnek.
    const radiusCenter = radiusFilter > 0 ? findSettlement(placeFilter.trim()) : undefined;
    if (radiusCenter) rows = rows.filter((l) => {
      const point = l.lat != null && l.lng != null ? { lat: l.lat, lng: l.lng } : findSettlement(l.settlement ?? '');
      return point ? distanceKm(radiusCenter, point) <= radiusFilter : false;
    });
    // Státusz nélküli (minimal) sornál a szerveroldali fül-szűrő döntött.
    rows = rows.filter((l) => !l.auction?.status
      || (forTab === 'ended' ? isRecentlyClosedAuction(l.auction) : isActiveAuction(l.auction)));
    const visibleRows = hideTestData(rows, user?.id);
    const hiddenTestCount = rows.length - visibleRows.length;
    rows = visibleRows;
    const total = count === null || count === undefined ? count : Math.max(rows.length, count - hiddenTestCount);
    if (seq !== requestSeq.current) return;
    setLoadError(false); setRefreshError(false);
    setTotalCount(total ?? (append ? offset + rawCount : rawCount));
    // Az offset a nyers sorokra vonatkozik: a pontos sugár-/státuszszűrő
    // által kidobott sorok miatt különben ugyanaz az oldal jönne újra,
    // és üres találatnál a lapozás is elakadna.
    setFetchedCount(offset + rawCount);
    setAuctions((prev) => (append ? appendUniqueById(prev, rows) : appendUniqueById([], rows)));
    setLoading(false); setLoadingMore(false);
  }, [buildQuery, user?.id]);

  // Fül-számlálók (kereséstől független összes) + kiemelt sor: head count
  // és limit(2), nem a teljes halmaz.
  const fetchCountsAndFeatured = useCallback(async () => {
    const nowIso = new Date().toISOString();
    // Számláló sosem ragadhat '…' állapotban: joinos pontos számlálás
    // hibájánál egyszerű status-számlálásra esünk vissza, végső esetben
    // 0-val zárunk (a lista hibája külön látszik).
    const countFor = async (forTab: 'active' | 'ended'): Promise<number> => {
      // A számláló ugyanazt a joinos szűrést használja, mint a lista:
      // árva aukció (törölt/rejtett hirdetés) nem számolódik bele,
      // különben a szám és a látható lista szétcsúszik.
      try {
        const joined = await tabFilter(
          listingTabFilter(
            supabase.from('auctions')
              .select('id, listing:listings!inner(id)', { count: 'exact', head: true }),
            forTab, true,
          ),
          forTab, nowIso,
        );
        if (!joined.error) return joined.count ?? 0;
      } catch { /* hirdetés-számlálás következik */ }
      // Csak joinos hiba esetén: a lista áthidalásával egyezően a
      // nyilvános aukciós hirdetéseket számoljuk.
      try {
        let q = supabase.from('listings')
          .select('id', { count: 'exact', head: true })
          .eq('listing_type', 'auction');
        q = forTab === 'active' ? q.eq('status', 'active') : q.or(publicListingOrFilter()).in('status', ['sold', 'ended']);
        if (forTab === 'active') q = user?.id ? q.or(`moderation_status.eq.active,seller_id.eq.${user.id}`) : q.eq('moderation_status', 'active');
        const { count, error } = await q;
        if (!error) return count ?? 0;
      } catch { /* 0-val zárunk */ }
      return 0;
    };
    const [active, ended, featuredSettled] = await Promise.allSettled([
      countFor('active'),
      countFor('ended'),
      runResilient((s, core, minimal) => {
        let q = supabase.from('auctions').select(s);
        if (!minimal) q = listingTabFilter(q, 'active', !core);
        if (!core) q = q.gt('bid_count', 0);
        q = tabFilter(q, 'active', nowIso);
        return minimal ? q.limit(2)
          : core ? q.order('created_at', { ascending: false }).limit(2)
            : q.order('bid_count', { ascending: false }).order('created_at', { ascending: false }).limit(2);
      }, `${PUBLIC_AUCTION_COLUMNS}, listing:listings!inner(${PUBLIC_LISTING_COLUMNS}, seller:profiles(${PUBLIC_PROFILE_COLUMNS}))`,
        `${CORE_AUCTION_COLUMNS}, listing:listings!inner(${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS}))`,
        MINIMAL_AUCTION_COLUMNS),
    ]);
    setActiveCount(active.status === 'fulfilled' ? active.value : 0);
    setEndedCount(ended.status === 'fulfilled' ? ended.value : 0);
    setCountsLoaded(true);
    const featuredRes = featuredSettled.status === 'fulfilled' ? featuredSettled.value : null;
    if (featuredRes && !featuredRes.error) {
      const rows = ((featuredRes.data || []) as unknown as (Record<string, unknown> & { listing?: Listing })[])
        .filter((r) => r.listing);
      setFeatured(hideTestData((rows as (Record<string, unknown> & { listing: Listing })[]).map(toListing), user?.id)
        .filter((l) => (!l.auction?.status || isActiveAuction(l.auction)) && (l.auction?.bid_count ?? 0) > 0)
        .sort((a, b) => (b.auction?.bid_count ?? 0) - (a.auction?.bid_count ?? 0))
        .slice(0, 2));
    } else setFeatured([]);
  }, [user?.id, listingTabFilter, tabFilter]);

  const refresh = useCallback(() => {
    // Háttérfrissítés: a már kibontott lista nem csukódik össze.
    fetchPage(0, Math.max(PAGE_SIZE, loadedRef.current), true);
    fetchCountsAndFeatured();
  }, [fetchPage, fetchCountsAndFeatured]);

  // Szűrő/fül/rendezés váltásakor az első oldalról indulunk (keresés debounce-szal).
  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => fetchPage(0), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [tab, search, sortBy, place, delivery, radiusKm, fetchPage]);

  useEffect(() => {
    fetchCountsAndFeatured();
    const interval = setInterval(refresh, 30000);
    return () => clearInterval(interval);
  }, [fetchCountsAndFeatured, refresh]);

  // Rendezés-menü zárása külső kattintásra / Escape-re.
  useEffect(() => {
    if (!showSort) return;
    function onClick(e: MouseEvent) {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) setShowSort(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setShowSort(false); }
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [showSort]);

  const SORT_LABELS: Record<string, string> = {
    newest: 'Legújabb',
    ending_soon: 'Hamarabb lejár',
    most_bids: 'Legtöbb licit',
    lowest_price: 'Legalacsonyabb ár',
  };

  const shown = auctions;
  const hasMore = hasMorePages(fetchedCount, totalCount);
  const radiusActive = radiusKm > 0 && !!findSettlement(place.trim());
  const unfilteredActive = tab === 'active' && !search.trim() && !place.trim() && !delivery && radiusKm === 0;

  return (
    <div className="space-y-8">
      <WorldZonePageHeader
        zoneId="auction"
        title="Aukciók"
        meta={[
          { label: 'aktív aukció', value: countsLoaded ? activeCount : '…' },
          { label: 'lezárult', value: countsLoaded ? endedCount : '…' },
        ]}
        showLiveCount={false}
        actions={
          (<>
            <MapAccessButton targetId="aukcioterkep" />
            <button
              onClick={() => navigate(user ? '/create-auction' : '/login?next=/create-auction')}
              className="flex min-h-[44px] items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:scale-[1.03] whitespace-nowrap"
              style={{ background: 'rgba(122,31,43,0.08)', border: '1px solid rgba(122,31,43,0.30)', color: '#7a1f2b' }}
            >
              <Plus className="w-4 h-4" />
              Aukció indítása
            </button>
          </>)
        }
      />

      {/* Featured — top active auctions */}
      {unfilteredActive && featured.length > 0 && (
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Flame className="w-5 h-5 text-[#8a5a00]" />
            <h2 className="text-lg font-bold">Legtöbb licitet kapott aukciók</h2>
          </div>
          <div className={`grid gap-4 ${featured.length === 1 ? 'grid-cols-1 max-w-2xl' : 'grid-cols-1 md:grid-cols-2'}`}>
            {featured.map((l) => <AuctionCard key={l.id} listing={l} featured />)}
          </div>
        </section>
      )}

      {/* Search + Filter bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <ListSearchField value={search} onChange={setSearch} className="flex-1"
          placeholder="Keresés az aukciók között…" ariaLabel="Keresés az aukciók között" />
        <div className="relative" ref={sortRef}>
          <button type="button" aria-haspopup="true" aria-expanded={showSort} aria-label={`Rendezés: ${SORT_LABELS[sortBy]}`}
            onClick={() => setShowSort(!showSort)}
            className="flex items-center gap-2 piac-pill px-4 py-3 rounded-2xl text-[#211d1a] hover:text-[#211d1a] text-sm transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="h-5 w-5 shrink-0 text-[#7a1f2b]" aria-hidden="true" />
            {SORT_LABELS[sortBy]}
            <ChevronDown className={`w-4 h-4 transition-transform ${showSort ? 'rotate-180' : ''}`} />
          </button>
          {showSort && (
            <div className="absolute right-0 top-full mt-2 piac-card rounded-2xl overflow-hidden z-20 min-w-[180px] shadow-xl">
              {Object.entries(SORT_LABELS).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => { setSortBy(key as typeof sortBy); setShowSort(false); }}
                  className={`w-full text-left px-4 py-3 text-sm transition-colors ${sortBy === key ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#211d1a] hover:bg-white/5'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Település / távolság / szállítás szűrő */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative min-w-0 flex-1">
          <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
          <input type="text" value={place} onChange={(e) => setPlace(e.target.value)}
            list="piacpro-auction-filter-settlements" autoComplete="off"
            placeholder="Település, pl. Kesztölc" aria-label="Szűrés település szerint"
            className="w-full pl-10 pr-4 py-3 piac-input rounded-2xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm transition-all" />
          <datalist id="piacpro-auction-filter-settlements">
            {SETTLEMENTS.map((item) => <option key={item.name} value={item.name} />)}
          </datalist>
        </div>
        <select value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} aria-label="Távolság a településtől"
          disabled={!findSettlement(place.trim())}
          className="piac-pill min-h-[44px] px-4 py-3 pr-10 rounded-2xl text-[#211d1a] text-sm disabled:opacity-50">
          <option value={0}>Csak ez a település</option>
          <option value={10}>10 km-en belül</option>
          <option value={25}>25 km-en belül</option>
          <option value={50}>50 km-en belül</option>
          <option value={100}>100 km-en belül</option>
        </select>
        <select value={delivery} onChange={(e) => setDelivery(e.target.value)} aria-label="Szűrés szállítási mód szerint"
          className="piac-pill min-h-[44px] px-4 py-3 pr-10 rounded-2xl text-[#211d1a] text-sm">
          <option value="">Minden átvételi mód</option>
          {DELIVERY_OPTIONS.map((opt) => <option key={opt.id} value={opt.id}>{opt.name}</option>)}
        </select>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        <button type="button" aria-pressed={tab === 'active'}
          onClick={() => setTab('active')}
          className={`flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl font-medium text-sm transition-all ${tab === 'active' ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}
        >
          <div className={`w-2 h-2 rounded-full ${tab === 'active' ? 'bg-white animate-pulse ring-2 ring-white/40' : 'bg-[#8a6d3b]'}`} />
          Aktív ({countsLoaded ? activeCount : '…'})
        </button>
        <button type="button" aria-pressed={tab === 'ended'}
          onClick={() => setTab('ended')}
          className={`flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl font-medium text-sm transition-all ${tab === 'ended' ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}
        >
          <Clock className="w-4 h-4" />
          Lezárult ({countsLoaded ? endedCount : '…'})
        </button>
      </div>

      {refreshError && shown.length > 0 && (
        <p role="alert" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-3 text-center text-sm text-[#7a1f2b]">
          A háttérfrissítés nem sikerült, a korábban betöltött lista látszik.
        </p>
      )}
      {radiusActive && !loading && !loadError && (
        <p className="text-sm text-[#6b5f52]">
          <span className="font-semibold text-[#211d1a]">{shown.length}</span> aukció {radiusKm} km-en belül
          {' '}a betöltött {fetchedCount} közül (a térképes előszűrés összesen {totalCount} jelöltet adott;
          a pontos távolság a sarkokat kiszűri, ezért a további betöltés nem minden sora jelenik meg).
        </p>
      )}


      {/* Grid */}
      {loadError && !loading ? (
        <div role="alert" className="mx-auto w-full max-w-2xl text-center py-8 sm:py-10 piac-card rounded-3xl px-4">
          <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
          <p className="text-lg font-medium">Az aukciók betöltése nem sikerült.</p>
          <p className="text-sm mt-1 text-[#6b5f52]">Ez betöltési hiba, nem azt jelenti, hogy nincs aukció.</p>
          <button type="button" onClick={refresh} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
        </div>
      ) : loading ? (
        <div role="status" aria-label="Aukciók betöltése" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="piac-skeleton overflow-hidden rounded-3xl">
              <div className="flex aspect-[4/3] items-center justify-center bg-[#e9dcc3] text-sm font-bold text-[#7a1f2b]">Aukciók betöltése…</div>
              <div className="p-4 space-y-3">
                <div className="h-4 bg-[#e9dcc3] rounded w-3/4" />
                <div className="h-6 bg-[#e9dcc3] rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : shown.length > 0 ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
            {shown.map((listing) => (
              <AuctionCard key={listing.id} listing={listing} />
            ))}
          </div>
          {loadMoreError && (
            <p role="alert" className="text-center text-sm text-[#7a1f2b]">A további aukciók betöltése nem sikerült — próbáld újra a gombbal.</p>
          )}
          {hasMore && (
            <div className="text-center">
              <button type="button" disabled={loadingMore} onClick={() => fetchPage(fetchedCount)} className="rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                {loadingMore ? 'Betöltés…' : radiusActive
                  ? `További jelöltek betöltése (${remainingCount(fetchedCount, totalCount)} maradt az előszűrésből)`
                  : `További aukciók (${remainingCount(fetchedCount, totalCount)} maradt)`}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="piac-empty-compact mx-auto w-full max-w-2xl text-center px-4 piac-card rounded-3xl">
          <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" className="h-14 w-14 rounded-2xl object-cover" /></div>
          <p className="text-[#6b5f52] text-lg font-medium">
            {search || place || delivery ? 'Nincs találat a szűrésre' : tab === 'active' ? 'Nincs aktív aukció' : 'Nincs lezárult aukció'}
          </p>
          <p className="text-[#5c5145] text-sm mt-1">
            {radiusActive && hasMore
              ? `A betöltött ${fetchedCount} jelölt közül egy sem esik ${radiusKm} km-en belülre, de az előszűrésben még ${remainingCount(fetchedCount, totalCount)} jelölt van — tölts be továbbiakat.`
              : search ? 'Próbálj más keresési kifejezést' : tab === 'active' ? (user ? 'Légy az első, aki aukciót indít.' : 'Bejelentkezés után te is indíthatsz aukciót.') : 'A lezárult aukciók eredménye itt jelenik meg.'}
          </p>
          {loadMoreError && (
            <p role="alert" className="mt-2 text-sm text-[#7a1f2b]">A további aukciók betöltése nem sikerült — próbáld újra a gombbal.</p>
          )}
          {hasMore && (
            <div className="mt-5">
              <button type="button" disabled={loadingMore} onClick={() => fetchPage(fetchedCount)}
                className="min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                {loadingMore ? 'Betöltés…' : `További jelöltek betöltése (${remainingCount(fetchedCount, totalCount)} maradt)`}
              </button>
            </div>
          )}
          <div className="mt-5 flex flex-wrap justify-center gap-2 px-4">
            {(search || place || delivery || tab !== 'active') && (
              <button type="button" onClick={() => { setSearch(''); setPlace(''); setDelivery(''); setRadiusKm(0); setTab('active'); }} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
                Minden aktív aukció
              </button>
            )}
            <button type="button" onClick={() => navigate(search ? `/search?q=${encodeURIComponent(search)}` : '/search')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
              Hasonló hirdetések
            </button>
          </div>
          {tab === 'active' && !search && (
            <button
              onClick={() => navigate(user ? '/create-auction' : '/login')}
              className="mt-5 piac-pill-active text-white px-6 py-3 rounded-xl text-sm font-semibold"
            >
              <Zap className="w-4 h-4 inline mr-1.5" />
              {user ? 'Aukció indítása' : 'Bejelentkezés aukció indításához'}
            </button>
          )}
        </div>
      )}
      {/* Térkép: csak aukciók, településszinten, lista után, csak kérésre nyílik. */}
      <ContentMap
        id="aukcioterkep"
        title="Aukciók térképen"
        loading={loading}
        error={loadError}
        onRetry={refresh}
        emptyText={tab === 'active'
          ? 'Még nincs helyadattal rendelkező aktív aukció a betöltött találatok között.'
          : 'A lezárult aukciók között nincs helyadattal rendelkező találat a betöltöttek között.'}
        note="A térkép a már betöltött aukciókból dolgozik; további betöltéssel bővül."
        items={shown.map((listing) => ({
          id: listing.id, kind: 'auction' as const, title: listing.title,
          subtitle: formatPrice(listing.auction?.current_price ?? listing.price),
          settlement: listing.settlement, location: listing.location,
          lat: listing.lat, lng: listing.lng, href: `/auction/${listing.id}`, imageUrl: listing.images?.[0] ?? null,
        }))}
      />

    </div>
  );
}
