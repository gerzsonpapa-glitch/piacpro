import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { PUBLIC_LISTING_COLUMNS } from '../lib/listingColumns';
import { useAuth } from '../contexts/AuthContext';
import type { Listing } from '../lib/types';
import ListingCard from '../components/ListingCard';
import { Search } from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import PiacLogo from '../components/PiacLogo';

// Szerveroldali lapozás a favorites táblán: oldalanként PAGE_SIZE
// mentés töltődik range()-dzsel, a hozzájuk tartozó hirdetésekkel.
// Korábban az összes kedvenc + az összes hirdetés-ID egyetlen
// lekérdezésben ment, amit a PostgREST sorkorlátja némán levághatott.
const PAGE_SIZE = 48;

export default function FavoritesPage() {
  useSEO(SEO_PAGES.favorites);
  const { user, loading: authLoading } = useAuth();
  const { navigate } = useRouter();
  const [error, setError] = useState('');
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  // Eddig betöltött kedvenc-sorok száma (a törölt/nem elérhető
  // hirdetések sorai is beleszámítanak, különben a lapozás elakadna).
  const [fetchedCount, setFetchedCount] = useState(0);
  const [failedOffset, setFailedOffset] = useState<number | null>(null);
  const requestRef = useRef(0);

  useEffect(() => {
    if (authLoading) return;
    if (user) fetchFavorites(0);
    else { requestRef.current += 1; setListings([]); setTotalCount(0); setFetchedCount(0); setLoading(false); }
  }, [user?.id, authLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasMore = fetchedCount < totalCount;

  /** offset=0: első oldal; offset>0: következő oldal hozzáfűzése. */
  async function fetchFavorites(offset = 0) {
    const requestId = ++requestRef.current;
    const append = offset > 0;
    if (append) setLoadingMore(true); else setLoading(true);
    setError(''); setFailedOffset(null);
    try {
      const { data: favs, error: favError, count } = await supabase
        .from('favorites').select('listing_id, created_at', { count: 'exact' })
        .eq('user_id', user!.id)
        .order('created_at', { ascending: false })
        // Másodlagos rendezés: azonos mentési időnél se duplikálódjon
        // vagy maradjon ki sor két oldal között.
        .order('listing_id', { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      if (requestId !== requestRef.current) return;
      if (favError) { setFailedOffset(offset); setError('A kedvencek betöltése nem sikerült. Kérjük, próbáld újra.'); setLoading(false); setLoadingMore(false); return; }
      const favRows = favs || [];
      setTotalCount(count ?? offset + favRows.length);
      setFetchedCount(offset + favRows.length);
      const ids = [...new Set((favRows as { listing_id: string }[]).map((f) => f.listing_id).filter(Boolean))];
      if (!ids.length) {
        if (!append) setListings([]);
        setLoading(false); setLoadingMore(false);
        return;
      }
      const { data: rows, error: listingError } = await supabase.from('listings').select(`${PUBLIC_LISTING_COLUMNS}, seller:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at)`).in('id', ids).neq('status','deleted');
      if (requestId !== requestRef.current) return;
      if (listingError) { setFailedOffset(offset); setError('A mentett hirdetések betöltése nem sikerült.'); setLoading(false); setLoadingMore(false); return; }
      const byId = new Map(((rows || []) as unknown as Listing[]).map((l) => [l.id, l]));
      const page = ids.map((id) => byId.get(id)).filter((l): l is Listing => Boolean(l)).map((l) => ({ ...l, is_favorited: true }));
      setListings((prev) => {
        if (!append) return page;
        const seen = new Set(prev.map((l) => l.id));
        return [...prev, ...page.filter((l: Listing) => !seen.has(l.id))];
      });
      setLoading(false); setLoadingMore(false);
    } catch {
      if (requestId !== requestRef.current) return;
      // Hálózati hiba esetén se maradjon örökre a betöltő állapot.
      setFailedOffset(offset);
      setError('A kedvencek betöltése nem sikerült. Kérjük, próbáld újra.');
      setLoading(false); setLoadingMore(false);
    }
  }

  if (authLoading) return <div role="status" className="py-20 text-center text-[#6b5f52]">Betöltés…</div>;
  if (!user) {
    return (
      <div className="text-center py-20 px-4">
        <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <h1 className="font-serif text-2xl text-[#211d1a]">Jelentkezz be a kedvenceid megtekintéséhez</h1>
        <button type="button" onClick={() => navigate('/login?next=/favorites')} className="mt-5 min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Bejelentkezés</button>
      </div>
    );
  }

  return (
    <div className="piac-page-content max-w-[1440px] mx-auto px-3 sm:px-4 py-4 sm:py-6 space-y-6">
      <WorldZonePageHeader
        zoneId="marketplace"
        title="Kedvencek"
        subtitle="Mentett hirdetéseid egy helyen, köztük a már elkelt tételek is"
        count={totalCount}
        countLabel="mentett hirdetés"
        showLiveCount={false}
        compact
      />

      {error && <div role="alert" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">{error} <button type="button" onClick={() => fetchFavorites(failedOffset ?? 0)} className="inline-flex min-h-[44px] items-center px-2 font-bold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Újrapróbálás</button></div>}
      {loading ? (
        <div role="status" aria-label="Kedvencek betöltése" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} aria-hidden="true" className="overflow-hidden rounded-[18px] border border-[#e3d5bd] bg-[#fffdf8] animate-pulse">
              <div className="aspect-[16/10] bg-[#f3e7cf]" />
              <div className="p-4 space-y-3">
                <div className="h-4 bg-[#f3e7cf] rounded w-3/4" />
                <div className="h-6 bg-[#f3e7cf] rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : listings.length > 0 || hasMore ? (
        <>
          {listings.length > 0 && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {listings.map((listing, i) => (
                // A kártya egésze navigál; a kattintás egyben megtekintés.
                <div key={listing.id} className="min-w-0">
                  <ListingCard listing={listing} priority={i < 2} />
                </div>
              ))}
            </div>
          )}
          {listings.length === 0 && hasMore && (
            <p className="text-center text-sm text-[#6b5f52]">Az eddig betöltött mentések hirdetései már nem elérhetők — töltsd be a továbbiakat.</p>
          )}
          {hasMore && (
            <div className="text-center">
              <button type="button" onClick={() => fetchFavorites(fetchedCount)} disabled={loadingMore} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                {loadingMore ? 'Betöltés…' : `További kedvencek (${totalCount - fetchedCount} maradt)`}
              </button>
            </div>
          )}
        </>
      ) : totalCount > 0 ? (
        <div className="text-center py-16 sm:py-20 px-4 glass rounded-3xl">
          <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" className="h-16 w-16 rounded-2xl object-cover" /></div>
          <p className="font-serif text-2xl text-[#211d1a]">A mentett hirdetések már nem elérhetők</p>
          <p className="text-[#6b5f52] text-sm mt-1">A kedvenceid között szereplő hirdetéseket törölték vagy lezárták.</p>
          <button type="button" onClick={() => navigate('/search')} className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"><Search aria-hidden="true" className="h-4 w-4" />Hirdetések böngészése</button>
        </div>
      ) : error ? null : (
        <div className="text-center py-16 sm:py-20 px-4 glass rounded-3xl">
          <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" className="h-16 w-16 rounded-2xl object-cover" /></div>
          <p className="font-serif text-2xl text-[#211d1a]">Még nincs kedvenc hirdetésed</p>
          <p className="text-[#6b5f52] text-sm mt-1">Mentsd el azokat a hirdetéseket, amelyek tetszenek.</p>
          <button type="button" onClick={() => navigate('/search')} className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"><Search aria-hidden="true" className="h-4 w-4" />Hirdetések böngészése</button>
        </div>
      )}
    </div>
  );
}
