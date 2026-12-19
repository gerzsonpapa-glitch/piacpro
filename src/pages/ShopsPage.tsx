import { useEffect, useRef, useState } from 'react';
import { appendUniqueById, hasMorePages, ilikeOrFilter, pageRange, remainingCount } from '../lib/pagination';
import { supabase } from '../lib/supabase';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import type { Shop } from '../lib/types';
import { Store, Search, MapPin, ShieldCheck, Package, Tag, Plus } from 'lucide-react';
import { formatRelativeTime } from '../lib/utils';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import { runResilient, CORE_SHOP_COLUMNS, MINIMAL_SHOP_COLUMNS } from '../lib/resilientQuery';

const CAT_LABELS: Record<string, string> = {
  electronics: 'Elektronika', fashion: 'Ruha / Divat', food: 'Élelmiszer',
  sport: 'Sport', furniture: 'Bútor / Lakás', books: 'Könyv / Zene',
  vehicles: 'Jármű', kids: 'Gyerek', pets: 'Állatok',
  beauty: 'Szépség / Egészség', services: 'Szolgáltatás', other: 'Egyéb',
};

// Szerveroldali lapozás: oldalanként PAGE_SIZE bolt + exact count,
// keresés/kategória szerveren. A termékszám csak a betöltött oldal
// boltjaihoz jön, korlátozott sorral (shop_id oszlop).
const PAGE_SIZE = 48;
const PRODUCT_COUNT_ROW_CAP = 5000;

const CATS = [
  { value: '', label: 'Összes' },
  ...Object.entries(CAT_LABELS).map(([value, label]) => ({ value, label })),
];

function ShopCard({ shop }: { shop: Shop }) {
  const { navigate } = useRouter();

  return (
    <div className="group text-left w-full glass-bubble rounded-3xl overflow-hidden transition-all duration-300 border border-transparent hover:border-[#0e6b4f]/20 flex flex-col">
      <button type="button" onClick={() => navigate(`/shops/${shop.slug}`)} className="text-left w-full">
      {/* Image / Banner — same ratio as ListingCard */}
      <div className="relative aspect-[4/3] overflow-hidden bg-zinc-900">
        {shop.banner_url ? (
          <img
            src={shop.banner_url}
            alt={shop.name}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900">
            <Store className="w-12 h-12 text-zinc-700" />
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/60 to-transparent pointer-events-none" />

        {/* Logo badge bottom-left */}
        <div className="absolute bottom-3 left-3 w-11 h-11 rounded-xl border-2 border-zinc-700 bg-zinc-800 overflow-hidden flex items-center justify-center shadow-lg">
          {shop.logo_url
            ? <img src={shop.logo_url} alt="" className="w-full h-full object-cover" />
            : <Store className="w-5 h-5 text-[#35a37c]" />
          }
        </div>

        {/* Verified badge top-right */}
        {shop.is_verified && (
          <span className="absolute top-2.5 right-2.5 flex items-center gap-1 glass-strong px-2 py-1 rounded-lg text-[10px] font-semibold text-[#d4af37]">
            <ShieldCheck className="w-3 h-3" />Hitelesített
          </span>
        )}

        {/* Category top-left */}
        <span className="absolute top-2.5 left-2.5 glass-strong px-2 py-1 rounded-lg text-[10px] font-medium text-zinc-400 flex items-center gap-1">
          <Tag className="w-2.5 h-2.5" />{CAT_LABELS[shop.category] ?? shop.category}
        </span>
      </div>

      {/* Info */}
      <div className="p-4">
        <h3 className="font-semibold text-zinc-100 truncate group-hover:text-[#d4af37] transition-colors">
          {shop.name}
        </h3>
        {shop.description && (
          <p className="text-xs text-zinc-500 mt-1 leading-relaxed line-clamp-2">{shop.description}</p>
        )}
        <div className="flex items-center justify-between mt-2 text-zinc-500 text-xs">
          <span className="flex items-center gap-1 truncate">
            {shop.location
              ? <><MapPin className="w-3 h-3 flex-shrink-0" />{shop.location}</>
              : <><Package className="w-3 h-3 flex-shrink-0" />{shop.product_count ?? 0} termék</>
            }
          </span>
          <span className="flex-shrink-0">{formatRelativeTime(shop.created_at)}</span>
        </div>
      </div>
      </button>
      <div className="px-4 pb-4">
        <button
          type="button"
          onClick={() => navigate(`/shops/${shop.slug}`)}
          className="w-full py-2 rounded-xl glass-bubble text-zinc-300 text-xs font-medium hover:text-[#35a37c] transition-colors flex items-center justify-center gap-1.5"
        >
          <Store className="w-3.5 h-3.5" /> Bolt megnyitása
        </button>
      </div>
    </div>
  );
}

export default function ShopsPage() {
  useSEO(SEO_PAGES.shops);
  const { navigate } = useRouter();
  const { user, profile } = useAuth();
  const [shops, setShops] = useState<Shop[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [fetchedCount, setFetchedCount] = useState(0);
  const [allCount, setAllCount] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const requestSeq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => fetchShops(0), search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category]);

  useEffect(() => {
    supabase.from('shops').select('id', { count: 'exact', head: true }).eq('is_active', true)
      .then(({ count, error }) => { if (!error) setAllCount(count ?? 0); });
  }, []);

  /** offset=0: első oldal (szűrőváltás); offset>0: következő oldal hozzáfűzése. */
  async function fetchShops(offset = 0) {
    const seq = ++requestSeq.current;
    const append = offset > 0;
    if (append) { setLoadingMore(true); setLoadMoreError(false); }
    else setLoading(true);
    const { from, to } = pageRange(offset, PAGE_SIZE);
    const { data, error, count } = await runResilient((select, _core, minimal) => {
      let query = supabase.from('shops')
        .select(select, minimal ? undefined : { count: 'exact' })
        .eq('is_active', true);
      const searchFilter = ilikeOrFilter(['name', 'description'], search);
      if (searchFilter) query = query.or(searchFilter);
      if (category && !minimal) query = query.eq('category', category);
      return query.order('created_at', { ascending: false })
        .order('id', { ascending: true }).range(from, to);
    }, `${CORE_SHOP_COLUMNS},contact_email,contact_phone`, CORE_SHOP_COLUMNS, MINIMAL_SHOP_COLUMNS);
    if (seq !== requestSeq.current) return; // elavult válasz
    if (error || !data) {
      if (append) setLoadMoreError(true);
      else { setLoadError(true); setShops([]); setTotalCount(0); setFetchedCount(0); }
      setLoading(false); setLoadingMore(false);
      return;
    }

    // Termékszám csak ehhez az oldalhoz, korlátozott sorral.
    const ids = (data as unknown as Shop[]).map((shop) => shop.id);
    const countMap: Record<string, number> = {};
    if (ids.length) {
      const { data: counts } = await supabase
        .from('shop_products')
        .select('shop_id')
        .in('shop_id', ids)
        .eq('is_active', true)
        .limit(PRODUCT_COUNT_ROW_CAP);
      (counts ?? []).forEach((r) => { countMap[r.shop_id] = (countMap[r.shop_id] ?? 0) + 1; });
    }
    if (seq !== requestSeq.current) return;
    const rows = (data as unknown as Shop[]).map((shop) => ({ ...shop, product_count: countMap[shop.id] ?? 0 }));
    setLoadError(false);
    setTotalCount(count ?? offset + rows.length);
    setFetchedCount(offset + rows.length);
    setShops((prev) => (append ? appendUniqueById(prev, rows) : rows));
    setLoading(false); setLoadingMore(false);
  }

  const filtered = shops;
  const hasMore = hasMorePages(fetchedCount, totalCount);

  const canOpenShop = user && (profile?.is_shop_owner || profile?.is_admin);

  return (
    <div className="space-y-6">

      <WorldZonePageHeader
        zoneId="business"
        title="Boltok"
        meta={[{ label: 'bolt', value: allCount ?? '…' }]}
        showLiveCount={false}
        actions={
          <>
            {canOpenShop && (
              <button
                onClick={() => navigate('/my-shop')}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm transition-all hover:scale-[1.03]"
                style={{ background: 'linear-gradient(135deg, #c49a3a, #c49a3a)', color: '#07130f' }}
              >
                <Store className="w-4 h-4" />
                Saját boltom
              </button>
            )}
            {user && !canOpenShop && (
              <button
                type="button"
                onClick={() => navigate('/my-shop')}
                title="Bolt nyitásához adminisztrátori jóváhagyás szükséges"
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm opacity-70 text-zinc-400"
                style={{ background: 'rgba(13,27,42,0.7)', border: '1px solid rgba(255,255,255,0.1)' }}
              >
                <Plus className="w-4 h-4" />
                Bolt nyitása
              </button>
            )}
          </>
        }
      />

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Bolt keresése..." aria-label="Keresés a boltok között"
          className="w-full pl-11 pr-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm"
        />
      </div>

      {/* Category pills */}
      <div className="flex flex-wrap gap-1.5">
        {CATS.map(({ value, label }) => (
          <button
            key={value}
            onClick={() => setCategory(category === value ? '' : value)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${category === value ? 'bg-[#0e6b4f]/15 border border-[#0e6b4f]/30 text-[#d4af37]' : 'glass-pill text-zinc-400 hover:text-zinc-200'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="glass-bubble rounded-3xl overflow-hidden animate-pulse">
              <div className="aspect-[4/3] bg-white/5" />
              <div className="p-4 space-y-2">
                <div className="h-4 bg-white/5 rounded w-2/3" />
                <div className="h-3 bg-white/5 rounded w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : loadError ? (
        <div role="alert" className="text-center py-20 glass rounded-3xl px-4">
          <Store className="w-10 h-10 text-zinc-700 mx-auto mb-3" />
          <p className="text-zinc-400 font-medium">A boltok betöltése nem sikerült.</p>
          <p className="text-zinc-600 text-sm mt-1">Ez betöltési hiba, nem azt jelenti, hogy nincs bolt.</p>
          <button type="button" onClick={() => fetchShops(0)} className="mt-4 rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
        </div>
      ) : filtered.length > 0 ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {filtered.map((shop) => (
              <ShopCard key={shop.id} shop={shop} />
            ))}
          </div>
          {loadMoreError && (
            <p role="alert" className="text-center text-sm text-[#7a1f2b]">A további boltok betöltése nem sikerült — próbáld újra a gombbal.</p>
          )}
          {hasMore && (
            <div className="text-center">
              <button type="button" disabled={loadingMore} onClick={() => fetchShops(fetchedCount)} className="rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                {loadingMore ? 'Betöltés…' : `További boltok (${remainingCount(fetchedCount, totalCount)} maradt)`}
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="text-center py-20 glass rounded-3xl">
          <Store className="w-10 h-10 text-zinc-700 mx-auto mb-3" />
          <p className="text-zinc-500">{search || category ? 'Nincs találat' : 'Még nincsenek boltok'}</p>
          {(search || category) && (
            <button onClick={() => { setSearch(''); setCategory(''); }} className="mt-3 text-sm text-[#35a37c] hover:text-[#d4af37]">
              Szűrők törlése
            </button>
          )}
        </div>
      )}
    </div>
  );
}
