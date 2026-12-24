import { HERO_IMAGE } from '../../lib/heroImage';
import { hideTestData } from '../../lib/testData';
import { useEffect, useState } from 'react';
import {
  ArrowRight, BadgeCheck, Briefcase, Gavel, Leaf, MapPin, Search, ShieldCheck, Store, Tag,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { PUBLIC_AUCTION_COLUMNS, PUBLIC_LISTING_COLUMNS, PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY } from '../../lib/listingColumns';
import { HOME_JOB_COLUMNS, HOME_PRODUCER_COLUMNS } from '../../lib/publicColumns';
import { PUBLIC_PROFILE_COLUMNS } from '../../lib/profileColumns';
import type { Job, Listing, Producer } from '../../lib/types';
import { formatPrice, getImageSrcSet, getOptimizedImageUrl, normalizeListingAuction } from '../../lib/utils';
import ListingCard from '../../components/ListingCard';
import { useRouter } from '../../lib/router';
import { useSEO, SEO_PAGES } from '../../lib/seo';
import PiacLogo from '../../components/PiacLogo';
import ContentMap, { MapAccessButton } from '../../components/ContentMap';
import type { ContentMapItem } from '../../lib/contentMap';
import GlobalSearchBox from '../../components/GlobalSearchBox';
import TikTokProfileLink from '../../components/TikTokProfileLink';
import MonthlyBestIdea from '../../components/MonthlyBestIdea';
import { COMMUNITY_TYPES, sortCommunityHome } from '../../lib/community';
import { isPubliclyVisibleListing, publicListingOrFilter, isRecentlyClosedAuction } from '../../lib/closedVisibility';
import { applyPublicJobCriteria, isPublicJobRow } from '../../lib/publicCounts';
import { runResilient, CORE_LISTING_COLUMNS, CORE_PROFILE_COLUMNS, CORE_AUCTION_COLUMNS, CORE_JOB_COLUMNS, CORE_PRODUCER_COLUMNS, MINIMAL_LISTING_COLUMNS, MINIMAL_JOB_COLUMNS, MINIMAL_PRODUCER_COLUMNS } from '../../lib/resilientQuery';
import PageArtwork from '../../components/PageArtwork';
import { isLegacyZoneImage } from '../../lib/defaultArtwork';

/*
  PiacPro nyitóoldal — a jóváhagyott referenciakép szerint:
  elefántcsont alap, bordó elsődleges szín, serif címsorok,
  magyar népi motívum finoman, mézes hero-kép, valódi adatok.
  Hamis statisztika és kitalált termelő nincs az oldalon.
*/

const BURGUNDY = '#7a1f2b';
const INK = '#211d1a';
const CREAM = '#f7f1e7';
const LINE = '#e3d5bd';
const SERIF = "Georgia, 'Times New Roman', serif";
const HOME_CACHE_MS = 60_000;
let homeCache: {
  at: number; listings: Listing[]; communityListings: Listing[];
  listingsTotal: number | null; auction: Listing | null; jobs: Job[]; producer: Producer | null;
} | null = null;

function FolkMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 L22 12 L12 22 L2 12 Z" stroke={BURGUNDY} strokeWidth="1.4" />
      <path d="M12 6.5 L17.5 12 L12 17.5 L6.5 12 Z" stroke={BURGUNDY} strokeWidth="1.2" />
      <circle cx="12" cy="12" r="1.6" fill={BURGUNDY} />
    </svg>
  );
}

function SectionTitle({ children, action, onAction }: {
  children: React.ReactNode; action?: string; onAction?: () => void;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 style={{ fontFamily: SERIF, color: INK, fontSize: 'clamp(1.7rem,3vw,2.3rem)', fontWeight: 600, lineHeight: 1.1 }}>
          {children}
        </h2>
        <div className="mt-2 flex items-center gap-2" aria-hidden="true">
          <span style={{ height: 1, width: 56, background: BURGUNDY, display: 'inline-block' }} />
          <FolkMark size={13} />
          <span style={{ height: 1, width: 56, background: LINE, display: 'inline-block' }} />
        </div>
      </div>
      {action && onAction && (
        <button onClick={onAction} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
          style={{ color: BURGUNDY, background: 'transparent', padding: '0.4rem 0.35rem' }}>
          {action} <ArrowRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

function ListingSkeleton() {
  return (
    <div aria-hidden="true" className="overflow-hidden" style={{ borderRadius: 18, background: '#fffdf8', border: '1px solid #e3d5bd' }}>
      <div className="aspect-[16/10]" style={{ background: '#f3e7cf' }} />
      <div className="space-y-3 p-4">
        <div className="h-4 rounded" style={{ background: '#f3e7cf', width: '82%' }} />
        <div className="h-4 rounded" style={{ background: '#f3e7cf', width: '58%' }} />
        <div className="h-6 rounded" style={{ background: '#e9dcc3', width: '42%' }} />
        <div className="h-3 rounded" style={{ background: '#f3e7cf', width: '68%' }} />
      </div>
    </div>
  );
}

export default function HomePageClean() {
  useSEO(SEO_PAGES.home);
  const { navigate } = useRouter();
  const [query, setQuery] = useState('');
  const [near, setNear] = useState('');
  const [listings, setListings] = useState<Listing[]>(() => homeCache?.listings ?? []);
  const [communityListings, setCommunityListings] = useState<Listing[]>(() => homeCache?.communityListings ?? []);
  const [communityError, setCommunityError] = useState(false);
  const [mapListings, setMapListings] = useState<Listing[]>([]);
  const [globalMapItems, setGlobalMapItems] = useState<ContentMapItem[]>([]);
  const [auction, setAuction] = useState<Listing | null>(() => homeCache?.auction ?? null);
  const [jobs, setJobs] = useState<Job[]>(() => homeCache?.jobs ?? []);
  const [producer, setProducer] = useState<Producer | null>(() => homeCache?.producer ?? null);
  const [heroOk, setHeroOk] = useState(true);
  const [loading, setLoading] = useState(() => !homeCache);
  const [listingsError, setListingsError] = useState(false);
  const [auctionError, setAuctionError] = useState(false);
  const [jobsError, setJobsError] = useState(false);
  const [producerError, setProducerError] = useState(false);
  const [listingsTotal, setListingsTotal] = useState<number | null>(() => homeCache?.listingsTotal ?? null);
  // Blokkonkénti töltés: az aukció/állás/térkép nem a friss hirdetések
  // loadingjától függ, különben üres állapot villanna fel töltés közben.
  const [auctionLoading, setAuctionLoading] = useState(true);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [producerLoading, setProducerLoading] = useState(true);
  const [mapLoading, setMapLoading] = useState(true);
  const [mapError, setMapError] = useState(false);
  const [mapFailedTypes, setMapFailedTypes] = useState<string[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setAuctionLoading(true); setJobsLoading(true); setProducerLoading(true);
    setMapLoading(true); setMapError(false); setMapFailedTypes([]);
    if (homeCache && Date.now() - homeCache.at < HOME_CACHE_MS && reloadKey === 0) {
      setListings(homeCache.listings);
      setCommunityListings(homeCache.communityListings);
      setListingsTotal(homeCache.listingsTotal);
      setAuction(homeCache.auction);
      setJobs(homeCache.jobs);
      setProducer(homeCache.producer);
      setLoading(false);
    }
    const cachePatch = (patch: Partial<NonNullable<typeof homeCache>>) => {
      homeCache = {
        at: Date.now(), listings: [], communityListings: [], listingsTotal: null,
        auction: null, jobs: [], producer: null, ...(homeCache ?? {}), ...patch,
      };
    };
    const listingQuery = (select: string, core: boolean, type: 'fresh' | 'auction' | 'map', minimal = false) => {
      let q = type === 'fresh'
        ? supabase.from('listings').select(select, { count: 'exact' })
        : supabase.from('listings').select(select);
      q = minimal ? q.eq('status', 'active') : q.or(publicListingOrFilter());
      if (!core) q = type === 'auction'
        ? q.eq('listing_type', 'auction')
        : q.in('listing_type', ['regular', ...COMMUNITY_TYPES.map((t) => t.type)]);
      const lim = type === 'map' ? 60 : type === 'auction' ? 10 : 24;
      return minimal ? q.limit(type === 'fresh' ? 50 : lim) : q.order('created_at', { ascending: false }).limit(lim);
    };

    // Progresszív betöltés: minden blokk akkor jelenik meg, amikor kész.
    // Korábban Promise.allSettled miatt a leglassabb lekérdezés tartotta
    // skeletonban az összes főoldali blokkot.
    void runResilient((s, core, minimal) => listingQuery(s, core, 'fresh', minimal),
      `${PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY}, seller:profiles(${PUBLIC_PROFILE_COLUMNS})`,
      // Core fokozat valóban egyszerűbb: ha a teljes profil-join hibázik,
      // nem ugyanazt ismételjük, különben csak a minimális fokozat marad.
      `${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS})`,
      MINIMAL_LISTING_COLUMNS)
      .then((freshValue) => {
        if (!alive) return;
        const freshTypes = new Set(['regular', ...COMMUNITY_TYPES.map((t) => t.type)]);
        const publicRows = ((freshValue?.data as unknown as Listing[] | null) || [])
          .filter((l) => isPubliclyVisibleListing(l) && (!l.listing_type || freshTypes.has(l.listing_type)));
        // Tesztadat nem jelenik meg és a számlálóba sem számít bele.
        const rows = hideTestData(publicRows);
        const hiddenTestCount = publicRows.length - rows.length;
        const communityTypes = new Set<string>(COMMUNITY_TYPES.map((t) => t.type));
        const community = sortCommunityHome(rows.filter((l) =>
          communityTypes.has(l.listing_type)
          && (!l.moderation_status || l.moderation_status === 'active'))).slice(0, 4);
        const degraded = Boolean(freshValue?.minimal)
          || ((freshValue?.data as unknown as Listing[] | null) || [])
            .some((l) => l.listing_type && !freshTypes.has(l.listing_type));
        const total = !freshValue || freshValue.error || !freshValue.data
          ? null : degraded ? rows.length : Math.max(rows.length, (freshValue.count ?? rows.length) - hiddenTestCount);
        setListingsError(!freshValue || Boolean(freshValue.error) || !freshValue.data);
        setCommunityError(!freshValue || Boolean(freshValue.error));
        setListings(rows.slice(0, 4));
        setCommunityListings(community);
        setListingsTotal(total);
        setLoading(false);
        if (!freshValue?.error) cachePatch({ listings: rows.slice(0, 4), communityListings: community, listingsTotal: total });
      })
      .catch(() => { if (alive) { setListingsError(true); setCommunityError(true); setLoading(false); } });

    void runResilient((s, core, minimal) => listingQuery(s, core, 'auction', minimal),
      `${PUBLIC_LISTING_COLUMNS}, seller:profiles(${PUBLIC_PROFILE_COLUMNS}), auction:auctions(${PUBLIC_AUCTION_COLUMNS})`,
      `${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS}), auction:auctions(${CORE_AUCTION_COLUMNS})`,
      MINIMAL_LISTING_COLUMNS)
      .then((auctionsValue) => {
        if (!alive) return;
        const auctionRows = ((auctionsValue?.data as unknown as Listing[] | null) || [])
          .filter((l) => isPubliclyVisibleListing(l) && (!l.listing_type || l.listing_type === 'auction'))
          .map(normalizeListingAuction);
        const liveAuction = auctionRows.find((l) => l.auction?.status === 'active'
            && !(l.auction.timer_started && new Date(l.auction.ends_at).getTime() <= Date.now()))
          ?? auctionRows.find((l) => l.auction && isRecentlyClosedAuction(l.auction));
        setAuctionError(!auctionsValue || Boolean(auctionsValue.error));
        setAuction(liveAuction ?? null);
        setAuctionLoading(false);
        if (!auctionsValue?.error) cachePatch({ auction: liveAuction ?? null });
      })
      .catch(() => { if (alive) { setAuctionError(true); setAuctionLoading(false); } });

    void runResilient((s, _core, _minimal) => {
      const q = applyPublicJobCriteria(supabase.from('jobs').select(s));
      return q.order('created_at', { ascending: false }).limit(3);
    }, HOME_JOB_COLUMNS, CORE_JOB_COLUMNS, MINIMAL_JOB_COLUMNS)
      .then((jobRows) => {
        if (!alive) return;
        const rows = ((jobRows?.data as unknown as Job[]) || []).filter((row) => isPublicJobRow(row));
        setJobsError(!jobRows || Boolean(jobRows.error));
        setJobs(rows);
        setJobsLoading(false);
        if (!jobRows?.error) cachePatch({ jobs: rows });
      })
      .catch(() => { if (alive) { setJobsError(true); setJobsLoading(false); } });

    void runResilient((s, core, minimal) => {
      let q = supabase.from('producers').select(s);
      // Elutasított/visszavont termelő admin nézetben sem kiemelt:
      // RLS admin-kivételére nem hagyatkozunk, explicit szűrő kell.
      if (!core) q = q.eq('is_active', true).order('is_verified', { ascending: false }).order('avg_rating', { ascending: false });
      return minimal ? q.limit(1) : q.order('created_at', { ascending: false }).limit(1);
    }, HOME_PRODUCER_COLUMNS, CORE_PRODUCER_COLUMNS, MINIMAL_PRODUCER_COLUMNS)
      .then((producers) => {
        if (!alive) return;
        const found = ((producers?.data as unknown as Producer[] | null)?.[0]) ?? null;
        const row = found?.is_active === false ? null : found;
        setProducerError(!producers || Boolean(producers.error));
        setProducer(row);
        setProducerLoading(false);
        if (!producers?.error) cachePatch({ producer: row });
      })
      .catch(() => { if (alive) { setProducerError(true); setProducerLoading(false); } });

    const loadMap = () => {
      // Globális főoldali térkép: minden helyhez kötött tartalomtípus.
      // Egy típus hibája nem dönti el a többit; csak akkor hibaállapot,
      // ha semmi nem töltődött be.
      const row = (r: PromiseSettledResult<{ data: unknown; error: unknown }>) =>
        r.status === 'fulfilled' && !r.value.error && Array.isArray(r.value.data)
          ? (r.value.data as Array<Record<string, unknown>>) : null;
      const str = (r: Record<string, unknown>, k: string) => (typeof r[k] === 'string' ? r[k] as string : '');
      const num = (r: Record<string, unknown>, k: string) => (typeof r[k] === 'number' ? r[k] as number : null);
      void Promise.allSettled([
        runResilient((s, core, minimal) => listingQuery(s, core, 'map', minimal),
          PUBLIC_LISTING_COLUMNS, CORE_LISTING_COLUMNS, MINIMAL_LISTING_COLUMNS),
        supabase.from('listings').select('id,title,location,settlement,lat,lng,price,listing_type,status,moderation_status,images')
          .or(publicListingOrFilter()).eq('listing_type', 'auction')
          .order('created_at', { ascending: false }).limit(60),
        applyPublicJobCriteria(supabase.from('jobs').select('id,title,company,location,remote,logo_url,cover_url'))
          .order('created_at', { ascending: false }).limit(60),
        applyPublicJobCriteria(supabase.from('job_seeker_ads').select('id,title,location,category,photo_url,cover_url'))
          .order('created_at', { ascending: false }).limit(60),
        supabase.from('producers').select('id,name,slug,location,lat,lng,is_active,is_available_today,avatar_url,cover_url')
          .eq('is_active', true).order('created_at', { ascending: false }).limit(60),
        supabase.from('local_businesses').select('id,name,slug,location,lat,lng,is_active,is_available_today,logo_url,cover_url')
          .eq('is_active', true).order('created_at', { ascending: false }).limit(60),
      ]).then(([listingsRes, auctionsRes, jobsRes, seekersRes, producersRes, businessesRes]) => {
        if (!alive) return;
        const listingValue = listingsRes.status === 'fulfilled' ? listingsRes.value : null;
        const mapListingTypes = new Set(['regular', 'auction', ...COMMUNITY_TYPES.map((t) => t.type)]);
        const listings = ((listingValue?.data as unknown as Listing[] | null) || [])
          .filter((l) => isPubliclyVisibleListing(l)
            && (!l.listing_type || mapListingTypes.has(l.listing_type)));
        setMapListings(listings);
        const items: ContentMapItem[] = listings.map((l) => ({
          id: l.id, kind: l.listing_type === 'auction' ? 'auction' : 'listing',
          title: l.title, subtitle: l.price ? formatPrice(l.price) : undefined,
          settlement: l.settlement, location: l.location, lat: l.lat, lng: l.lng,
          href: l.listing_type === 'auction' ? `/auction/${l.id}` : `/listing/${l.id}`, imageUrl: l.images?.[0] ?? null,
        }));
        const auctions = (row(auctionsRes as never) ?? []).filter((r) => isPubliclyVisibleListing({
          status: str(r, 'status') || null,
          moderation_status: str(r, 'moderation_status') || null,
        }));
        for (const r of auctions) {
          if (items.some((i) => i.id === str(r, 'id'))) continue;
          items.push({ id: str(r, 'id'), kind: 'auction', title: str(r, 'title'),
            settlement: str(r, 'settlement') || null, location: str(r, 'location') || null,
            lat: num(r, 'lat'), lng: num(r, 'lng'), href: `/auction/${str(r, 'id')}`, imageUrl: Array.isArray(r.images) && typeof r.images[0] === 'string' ? r.images[0] : null });
        }
        for (const r of row(jobsRes as never) ?? []) items.push({
          id: str(r, 'id'), kind: 'job', title: str(r, 'title'), subtitle: str(r, 'company'),
          location: str(r, 'location') || null, href: `/jobs/${str(r, 'id')}`, imageUrl: str(r, 'logo_url') || str(r, 'cover_url') || null });
        for (const r of row(seekersRes as never) ?? []) items.push({
          id: str(r, 'id'), kind: 'seeker', title: str(r, 'title'), subtitle: str(r, 'category'),
          location: str(r, 'location') || null, href: `/jobs/seeker/${str(r, 'id')}`, imageUrl: str(r, 'photo_url') || str(r, 'cover_url') || null });
        for (const r of row(producersRes as never) ?? []) items.push({
          id: str(r, 'id'), kind: 'producer', title: str(r, 'name'),
          subtitle: r.is_available_today ? 'Elérhetőnek jelölve' : undefined,
          location: str(r, 'location') || null, lat: num(r, 'lat'), lng: num(r, 'lng'),
          href: `/producers/${str(r, 'slug') || str(r, 'id')}`, imageUrl: str(r, 'avatar_url') || str(r, 'cover_url') || null });
        for (const r of row(businessesRes as never) ?? []) items.push({
          id: str(r, 'id'), kind: 'business', title: str(r, 'name'),
          subtitle: r.is_available_today ? 'Elérhetőnek jelölve' : undefined,
          location: str(r, 'location') || null, lat: num(r, 'lat'), lng: num(r, 'lng'),
          href: `/helyi-vallalkozasok/${str(r, 'slug') || str(r, 'id')}`, imageUrl: str(r, 'logo_url') || str(r, 'cover_url') || null });
        const typeResults: Array<[string, PromiseSettledResult<unknown>]> = [
          ['hirdetések', listingsRes], ['aukciók', auctionsRes], ['állások', jobsRes],
          ['munkát keresők', seekersRes], ['termelők', producersRes], ['vállalkozások', businessesRes],
        ];
        const failedTypes = typeResults
          .filter(([, r]) => r.status !== 'fulfilled' || Boolean((r.value as { error?: unknown })?.error))
          .map(([label]) => label);
        const anyOk = failedTypes.length < typeResults.length;
        // Ugyanaz a tartalom egyszer számoljon: hirdetés/aukció azonos
        // listings-sor két lekérdezésből is érkezhet tartalék módban.
        const seen = new Set<string>();
        const dedupedItems = items.filter((item) => {
          const key = `${item.kind === 'auction' || item.kind === 'listing' ? 'listing-row' : item.kind}:${item.id}`;
          if (!item.id || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        setGlobalMapItems(dedupedItems);
        setMapFailedTypes(anyOk ? failedTypes : []);
        setMapError(!anyOk);
        setMapLoading(false);
      }).catch(() => { if (alive) { setMapError(true); setMapLoading(false); } });
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(loadMap, { timeout: 2500 });
    else setTimeout(loadMap, 1200);
    return () => { alive = false; };
  }, [reloadKey]);

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (near.trim()) params.set('near', near.trim());
    navigate(`/search${params.toString() ? `?${params.toString()}` : ''}`);
  }

  const salary = (job: Job) => {
    if (job.salary_min && job.salary_max) return `${formatPrice(job.salary_min)} – ${formatPrice(job.salary_max)} / hó`;
    if (job.salary_min) return `havi ${formatPrice(job.salary_min)}-tól`;
    if (job.salary_max) return `havi ${formatPrice(job.salary_max)}-ig`;
    return 'Bér megegyezés szerint';
  };

  return (
    <div style={{ background: CREAM, color: INK }}>
      <section className="piac-home-hero piac-premium-hero grid w-full items-center gap-6 px-4 pb-8 pt-6 xl:gap-10 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:px-10 lg:pb-10 lg:pt-8 xl:px-14 2xl:px-20"
       >
        <div>
          <p className="flex items-center gap-3 text-[11px] font-bold uppercase sm:text-[13px]" style={{ color: BURGUNDY, letterSpacing: '0.18em' }}>
            <span className="shrink-0" style={{ height: 1, width: 34, background: BURGUNDY, display: 'inline-block' }} />
            PiacPro — Magyarország piactere
          </p>
          <h1 style={{ fontFamily: SERIF, fontSize: 'clamp(2.3rem,4.6vw,4.8rem)', lineHeight: 1.04, fontWeight: 600, marginTop: 18 }}>
            A magyarok{' '}
            <em style={{ color: BURGUNDY, fontStyle: 'italic' }}>piactere</em>
          </h1>
          <div className="mt-4 flex items-center gap-2" aria-hidden="true">
            <span style={{ height: 1, width: 110, background: LINE, display: 'inline-block' }} />
            <FolkMark size={16} />
            <span style={{ height: 1, width: 110, background: LINE, display: 'inline-block' }} />
          </div>
          <p className="mt-5 max-w-2xl text-[17px] leading-relaxed" style={{ color: '#4a4239' }}>
            Hirdetések, aukciók, állások és helyi termelők egy helyen, reklám nélkül.
          </p>

          <form onSubmit={submitSearch}
            className="relative z-30 mt-7 flex max-w-2xl flex-col gap-2 rounded-[28px] p-2 focus-within:ring-2 focus-within:ring-[#7a1f2b]/40 sm:flex-row sm:items-center sm:rounded-full sm:p-1.5"
            style={{ background: '#fffdf8', border: `1px solid ${LINE}`, boxShadow: '0 14px 36px rgba(90,60,30,.10)' }}>
            <GlobalSearchBox value={query} onChange={setQuery} />
            <label className="flex items-center gap-2 px-3 sm:border-l" style={{ borderColor: LINE }}>
              <MapPin className="h-5 w-5 shrink-0" style={{ color: BURGUNDY }} />
              <input value={near} onChange={(e) => setNear(e.target.value)}
                placeholder="Település" aria-label="Közelben keresek település szerint"
                className="piac-global-search__input min-h-[44px] w-full min-w-0 py-2.5 text-[15px] leading-6 outline-none sm:w-32" />
            </label>
            <button type="submit" aria-label="Keresés indítása"
              className="inline-flex min-h-[48px] shrink-0 items-center justify-center gap-2 rounded-full px-7 py-3 font-bold text-white shadow-[0_12px_28px_rgba(122,31,43,0.38)] transition hover:-translate-y-px hover:brightness-110 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
              style={{ background: 'linear-gradient(150deg,#93303f,#6d1a26)' }}>
              <Search className="h-5 w-5" aria-hidden="true" />
              Keresés
            </button>
          </form>

          {/* A térkép eddig a főoldal legalján volt, telefonról nem találták.
              Ezért a kereső alatt azonnal látható, nagy Térkép gomb van. */}
          <div className="mt-3"><MapAccessButton targetId="terkep" /></div>

          <dl className="mt-10 grid max-w-3xl grid-cols-1 gap-4 min-[430px]:grid-cols-3 min-[430px]:gap-0">
            {[
              ['Ingyenes', 'hirdetésfeladás'],
              ['Reklámmentes', 'magyar közösség'],
              ['Helyi', 'termelők és szakemberek'],
            ].map(([big, small], i) => (
              <div key={big} className={i ? 'pr-4 min-[430px]:border-l min-[430px]:pl-[18px]' : 'pr-4'} style={i ? { borderColor: LINE } : undefined}>
                <dt style={{ fontFamily: SERIF, fontSize: 'clamp(1rem,2.6vw,1.55rem)', fontWeight: 600, whiteSpace: 'nowrap' }}>{big}</dt>
                <dd className="text-sm" style={{ color: '#6b5f52' }}>{small}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="relative mx-auto w-full max-w-[720px] lg:ml-auto lg:mr-0">
          <div className="aspect-[16/11] overflow-hidden" style={{ borderRadius: 22, boxShadow: '0 30px 70px rgba(90,60,30,.22)', background: '#e9dcc3' }}>
            {heroOk ? (
              <img src={HERO_IMAGE} width={1600} height={700}
                alt="Magyar kerámia kancsó, akácméz és friss paradicsom hímzett terítőn"
                fetchPriority="high" loading="eager" decoding="async"
                className="h-full w-full object-cover object-center"
                onError={() => setHeroOk(false)} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center"
                style={{ background: 'linear-gradient(150deg,#f3e7cf,#e7d3ac)' }}>
                <FolkMark size={44} />
                <p style={{ fontFamily: SERIF, fontSize: '1.6rem', color: BURGUNDY }}>Helyi termelők a közeledben</p>
              </div>
            )}
          </div>
          <button onClick={() => navigate(producer ? `/producers/${producer.id}` : '/producers')}
            className="piac-home-producer-card absolute -bottom-5 left-4 flex min-h-[44px] max-w-[92%] items-center gap-3 rounded-2xl px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2 sm:left-8"
            style={{ background: '#fffdf8', border: `1px solid ${LINE}`, boxShadow: '0 18px 44px rgba(90,60,30,.18)' }}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              style={{ background: '#f3e7cf', color: BURGUNDY }}>
              <Leaf className="h-5 w-5" />
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 font-bold [overflow-wrap:anywhere]">
                {producer ? producer.name : producerLoading ? 'Termelők betöltése…' : producerError ? 'Termelők most nem tölthetők be' : 'Helyi termelők'}
                {producer?.is_verified && <BadgeCheck className="h-4 w-4" style={{ color: BURGUNDY }} />}
              </span>
              <span className="block text-sm [overflow-wrap:anywhere]" style={{ color: '#6b5f52' }}>
                {producer
                  ? `${producer.location || 'Magyarország'} • Termelő${producer.review_count && producer.avg_rating != null ? ` • ${Number(producer.avg_rating).toFixed(1).replace('.', ',')} (${producer.review_count} értékelés)` : ''}`
                  : 'Ismerd meg a környék termelőit'}
              </span>
            </span>
            <span className="shrink-0"><FolkMark size={20} /></span>
          </button>
        </div>
      </section>

      <section aria-label="Fő kártyák" className="grid w-full grid-cols-2 gap-3 px-4 pt-12 sm:px-6 lg:grid-cols-4 lg:px-10 xl:px-14 2xl:px-20">
        {[
          { label: 'Hirdetések', desc: 'Vegyél és adj el a közeledben', path: '/search', Icon: Tag },
          { label: 'Állások', desc: 'Munka és álláskeresők', path: '/jobs', Icon: Briefcase },
          { label: 'Termelők', desc: 'Helyi termékek, közvetlenül', path: '/producers', Icon: Leaf },
          { label: 'Vállalkozások', desc: 'Szakemberek a környéken', path: '/helyi-vallalkozasok', Icon: Store },
        ].map(({ label, desc, path, Icon }) => (
          <button key={path} type="button" onClick={() => navigate(path)}
            className="min-h-[44px] rounded-2xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] sm:p-5"
            style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}>
            <Icon className="h-6 w-6" style={{ color: BURGUNDY }} aria-hidden="true" />
            <span className="mt-3 block font-bold">{label}</span>
            <span className="mt-1 block text-sm" style={{ color: '#6b5f52' }}>{desc}</span>
          </button>
        ))}
      </section>

      <section aria-label="Bizalom" className="w-full px-4 pt-6 sm:px-6 lg:px-10 xl:px-14 2xl:px-20">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl px-5 py-4 text-sm font-semibold"
          style={{ background: '#fffdf8', border: `1px solid ${LINE}`, color: '#4a4239' }}>
          <span className="inline-flex items-center gap-2"><ShieldCheck className="h-5 w-5" style={{ color: BURGUNDY }} aria-hidden="true" /> Reklám nélkül</span>
          <span>Gyanús tartalmat ember vizsgál felül</span>
          <span>Magyar emberekért csináljuk az egészet</span>
        </div>
      </section>


      <section className="w-full px-4 pb-6 pt-14 sm:px-6 lg:px-10 lg:pt-16 xl:px-14 2xl:px-20">
        <SectionTitle action="Összes hirdetés megtekintése" onAction={() => navigate('/search')}>
          Friss hirdetések
        </SectionTitle>
        {!loading && !listingsError && listingsTotal !== null && listingsTotal > 0 && (
          <p className="-mt-3 mb-4 text-sm" style={{ color: '#6b5f52' }}>{listingsTotal.toLocaleString('hu-HU')} hirdetés (az elkelt 24 óráig látszik)</p>
        )}
        {loading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 xl:gap-6" role="status" aria-label="Hirdetések betöltése">
            {[0,1,2,3].map((i) => <ListingSkeleton key={i} />)}
          </div>
        ) : listings.length ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4 xl:gap-6">
            {listings.map((listing, i) => <ListingCard key={listing.id} listing={listing} priority={i < 4} />)}
          </div>
        ) : (
          <div className="rounded-3xl px-6 py-12 text-center" style={{ background: '#fffdf8', border: `1px dashed ${LINE}` }}>
            <div className="flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="mt-3 text-xl font-bold" style={{ fontFamily: SERIF }}>{listingsError ? 'A hirdetések most nem tölthetők be.' : 'Te lehetsz az első hirdető.'}</p>
            <p className="mt-1 text-[15px]" style={{ color: '#6b5f52' }}>{listingsError ? 'Ez betöltési hiba, nem azt jelenti, hogy nincs hirdetés.' : 'Add fel ingyen, pár perc alatt — reklám nélkül.'}</p>
            {listingsError ? (
              <button type="button" onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }} className="mt-5 rounded-full px-6 py-3 font-bold text-white" style={{ background: BURGUNDY }}>
                Újrapróbálom
              </button>
            ) : (
              <button onClick={() => navigate('/create')} className="mt-5 rounded-full px-6 py-3 font-bold text-white" style={{ background: BURGUNDY }}>
                Hirdetés feladása
              </button>
            )}
          </div>
        )}
      </section>

      {/* Globális térkép a friss hirdetések listája után, csak kérésre nyílik: hirdetés,
          aukció, állás, munkát kereső, termelő és vállalkozás együtt. */}
      <section className="w-full scroll-mt-28 px-4 pt-6 sm:px-6 lg:px-10 xl:px-14 2xl:px-20" aria-label="Globális térkép">
        <ContentMap
          id="terkep"
          title="Minden találat térképen"
          items={globalMapItems.length ? globalMapItems : mapListings.map((l) => ({
            id: l.id, kind: l.listing_type === 'auction' ? 'auction' as const : 'listing' as const,
            title: l.title, settlement: l.settlement, location: l.location,
            lat: l.lat, lng: l.lng,
            href: l.listing_type === 'auction' ? `/auction/${l.id}` : `/listing/${l.id}`, imageUrl: l.images?.[0] ?? null,
          }))}
          loading={mapLoading}
          error={mapError}
          onRetry={() => setReloadKey((k) => k + 1)}
          emptyText="Még nincs helyadattal rendelkező találat a térképen. Hirdetés, aukció, állás, termelő és vállalkozás is ide kerül, amint van településadata."
          note={`Globális térkép: hirdetés, aukció, állás, munkát kereső, termelő és vállalkozás együtt, típusonként a legfrissebb 60 találatból. Hirdetésnél az aktív és a 24 órán belül lezárt is szerepelhet, ezért eltérhet a Hirdetések oldal aktív szűrőjétől.${mapFailedTypes.length ? ` Most nem töltődött be: ${mapFailedTypes.join(', ')} — a darabszám ezért hiányos lehet.` : ''}`}
        />
      </section>

      <section className="grid w-full gap-5 px-4 pb-6 pt-14 sm:px-6 lg:px-10 lg:pt-16 xl:px-14 2xl:px-20 lg:grid-cols-3">
        <div className="rounded-3xl p-5" style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2" style={{ fontFamily: SERIF, fontSize: '1.45rem', fontWeight: 600 }}>
                <Gavel className="h-5 w-5" style={{ color: BURGUNDY }} /> Aukciók
              </h3>
              <p className="text-sm" style={{ color: '#6b5f52' }}>Legfrissebb aukció</p>
            </div>
            <button onClick={() => navigate('/auctions')} className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-1 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
              style={{ color: BURGUNDY, background: 'transparent' }}>
              Összes aukció <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          {auction ? (
            <button onClick={() => navigate(`/auction/${auction.id}`)} className="block w-full text-left"
              style={{ background: 'transparent', padding: 0, borderRadius: 16 }}>
              <span className="relative mb-4 block aspect-[16/10] overflow-hidden" style={{ borderRadius: 16, background: '#e8dcc4' }}>
                {auction.images?.find((url) => !isLegacyZoneImage(url)) ? (
                  <img src={getOptimizedImageUrl(auction.images.find((url) => !isLegacyZoneImage(url))!, 800)} srcSet={getImageSrcSet(auction.images.find((url) => !isLegacyZoneImage(url))!, [480, 800])} sizes="(max-width:1024px) 100vw, 33vw" alt={auction.title} width={640} height={400} loading="lazy" decoding="async"
                    className="absolute inset-0 h-full w-full object-cover" />
                ) : <PageArtwork variant="auction" label={auction.title} compact />}
              </span>
              <span className="block text-lg font-bold [overflow-wrap:anywhere]" style={{ fontFamily: SERIF }}>{auction.title}</span>
              <span className="mt-1 block text-sm [overflow-wrap:anywhere]" style={{ color: '#6b5f52' }}>
                {auction.location || 'Magyarország'}
                {auction.auction?.bid_count ? ` • ${auction.auction.bid_count} licit` : ' • Még nincs licit – az első indítja a visszaszámlálást'}
              </span>
              <span className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <span style={{ fontFamily: SERIF, fontSize: '1.6rem', fontWeight: 700, color: BURGUNDY }}>
                  {formatPrice(auction.auction?.current_price ?? auction.price)}
                </span>
                <span className="rounded-full px-5 py-2.5 font-bold text-white" style={{ background: BURGUNDY }}>Licitálok</span>
              </span>
            </button>
          ) : (
            <div className="piac-empty-compact text-center">
              <div className="mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
              <p role={auctionError && !auctionLoading ? 'alert' : 'status'} className="font-bold" style={{ fontFamily: SERIF, fontSize: '1.15rem' }}>{auctionLoading ? 'Aukciók betöltése…' : auctionError ? 'Az aukciók most nem tölthetők be.' : 'Még nincs élő aukció.'}</p>
              {!auctionLoading && auctionError && <p className="mt-1 text-sm" style={{ color: '#6b5f52' }}>Ez betöltési hiba, nem azt jelenti, hogy nincs aukció.</p>}
              {!auctionLoading && auctionError && (
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="mt-4 min-h-[44px] rounded-full px-5 py-2.5 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" style={{ background: BURGUNDY }}>
                Újrapróbálom
              </button>)}
              {!auctionLoading && !auctionError && <p className="mt-1 text-sm" style={{ color: '#6b5f52' }}>Indítsd el az elsőt a hirdetésedből.</p>}
              {!auctionLoading && !auctionError && (
              <button type="button" onClick={() => navigate('/create-auction')} className="mt-4 min-h-[44px] rounded-full px-5 py-2.5 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" style={{ background: BURGUNDY }}>
                Aukció indítása
              </button>)}
            </div>
          )}
        </div>

        <div className="rounded-3xl p-5" style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2" style={{ fontFamily: SERIF, fontSize: '1.45rem', fontWeight: 600 }}>
                <Briefcase className="h-5 w-5" style={{ color: BURGUNDY }} /> Állások
              </h3>
              <p className="text-sm" style={{ color: '#6b5f52' }}>Friss lehetőségek</p>
            </div>
            <button onClick={() => navigate('/jobs')} className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-1 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
              style={{ color: BURGUNDY, background: 'transparent' }}>
              Összes állás <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          {jobs.length ? (
            <ul>
              {jobs.map((job) => (
                <li key={job.id} style={{ borderTop: `1px solid ${LINE}` }}>
                  <button onClick={() => navigate(`/jobs/${job.id}`)} className="flex min-h-[44px] w-full items-center gap-3 py-3.5 text-left"
                    style={{ background: 'transparent', paddingLeft: 0, paddingRight: 0, borderRadius: 0 }}>
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl font-bold"
                      style={{ background: '#f3e7cf', color: BURGUNDY, fontFamily: SERIF }}>
                      {(job.company || job.title || 'P').slice(0, 2)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold [overflow-wrap:anywhere]">{job.title}</span>
                      <span className="block text-sm [overflow-wrap:anywhere]" style={{ color: '#6b5f52' }}>
                        {job.company}{job.location ? ` • ${job.location}` : ''}{job.remote ? ' • Távmunka' : ''}
                      </span>
                    </span>
                    <span className="max-w-[38%] shrink-0 text-right text-sm font-semibold" style={{ color: BURGUNDY }}>{salary(job)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="piac-empty-compact text-center">
              <div className="mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
              <p role={jobsError && !jobsLoading ? 'alert' : 'status'} className="font-bold" style={{ fontFamily: SERIF, fontSize: '1.15rem' }}>{jobsLoading ? 'Állások betöltése…' : jobsError ? 'Az állások most nem tölthetők be.' : 'Még nincs friss állás.'}</p>
              {!jobsLoading && jobsError && <p className="mt-1 text-sm" style={{ color: '#6b5f52' }}>Ez betöltési hiba, nem azt jelenti, hogy nincs állás.</p>}
              {!jobsLoading && jobsError && (
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="mt-4 min-h-[44px] rounded-full px-5 py-2.5 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" style={{ background: BURGUNDY }}>
                Újrapróbálom
              </button>)}
              {!jobsLoading && !jobsError && <p className="mt-1 text-sm" style={{ color: '#6b5f52' }}>Munkaadóként ingyen feladhatod az elsőt.</p>}
              {!jobsLoading && !jobsError && (
              <button type="button" onClick={() => navigate('/create-job')} className="mt-4 min-h-[44px] rounded-full px-5 py-2.5 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" style={{ background: BURGUNDY }}>
                Állás feladása
              </button>)}
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-3xl" style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}>
          <div className="relative">
            <div className="piac-folk-pattern flex h-48 items-center justify-center" aria-hidden="true">
              <FolkMark size={52} />
            </div>
            <span className="absolute left-4 top-4 rounded-full px-3 py-1 text-xs font-bold text-white" style={{ background: BURGUNDY }}>
              Termelők a PiacPrón
            </span>
          </div>
          <div className="p-5">
            <h3 className="[overflow-wrap:anywhere]" style={{ fontFamily: SERIF, fontSize: '1.45rem', fontWeight: 600 }}>
              {producer ? producer.name : producerLoading ? 'Termelők betöltése…' : producerError ? 'Termelők most nem tölthetők be' : 'Helyi termelők'}
            </h3>
            <p className="mt-1 text-sm [overflow-wrap:anywhere]" style={{ color: '#6b5f52' }}>
              {producer
                ? `${producer.location || 'Magyarország'}${producer.bio ? ` • ${producer.bio.length > 90 ? `${producer.bio.slice(0, 90)}…` : producer.bio}` : ''}`
                : 'Kézműves mézek, szezonális befőttek és friss termékek közvetlenül a termelőtől.'}
            </p>
            <button onClick={() => navigate(producer ? `/producers/${producer.id}` : '/producers')}
              className="mt-4 w-full rounded-full px-5 py-3 font-bold text-white" style={{ background: BURGUNDY }}>
              {producer ? 'Termelő megtekintése' : 'Termelők felfedezése'}
            </button>
          </div>
        </div>
      </section>
      <section className="w-full px-4 pb-6 pt-14 sm:px-6 lg:px-10 lg:pt-16 xl:px-14 2xl:px-20" aria-label="Közösségi hirdetések">
        <SectionTitle action="Összes közösségi hirdetés" onAction={() => navigate('/search?type=community')}>
          Közösség a környéken
        </SectionTitle>
        <p className="-mt-2 mb-5 max-w-2xl text-[15px]" style={{ color: '#6b5f52' }}>
          Nem minden pénzről szól: adj oda ingyen, cserélj, kérj vagy ajánlj segítséget,
          jelezd az elveszett kedvencet, vagy hirdess helyi eseményt. A sikerek
          — elvitték, megkerült, megoldódott — 24 óráig itt is látszanak.
        </p>
        {loading ? (
          <div className="mb-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Közösségi hirdetések betöltése">
            {[0,1,2,3].map((i) => <ListingSkeleton key={i} />)}
          </div>
        ) : communityListings.length ? (
          <div className="mb-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {communityListings.map((listing) => <ListingCard key={listing.id} listing={listing} />)}
          </div>
        ) : (
          <div className="piac-empty-compact mb-5 rounded-3xl px-6 text-center" style={{ background: '#fffdf8', border: `1px dashed ${LINE}` }}>
            <p className="text-lg font-bold" style={{ fontFamily: SERIF }}>
              {communityError ? 'A közösségi hirdetések most nem tölthetők be.' : 'Még nincs közösségi hirdetés a környéken.'}
            </p>
            <p className="mt-1 text-sm" style={{ color: '#6b5f52' }}>
              {communityError ? 'Ez betöltési hiba, nem azt jelenti, hogy nincs tartalom.' : 'Te lehetsz az első: adj oda valamit ingyen, vagy kérj segítséget.'}
            </p>
            <button type="button" onClick={() => navigate('/create?type=free')}
              className="mt-4 min-h-[44px] rounded-full px-5 py-2.5 font-bold text-white" style={{ background: BURGUNDY }}>
              Ingyen elvihető feladása
            </button>
          </div>
        )}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {COMMUNITY_TYPES.map((meta) => (
            <div key={meta.type} className="flex flex-col rounded-3xl p-4" style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}>
              <span className="font-bold" style={{ fontFamily: SERIF, color: INK }}>{meta.label}</span>
              <span className="mt-1 flex-1 text-[13px] leading-snug" style={{ color: '#6b5f52' }}>{meta.description}</span>
              <span className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm font-bold">
                <button type="button" onClick={() => navigate(`/search?type=${meta.type}`)} className="-ml-1 inline-flex min-h-[44px] items-center rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]" style={{ color: BURGUNDY, background: 'transparent' }}>
                  Böngészem
                </button>
                <button type="button" onClick={() => navigate(`/create?type=${meta.type}`)} className="inline-flex min-h-[44px] items-center rounded-lg px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]" style={{ color: '#5f1620', background: 'transparent' }}>
                  Feladom
                </button>
              </span>
            </div>
          ))}
        </div>
        <TikTokProfileLink />
      </section>

      <MonthlyBestIdea />


    </div>
  );
}
