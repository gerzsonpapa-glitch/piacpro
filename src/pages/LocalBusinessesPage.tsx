import PiacLogo from '../components/PiacLogo';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appendUniqueById, hasMorePages, ilikeOrFilter, pageRange, remainingCount, sanitizeSearchTerm } from '../lib/pagination';
import { supabase } from '../lib/supabase';
import { businessColumns } from '../lib/publicColumns';
import { runResilient, CORE_BUSINESS_COLUMNS, MINIMAL_BUSINESS_COLUMNS } from '../lib/resilientQuery';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import type { LocalBusiness, BusinessType } from '../lib/types';
import { BUSINESS_TYPE_LABELS } from '../lib/types';
import { formatBusinessName, formatPlaceName } from '../lib/displayText';
import {
  Search, MapPin, Star, CheckCircle, Zap, Sprout, Scissors,
  Store, Briefcase, Home, UserCheck, PlusCircle, ArrowRight,
  SlidersHorizontal, X, Heart, Map as MapIcon, Grid2x2 as GridIcon
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import { initialUrlParams, useUrlFilterSync } from '../lib/urlFilters';
import RealMap from '../components/RealMap';
import { findSettlement } from '../lib/settlements';

// ── Constants ────────────────────────────────────────────────────────────────

const TYPE_ICONS: Record<BusinessType, React.ComponentType<{ className?: string }>> = {
  producer: Sprout,
  craftsman: Scissors,
  shop: Store,
  service: Briefcase,
  family: Home,
  specialist: UserCheck,
};

const TYPE_COLORS: Record<BusinessType, string> = {
  producer: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  craftsman: 'text-[#8a5a00] bg-amber-500/10 border-amber-500/20',
  shop: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  service: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  family: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
  specialist: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
};

const ALL_TYPES: BusinessType[] = ['producer', 'craftsman', 'shop', 'service', 'family', 'specialist'];

// Szerveroldali lapozás: oldalanként PAGE_SIZE sor + exact count, a
// típus/elérhető/ellenőrzött szűrő és a keresés (név, jelmondat, leírás,
// helyszín ilike; kategória pontos címke-egyezés contains-szel) a
// szerveren fut. A típusonkénti darabszám külön head count lekérdezésekből
// jön, nem a teljes halmaz letöltéséből.
const PAGE_SIZE = 48;

// ── Business card ─────────────────────────────────────────────────────────────

function BusinessCard({ business, onClick }: { business: LocalBusiness; onClick: () => void }) {
  const [imgErr, setImgErr] = useState(false);
  const TypeIcon = TYPE_ICONS[business.business_type] ?? Store;
  const typeColor = TYPE_COLORS[business.business_type] ?? TYPE_COLORS.shop;

  return (
    <button
      onClick={onClick}
      className="w-full text-left glass rounded-3xl overflow-hidden group hover:scale-[1.01] hover:border-white/10 border border-transparent transition-all duration-300"
    >
      {/* Cover */}
      <div className="relative h-36 rounded-t-3xl" style={{ background: 'linear-gradient(135deg,#f7f1e7,#e9dcc3)' }}>
        {business.cover_url && !imgErr ? (
          <img
            src={business.cover_url}
            alt={business.name}
            onError={() => setImgErr(true)}
            className="w-full h-full rounded-t-3xl object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <TypeIcon className="w-10 h-10 text-[#7a1f2b]/50" />
          </div>
        )}
        {/* Overlay badges */}
        <div className="absolute top-3 left-3 flex gap-1.5">
          {business.is_verified && (
            <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#fffdf8]/95 backdrop-blur-sm text-[#7a1f2b] border border-[#e3d5bd]">
              <CheckCircle className="w-3 h-3" />Ellenőrzött
            </span>
          )}
          {business.is_local_favorite && (
            <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#fffdf8]/95 backdrop-blur-sm text-[#7a1f2b] border border-[#e3d5bd]">
              <Heart className="w-3 h-3" />Szerkesztőségi kiemelés
            </span>
          )}
        </div>
        {business.is_available_today && (
          <span className="absolute top-3 right-3 flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#fffdf8]/95 backdrop-blur-sm text-[#7a1f2b] border border-[#e3d5bd]">
            <Zap className="w-3 h-3" />Ma elérhető
          </span>
        )}
        {/* Logo */}
        <div className="absolute -bottom-5 left-4">
          {business.logo_url ? (
            <img
              src={business.logo_url}
              alt={business.name}
              className="w-12 h-12 rounded-2xl border-2 border-[#fffdf8] object-cover shadow-lg"
            />
          ) : (
            <div className="w-12 h-12 rounded-2xl border-2 border-[#fffdf8] bg-[#f7f1e7] flex items-center justify-center shadow-lg">
              <TypeIcon className="w-5 h-5 text-[#7a1f2b]" />
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="pt-8 pb-4 px-4 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-semibold text-zinc-100 leading-snug group-hover:text-[#7a1f2b] transition-colors line-clamp-1">
              {formatBusinessName(business.name)}
            </h3>
            {business.tagline && (
              <p className="text-xs text-zinc-500 mt-0.5 line-clamp-1">{business.tagline}</p>
            )}
          </div>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-semibold flex-shrink-0 ${typeColor}`}>
            <TypeIcon className="w-3 h-3" />
            {BUSINESS_TYPE_LABELS[business.business_type] ?? 'Vállalkozás'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs text-zinc-600">
          {business.location && (
            <span className="flex items-center gap-1 truncate">
              <MapPin className="w-3 h-3 flex-shrink-0" />
              <span className="truncate">{formatPlaceName(business.location)}</span>
            </span>
          )}
          {business.avg_rating != null && business.avg_rating > 0 && (
            <span className="flex items-center gap-1 flex-shrink-0 text-[#8a5a00]">
              <Star className="w-3 h-3 fill-amber-400" />
              {Number(business.avg_rating).toFixed(1).replace('.', ',')}
              <span className="text-zinc-600">({business.review_count})</span>
            </span>
          )}
        </div>

        {(business.categories?.length ?? 0) > 0 && (
          <div className="flex gap-1 flex-wrap">
            {(business.categories ?? []).slice(0, 3).map((cat) => (
              <span key={cat} className="text-[10px] px-2 py-0.5 rounded-lg glass-pill text-zinc-500">
                {cat}
              </span>
            ))}
            {(business.categories?.length ?? 0) > 3 && (
              <span className="text-[10px] px-2 py-0.5 rounded-lg glass-pill text-zinc-600">
                +{(business.categories?.length ?? 0) - 3}
              </span>
            )}
          </div>
        )}
      </div>
    </button>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function LocalBusinessesPage() {
  useSEO(SEO_PAGES.localBusinesses);
  const { user } = useAuth();
  const { navigate } = useRouter();

  const [businesses, setBusinesses] = useState<LocalBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [fetchedCount, setFetchedCount] = useState(0);
  const [typeCounts, setTypeCounts] = useState<Partial<Record<BusinessType, number>>>({});
  const [allCount, setAllCount] = useState<number | null>(null);
  const requestSeq = useRef(0);
  const [initialParams] = useState(initialUrlParams);
  const [search, setSearch] = useState(() => initialParams.get('q') || '');
  const [typeFilter, setTypeFilter] = useState<BusinessType | 'all'>(() => {
    const type = initialParams.get('type');
    return type && ALL_TYPES.includes(type as BusinessType) ? type as BusinessType : 'all';
  });
  const [showFilters, setShowFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');
  const [availableOnly, setAvailableOnly] = useState(() => initialParams.get('available') === '1');
  const [verifiedOnly, setVerifiedOnly] = useState(() => initialParams.get('verified') === '1');

  useUrlFilterSync('/helyi-vallalkozasok', {
    q: search.trim() || undefined,
    type: typeFilter !== 'all' ? typeFilter : undefined,
    available: availableOnly || undefined,
    verified: verifiedOnly || undefined,
  });
  const [myBusiness, setMyBusiness] = useState<LocalBusiness | null>(null);

  // Szűrőváltáskor az első oldalról indulunk (keresés debounce-szal).
  useEffect(() => {
    const t = setTimeout(() => fetchBusinesses(0), search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, typeFilter, availableOnly, verifiedOnly]);
  useEffect(() => { fetchTypeCounts(); }, []);
  const fetchMyBusinessRef = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    if (user) void fetchMyBusinessRef.current();
    else setMyBusiness(null);
  }, [user]);

  /** offset=0: első oldal (szűrőváltás); offset>0: következő oldal hozzáfűzése. */
  const fetchBusinesses = useCallback(async (offset = 0) => {
    const seq = ++requestSeq.current;
    const append = offset > 0;
    if (append) { setLoadingMore(true); setLoadMoreError(false); }
    else setLoading(true);
    const term = sanitizeSearchTerm(search);
    const { from, to } = pageRange(offset, PAGE_SIZE);
    // A fejléc-számláló csak id-t kér, ezért akkor is működhet, ha a lista
    // egy hiányzó/jogosultság nélküli oszlopon elhasal (élőben: a táblában
    // nincs settlement oszlop). Lista ezért resilient: teljes -> core ->
    // minimal, kontaktadatot listában senkinek nem kérünk (anonnak sem).
    const build = (select: string, core: boolean, minimal: boolean) => {
      let query = supabase.from('local_businesses').select(select, { count: 'exact' });
      if (!minimal) query = query.eq('is_active', true).eq('is_approved', true);
      if (!minimal && typeFilter !== 'all') query = query.eq('business_type', typeFilter);
      if (!core && availableOnly) query = query.eq('is_available_today', true);
      if (!core && verifiedOnly) query = query.eq('is_verified', true);
      if (term && !minimal) {
        const fields = core ? ['name', 'location'] : ['name', 'tagline', 'description', 'location'];
        const textFilter = ilikeOrFilter(fields, term);
        query = query.or(core ? textFilter : `${textFilter},categories.cs.{${term}}`);
      }
      if (minimal) return query.range(from, to);
      if (!core) {
        query = query.order('is_verified', { ascending: false })
          .order('avg_rating', { ascending: false, nullsFirst: false });
      }
      return query.order('created_at', { ascending: false }).order('id', { ascending: true }).range(from, to);
    };
    const result = await runResilient(
      build,
      `${businessColumns(false)}, owner:profiles(id, username, full_name, avatar_url)`,
      CORE_BUSINESS_COLUMNS,
      MINIMAL_BUSINESS_COLUMNS,
    );
    if (seq !== requestSeq.current) return; // elavult válasz
    if (result.error || !result.data) {
      if (append) setLoadMoreError(true);
      else { setLoadError(true); setBusinesses([]); setFetchedCount(0); }
      setLoading(false); setLoadingMore(false);
      return;
    }
    let rows = result.data as unknown as LocalBusiness[];
    if (result.minimal) {
      // Minimal szinten nincs szerveroldali szűrő: kliensen zárjuk ki az
      // inaktív/szűrőnek nem megfelelő sort, amennyire az oszlopok engedik.
      rows = rows.filter((b) =>
        b.is_active !== false
        && (typeFilter === 'all' || b.business_type === typeFilter)
        && (!term || `${b.name ?? ''} ${b.location ?? ''}`.toLowerCase().includes(term.toLowerCase())));
    }
    setLoadError(false);
    setTotalCount(result.minimal ? offset + rows.length : (result.count ?? offset + rows.length));
    setFetchedCount(offset + rows.length);
    setBusinesses((prev) => (append ? appendUniqueById(prev, rows) : rows));
    setLoading(false); setLoadingMore(false);
  }, [search, typeFilter, availableOnly, verifiedOnly]);

  async function fetchTypeCounts() {
    let results;
    try {
      results = await Promise.all(ALL_TYPES.map(async (t) => {
      const { count, error } = await supabase
        .from('local_businesses')
        .select('id', { count: 'exact', head: true })
        .eq('is_active', true).eq('is_approved', true)
        .eq('business_type', t);
        return [t, error ? null : (count ?? 0)] as const;
      }));
    } catch {
      return; // számlálók nélkül is használható az oldal
    }
    const counts = Object.fromEntries(
      results.filter(([, n]) => n !== null),
    ) as Partial<Record<BusinessType, number>>;
    setTypeCounts(counts);
    // Hibás részszámlálóból nem gyártunk hamis összesen értéket.
    // Összesen nem típusösszeg (ismeretlen típus kimaradna): egy kanonikus count.
    const { count: total, error: totalError } = await supabase.from('local_businesses')
      .select('id', { count: 'exact', head: true }).eq('is_active', true).eq('is_approved', true);
    setAllCount(totalError ? null : total ?? 0);
  }

  async function fetchMyBusiness() {
    if (!user) return;
    // Több saját vállalkozásnál a maybeSingle() hibázna és a fejléc
    // tévesen "Regisztrálj" gombot mutatna; a legfrissebbet vesszük.
    let data;
    try {
      ({ data } = await supabase
        .from('local_businesses')
        .select(businessColumns(true))
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1));
    } catch {
      return;
    }
    setMyBusiness((data?.[0] as LocalBusiness | undefined) ?? null);
  }
  fetchMyBusinessRef.current = fetchMyBusiness;

  const filtered = businesses;
  const hasMore = hasMorePages(fetchedCount, totalCount);

  const hasFilters = typeFilter !== 'all' || availableOnly || verifiedOnly || search;

  return (
    <div className="space-y-6">
      <WorldZonePageHeader
        zoneId="business"
        title="Helyi vállalkozások"
        subtitle="Helyi szolgáltatók, kézművesek és vállalkozások"
        meta={[{ label: 'vállalkozás', value: allCount ?? '…' }]}
        showLiveCount={false}
        actions={
          myBusiness ? (
            <button
              onClick={() => navigate('/vallalkozasom')}
              className="glass-pill-active text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all flex items-center gap-2 whitespace-nowrap"
            >
              <Store className="w-4 h-4" />
              Vállalkozásom
            </button>
          ) : (
            <button
              onClick={() => navigate('/vallalkozas-regisztracio')}
              className="glass-pill-active text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all flex items-center gap-2 whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              Regisztrálj
            </button>
          )
        }
      />


      {/* ── Search & Filters ── */}
      <div className="space-y-3">
        <div className="flex gap-2">
          <div className="flex-1 relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Keresés vállalkozásra…" aria-label="Keresés a vállalkozások között"
              className="w-full pl-10 pr-4 py-3 glass-input rounded-2xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm"
            />
            {search && (
              <button type="button" aria-label="Keresés törlése" onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-600 hover:text-zinc-300">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}
            className={`px-4 py-3 rounded-2xl text-sm font-medium flex items-center gap-2 transition-all ${showFilters || availableOnly || verifiedOnly ? 'glass-pill-active text-white' : 'glass-pill text-zinc-400 hover:text-zinc-200'}`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Szűrők</span>
          </button>
          <div className="flex rounded-2xl overflow-hidden glass-pill" role="group" aria-label="Nézet váltása">
            <button type="button" aria-label="Rács nézet" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')} className={`px-3.5 py-3 transition-colors ${viewMode === 'grid' ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-500'}`}><GridIcon className="w-4 h-4" /></button>
            <button type="button" aria-label="Térkép nézet" aria-pressed={viewMode === 'map'} onClick={() => setViewMode('map')} className={`px-3.5 py-3 transition-colors ${viewMode === 'map' ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-zinc-500'}`}><MapIcon className="w-4 h-4" /></button>
          </div>
        </div>

        {/* Type filter pills */}
        <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
          <button
            type="button" aria-pressed={typeFilter === 'all'}
            onClick={() => setTypeFilter('all')}
            className={`flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${typeFilter === 'all' ? 'glass-pill-active text-white' : 'glass-pill text-zinc-400 hover:text-zinc-200'}`}
          >
            Összes
          </button>
          {ALL_TYPES.map((t) => {
            const Icon = TYPE_ICONS[t];
            return (
              <button
                key={t}
                type="button" aria-pressed={typeFilter === t}
                onClick={() => setTypeFilter(typeFilter === t ? 'all' : t)}
                className={`flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 ${typeFilter === t ? 'glass-pill-active text-white' : 'glass-pill text-zinc-400 hover:text-zinc-200'}`}
              >
                <Icon className="w-3.5 h-3.5" />{BUSINESS_TYPE_LABELS[t]}{(typeCounts[t] ?? 0) > 0 && <span className="opacity-60">({typeCounts[t]})</span>}
              </button>
            );
          })}
        </div>

        {/* Advanced filters */}
        {showFilters && (
          <div className="glass rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-zinc-200">Szűrők</p>
              <button onClick={() => { setAvailableOnly(false); setVerifiedOnly(false); }} className="text-xs text-zinc-600 hover:text-zinc-400 flex items-center gap-1">
                <X className="w-3 h-3" />Törlés
              </button>
            </div>
            <div className="flex gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 select-none">
                <button type="button" aria-label="Csak elérhető vállalkozások" aria-pressed={availableOnly} onClick={() => setAvailableOnly(!availableOnly)}
                  className={`w-10 h-5 rounded-full transition-all relative flex-shrink-0 ${availableOnly ? 'bg-[#7a1f2b]' : 'bg-zinc-700'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${availableOnly ? 'left-5' : 'left-0.5'}`} />
                </button>
                <span className="text-sm text-zinc-300 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#7a1f2b]" />Ma elérhető
                </span>
              </div>
              <div className="flex items-center gap-2.5 select-none">
                <button type="button" aria-label="Csak ellenőrzött vállalkozások" aria-pressed={verifiedOnly} onClick={() => setVerifiedOnly(!verifiedOnly)}
                  className={`w-10 h-5 rounded-full transition-all relative flex-shrink-0 ${verifiedOnly ? 'bg-[#7a1f2b]' : 'bg-zinc-700'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${verifiedOnly ? 'left-5' : 'left-0.5'}`} />
                </button>
                <span className="text-sm text-zinc-300 flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-[#7a1f2b]" />Csak ellenőrzöttek
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── Results ── */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-zinc-500">
          {loading ? (
            <>Vállalkozások betöltése…</>
          ) : loadError ? (
            !hasFilters && allCount !== null
              ? <><span className="text-zinc-200 font-semibold">{allCount}</span> vállalkozás (a lista most nem tölthető be)</>
              : <>A vállalkozások száma most nem ellenőrizhető</>
          ) : hasMore ? (
            <>Első <span className="text-zinc-200 font-semibold">{filtered.length}</span> vállalkozás (összesen {totalCount})</>
          ) : (
            <><span className="text-zinc-200 font-semibold">{totalCount}</span> vállalkozás</>
          )}
        </p>
        {hasFilters && (
          <button
            onClick={() => { setSearch(''); setTypeFilter('all'); setAvailableOnly(false); setVerifiedOnly(false); }}
            className="text-xs text-zinc-500 hover:text-zinc-300 flex items-center gap-1 transition-colors"
          >
            <X className="w-3 h-3" />Szűrők törlése
          </button>
        )}
      </div>

      {loadError && !loading ? (
        <div role="alert" className="text-center py-16 glass rounded-3xl px-4">
          <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
          <p className="text-lg font-medium">A vállalkozások betöltése nem sikerült.</p>
          <p className="text-sm mt-1 text-zinc-500">Ez betöltési hiba, nem azt jelenti, hogy nincs vállalkozás.</p>
          <button type="button" onClick={() => { void fetchBusinesses(0); void fetchTypeCounts(); }} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
        </div>
      ) : loading ? (
        <div role="status" aria-label="Vállalkozások betöltése" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="glass rounded-3xl h-60 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 glass rounded-3xl space-y-4">
          <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
          <div>
            <p className="text-zinc-400 font-medium">Nincs vállalkozás ezzel a szűréssel</p>
            <p className="text-zinc-600 text-sm mt-1">Próbáld lazítani a szűrőket: másik típusban vagy közelben lehet szakember.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 px-4">
            {(search || typeFilter !== 'all' || availableOnly || verifiedOnly) && (
              <button type="button" onClick={() => { setSearch(''); setTypeFilter('all'); setAvailableOnly(false); setVerifiedOnly(false); }} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
                Szűrők törlése – minden vállalkozás
              </button>
            )}
            <button
              onClick={() => navigate(user ? '/vallalkozas-regisztracio' : '/register')}
              className="glass-pill-active text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all inline-flex min-h-[44px] items-center gap-2"
            >
              <PlusCircle className="w-4 h-4" />{user ? 'Regisztrálj elsőként' : 'Vállalkozóként regisztrálok'}
            </button>
            <button type="button" onClick={() => navigate('/producers')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
              Termelők böngészése
            </button>
            <button type="button" onClick={() => navigate('/search')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
              Hirdetések
            </button>
          </div>
        </div>
      ) : (
        <>
          {viewMode === 'map' && (() => {
            const seen = new Map<string, number>();
            const points = filtered.flatMap((b) => {
              const name = (b.location ?? '').split(/[,-]/)[0].trim();
              const st = name ? findSettlement(name) : undefined;
              if (!st) return [];
              const n = seen.get(st.name) ?? 0; seen.set(st.name, n + 1);
              const angle = n * 2.39996; const r = n === 0 ? 0 : 0.006 + n * 0.0015;
              return [{ id: b.id, lat: st.lat + Math.sin(angle) * r, lng: st.lng + Math.cos(angle) * r,
                title: formatBusinessName(b.name),
                subtitle: `${st.name}${b.is_available_today ? ' · Ma elérhető' : ''}${b.avg_rating ? ` · ★ ${Number(b.avg_rating).toFixed(1).replace('.', ',')}` : ''}` }];
            });
            return points.length ? (
              <div className="space-y-2">
                <RealMap points={points} center={points[0]} onOpen={(pt) => {
                  const b = filtered.find((x) => x.id === pt.id);
                  if (b) navigate(`/helyi-vallalkozasok/${b.slug || b.id}`);
                }} />
                <p className="text-xs text-zinc-500">Településszintű jelölők, pontos címet nem mutatunk. {points.length} vállalkozás térképen.</p>
              </div>
            ) : <p className="text-sm text-zinc-500">Ezekhez a vállalkozásokhoz még nincs térképre tehető település.</p>;
          })()}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((b) => (
              <BusinessCard
                key={b.id}
                business={b}
                onClick={() => navigate(`/helyi-vallalkozasok/${b.slug || b.id}`)}
              />
            ))}
          </div>
          {loadMoreError && (
            <p role="alert" className="text-center text-sm text-[#7a1f2b]">A további vállalkozások betöltése nem sikerült — próbáld újra a gombbal.</p>
          )}
          {hasMore && (
            <div className="text-center">
              <button type="button" disabled={loadingMore} onClick={() => fetchBusinesses(fetchedCount)} className="rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                {loadingMore ? 'Betöltés…' : `További vállalkozások (${remainingCount(fetchedCount, totalCount)} maradt)`}
              </button>
            </div>
          )}
        </>
      )}

      {/* ── CTA if not registered ── */}
      {!loading && !myBusiness && user && filtered.length > 0 && (
        <div className="glass rounded-3xl p-6 text-center space-y-3 border border-[#7a1f2b]/10">
          <p className="text-zinc-300 font-medium">Te is helyi vállalkozó vagy?</p>
          <p className="text-zinc-500 text-sm">Regisztrálj és jelenj meg a helyi közösség előtt!</p>
          <button
            onClick={() => navigate('/vallalkozas-regisztracio')}
            className="glass-pill-active text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all inline-flex items-center gap-2"
          >
            <PlusCircle className="w-4 h-4" />Vállalkozás regisztrálása
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
