import PiacLogo from '../components/PiacLogo';
import ListSearchField from '../components/ui/ListSearchField';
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
  MapPin, Star, CheckCircle, Zap, Sprout, Scissors,
  Store, Briefcase, Home, UserCheck, PlusCircle, ArrowRight,
  SlidersHorizontal, X, Heart, Map as MapIcon, Grid2x2 as GridIcon
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import { initialUrlParams, useUrlFilterSync } from '../lib/urlFilters';
import RealMap from '../components/RealMap';
import { findSettlement } from '../lib/settlements';
import { countPublicBusinesses } from '../lib/publicCounts';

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
  const [logoErr, setLogoErr] = useState(false);
  useEffect(() => { setImgErr(false); }, [business.cover_url]);
  useEffect(() => { setLogoErr(false); }, [business.logo_url]);
  const TypeIcon = TYPE_ICONS[business.business_type] ?? Store;
  const typeColor = TYPE_COLORS[business.business_type] ?? TYPE_COLORS.shop;

  return (
    <button
      onClick={onClick}
      className="piac-list-card w-full overflow-hidden text-left group"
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
        <div className="absolute top-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap gap-1.5">
          {business.is_verified && (
            <span className="flex max-w-full items-center gap-1 break-words text-left text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#fffdf8]/95 backdrop-blur-sm text-[#7a1f2b] border border-[#e3d5bd]">
              <CheckCircle className="w-3 h-3" />Ellenőrzött
            </span>
          )}
          {business.is_local_favorite && (
            <span className="flex max-w-full items-center gap-1 break-words text-left text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#fffdf8]/95 backdrop-blur-sm text-[#7a1f2b] border border-[#e3d5bd]">
              <Heart className="w-3 h-3" />Szerkesztőségi kiemelés
            </span>
          )}
        </div>
        {business.is_available_today && (
          <span className="absolute top-3 right-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1 break-words text-left text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#fffdf8]/95 backdrop-blur-sm text-[#7a1f2b] border border-[#e3d5bd]">
            <Zap className="w-3 h-3" />Elérhetőnek jelölve
          </span>
        )}
        {/* Logo */}
        <div className="absolute -bottom-5 left-4">
          {business.logo_url && !logoErr ? (
            <img
              src={business.logo_url}
              alt={business.name}
              onError={() => setLogoErr(true)}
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
            <h3 className="font-semibold text-[#211d1a] leading-snug group-hover:text-[#7a1f2b] transition-colors break-words [overflow-wrap:anywhere]">
              {formatBusinessName(business.name)}
            </h3>
            {business.tagline && (
              <p className="text-xs text-[#6b5f52] mt-0.5 break-words [overflow-wrap:anywhere]">{business.tagline}</p>
            )}
            {business.description?.trim() && business.description.trim() !== business.tagline?.trim() && (
              <p className="line-clamp-2 whitespace-pre-line text-xs leading-relaxed text-[#6b5f52] mt-1 break-words [overflow-wrap:anywhere]">{business.description.trim()}</p>
            )}
          </div>
          <span className={`inline-flex max-w-full flex-wrap items-center gap-1 break-words px-2 py-0.5 rounded-lg border text-[10px] font-semibold ${typeColor}`}>
            <TypeIcon className="w-3 h-3" />
            {BUSINESS_TYPE_LABELS[business.business_type] ?? 'Vállalkozás'}
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#5c5145]">
          {business.location && (
            <span className="flex min-w-0 items-start gap-1">
              <MapPin className="w-3 h-3 mt-0.5 flex-shrink-0" />
              <span className="break-words [overflow-wrap:anywhere]">{formatPlaceName(business.location)}</span>
            </span>
          )}
          {business.avg_rating != null && business.avg_rating > 0 && (
            <span className="flex items-center gap-1 flex-shrink-0 text-[#8a5a00]">
              <Star className="w-3 h-3 fill-amber-400" />
              {Number(business.avg_rating).toFixed(1).replace('.', ',')}
              <span className="text-[#5c5145]">({business.review_count})</span>
            </span>
          )}
        </div>

        {(business.categories?.length ?? 0) > 0 && (
          <div className="flex gap-1 flex-wrap">
            {(business.categories ?? []).slice(0, 3).map((cat) => (
              <span key={cat} className="max-w-full break-words [overflow-wrap:anywhere] text-[10px] px-2 py-0.5 rounded-lg piac-pill text-[#6b5f52]">
                {cat}
              </span>
            ))}
            {(business.categories?.length ?? 0) > 3 && (
              <span className="text-[10px] px-2 py-0.5 rounded-lg piac-pill text-[#5c5145]">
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
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [moreAvailable, setMoreAvailable] = useState(false);
  const [fetchedCount, setFetchedCount] = useState(0);
  const [typeCounts, setTypeCounts] = useState<Partial<Record<BusinessType, number>>>({});
  const [allCount, setAllCount] = useState<number | null>(null);
  const [allCountError, setAllCountError] = useState(false);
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
  // 'unknown'/'error' esetén nem mutatunk „Regisztrálj” gombot: lehet,
  // hogy már van vállalkozása, csak a lekérdezés hibázott.
  const [myBusinessState, setMyBusinessState] = useState<'unknown' | 'loading' | 'none' | 'has' | 'error'>('unknown');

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
    else { setMyBusiness(null); setMyBusinessState('none'); }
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
      else { setLoadError(true); setBusinesses([]); setFetchedCount(0); setTotalCount(null); setMoreAvailable(false); }
      setLoading(false); setLoadingMore(false);
      return;
    }
    let rows = result.data as unknown as LocalBusiness[];
    const rawCount = rows.length;
    if (result.minimal) {
      // Minimal szinten nincs szerveroldali szűrő: kliensen zárjuk ki az
      // inaktív/szűrőnek nem megfelelő sort, amennyire az oszlopok engedik.
      rows = rows.filter((b) =>
        b.is_active !== false && b.is_approved !== false
        && (typeFilter === 'all' || b.business_type === typeFilter)
        && (!term || `${b.name ?? ''} ${b.location ?? ''}`.toLowerCase().includes(term.toLowerCase())));
    }
    rows = rows.filter((b) => b.is_active !== false && b.is_approved !== false);
    setLoadError(false);
    // Minimal fokozaton a count a szűretlen táblára vonatkozik, ezért nem
    // mutatjuk összesenként; lapozni a nyers oldalméret alapján lehet.
    setTotalCount(result.minimal ? null : (result.count ?? null));
    setMoreAvailable(result.minimal || result.count == null
      ? rawCount === PAGE_SIZE
      : offset + rawCount < result.count);
    setFetchedCount(offset + rawCount);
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
    const total = await countPublicBusinesses();
    setAllCount(total);
    setAllCountError(total === null);
  }

  async function fetchMyBusiness() {
    if (!user) return;
    // Több saját vállalkozásnál a maybeSingle() hibázna és a fejléc
    // tévesen "Regisztrálj" gombot mutatna; a legfrissebbet vesszük.
    // Hiba esetén sem mutatunk regisztrációs gombot, hanem újrapróbálást.
    setMyBusinessState('loading');
    try {
      const { data, error } = await supabase
        .from('local_businesses')
        .select(businessColumns(true))
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) { setMyBusinessState('error'); return; }
      const mine = (data?.[0] as unknown as LocalBusiness | undefined) ?? null;
      setMyBusiness(mine);
      setMyBusinessState(mine ? 'has' : 'none');
    } catch {
      setMyBusinessState('error');
    }
  }
  fetchMyBusinessRef.current = fetchMyBusiness;

  const filtered = businesses;
  const hasMore = totalCount != null ? hasMorePages(fetchedCount, totalCount) : moreAvailable;

  const hasFilters = typeFilter !== 'all' || availableOnly || verifiedOnly || search;

  return (
    <div className="space-y-6">
      <WorldZonePageHeader
        zoneId="business"
        title="Helyi vállalkozások"
        subtitle="Helyi szolgáltatók, kézművesek és vállalkozások"
        meta={[{ label: 'vállalkozás', value: allCount ?? (allCountError ? 'nem elérhető' : '…') }]}
        showLiveCount={false}
        actions={
          myBusiness ? (
            <button
              onClick={() => navigate('/vallalkozasom')}
              className="piac-pill-active text-white min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all flex items-center gap-2 whitespace-nowrap"
            >
              <Store className="w-4 h-4" />
              Vállalkozásom
            </button>
          ) : user && (myBusinessState === 'error' || myBusinessState === 'loading' || myBusinessState === 'unknown') ? (
            <button
              type="button" disabled={myBusinessState !== 'error'}
              onClick={() => void fetchMyBusiness()}
              className="piac-pill min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium transition-all flex items-center gap-2 whitespace-nowrap disabled:opacity-70"
            >
              <Store className="w-4 h-4" />
              {myBusinessState === 'error' ? 'Vállalkozásom újra ellenőrzése' : 'Vállalkozásom ellenőrzése…'}
            </button>
          ) : (
            <button
              onClick={() => navigate('/vallalkozas-regisztracio')}
              className="piac-pill-active text-white min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all flex items-center gap-2 whitespace-nowrap"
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
          <ListSearchField value={search} onChange={setSearch} className="flex-1"
            placeholder="Keresés…" ariaLabel="Keresés a vállalkozások között" />
          <button
            type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}
            className={`h-12 min-h-[44px] shrink-0 self-start px-4 py-3 rounded-2xl text-sm font-medium flex items-center gap-2 transition-all ${showFilters || availableOnly || verifiedOnly ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}
          >
            <SlidersHorizontal className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>Szűrők</span>
          </button>
          <div className="flex rounded-2xl overflow-hidden piac-pill" role="group" aria-label="Nézet váltása">
            <button type="button" aria-label="Rács nézet" aria-pressed={viewMode === 'grid'} onClick={() => setViewMode('grid')} className={`flex min-h-[44px] min-w-[44px] items-center justify-center px-3.5 py-3 transition-colors ${viewMode === 'grid' ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#6b5f52]'}`}><GridIcon className="h-5 w-5" aria-hidden="true" /></button>
            <button type="button" aria-label="Térkép nézet" aria-pressed={viewMode === 'map'} onClick={() => setViewMode('map')} className={`flex min-h-[44px] min-w-[44px] items-center justify-center px-3.5 py-3 transition-colors ${viewMode === 'map' ? 'text-[#7a1f2b] bg-[#7a1f2b]/10' : 'text-[#6b5f52]'}`}><MapIcon className="h-5 w-5" aria-hidden="true" /></button>
          </div>
        </div>

        {/* Type filter pills */}
        <div className="flex gap-2 overflow-x-auto pb-1 pr-10 [mask-image:linear-gradient(to_right,black_92%,transparent)] no-scrollbar">
          <button
            type="button" aria-pressed={typeFilter === 'all'}
            onClick={() => setTypeFilter('all')}
            className={`flex-shrink-0 min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${typeFilter === 'all' ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}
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
                className={`flex-shrink-0 min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium transition-all flex items-center gap-1.5 ${typeFilter === t ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}
              >
                <Icon className="w-3.5 h-3.5" />{BUSINESS_TYPE_LABELS[t]}{(typeCounts[t] ?? 0) > 0 && <span className="opacity-60">({typeCounts[t]})</span>}
              </button>
            );
          })}
        </div>

        {/* Advanced filters */}
        {showFilters && (
          <div className="piac-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-[#211d1a]">Szűrők</p>
              <button onClick={() => { setAvailableOnly(false); setVerifiedOnly(false); }} className="min-h-[44px] px-2 text-xs text-[#5c5145] hover:text-[#211d1a] flex items-center gap-1">
                <X className="w-3 h-3" />Törlés
              </button>
            </div>
            <div className="flex gap-3 flex-wrap">
              <button type="button" aria-label="Csak elérhető vállalkozások" aria-pressed={availableOnly} onClick={() => setAvailableOnly(!availableOnly)}
                className="flex min-h-[44px] items-center gap-2.5 select-none text-left">
                <span className={`w-10 h-5 rounded-full transition-all relative flex-shrink-0 ${availableOnly ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${availableOnly ? 'left-5' : 'left-0.5'}`} />
                </span>
                <span className="text-sm text-[#211d1a] flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-[#7a1f2b]" />Elérhetőnek jelölve
                </span>
              </button>
              <button type="button" aria-label="Csak ellenőrzött vállalkozások" aria-pressed={verifiedOnly} onClick={() => setVerifiedOnly(!verifiedOnly)}
                className="flex min-h-[44px] items-center gap-2.5 select-none text-left">
                <span className={`w-10 h-5 rounded-full transition-all relative flex-shrink-0 ${verifiedOnly ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${verifiedOnly ? 'left-5' : 'left-0.5'}`} />
                </span>
                <span className="text-sm text-[#211d1a] flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 text-[#7a1f2b]" />Csak ellenőrzöttek
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Results ── */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-[#6b5f52]">
          {loading ? (
            <>Vállalkozások betöltése…</>
          ) : loadError ? (
            !hasFilters && allCount !== null
              ? <><span className="text-[#211d1a] font-semibold">{allCount}</span> vállalkozás (a lista most nem tölthető be)</>
              : <>A vállalkozások száma most nem ellenőrizhető</>
          ) : totalCount == null ? (
            <>Betöltve: <span className="text-[#211d1a] font-semibold">{filtered.length}</span> vállalkozás{hasMore ? ' (lehet még további)' : ''}</>
          ) : hasMore ? (
            <>Első <span className="text-[#211d1a] font-semibold">{filtered.length}</span> vállalkozás (összesen {totalCount})</>
          ) : (
            <><span className="text-[#211d1a] font-semibold">{totalCount}</span> vállalkozás</>
          )}
        </p>
        {hasFilters && (
          <button
            onClick={() => { setSearch(''); setTypeFilter('all'); setAvailableOnly(false); setVerifiedOnly(false); }}
            className="min-h-[44px] px-2 text-xs text-[#6b5f52] hover:text-[#211d1a] flex items-center gap-1 transition-colors"
          >
            <X className="w-3 h-3" />Szűrők törlése
          </button>
        )}
      </div>

      {loadError && !loading ? (
        <div role="alert" className="text-center py-16 piac-card rounded-3xl px-4">
          <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
          <p className="text-lg font-medium">A vállalkozások betöltése nem sikerült.</p>
          <p className="text-sm mt-1 text-[#6b5f52]">Ez betöltési hiba, nem azt jelenti, hogy nincs vállalkozás.</p>
          <button type="button" onClick={() => { void fetchBusinesses(0); void fetchTypeCounts(); }} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
        </div>
      ) : loading ? (
        <div role="status" aria-label="Vállalkozások betöltése" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="piac-card rounded-3xl h-60 animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-20 piac-card rounded-3xl space-y-4">
          <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
          <div>
            <p className="text-[#6b5f52] font-medium">Nincs vállalkozás ezzel a szűréssel</p>
            <p className="text-[#5c5145] text-sm mt-1">Próbáld lazítani a szűrőket: másik típusban vagy közelben lehet szakember.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 px-4">
            {(search || typeFilter !== 'all' || availableOnly || verifiedOnly) && (
              <button type="button" onClick={() => { setSearch(''); setTypeFilter('all'); setAvailableOnly(false); setVerifiedOnly(false); }} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
                Szűrők törlése – minden vállalkozás
              </button>
            )}
            <button
              onClick={() => navigate(user ? '/vallalkozas-regisztracio' : '/register')}
              className="piac-pill-active text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all inline-flex min-h-[44px] items-center gap-2"
            >
              <PlusCircle className="w-4 h-4" />{user ? 'Regisztrálj elsőként' : 'Vállalkozóként regisztrálok'}
            </button>
            <button type="button" onClick={() => navigate('/producers')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
              Termelők böngészése
            </button>
            <button type="button" onClick={() => navigate('/search')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
              Hirdetések
            </button>
            {hasMore && (
              <button type="button" disabled={loadingMore} onClick={() => fetchBusinesses(fetchedCount)} className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white disabled:opacity-60">
                {loadingMore ? 'Betöltés…' : 'További vállalkozások betöltése'}
              </button>
            )}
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
                subtitle: `${st.name}${b.is_available_today ? ' · Elérhetőnek jelölve' : ''}${b.avg_rating ? ` · ★ ${Number(b.avg_rating).toFixed(1).replace('.', ',')}` : ''}` }];
            });
            if (!points.length) return <p className="text-sm text-[#6b5f52]">A betöltött vállalkozásokhoz még nincs térképre tehető település.</p>;
            // Illesztés a betöltött pontokra: középpont a pontok átlaga,
            // sugár a legtávolabbi pont távolsága (a térkép zoomja ehhez
            // igazodik). A kör nem a felhasználó helyzetét jelöli.
            const center = {
              lat: points.reduce((sum, pt) => sum + pt.lat, 0) / points.length,
              lng: points.reduce((sum, pt) => sum + pt.lng, 0) / points.length,
            };
            const spreadKm = Math.max(5, ...points.map((pt) => {
              const dLat = (pt.lat - center.lat) * 111.32;
              const dLng = (pt.lng - center.lng) * 111.32 * Math.cos((center.lat * Math.PI) / 180);
              return Math.sqrt(dLat * dLat + dLng * dLng);
            }));
            return (
              <div className="space-y-2">
                <RealMap points={points} center={center} radiusKm={spreadKm} onOpen={(pt) => {
                  const b = filtered.find((x) => x.id === pt.id);
                  if (b) navigate(`/helyi-vallalkozasok/${b.slug || b.id}`);
                }} />
                <p className="text-xs text-[#6b5f52]">Településszintű jelölők, pontos címet nem mutatunk. Csak a már betöltött oldal vállalkozásai látszanak a térképen ({points.length} jelölő{hasMore ? '; a továbbiakhoz tölts be több vállalkozást lentebb' : ''}). A szaggatott kör a betöltött jelölők területét mutatja, nem a helyzetedet.</p>
              </div>
            );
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
              <button type="button" disabled={loadingMore} onClick={() => fetchBusinesses(fetchedCount)} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                {loadingMore ? 'Betöltés…' : totalCount != null ? `További vállalkozások (${remainingCount(fetchedCount, totalCount)} maradt)` : 'További vállalkozások'}
              </button>
            </div>
          )}
        </>
      )}

      {/* ── CTA if not registered ── */}
      {!loading && !myBusiness && myBusinessState === 'none' && user && filtered.length > 0 && (
        <div className="piac-card rounded-3xl p-6 text-center space-y-3 border border-[#7a1f2b]/10">
          <p className="text-[#211d1a] font-medium">Te is helyi vállalkozó vagy?</p>
          <p className="text-[#6b5f52] text-sm">Regisztrálj és jelenj meg a helyi közösség előtt!</p>
          <button
            onClick={() => navigate('/vallalkozas-regisztracio')}
            className="piac-pill-active text-white min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all inline-flex items-center gap-2"
          >
            <PlusCircle className="w-4 h-4" />Vállalkozás regisztrálása
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
