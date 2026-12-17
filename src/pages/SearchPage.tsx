import { useEffect, useState, useRef } from 'react';
import { supabase } from '../lib/supabase';
import type { Listing, Category } from '../lib/types';
import ListingCard from '../components/ListingCard';
import { HUNGARIAN_COUNTIES, normalizeListingAuction } from '../lib/utils';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import {
  Search, SlidersHorizontal, X, MapPin, ChevronDown, Plus,
  Tag, Package, Navigation
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import { SETTLEMENTS, distanceKm, findSettlement } from '../lib/settlements';
import { hungarianCategoryLabel } from '../lib/categoryLabels';
import PiacLogo from '../components/PiacLogo';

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
    <div ref={ref} className="relative">
      <div className={`flex items-center rounded-xl text-sm font-medium whitespace-nowrap ${
          active
            ? 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b]'
            : 'glass-pill text-zinc-400'
        }`}>
        <button type="button" aria-haspopup="true" aria-expanded={open}
          aria-label={`${label}: ${value || 'nincs kiválasztva'}`}
          onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 px-3.5 py-2.5">
          <Icon className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="max-w-[120px] truncate">{value || label}</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {active && onClear && (
          <button type="button" aria-label={`${label} szűrő törlése`}
            onClick={() => { onClear(); setOpen(false); }}
            className="mr-1.5 p-1.5 text-[#7a1f2b] hover:text-red-700">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 glass-strong rounded-2xl overflow-hidden z-30 shadow-xl min-w-[180px] max-w-[calc(100vw-2rem)] max-h-64 overflow-y-auto" onClick={() => setOpen(false)}>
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
}: {
  categories: Category[];
  selectedSlug: string;
  onSelect: (slug: string) => void;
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
    <div ref={ref} className="relative">
      <div className={`flex items-center rounded-xl text-sm font-medium whitespace-nowrap ${
          selectedSlug
            ? 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/30 text-[#7a1f2b]'
            : 'glass-pill text-zinc-400'
        }`}>
        <button type="button" aria-haspopup="true" aria-expanded={open} aria-label={`Kategória: ${label}`}
          onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 px-3.5 py-2.5">
          <Tag className="w-3.5 h-3.5 flex-shrink-0" />
          <span className="max-w-[130px] truncate">{label}</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {selectedSlug && (
          <button type="button" aria-label="Kategóriaszűrő törlése"
            onClick={() => { onSelect(''); setOpen(false); }}
            className="mr-1.5 p-1.5 text-[#7a1f2b] hover:text-red-700">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 glass-strong rounded-2xl overflow-hidden z-30 shadow-xl w-56 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto">
          <button
            onClick={() => { onSelect(''); setOpen(false); setExpandedParent(null); }}
            className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${!selectedSlug ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-300 hover:bg-white/5'}`}
          >
            Összes kategória
          </button>
          <div className="h-px bg-white/5 mx-3" />
          {parents.map((parent) => {
            const children = categories.filter((c) => c.parent_id === parent.id);
            const isExpanded = expandedParent === parent.id;
            const isActive = selectedSlug === parent.slug || children.some((c) => c.slug === selectedSlug);

            return (
              <div key={parent.id}>
                <div className="flex items-center">
                  <button
                    onClick={() => { onSelect(parent.slug); setOpen(false); }}
                    className={`flex-1 text-left px-4 py-2.5 text-sm transition-colors ${isActive ? 'text-[#7a1f2b] bg-[#7a1f2b]/8' : 'text-zinc-300 hover:bg-white/5'}`}
                  >
                    {hungarianCategoryLabel(parent.name)}
                  </button>
                  {children.length > 0 && (
                    <button
                      onClick={() => setExpandedParent(isExpanded ? null : parent.id)}
                      aria-expanded={isExpanded} aria-label="Alkategóriák megnyitása vagy bezárása"
                      className="p-2.5 text-zinc-500 hover:text-zinc-300 transition-colors"
                    >
                      <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>
                {isExpanded && children.map((child) => (
                  <button
                    key={child.id}
                    onClick={() => { onSelect(child.slug); setOpen(false); }}
                    className={`w-full text-left pl-8 pr-4 py-2 text-xs transition-colors ${selectedSlug === child.slug ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-400 hover:bg-white/5'}`}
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
  const [query, setQuery] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [nearSettlement, setNearSettlement] = useState('');
  const [radiusKm, setRadiusKm] = useState(25);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [statusFilter, setStatusFilter] = useState('active');
  const [listings, setListings] = useState<Listing[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(search);
    setQuery(params.get('q') || '');
    setCategorySlug(params.get('category') || '');
    setLocationFilter(params.get('location') || '');
    setNearSettlement(params.get('near') || '');
    const r = Number(params.get('radius') || 25); setRadiusKm([5, 10, 25, 50].includes(r) ? r : 25);
    setSortBy(params.get('sort') || 'newest');
  }, [search]);

  useEffect(() => {
    supabase.from('categories').select('*').order('sort_order')
      .then(({ data }) => setCategories(data || []));
  }, []);

  useEffect(() => { const t=setTimeout(fetchListings,350); return ()=>clearTimeout(t); }, [query, categorySlug, locationFilter, nearSettlement, radiusKm, minPrice, maxPrice, sortBy, statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchListings() {
    setLoading(true);
    let dbQuery = supabase
      .from('listings')
      .select('*, seller:profiles(*), auction:auctions(*)')
      .eq('listing_type', 'regular')
      .neq('status', 'deleted');

    if (statusFilter) dbQuery = dbQuery.eq('status', statusFilter);
    const safeQuery = query.trim().replace(/[%_,()]/g, ' '); if (safeQuery) dbQuery = dbQuery.or(`title.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%`);

    if (categorySlug) {
      let cats = categories;
      if (cats.length === 0) {
        const { data } = await supabase.from('categories').select('*').order('sort_order');
        cats = data || [];
      }
      const cat = cats.find((c) => c.slug === categorySlug);
      if (cat) {
        const childIds = cats.filter((c) => c.parent_id === cat.id).map((c) => c.id);
        const ids = [cat.id, ...childIds];
        dbQuery = dbQuery.in('category_id', ids);
      }
    }

    if (locationFilter) dbQuery = dbQuery.ilike('location', `%${locationFilter.replace(/[%_]/g, ' ')}%`);
    const minP = parseFloat(minPrice); const maxP = parseFloat(maxPrice);
    if (minPrice && Number.isFinite(minP) && minP >= 0) dbQuery = dbQuery.gte('price', minP);
    if (maxPrice && Number.isFinite(maxP) && maxP >= 0) dbQuery = dbQuery.lte('price', maxP);

    switch (sortBy) {
      case 'price-asc': dbQuery = dbQuery.order('price', { ascending: true }); break;
      case 'price-desc': dbQuery = dbQuery.order('price', { ascending: false }); break;
      case 'popular': dbQuery = dbQuery.order('views', { ascending: false }); break;
      default: dbQuery = dbQuery.order('created_at', { ascending: false });
    }

    const { data, error: dbError } = await dbQuery.limit(200); setError(dbError ? 'A keresés most nem sikerült. Próbáld újra.' : '');
    let rows = (data || []).map(normalizeListingAuction);
    const center = findSettlement(nearSettlement);
    if (center) {
      rows = rows
        .map((listing) => {
          const fallback = listing.settlement ? findSettlement(listing.settlement) : undefined;
          const lat = (listing as any).latitude ?? listing.lat ?? fallback?.lat;
          const lng = (listing as any).longitude ?? listing.lng ?? fallback?.lng;
          const km = lat != null && lng != null ? distanceKm(center, { lat, lng }) : Number.POSITIVE_INFINITY;
          return { listing, km };
        })
        .filter(({ km }) => km <= radiusKm)
        .sort((a, b) => a.km - b.km)
        .map(({ listing }) => listing);
    }
    setTotalCount(rows.length);
    setListings(rows.slice(0, 60));
    setLoading(false);
  }

  function clearFilters() {
    setQuery(''); setCategorySlug(''); setLocationFilter(''); setNearSettlement(''); setRadiusKm(25);
    setMinPrice(''); setMaxPrice(''); setSortBy('newest'); setStatusFilter('active');
  }

  const hasActiveFilters = query || categorySlug || locationFilter || nearSettlement || minPrice || maxPrice || statusFilter !== 'active';

  const selectedCountyLabel = locationFilter || '';

  return (
    <div className="space-y-5">

      <WorldZonePageHeader
        zoneId="marketplace"
        title="Hirdetések"
        meta={[{ label: totalCount > 60 ? 'első találat' : 'találat', value: loading ? '…' : listings.length }]}
        showLiveCount={false}
        actions={
          user ? (
            <button
              onClick={() => navigate('/create')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:scale-[1.03] whitespace-nowrap"
              style={{ background: 'rgba(122,31,43,0.08)', border: '1px solid rgba(122,31,43,0.30)', color: '#7a1f2b' }}
            >
              <Plus className="w-4 h-4" />
              Hirdetés feladása
            </button>
          ) : undefined
        }
      />

      {/* Search bar */}
      <div className="flex gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Keresés címben és leírásban…"
            aria-label="Keresés címben és leírásban"
            className="w-full pl-12 pr-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all"
          />
        </div>
        <button
          type="button"
          aria-expanded={showFilters}
          aria-label="Szűrők megjelenítése vagy elrejtése"
          onClick={() => setShowFilters(!showFilters)}
          className={`px-4 py-3 rounded-xl transition-all flex items-center gap-2 ${showFilters || hasActiveFilters ? 'glass-pill-active text-white' : 'glass-pill text-zinc-400 hover:text-zinc-200'}`}
        >
          <SlidersHorizontal className="w-5 h-5" />
          <span className="hidden sm:inline">Szűrők</span>
          {hasActiveFilters && (
            <span className="w-2 h-2 rounded-full bg-[#7a1f2b]" />
          )}
        </button>
      </div>

      {/* Compact filter chips row */}
      <div className="flex flex-wrap gap-2 items-center">
        {/* Category picker */}
        <CategoryPicker
          categories={categories}
          selectedSlug={categorySlug}
          onSelect={setCategorySlug}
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
            className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${!locationFilter ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-300 hover:bg-white/5'}`}
          >
            Minden megye
          </button>
          <div className="h-px bg-white/5 mx-3" />
          {HUNGARIAN_COUNTIES.map((county) => (
            <button
              key={county}
              onClick={() => setLocationFilter(locationFilter === county ? '' : county)}
              className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${locationFilter === county ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-300 hover:bg-white/5'}`}
            >
              {county}
            </button>
          ))}
        </CompactSelect>

        <label className="flex items-center gap-2 rounded-xl glass-pill px-3 py-2 text-sm text-zinc-300">
          <Navigation className="w-3.5 h-3.5 text-[#7a1f2b]" />
          <select value={nearSettlement} onChange={(e) => setNearSettlement(e.target.value)} className="bg-transparent focus:outline-none" aria-label="Település">
            <option value="">Közelben</option>
            {SETTLEMENTS.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
          </select>
          {nearSettlement && (
            <select value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} className="bg-transparent focus:outline-none" aria-label="Távolság">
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
              className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${sortBy === value ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-300 hover:bg-white/5'}`}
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
              className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${statusFilter === value ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-300 hover:bg-white/5'}`}
            >
              {label}
            </button>
          ))}
        </CompactSelect>

        {/* Clear all */}
        {hasActiveFilters && (
          <button
            onClick={clearFilters}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-sm text-zinc-500 hover:text-red-400 glass-pill transition-all"
          >
            <X className="w-3.5 h-3.5" />
            Szűrők törlése
          </button>
        )}
      </div>

      {/* Advanced filters panel */}
      {showFilters && (
        <div className="glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm text-zinc-200">Árszűrő</h3>
            {hasActiveFilters && (
              <button onClick={clearFilters} className="text-xs text-[#7a1f2b] hover:text-[#7a1f2b] flex items-center gap-1">
                <X className="w-3 h-3" />Szűrők törlése
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="search-min-price" className="block text-xs text-zinc-400 mb-1.5">Min. ár (Ft)</label>
              <input
                id="search-min-price" type="number" min="0" inputMode="numeric"
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm transition-all"
              />
            </div>
            <div>
              <label htmlFor="search-max-price" className="block text-xs text-zinc-400 mb-1.5">Max. ár (Ft)</label>
              <input
                id="search-max-price" type="number" min="0" inputMode="numeric"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="∞"
                className="w-full px-3 py-2.5 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm transition-all"
              />
            </div>
          </div>
        </div>
      )}

      {/* Results */}
      <div>
        <p role={error ? 'alert' : 'status'} className="text-sm text-zinc-500 mb-4">
          {error || (nearSettlement && !findSettlement(nearSettlement) ? `„${nearSettlement}” település nem található a listában, ezért a távolságszűrő nem aktív. Válassz települést a listából.` : loading ? 'Keresés…' : totalCount > 60 ? `Első ${listings.length} találat (összesen legalább ${totalCount})` : `${listings.length} hirdetés`)}
        </p>
        {error && !loading ? (
          <div className="text-center py-16 glass rounded-3xl px-4">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="text-lg font-medium">A keresés most nem sikerült.</p>
            <p className="text-sm mt-1 text-zinc-500">Ez betöltési hiba, nem azt jelenti, hogy nincs hirdetés.</p>
            <button type="button" onClick={fetchListings} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
          </div>
        ) : loading ? (
          <div role="status" aria-label="Hirdetések betöltése" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="glass-bubble rounded-3xl overflow-hidden animate-pulse">
                <div className="aspect-[4/3] bg-white/5" />
                <div className="p-4 space-y-3">
                  <div className="h-4 bg-white/5 rounded w-3/4" />
                  <div className="h-6 bg-white/5 rounded w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : listings.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {listings.map((listing) => (
              <ListingCard key={listing.id} listing={listing} />
            ))}
          </div>
        ) : (
          <div className="text-center py-20 glass rounded-3xl">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="text-zinc-500 text-lg">Nincs találat</p>
            <p className="text-zinc-600 text-sm mt-1">{minPrice && maxPrice && Number(minPrice) > Number(maxPrice) ? 'A minimumár nem lehet nagyobb a maximumárnál.' : 'Próbálj másik keresőszót vagy szűrőbeállítást.'}</p>
            {hasActiveFilters && (
              <button onClick={clearFilters} className="mt-4 text-sm text-[#7a1f2b] hover:text-[#7a1f2b]">
                Szűrők törlése
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
