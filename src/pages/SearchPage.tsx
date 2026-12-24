import { useEffect, useMemo, useState, useRef } from 'react';
import { hideTestData } from '../lib/testData';
import { supabase } from '../lib/supabase';
import { PUBLIC_AUCTION_COLUMNS, PUBLIC_LISTING_COLUMNS, PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY } from '../lib/listingColumns';
import { fetchCategoriesResilient } from '../lib/categories';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import { isPubliclyVisibleListing, publicListingOrFilter } from '../lib/closedVisibility';
import { runResilient, CORE_LISTING_COLUMNS, CORE_PROFILE_COLUMNS, CORE_AUCTION_COLUMNS, MINIMAL_LISTING_COLUMNS } from '../lib/resilientQuery';
import type { Listing, Category } from '../lib/types';
import ListingCard from '../components/ListingCard';
import { HUNGARIAN_COUNTIES, formatPrice, normalizeListingAuction } from '../lib/utils';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import {
  SlidersHorizontal, X, MapPin, ChevronDown, Plus,
  Tag, Package, Navigation, BookmarkPlus, BellRing, Map as MapIcon, LayoutGrid
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import { SETTLEMENTS, distanceKm, findSettlement } from '../lib/settlements';
import { hungarianCategoryLabel } from '../lib/categoryLabels';
import PiacLogo from '../components/PiacLogo';
import { initialUrlParams, useUrlFilterSync } from '../lib/urlFilters';
import GlobalSearchBox from '../components/GlobalSearchBox';
import { expandSearchTerms, fetchGlobalSearch, groupGlobalSearchItems, matchesSearch, type GlobalSearchItem } from '../lib/globalSearch';
import MapSearch from '../components/MapSearch';
import ModalPortal from '../components/ModalPortal';
import {
  COMMUNITY_TYPES, listingPoint, loadNotificationPrefs, NOTIFICATION_PREFS_EVENT,
} from '../lib/community';
import {
  addPriceAlert, addSavedSearch, checkPriceAlerts, listSavedSearches,
  matchesSavedSearch, SAVED_SEARCH_EVENT,
} from '../lib/savedSearch';
import { ACTIVE_USER_STORAGE_EVENT } from '../lib/userStorage';

// Szerveroldali lapozás: egy oldalnyi találat töltődik, a "További
// hirdetések" gomb range()-dzsel kéri a következőt — nincs kemény
// limit, ami találatokat rejtene el.
const PAGE_SIZE = 60;
// Távolságszűrőnél a szűrés/rendezés kliensoldali, ezért ott az összes
// egyező sort kell végiglapozni (chunkonként), különben a sugáron
// belüli, de az első oldalon kívüli hirdetés sosem jelenne meg.
const NEAR_FETCH_CHUNK = 500;

/** Fallbackban is kötelező: szerveroldali szűrővesztés nem mutathat
 *  fizetős hirdetést Ingyenes alatt vagy rossz státuszt/árat. */
export function matchesListingFilters(
  listing: Listing,
  filters: { typeFilter: string; statusFilter: string; minPrice: string; maxPrice: string; query: string; categoryIds?: string[] | null },
): boolean {
  const type = listing.listing_type || 'regular';
  if (filters.typeFilter === 'community') {
    if (!COMMUNITY_TYPES.some((t) => t.type === type)) return false;
  } else if (filters.typeFilter) {
    if (type !== filters.typeFilter) return false;
  } else if (type !== 'regular' && !COMMUNITY_TYPES.some((t) => t.type === type)) return false;
  if (filters.categoryIds && !filters.categoryIds.includes(listing.category_id ?? '')) return false;
  if (filters.statusFilter && listing.status !== filters.statusFilter) return false;
  const price = Number(listing.price);
  if (filters.minPrice && !(Number.isFinite(price) && price >= Number(filters.minPrice))) return false;
  if (filters.maxPrice && !(Number.isFinite(price) && price <= Number(filters.maxPrice))) return false;
  if (filters.typeFilter === 'free' && price !== 0) return false;
  // Ékezet nélkül is egyezzen: „kanape” találja a „kanapék” címet is,
  // szinonimával együtt (matchesSearch normalizál mindkét oldalt).
  if (filters.query.trim()
    && !matchesSearch(`${listing.title ?? ''} ${listing.description ?? ''}`, filters.query)) return false;
  return true;
}

/** Stabil kliensoldali rendezés a betöltött sorokra is: „Legújabb”
 *  mindig a feladás (created_at) szerint, legfrissebb elöl, azonos
 *  időnél id szerint — így fallback fokozaton sem ugrál a sorrend. */
export function sortListingsForSearch(listings: Listing[], sortBy: string): Listing[] {
  const byId = (a: Listing, b: Listing) => String(a.id).localeCompare(String(b.id));
  const byNewest = (a: Listing, b: Listing) =>
    (Date.parse(b.created_at ?? '') || 0) - (Date.parse(a.created_at ?? '') || 0) || byId(a, b);
  return [...listings].sort((a, b) => {
    switch (sortBy) {
      case 'price-asc': return (Number(a.price) || 0) - (Number(b.price) || 0) || byNewest(a, b);
      case 'price-desc': return (Number(b.price) || 0) - (Number(a.price) || 0) || byNewest(a, b);
      case 'popular': return (Number(b.views) || 0) - (Number(a.views) || 0) || byNewest(a, b);
      default: return byNewest(a, b);
    }
  });
}

const TYPE_FILTERS = [
  { value: '', label: 'Minden' },
  { value: 'regular', label: 'Hirdetések' },
  { value: 'community', label: 'Közösségi' },
  ...COMMUNITY_TYPES.map((t) => ({ value: t.type, label: t.shortLabel })),
];

// ── Compact dropdown ──────────────────────────────────────────────────────────
function CompactSelect({
  label,
  value,
  icon: Icon,
  children,
  onClear,
}: {
  label: string;
  value: string;
  icon: React.ElementType;
  children: React.ReactNode;
  onClear?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, []);

  const active = !!value;

  return (
    <div ref={ref} className="relative max-sm:flex max-sm:flex-col max-sm:items-start">
      <div className={`flex items-center rounded-xl text-sm font-medium whitespace-nowrap ${
          active
            ? 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b]'
            : 'piac-pill text-[#6b5f52]'
        }`}>
        <button type="button" aria-haspopup="true" aria-expanded={open}
          aria-label={`${label}: ${value || 'nincs kiválasztva'}`}
          onClick={() => setOpen((o) => !o)} className="flex min-h-[44px] items-center gap-2 px-3.5 py-2.5">
          <Icon className="h-4 w-4 flex-shrink-0 text-[#7a1f2b]" aria-hidden="true" />
          <span className="max-w-[120px] truncate">{value || label}</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {active && onClear && (
          <button type="button" aria-label={`${label} szűrő törlése`}
            onClick={() => { onClear(); setOpen(false); }}
            className="mr-1 flex min-h-[44px] min-w-[44px] items-center justify-center text-[#7a1f2b] hover:text-red-700">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="piac-card z-30 mt-1.5 max-h-[min(16rem,60dvh)] min-w-[180px] max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl shadow-xl max-sm:static sm:absolute sm:left-0 sm:top-full" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

// ── Category picker ───────────────────────────────────────────────────────────
function CategoryPicker({
  categories,
  selectedSlug,
  onSelect,
  error = false,
  loading = false,
  onRetry,
}: {
  categories: Category[];
  selectedSlug: string;
  onSelect: (slug: string) => void;
  error?: boolean;
  loading?: boolean;
  onRetry?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [expandedParent, setExpandedParent] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, []);

  const parents = categories.filter((c) => !c.parent_id);
  const selected = categories.find((c) => c.slug === selectedSlug);
  const label = selected ? hungarianCategoryLabel(selected.name) : 'Kategória';

  return (
    <div ref={ref} className="relative max-sm:flex max-sm:flex-col max-sm:items-start">
      <div className={`flex items-center rounded-xl text-sm font-medium whitespace-nowrap ${
          selectedSlug
            ? 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b]'
            : 'piac-pill text-[#6b5f52]'
        }`}>
        <button type="button" aria-haspopup="true" aria-expanded={open} aria-label={`Kategória: ${label}`}
          onClick={() => setOpen((o) => !o)} className="flex min-h-[44px] items-center gap-2 px-3.5 py-2.5">
          <Tag className="h-4 w-4 flex-shrink-0 text-[#7a1f2b]" aria-hidden="true" />
          <span className="max-w-[130px] truncate">{label}</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {selectedSlug && (
          <button type="button" aria-label="Kategóriaszűrő törlése"
            onClick={() => { onSelect(''); setOpen(false); }}
            className="mr-1 flex min-h-[44px] min-w-[44px] items-center justify-center text-[#7a1f2b] hover:text-red-700">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="piac-card z-30 mt-1.5 max-h-[min(20rem,60dvh)] w-56 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl shadow-xl max-sm:static sm:absolute sm:left-0 sm:top-full">
          <button
            onClick={() => { onSelect(''); setOpen(false); setExpandedParent(null); }}
            className={`flex min-h-[44px] w-full items-center text-left px-4 py-2.5 text-sm transition-colors ${!selectedSlug ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#211d1a] hover:bg-white/5'}`}
          >
            Összes kategória
          </button>
          <div className="h-px bg-white/5 mx-3" />
          {loading && <p role="status" className="px-4 py-3 text-sm text-[#6b5f52]">Kategóriák betöltése…</p>}
          {!loading && error && (
            <div role="alert" className="px-4 py-3 text-sm text-[#7a1f2b]">
              <p>A kategórialista betöltése nem sikerült.</p>
              {onRetry && (
                <button type="button" onClick={onRetry} className="mt-1 inline-flex min-h-[44px] items-center px-2 font-bold underline">
                  Újrapróbálom
                </button>
              )}
            </div>
          )}
          {!loading && !error && parents.length === 0 && (
            <p role="status" className="px-4 py-3 text-sm text-[#6b5f52]">Nincs elérhető kategória.</p>
          )}
          {parents.map((parent) => {
            const children = categories.filter((c) => c.parent_id === parent.id);
            const isExpanded = expandedParent === parent.id;
            const isActive = selectedSlug === parent.slug || children.some((c) => c.slug === selectedSlug);

            return (
              <div key={parent.id}>
                <div className="flex items-center">
                  <button
                    onClick={() => { onSelect(parent.slug); setOpen(false); }}
                    className={`flex min-h-[44px] flex-1 items-center text-left px-4 py-2.5 text-sm transition-colors ${isActive ? 'text-[#7a1f2b] bg-[#7a1f2b]/8' : 'text-[#211d1a] hover:bg-white/5'}`}
                  >
                    {hungarianCategoryLabel(parent.name)}
                  </button>
                  {children.length > 0 && (
                    <button
                      onClick={() => setExpandedParent(isExpanded ? null : parent.id)}
                      aria-expanded={isExpanded} aria-label="Alkategóriák megnyitása vagy bezárása"
                      className="flex min-h-[44px] min-w-[44px] items-center justify-center text-[#6b5f52] hover:text-[#211d1a] transition-colors"
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>
                {isExpanded && children.map((child) => (
                  <button
                    key={child.id}
                    onClick={() => { onSelect(child.slug); setOpen(false); }}
                    className={`flex min-h-[44px] w-full items-center text-left pl-8 pr-4 py-2 text-xs transition-colors ${selectedSlug === child.slug ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#6b5f52] hover:bg-white/5'}`}
                  >
                    {hungarianCategoryLabel(child.name)}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  useSEO(SEO_PAGES.search);
  const { search } = useRouter();
  const { navigate } = useRouter();
  const { user } = useAuth();
  const [initialParams] = useState(initialUrlParams);
  const [query, setQuery] = useState(() => initialParams.get('q') || '');
  const [categorySlug, setCategorySlug] = useState(() => initialParams.get('category') || '');
  const [locationFilter, setLocationFilter] = useState(() => initialParams.get('location') || '');
  const [nearSettlement, setNearSettlement] = useState(() => initialParams.get('near') || '');
  const [radiusKm, setRadiusKm] = useState(() => {
    const r = Number(initialParams.get('radius') || 25);
    return [5, 10, 25, 50].includes(r) ? r : 25;
  });
  const [minPrice, setMinPrice] = useState(() => initialParams.get('minPrice') || '');
  const [maxPrice, setMaxPrice] = useState(() => initialParams.get('maxPrice') || '');
  const [sortBy, setSortBy] = useState(() => {
    const sort = initialParams.get('sort') || 'newest';
    return ['newest', 'price-asc', 'price-desc', 'popular'].includes(sort) ? sort : 'newest';
  });
  const [statusFilter, setStatusFilter] = useState(() => {
    const status = initialParams.get('status');
    return status === null ? 'active' : ['active', 'sold', 'ended', ''].includes(status) ? status : 'active';
  });
  const [listings, setListings] = useState<Listing[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [typeFilter, setTypeFilter] = useState(() => {
    const type = initialParams.get('type') || '';
    return TYPE_FILTERS.some((t) => t.value === type) ? type : '';
  });
  const [viewMode, setViewMode] = useState<'list' | 'map'>(() => initialParams.get('view') === 'map' ? 'map' : 'list');
  const [saveMessage, setSaveMessage] = useState('');
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [categoriesError, setCategoriesError] = useState(false);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [saveBusy, setSaveBusy] = useState(false);
  // Szerveroldali offset külön számlálva: a kliensszűrés (láthatóság,
  // típus/ár fallback) miatt a megjelenített sorok száma kevesebb lehet,
  // mint a szerverről már lekért soroké — lapozásnál az utóbbi számít.
  const [serverOffset, setServerOffset] = useState(0);
  const [serverHasMore, setServerHasMore] = useState(false);
  const [dismissedAlerts, setDismissedAlerts] = useState<Set<string>>(new Set());
  const [alertsVersion, setAlertsVersion] = useState(0);
  const [globalItems, setGlobalItems] = useState<GlobalSearchItem[]>([]);
  const [recommendedListings, setRecommendedListings] = useState<Listing[]>([]);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState('');
  const [priceDropEnabled, setPriceDropEnabled] = useState(() => loadNotificationPrefs().priceDrop);
  const [savedSearchEnabled, setSavedSearchEnabled] = useState(() => loadNotificationPrefs().savedSearch);
  const requestSeq = useRef(0);

  // A szűrés állapota megosztható linkben is él: a címsor mindig az
  // aktuális szűrőket mutatja, így a link elküldhető Facebookra is.
  useUrlFilterSync('/search', {
    q: query.trim() || undefined,
    category: categorySlug || undefined,
    location: locationFilter || undefined,
    near: nearSettlement || undefined,
    radius: nearSettlement && radiusKm !== 25 ? radiusKm : undefined,
    minPrice: minPrice || undefined,
    maxPrice: maxPrice || undefined,
    sort: sortBy !== 'newest' ? sortBy : undefined,
    status: statusFilter !== 'active' ? statusFilter : undefined,
    type: typeFilter || undefined,
    view: viewMode === 'map' ? 'map' : undefined,
  });

  useEffect(() => {
    const params = new URLSearchParams(search);
    setQuery(params.get('q') || '');
    setCategorySlug(params.get('category') || '');
    setLocationFilter(params.get('location') || '');
    setNearSettlement(params.get('near') || '');
    const r = Number(params.get('radius') || 25); setRadiusKm([5, 10, 25, 50].includes(r) ? r : 25);
    const sortParam = params.get('sort') || 'newest';
    setSortBy(['newest', 'price-asc', 'price-desc', 'popular'].includes(sortParam) ? sortParam : 'newest');
    const typeParam = params.get('type') || '';
    setTypeFilter(TYPE_FILTERS.some((t) => t.value === typeParam) ? typeParam : '');
    // Mentett keresés ársávja is visszaáll; a panelt kinyitjuk, hogy látszódjon.
    const cleanPriceParam = (value: string | null) => {
      const amount = Number(value);
      return value && Number.isFinite(amount) && amount >= 0 ? String(Math.round(amount)) : '';
    };
    const minParam = cleanPriceParam(params.get('minPrice'));
    const maxParam = cleanPriceParam(params.get('maxPrice'));
    setMinPrice(minParam);
    setMaxPrice(maxParam);
    if (minParam || maxParam) setShowFilters(true);
    const statusParam = params.get('status');
    setStatusFilter(statusParam === null ? 'active' : ['active', 'sold', 'ended', ''].includes(statusParam) ? statusParam : 'active');
    setViewMode(params.get('view') === 'map' ? 'map' : 'list');
  }, [search]);

  async function loadCategories(retry = false) {
    setCategoriesLoading(true);
    try {
      const result = await fetchCategoriesResilient();
      setCategories(result.categories);
      setCategoriesError(result.error);
      setCategoriesLoaded(true);
      if (retry && !result.error && categorySlug) void fetchListings(0);
    } catch {
      setCategoriesError(true);
      setCategoriesLoaded(true);
    } finally {
      setCategoriesLoading(false);
    }
  }
  useEffect(() => { void loadCategories(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onSavedChange = () => setAlertsVersion((v) => v + 1);
    const onPrefsChange = () => {
      const prefs = loadNotificationPrefs();
      setPriceDropEnabled(prefs.priceDrop);
      setSavedSearchEnabled(prefs.savedSearch);
    };
    window.addEventListener(SAVED_SEARCH_EVENT, onSavedChange);
    window.addEventListener(NOTIFICATION_PREFS_EVENT, onPrefsChange);
    // Fiókváltás: beállítás és mentett keresések az új névtérből.
    window.addEventListener(ACTIVE_USER_STORAGE_EVENT, onPrefsChange);
    window.addEventListener(ACTIVE_USER_STORAGE_EVENT, onSavedChange);
    return () => {
      window.removeEventListener(SAVED_SEARCH_EVENT, onSavedChange);
      window.removeEventListener(NOTIFICATION_PREFS_EVENT, onPrefsChange);
      window.removeEventListener(ACTIVE_USER_STORAGE_EVENT, onPrefsChange);
      window.removeEventListener(ACTIVE_USER_STORAGE_EVENT, onSavedChange);
    };
  }, []);

  useEffect(() => { setVisibleCount(PAGE_SIZE); setLoadMoreError(''); setServerOffset(0); setServerHasMore(false); }, [query, categorySlug, locationFilter, nearSettlement, radiusKm, minPrice, maxPrice, sortBy, statusFilter, typeFilter]);
  useEffect(() => { setLoading(true); const t=setTimeout(() => fetchListings(0),350); return ()=>clearTimeout(t); }, [query, categorySlug, locationFilter, nearSettlement, radiusKm, minPrice, maxPrice, sortBy, statusFilter, typeFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // Globális találatok a hirdetések mellé: vállalkozás, termelő,
  // termék, állás, álláskereső — csoportosítva, szinonimákkal.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setGlobalItems([]); setGlobalLoading(false); return; }
    let alive = true;
    // Azonnal jelezzük a keresést, és a régi találatokat nem mutatjuk
    // az új szó alatt (késve szűkülő lista helyett skeleton/…).
    setGlobalItems([]);
    setGlobalLoading(true);
    const t = setTimeout(() => {
      fetchGlobalSearch(q, 8)
        .then((items) => { if (alive) { setGlobalItems(items); setGlobalLoading(false); } })
        .catch(() => { if (alive) { setGlobalItems([]); setGlobalLoading(false); } });
    }, 350);
    return () => { alive = false; clearTimeout(t); };
  }, [query]);

  // Nincs találat: ne zsákutca legyen. Friss, közeli vagy hasonló
  // hirdetéseket ajánlunk a szűrők lazításával (kategória megtartva,
  // ár/helyszín nélkül), illetve a közeli település környékéről.
  useEffect(() => {
    const active = query || categorySlug || locationFilter || nearSettlement || minPrice || maxPrice || typeFilter || statusFilter !== 'active';
    if (loading || error || listings.length > 0 || !active) {
      setRecommendedListings([]);
      return;
    }
    let alive = true;
    (async () => {
      try {
        let recommendationQuery = supabase
          .from('listings')
          .select(`${PUBLIC_LISTING_COLUMNS}, seller:profiles(${PUBLIC_PROFILE_COLUMNS})`)
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(24);
        if (typeFilter === 'community') recommendationQuery = recommendationQuery.in('listing_type', COMMUNITY_TYPES.map((t) => t.type));
        else if (typeFilter) recommendationQuery = recommendationQuery.eq('listing_type', typeFilter);
        if (categorySlug && categories.length > 0) {
          const category = categories.find((c) => c.slug === categorySlug);
          if (category) recommendationQuery = recommendationQuery.eq('category_id', category.id);
        }
        const { data } = await recommendationQuery;
        if (!alive || !data) return;
        let rows = (data as unknown as Listing[]).map(normalizeListingAuction)
          .filter((listing) => isPubliclyVisibleListing(listing)
            && matchesListingFilters(listing, { typeFilter, statusFilter: 'active', minPrice: '', maxPrice: '', query: '' }));
        const center = findSettlement(nearSettlement);
        if (center) {
          rows = rows
            .map((listing) => {
              const point = listingPoint(listing);
              return { listing, km: point ? distanceKm(center, point) : Number.POSITIVE_INFINITY };
            })
            .sort((a, b) => a.km - b.km)
            .map(({ listing }) => listing);
        }
        setRecommendedListings(rows.slice(0, 4));
      } catch {
        if (alive) setRecommendedListings([]);
      }
    })();
    return () => { alive = false; };
  }, [loading, error, listings.length, query, categorySlug, locationFilter, nearSettlement, minPrice, maxPrice, typeFilter, statusFilter, categories]);

  /**
   * offset=0: új keresés (első oldal). offset>0: következő oldal
   * hozzáfűzése range()-dzsel. Távolságszűrőnél minden egyező sort
   * végiglapozunk chunkonként, és utána szűrünk/rendezünk távolságra.
   */
  async function fetchListings(offset = 0) {
    const seq = ++requestSeq.current;
    const append = offset > 0;
    if (append) { setLoadingMore(true); setLoadMoreError(''); } else setLoading(true);
    try {

    // Érvénytelen ársávnál nincs értelme lekérdezni: üres találat +
    // a panelben már látható hibaüzenet.
    const minP = parseFloat(minPrice); const maxP = parseFloat(maxPrice);
    const priceInvalid =
      (minPrice && (!Number.isFinite(minP) || minP < 0)) ||
      (maxPrice && (!Number.isFinite(maxP) || maxP < 0)) ||
      (minPrice && maxPrice && minP > maxP);
    if (priceInvalid) {
      setListings([]); setTotalCount(0); setError('');
      setServerOffset(0); setServerHasMore(false);
      setLoading(false); setLoadingMore(false);
      return;
    }

    // Kategória + összes leszármazott alkategória (nem csak egy szint).
    let categoryIds: string[] | null = null;
    if (categorySlug) {
      let cats = categories;
      if (cats.length === 0) {
        const result = await fetchCategoriesResilient();
        setCategories(result.categories);
        setCategoriesError(result.error);
        setCategoriesLoaded(true);
        if (result.error && result.categories.length === 0) throw new Error('categories');
        cats = result.categories;
        if (seq !== requestSeq.current) return;
      }
      const cat = cats.find((c) => c.slug === categorySlug);
      categoryIds = [];
      if (cat) {
        categoryIds = [cat.id];
        for (let i = 0; i < categoryIds.length; i += 1) {
          for (const child of cats) {
            if (child.parent_id === categoryIds[i] && !categoryIds.includes(child.id)) {
              categoryIds.push(child.id);
            }
          }
        }
      }
    }

    const buildQuery = (select: string, core: boolean, minimal = false) => {
      let dbQuery = minimal
        ? supabase.from('listings').select(select)
        : supabase.from('listings').select(select, { count: 'exact' });
      // Aktív + 24 órán belül elkelt/lezárult; régebbi lezárt nem
      // jelenik meg a nyilvános keresésben (közvetlen link marad).
      if (!minimal) dbQuery = dbQuery.or(publicListingOrFilter());
      // Típusszűrő: alapból sima + közösségi hirdetések (állás/aukció külön oldalon).
      if (minimal) {
        // minimális fokozaton kliensoldali matchesListingFilters dönt
      } else if (typeFilter === 'community') {
        dbQuery = dbQuery.in('listing_type', COMMUNITY_TYPES.map((t) => t.type));
      } else if (typeFilter) {
        dbQuery = dbQuery.eq('listing_type', typeFilter);
      } else {
        dbQuery = dbQuery.in('listing_type', ['regular', ...COMMUNITY_TYPES.map((t) => t.type)]);
      }
      if (statusFilter && !minimal) dbQuery = dbQuery.eq('status', statusFilter);
      // Szinonima-bővítés: „festő” a szobafestőt, „autó” az autószerelőt
      // és ékezet nélküli bevitelnél az ékezetes alakot is megtalálja.
      const searchTerms = expandSearchTerms(query)
        .map((t) => t.replace(/[%_,()*\\]/g, ' ').trim()).filter(Boolean);
      if (searchTerms.length > 0 && !minimal) {
        dbQuery = dbQuery.or(searchTerms.flatMap((t) => [`title.ilike.%${t}%`, `description.ilike.%${t}%`]).join(','));
      }
      if (categoryIds && categoryIds.length && !minimal) dbQuery = dbQuery.in('category_id', categoryIds);
      if (locationFilter && !minimal) dbQuery = dbQuery.ilike('location', `%${locationFilter.replace(/[%_]/g, ' ')}%`);
      if (minPrice && !minimal) dbQuery = dbQuery.gte('price', minP);
      if (maxPrice && !minimal) dbQuery = dbQuery.lte('price', maxP);
      if (minimal) {
        // Minimális fokozaton is időrend: created_at a minimális
        // oszlopok között van, nélküle a lapozás sorrendje ugrálna.
        return dbQuery.order('created_at', { ascending: false }).order('id', { ascending: true });
      }
      switch (sortBy) {
        case 'price-asc': dbQuery = dbQuery.order('price', { ascending: true }); break;
        case 'price-desc': dbQuery = dbQuery.order('price', { ascending: false }); break;
        case 'popular': dbQuery = core ? dbQuery.order('created_at', { ascending: false }) : dbQuery.order('views', { ascending: false, nullsFirst: false }); break;
        default:
          // „Legújabb” = feladás időpontja (created_at), legfrissebb
          // elöl. Kiemelés/bump nem írja felül az időrendet.
          dbQuery = dbQuery.order('created_at', { ascending: false });
          break;
      }
      // Másodlagos rendezés: azonos ár/dátum/megtekintés esetén se
      // duplikálódjon vagy maradjon ki sor két oldal között.
      return dbQuery.order('id', { ascending: true });
    };

    const center = findSettlement(nearSettlement);
    if (center) {
      // Távolságra szűrni csak a teljes egyező halmazon lehet helyesen.
      const all: Listing[] = [];
      let rawFetched = 0;
      for (let from = 0; ; from += NEAR_FETCH_CHUNK) {
        const { data, error: dbError, minimal: minimalMode } = await runResilient((s, core, minimal) => buildQuery(s, core, minimal).range(from, from + NEAR_FETCH_CHUNK - 1), `${PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY}, seller:profiles(${PUBLIC_PROFILE_COLUMNS}), auction:auctions(${PUBLIC_AUCTION_COLUMNS})`, `${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS}), auction:auctions(${CORE_AUCTION_COLUMNS})`, MINIMAL_LISTING_COLUMNS);
        if (seq !== requestSeq.current) return;
        if (dbError) {
          setError('A keresés most nem sikerült. Próbáld újra.');
          setListings([]); setTotalCount(0); setLoading(false); setLoadingMore(false);
          setServerOffset(0); setServerHasMore(false);
          return;
        }
        // A folytatás a NYERS sorok számától függ: ha a kliensszűrés
        // sok sort kiszed, attól még lehet további szerveroldal.
        const rawChunk = (data || []) as unknown as Listing[];
        rawFetched += rawChunk.length;
        const chunk = rawChunk.map(normalizeListingAuction)
          .filter((l) => isPubliclyVisibleListing(l)
            && matchesListingFilters(l, { typeFilter, statusFilter, minPrice, maxPrice, query: minimalMode ? query : '', categoryIds }));
        all.push(...chunk);
        if (rawChunk.length < NEAR_FETCH_CHUNK) break;
      }
      const rowsWithKm = all
        .map((listing) => {
          // Ugyanaz a településszintű pont, mint a térképen: ismert
          // településnél a központ, különben a tárolt koordináta.
          const point = (listing.settlement ? findSettlement(listing.settlement) : undefined)
            ?? listingPoint(listing);
          const km = point ? distanceKm(center, point) : Number.POSITIVE_INFINITY;
          return { listing, km };
        })
        .filter(({ km }) => km <= radiusKm);
      // A választott rendezés itt is érvényes (Legújabb = created_at);
      // a távolság szűrő, nem felülírja a rendezést.
      const rows = hideTestData(sortListingsForSearch(rowsWithKm.map(({ listing }) => listing), sortBy), user?.id);
      setError('');
      setTotalCount(rows.length);
      setServerOffset(rawFetched);
      setServerHasMore(false);
      setListings(rows);
      setLoading(false); setLoadingMore(false);
      return;
    }

    const { data, error: dbError, count, minimal: minimalMode } = await runResilient((s, core, minimal) => buildQuery(s, core, minimal).range(offset, offset + PAGE_SIZE - 1), `${PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY}, seller:profiles(${PUBLIC_PROFILE_COLUMNS}), auction:auctions(${PUBLIC_AUCTION_COLUMNS})`, `${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS}), auction:auctions(${CORE_AUCTION_COLUMNS})`, MINIMAL_LISTING_COLUMNS);
    if (seq !== requestSeq.current) return; // elavult válasz, újabb keresés fut
    if (dbError) {
      if (append) {
        // A már betöltött találatok maradnak, csak a folytatás hibázott.
        setLoadMoreError('A további hirdetések betöltése nem sikerült.');
      } else {
        setError('A keresés most nem sikerült. Próbáld újra.');
        setListings([]); setTotalCount(0);
      }
      setLoading(false); setLoadingMore(false);
      return;
    }
    const rawCount = ((data || []) as unknown[]).length;
    const matchedRows = sortListingsForSearch(((data || []) as unknown as Listing[]).map(normalizeListingAuction)
      .filter((l) => isPubliclyVisibleListing(l)
        && matchesListingFilters(l, { typeFilter, statusFilter, minPrice, maxPrice, query: minimalMode ? query : '', categoryIds })), sortBy);
    // Tesztadat rejtve (nem törölve); találatszám a megjelenítettel egyezik.
    const rows = hideTestData(matchedRows, user?.id);
    const hiddenTestCount = matchedRows.length - rows.length;
    setError('');
    setServerOffset(offset + rawCount);
    setServerHasMore(rawCount === PAGE_SIZE && (count == null || offset + rawCount < count));
    setTotalCount(minimalMode ? (append ? listings.length + rows.length : rows.length) : Math.max(append ? listings.length + rows.length : rows.length, (count ?? (append ? listings.length + rows.length : rows.length)) - hiddenTestCount));
    setListings((prev) => {
      if (!append) return rows;
      const seen = new Set(prev.map((l) => l.id));
      return sortListingsForSearch([...prev, ...rows.filter((l) => !seen.has(l.id))], sortBy);
    });
    setLoading(false); setLoadingMore(false);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      if (append) {
        setLoadMoreError('A további hirdetések betöltése nem sikerült.');
      } else if (err instanceof Error && err.message === 'categories') {
        setCategoriesError(true);
        setError('A kategóriák betöltése nem sikerült, ezért a kategóriaszűrő nem alkalmazható. Próbáld újra.');
        setListings([]); setTotalCount(0); setServerOffset(0); setServerHasMore(false);
      } else {
        setError('A keresés most nem sikerült. Próbáld újra.');
        setListings([]); setTotalCount(0); setServerOffset(0); setServerHasMore(false);
      }
      setLoading(false); setLoadingMore(false);
    }
  }

  const shownCount = Math.min(visibleCount, listings.length);
  // Kulcsszó/kategória javaslat nem találat: nem számít bele az
  // összes találatszámba (csak valódi tartalom: vállalkozás, állás…).
  const globalNonListingCount = query.trim().length >= 2
    ? globalItems.filter((item) => item.group !== 'listing' && item.group !== 'keyword').length : 0;
  const allResultCount = totalCount + globalNonListingCount;
  const hasMore = shownCount < listings.length || serverHasMore;
  function loadMore() {
    if (loadingMore) return;
    const nextVisible = visibleCount + PAGE_SIZE;
    setVisibleCount(nextVisible);
    // A következő szerveroldal offsetje a nyers sorok száma, nem a
    // kliensszűrés után megmaradt lista hossza.
    if (nextVisible >= listings.length && serverHasMore) {
      void fetchListings(serverOffset);
    }
  }

  function clearFilters() {
    setQuery(''); setCategorySlug(''); setLocationFilter(''); setNearSettlement(''); setRadiusKm(25);
    setMinPrice(''); setMaxPrice(''); setSortBy('newest'); setStatusFilter('active'); setTypeFilter('');
  }

  const hasActiveFilters = query || categorySlug || locationFilter || nearSettlement || minPrice || maxPrice || typeFilter || statusFilter !== 'active';

  const priceRangeError = (() => {
    const min = minPrice ? Number(minPrice) : null;
    const max = maxPrice ? Number(maxPrice) : null;
    if ((min != null && (!Number.isFinite(min) || min < 0)) || (max != null && (!Number.isFinite(max) || max < 0))) {
      return 'Az ár csak nullánál nem kisebb szám lehet.';
    }
    if (min != null && max != null && min > max) return 'A minimumár nem lehet nagyobb a maximumárnál.';
    return '';
  })();

  const categoryWarning = categorySlug && categoriesLoaded && !categories.some((c) => c.slug === categorySlug)
    ? 'A mentett kategória már nem található, ezért a kategóriaszűrő nem aktív. Válassz kategóriát a listából.'
    : '';

  function openSaveSearch() { setSaveName(query.trim() || categories.find(c=>c.slug===categorySlug)?.name || 'Mentett keresés'); setSaveConfirmOpen(true); }
  async function submitSaveSearch() {
    if (saveBusy || !saveName.trim()) return;
    setSaveBusy(true);
    try {
      await handleSaveSearch();
      setSaveConfirmOpen(false);
    } catch {
      setSaveMessage('A keresés mentése nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
      setSaveConfirmOpen(false);
    } finally {
      setSaveBusy(false);
    }
  }
  useEffect(() => {
    if (!saveConfirmOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saveBusy) setSaveConfirmOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [saveConfirmOpen, saveBusy]);
  async function handleSaveSearch() {
    if (priceRangeError) {
      setSaveMessage(priceRangeError);
      setShowFilters(true);
      return;
    }
    const { synced, duplicate, persisted } = await addSavedSearch({
      query, categorySlug, location: locationFilter, nearSettlement, radiusKm,
      minPrice, maxPrice, listingType: typeFilter, notify: true, name: saveName.trim() || undefined,
    }, user?.id);
    if (!persisted) {
      setSaveMessage('A keresést nem sikerült elmenteni ezen az eszközön (a böngésző tárhelye nem elérhető).');
    } else if (duplicate) {
      setSaveMessage(synced
        ? 'Ez a keresés már el volt mentve; a jelzését visszakapcsoltuk, és a fiókodban is megvan.'
        : 'Ez a keresés már el volt mentve ezen az eszközön; a jelzését visszakapcsoltuk.');
    } else {
      setSaveMessage(synced
        ? 'Keresés elmentve a fiókodba és ezen az eszközön is. A harang ikon alatt találod. Jelzés a felületen is megjelenik. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.'
        : 'Keresés elmentve ezen az eszközön; fiókszinkron most nem sikerült, később újrapróbáljuk. A harang ikon alatt találod. Jelzés a felületen is megjelenik. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.');
    }
  }

  async function handlePriceAlert() {
    const target = Number(maxPrice);
    if (!query.trim()) {
      setSaveMessage('Árfigyeléshez írj be keresőszót is, különben nem tudjuk, mit figyeljünk.');
      return;
    }
    if (!maxPrice || !Number.isFinite(target) || target <= 0) {
      setSaveMessage('Árfigyeléshez add meg a „Max. ár” mezőben, milyen ár alatt szóljunk.');
      setShowFilters(true);
      return;
    }
    try {
      const { synced, duplicate, persisted } = await addPriceAlert({
        title: `„${query.trim()}” ${formatPrice(target)} alatt`,
        query: query.trim(),
        targetPrice: target,
      }, user?.id);
      if (!persisted) {
        setSaveMessage('Az árfigyelést nem sikerült elmenteni ezen az eszközön (a böngésző tárhelye nem elérhető).');
      } else if (duplicate) {
        setSaveMessage(synced
          ? 'Erre a keresőszóra már volt árfigyelésed; a célárat frissítettük a fiókodban is.'
          : 'Erre a keresőszóra már volt árfigyelésed ezen az eszközön; a célárat frissítettük.');
      } else {
        setSaveMessage(synced
          ? 'Árfigyelés beállítva a fiókodban. A harang ikon alatt szüneteltetheted. Jelzés a felületen is megjelenik. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.'
          : 'Árfigyelés beállítva ezen az eszközön. A harang ikon alatt szüneteltetheted. Jelzés a felületen is megjelenik. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.');
      }
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Az árfigyelés beállítása nem sikerült.');
    }
  }

  const triggeredAlerts = useMemo(
    () => (loading || !priceDropEnabled
      ? []
      : checkPriceAlerts(listings).filter(
          ({ alert, listingId }) => !dismissedAlerts.has(`${alert.id}:${listingId}`),
        )),
    // alertsVersion: mentés/kapcsolás után újra kell számolni a helyi listából
    [listings, loading, priceDropEnabled, dismissedAlerts, alertsVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Mentett keresések helyi találatjelzése a betöltött hirdetések alapján.
  // (Háttérben futó ellenőrzéshez backend kell; ez csak felületi jelzés.)
  const savedSearchHits = useMemo(() => {
    if (loading || !savedSearchEnabled) return [];
    const categoryById = new Map(categories.map((c) => [c.id, c]));
    const enriched = listings.map((listing) => {
      const category = listing.category_id ? categoryById.get(listing.category_id) : undefined;
      const parent = category?.parent_id ? categoryById.get(category.parent_id) : undefined;
      return {
        ...listing,
        category_slug: category?.slug ?? null,
        category_parent_slug: parent?.slug ?? null,
      };
    });
    const hits: Array<{ searchId: string; searchName: string; listingId: string; listingTitle: string }> = [];
    for (const search of listSavedSearches(user?.id)) {
      if (!search.notify) continue;
      const hit = enriched.find(
        (listing) => matchesSavedSearch(listing, search)
          && !dismissedAlerts.has(`saved:${search.id}:${listing.id}`),
      );
      if (hit) hits.push({ searchId: search.id, searchName: search.name, listingId: hit.id, listingTitle: hit.title });
      if (hits.length >= 3) break;
    }
    return hits;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listings, categories, loading, savedSearchEnabled, dismissedAlerts, alertsVersion]);

  const nearCenter = findSettlement(nearSettlement);
  function listingDistance(listing: Listing): number | undefined {
    if (!nearCenter) return undefined;
    const point = listingPoint(listing);
    return point ? distanceKm(nearCenter, point) : undefined;
  }

  const selectedCountyLabel = locationFilter || '';

  return (
    <div className="space-y-3 sm:space-y-5">

      <WorldZonePageHeader
        zoneId="marketplace"
        title="Vegyél és adj el a közeledben"
        compact
        meta={[{ label: globalNonListingCount ? 'összes találat (hirdetés + egyéb)' : totalCount > shownCount ? 'hirdetés összesen' : 'hirdetés', value: loading || globalLoading ? '…' : allResultCount }]}
        showLiveCount={false}
        actions={
          user ? (
            <button
              onClick={() => navigate('/create')}
              className="flex min-h-[44px] items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:scale-[1.03] whitespace-nowrap"
              style={{ background: 'rgba(122,31,43,0.08)', border: '1px solid rgba(122,31,43,0.30)', color: '#7a1f2b' }}
            >
              <Plus className="w-4 h-4" />
              Hirdetés feladása
            </button>
          ) : undefined
        }
      />

      {/* Search bar */}
      <div className="relative z-30 flex gap-3">
        <div className="piac-search-shell relative min-w-0 flex-1 piac-input rounded-xl">
          <GlobalSearchBox value={query} onChange={setQuery} />
        </div>
        <button
          type="button"
          aria-expanded={showFilters}
          aria-controls="search-advanced-filters"
          aria-label={showFilters ? 'Szűrők bezárása' : 'Szűrők megnyitása'}
          onClick={() => setShowFilters(!showFilters)}
          className={`h-12 min-h-[44px] shrink-0 self-start px-3.5 py-3 rounded-xl font-semibold transition-all flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] ${showFilters ? 'bg-[#7a1f2b] text-white' : hasActiveFilters ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}
        >
          <SlidersHorizontal className="w-5 h-5" aria-hidden="true" />
          <span>{showFilters ? 'Szűrők zárása' : 'Szűrők'}</span>
          <ChevronDown className={`w-4 h-4 transition-transform ${showFilters ? 'rotate-180' : ''}`} aria-hidden="true" />
          {hasActiveFilters && (
            <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#f3e7cf] ring-2 ring-white/70" />
          )}
        </button>
      </div>

      {/* Lista/Térkép váltó: eddig a vízszintesen görgethető szűrősor végén
          bújt el, telefonról nem találták. Most külön, mindig látható sor. */}
      <div className="piac-map-view-toggle flex rounded-full p-1 sm:w-fit" role="group" aria-label="Nézet választása"
        style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
        <button
          type="button"
          aria-pressed={viewMode === 'list'}
          onClick={() => setViewMode('list')}
          className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-bold sm:min-h-[48px] sm:flex-none sm:px-5 sm:py-2.5 sm:text-base" style={viewMode === 'list' ? { background: '#7a1f2b', color: '#fff' } : { background: '#fffdf8', color: '#5f1620' }}
        >
          <LayoutGrid className="h-5 w-5" aria-hidden="true" /> Lista
        </button>
        <button
          type="button"
          aria-pressed={viewMode === 'map'}
          onClick={() => setViewMode('map')}
          className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-bold sm:min-h-[48px] sm:flex-none sm:px-5 sm:py-2.5 sm:text-base" style={viewMode === 'map' ? { background: '#7a1f2b', color: '#fff' } : { background: '#fffdf8', color: '#5f1620' }}
        >
          <MapIcon className="h-5 w-5" aria-hidden="true" /> Térkép
        </button>
      </div>

      {/* Community type filter */}
      <div className="piac-chip-scroll flex flex-nowrap gap-2 overflow-x-auto pb-2 pr-8 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Hirdetéstípus">
        {TYPE_FILTERS.map(({ value, label }) => (
          <button
            key={value || 'all'}
            type="button"
            aria-pressed={typeFilter === value}
            onClick={() => setTypeFilter(value)}
            className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold transition-all ${
              typeFilter === value ? 'bg-[#7a1f2b] text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'
            }`}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          onClick={openSaveSearch}
          aria-label="Aktuális keresés mentése jelzéssel"
          className="flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold piac-pill text-[#7a1f2b]"
        >
          <BookmarkPlus className="w-4 h-4" aria-hidden="true" /> Keresés mentése
        </button>
        <button
          type="button"
          onClick={handlePriceAlert}
          aria-label="Árfigyelés beállítása a keresőszóra a megadott maximumár alatt"
          className="flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold piac-pill text-[#7a1f2b]"
        >
          <BellRing className="w-4 h-4" aria-hidden="true" /> Árfigyelés
        </button>
      </div>
      {viewMode === 'map' && (
        <MapSearch
          listings={listings}
          centerSettlement={nearSettlement}
          radiusKm={radiusKm}
          loading={loading}
          error={!!error}
          onRetry={() => void fetchListings(0)}
          totalCount={totalCount}
          scopeNote={`Ez a térkép csak a jelenlegi keresés ${statusFilter === 'active' ? 'aktív' : statusFilter === 'sold' ? 'elkelt' : statusFilter === 'ended' ? 'lezárult' : 'összes állapotú'} hirdetéseit számolja a választott körben; a főoldali globális térkép minden típust együtt mutat.`}
          onSelectSettlement={(name) => setNearSettlement(name)}
          onRadiusChange={setRadiusKm}
          onBrowseAll={() => { setNearSettlement(''); setViewMode('list'); }}
        />
      )}


      {triggeredAlerts.map(({ alert, listingId, listingTitle, price }) => (
        <div key={`${alert.id}:${listingId}`} role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: '#7a1f2b', color: '#fff' }}>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            Árfigyelés teljesült: „{listingTitle}” most {formatPrice(price)} (célár: {formatPrice(alert.targetPrice)}).
          </span>
          <button type="button" onClick={() => navigate(`/listing/${listingId}`)} className="inline-flex min-h-[44px] items-center px-2 font-bold underline" style={{ background: 'transparent', color: '#fff' }}>
            Megnézem
          </button>
          <button
            type="button"
            aria-label={`Árjelzés elrejtése: ${listingTitle}`}
            onClick={() => setDismissedAlerts((prev) => new Set(prev).add(`${alert.id}:${listingId}`))}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-2"
            style={{ background: 'transparent', color: '#fff' }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      {savedSearchHits.map((hit) => (
        <div key={`${hit.searchId}:${hit.listingId}`} role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5f1620' }}>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            Mentett keresésedre („{hit.searchName}”) találat van: „{hit.listingTitle}”.
          </span>
          <button type="button" onClick={() => navigate(`/listing/${hit.listingId}`)} className="inline-flex min-h-[44px] items-center px-2 font-bold underline" style={{ background: 'transparent', color: '#7a1f2b' }}>
            Megnézem
          </button>
          <button
            type="button"
            aria-label={`Mentett keresés jelzésének elrejtése: ${hit.listingTitle}`}
            onClick={() => setDismissedAlerts((prev) => new Set(prev).add(`saved:${hit.searchId}:${hit.listingId}`))}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-2"
            style={{ background: 'transparent', color: '#7a1f2b' }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      {saveMessage && (
        <p role="status" className="rounded-2xl px-4 py-3 text-sm font-medium" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5f1620' }}>
          {saveMessage}
        </p>
      )}

      {/* Compact filter chips row: mobilon Szűrők mögött, PC-n látható */}
      <div className={`${showFilters ? 'flex' : 'hidden'} flex-wrap gap-2 items-center sm:flex`}>
        {/* Category picker */}
        <CategoryPicker
          categories={categories}
          selectedSlug={categorySlug}
          onSelect={setCategorySlug}
          error={categoriesError}
          loading={categoriesLoading}
          onRetry={() => void loadCategories(true)}
        />

        {/* County picker */}
        <CompactSelect
          label="Megye"
          value={selectedCountyLabel}
          icon={MapPin}
          onClear={() => setLocationFilter('')}
        >
          <button
            onClick={() => setLocationFilter('')}
            className={`flex min-h-[44px] w-full items-center text-left px-4 py-2.5 text-sm transition-colors ${!locationFilter ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#211d1a] hover:bg-white/5'}`}
          >
            Minden megye
          </button>
          <div className="h-px bg-white/5 mx-3" />
          {HUNGARIAN_COUNTIES.map((county) => (
            <button
              key={county}
              onClick={() => setLocationFilter(locationFilter === county ? '' : county)}
              className={`flex min-h-[44px] w-full items-center text-left px-4 py-2.5 text-sm transition-colors ${locationFilter === county ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#211d1a] hover:bg-white/5'}`}
            >
              {county}
            </button>
          ))}
        </CompactSelect>

        <label className="piac-inline-select-shell flex min-h-[44px] max-w-full items-center gap-2 rounded-xl piac-pill px-3 py-2 text-sm text-[#211d1a]">
          <Navigation className="w-3.5 h-3.5 shrink-0 text-[#7a1f2b]" aria-hidden="true" />
          <select value={nearSettlement} onChange={(e) => setNearSettlement(e.target.value)} className="piac-inline-select min-h-[44px] min-w-0 max-w-[10rem] bg-transparent focus:outline-none" aria-label="Település">
            <option value="">Közelben</option>
            {SETTLEMENTS.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select>
          {nearSettlement && (
            <select value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} className="piac-inline-select min-h-[44px] bg-transparent focus:outline-none" aria-label="Távolság">
              {[5, 10, 25, 50].map((km) => <option key={km} value={km}>{km} km</option>)}
            </select>
          )}
        </label>

        {/* Sort */}
        <CompactSelect
          label="Rendezés"
          value={sortBy === 'newest' ? 'Legújabb' : { 'price-asc': 'Ár: növekvő', 'price-desc': 'Ár: csökkenő', popular: 'Népszerű' }[sortBy] || ''}
          icon={SlidersHorizontal}
        >
          {[
            { value: 'newest', label: 'Legújabb' },
            { value: 'price-asc', label: 'Ár: növekvő' },
            { value: 'price-desc', label: 'Ár: csökkenő' },
            { value: 'popular', label: 'Népszerű' },
          ].map(({ value, label }) => (
            <button
              key={value}
              onClick={() => setSortBy(value)}
              className={`flex min-h-[44px] w-full items-center text-left px-4 py-2.5 text-sm transition-colors ${sortBy === value ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#211d1a] hover:bg-white/5'}`}
            >
              {label}
            </button>
          ))}
        </CompactSelect>

        {/* Status */}
        <CompactSelect
          label="Hirdetés állapota"
          value={statusFilter === 'active' ? 'Aktív' : { sold: 'Elkelt', ended: 'Lezárult', '': 'Összes' }[statusFilter] || ''}
          icon={Package}
        >
          {[
            { value: 'active', label: 'Aktív' },
            { value: 'sold', label: 'Elkelt' },
            { value: 'ended', label: 'Lezárult' },
            { value: '', label: 'Összes' },
          ].map(({ value, label }) => (
            <button
              key={value}
              onClick={() => setStatusFilter(value)}
              className={`flex min-h-[44px] w-full items-center text-left px-4 py-2.5 text-sm transition-colors ${statusFilter === value ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#211d1a] hover:bg-white/5'}`}
            >
              {label}
            </button>
          ))}
        </CompactSelect>

        {/* Clear all */}
        {hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="flex min-h-[44px] items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm text-[#6b5f52] hover:text-red-400 piac-pill transition-all"
          >
            <X className="w-3.5 h-3.5" />
            Szűrők törlése
          </button>
        )}
      </div>

      {categoriesError && !categoriesLoading && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-2xl px-4 py-2 text-sm font-medium" style={{ background: '#fbeaea', border: '1px solid #e5b8be', color: '#7a1f2b' }}>
          A kategórialista betöltése nem sikerült, ezért a kategóriaválasztó most üres lehet.
          <button type="button" onClick={() => void loadCategories(true)} className="inline-flex min-h-[44px] items-center px-2 font-bold underline">
            Újrapróbálom
          </button>
        </p>
      )}

      {/* Advanced filters panel */}
      {showFilters && (
        <div id="search-advanced-filters" className="piac-card rounded-3xl border-2 border-[#7a1f2b]/30 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm text-[#211d1a]">Árszűrő</h3>
            {hasActiveFilters && (
              <button onClick={clearFilters} className="inline-flex min-h-[44px] items-center gap-1 px-2 text-xs text-[#7a1f2b] hover:text-[#7a1f2b]">
                <X className="w-3 h-3" />Szűrők törlése
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="search-min-price" className="block text-xs text-[#6b5f52] mb-1.5">Min. ár (Ft)</label>
              <input
                id="search-min-price" type="number" min="0" inputMode="numeric"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="0"
                aria-invalid={!!priceRangeError}
                aria-describedby={priceRangeError ? 'search-price-error' : undefined}
                className="min-h-[44px] w-full px-3 py-2.5 piac-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm transition-all"
              />
            </div>
            <div>
              <label htmlFor="search-max-price" className="block text-xs text-[#6b5f52] mb-1.5">Max. ár (Ft)</label>
              <input
                id="search-max-price" type="number" min="0" inputMode="numeric"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="∞"
                aria-invalid={!!priceRangeError}
                aria-describedby={priceRangeError ? 'search-price-error' : undefined}
                className="min-h-[44px] w-full px-3 py-2.5 piac-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm transition-all"
              />
            </div>
          </div>
          {priceRangeError && (
            <p id="search-price-error" role="alert" className="text-sm font-medium text-[#b42318]">{priceRangeError}</p>
          )}
        </div>
      )}

      {/* Globális találatok csoportosítva (hirdetésen kívül minden) */}
      {query.trim().length >= 2 && (() => {
        // Hirdetés külön listában is látszik, de a globális szekció
        // akkor is megjelenik, ha hirdetés 0: vállalkozás, állás,
        // termelő, közösségi és kulcsszó/kategória javaslatokkal.
        const groups = groupGlobalSearchItems(globalItems)
          .filter((g) => g.group !== 'listing');
        return (
          <section aria-label={`Találatok mindenhol: ${query.trim()}`} className="piac-card rounded-3xl p-5">
            <h2 className="text-lg font-bold [overflow-wrap:anywhere]" style={{ color: '#211d1a' }}>
              Találatok mindenhol: „{query.trim()}”
            </h2>
            {globalLoading && groups.length === 0 && (
              <p role="status" className="mt-3 text-sm text-[#6b5f52]">Keresés mindenhol…</p>
            )}
            {!globalLoading && groups.length === 0 && (
              <div className="mt-3 text-sm text-[#5c5145]">
                <p>Erre a szóra most nincs vállalkozás, állás, termelő vagy közösségi találat.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => navigate(`/helyi-vallalkozasok?q=${encodeURIComponent(query.trim())}`)} className="inline-flex min-h-[44px] items-center rounded-full border border-[#7a1f2b]/30 px-4 py-2 font-semibold text-[#7a1f2b]">Vállalkozások</button>
                  <button type="button" onClick={() => navigate(`/jobs?q=${encodeURIComponent(query.trim())}`)} className="inline-flex min-h-[44px] items-center rounded-full border border-[#7a1f2b]/30 px-4 py-2 font-semibold text-[#7a1f2b]">Állások</button>
                  <button type="button" onClick={() => navigate('/producers')} className="inline-flex min-h-[44px] items-center rounded-full border border-[#7a1f2b]/30 px-4 py-2 font-semibold text-[#7a1f2b]">Termelők</button>
                </div>
              </div>
            )}
            <div className="mt-4 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {groups.map((group) => (
                <div key={group.group}>
                  <h3 className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#7a1f2b' }}>{group.label}</h3>
                  <ul className="mt-2 space-y-1">
                    {group.items.map((item) => (
                      <li key={item.id}>
                        <button type="button" onClick={() => navigate(item.href)}
                          className="flex min-h-[44px] w-full flex-col items-start justify-center rounded-xl px-3 py-2 text-left hover:bg-[#7a1f2b]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                          <span className="min-w-0 font-semibold [overflow-wrap:anywhere]" style={{ color: '#211d1a' }}>{item.title}</span>
                          {item.subtitle && <span className="line-clamp-1 max-w-full text-sm text-[#6b5f52]">{item.subtitle}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      })()}

      {/* Results */}
      <div>
        <p role={error ? 'alert' : 'status'} className="text-sm text-[#6b5f52] mb-2 [overflow-wrap:anywhere]">
          {error || categoryWarning || (nearSettlement && !findSettlement(nearSettlement) ? `„${nearSettlement}” település nem található a listában, ezért a távolságszűrő nem aktív. Válassz települést a listából.` : loading ? 'Keresés…' : totalCount > shownCount && (serverHasMore || shownCount < listings.length) ? `Első ${shownCount} hirdetés (összesen ${totalCount} hirdetés${globalNonListingCount ? ` + ${globalNonListingCount} egyéb találat` : ''})` : `${shownCount} hirdetés${globalNonListingCount ? ` + ${globalNonListingCount} egyéb találat` : ''}`)}
        </p>
        {error && !loading ? (
          <div className="piac-empty-compact text-center piac-card rounded-3xl px-4">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="text-lg font-medium">A keresés most nem sikerült.</p>
            <p className="text-sm mt-1 text-[#6b5f52]">Ez betöltési hiba, nem azt jelenti, hogy nincs hirdetés.</p>
            <button type="button" onClick={() => fetchListings(0)} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
          </div>
        ) : loading ? (
          <div role="status" aria-label="Hirdetések betöltése" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="overflow-hidden rounded-[18px] border border-[#e3d5bd] bg-[#fffdf8]">
                <div className="aspect-[16/10] bg-[#f3e7cf]" />
                <div className="p-4 space-y-3">
                  <div className="h-4 rounded bg-[#f3e7cf] w-3/4" />
                  <div className="h-6 rounded bg-[#e9dcc3] w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : listings.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
            {listings.slice(0, visibleCount).map((listing, i) => (
              // A kártya egésze navigál; a kattintás egyben megtekintés.
              <div key={listing.id} className="min-w-0">
                <ListingCard listing={listing} distanceKm={listingDistance(listing)} priority={i < 4} />
              </div>
            ))}
          </div>
        ) : null}
        {!loading && !error && hasMore && (
          <div className="mt-6 text-center">
            {listings.length === 0 && (
              <p className="mb-3 text-sm text-[#6b5f52]">A betöltött oldal hirdetései szűrés után nem jelennek meg — töltsd be a továbbiakat.</p>
            )}
            <button type="button" onClick={loadMore} disabled={loadingMore} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
              {loadingMore ? 'Betöltés…' : 'További hirdetések'}
            </button>
            {loadMoreError && (
              <p role="alert" className="mt-2 text-sm font-medium text-[#b42318]">
                {loadMoreError}{' '}
                <button type="button" onClick={loadMore} className="inline-flex min-h-[44px] items-center px-2 font-bold underline">Újrapróbálom</button>
              </p>
            )}
          </div>
        )}
        {!loading && !error && listings.length === 0 && !hasMore && (
          <div className="piac-empty-compact text-center piac-card rounded-3xl">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="text-[#6b5f52] text-lg">Nincs találat</p>
            <p className="text-[#5c5145] text-sm mt-1">{priceRangeError || categoryWarning || 'Próbálj másik keresőszót vagy szűrőbeállítást. Mentheted is a keresést, és jelezzük itt, ha találat érkezik.'}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2 px-4">
              {hasActiveFilters && (
                <button type="button" onClick={clearFilters} className="min-h-[44px] rounded-full border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  Szűrők törlése
                </button>
              )}
              <button type="button" onClick={() => navigate('/create?type=wanted')} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                „Keresem” hirdetést adok fel
              </button>
              <button type="button" onClick={() => navigate('/jobs')} className="min-h-[44px] rounded-full border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                Állások
              </button>
              <button type="button" onClick={() => navigate('/producers')} className="min-h-[44px] rounded-full border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                Termelők
              </button>
              <button type="button" onClick={openSaveSearch} className="min-h-[44px] rounded-full border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                Keresés mentése jelzéssel
              </button>
            </div>
            {recommendedListings.length > 0 && (
              <div className="mx-auto mt-8 max-w-5xl px-4 text-left">
                <h2 className="mb-1 text-base font-bold text-[#211d1a] [overflow-wrap:anywhere]">
                  {nearSettlement ? `Közelben vagy hasonlóan: ${nearSettlement} környéke` : 'Hasonló, friss hirdetések'}
                </h2>
                <p className="mb-4 text-sm text-[#6b5f52]">
                  Pontosan ilyen most nincs, de ezek közel állnak hozzá. A szűrők törlésével még többet látsz.
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {recommendedListings.map((listing) => (
                    <div key={listing.id} className="min-w-0">
                      <ListingCard listing={listing} distanceKm={listingDistance(listing)} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {saveConfirmOpen && (
        <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-[130] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Keresés mentése"
          onClick={(e) => { if (e.target === e.currentTarget && !saveBusy) setSaveConfirmOpen(false); }}>
          <div className="w-full max-w-md rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 shadow-xl">
            <h2 className="font-serif text-lg font-bold text-[#211d1a]">Keresés mentése</h2>
            <p className="mt-1 text-sm text-[#6b5f52]">Adj nevet a keresésnek. Mentés után a harang ikon alatt találod, ott kapcsolhatod ki a jelzést.</p>
            <label className="mt-4 block text-sm font-semibold text-[#211d1a]">Név
              <input value={saveName} onChange={(e)=>setSaveName(e.target.value)} maxLength={160} autoFocus disabled={saveBusy}
                onKeyDown={(e)=>{ if (e.key === 'Enter') { e.preventDefault(); void submitSaveSearch(); } }}
                className="mt-1 min-h-[48px] w-full rounded-xl border border-[#c9b896] bg-white px-3 py-2" placeholder="Pl. Kanapé Kesztölcön" />
            </label>
            <div className="mt-5 flex gap-2">
              <button type="button" disabled={!saveName.trim() || saveBusy} onClick={() => void submitSaveSearch()} className="min-h-[48px] flex-1 rounded-full bg-[#7a1f2b] px-5 py-3 font-bold text-white disabled:opacity-50">{saveBusy ? 'Mentés…' : 'Mentem'}</button>
              <button type="button" disabled={saveBusy} onClick={()=>setSaveConfirmOpen(false)} className="min-h-[48px] flex-1 rounded-full border border-[#e3d5bd] px-5 py-3 font-bold text-[#5c5145] disabled:opacity-50">Mégsem</button>
            </div>
          </div>
        </div></ModalPortal>
      )}
    </div>
  );
}
