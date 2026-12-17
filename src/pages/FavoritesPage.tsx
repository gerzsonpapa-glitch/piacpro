import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import type { Listing } from '../lib/types';
import ListingCard from '../components/ListingCard';
import { Search } from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import PiacLogo from '../components/PiacLogo';

export default function FavoritesPage() {
  useSEO(SEO_PAGES.favorites);
  const { user, loading: authLoading } = useAuth();
  const { navigate } = useRouter();
  const [error, setError] = useState('');
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const requestRef = useRef(0);

  useEffect(() => {
    if (authLoading) return;
    if (user) fetchFavorites();
    else { requestRef.current += 1; setListings([]); setLoading(false); }
  }, [user?.id, authLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchFavorites() {
    const requestId = ++requestRef.current;
    setLoading(true); setError('');
    try {
    const { data: favs, error: favError } = await supabase
      .from('favorites').select('listing_id, created_at')
      .eq('user_id', user!.id).order('created_at', { ascending: false });
    if (requestId !== requestRef.current) return;
    if (favError) { setError('A kedvencek betöltése nem sikerült. Kérjük, próbáld újra.'); setLoading(false); return; }
    const ids = [...new Set((favs || []).map((f: any) => f.listing_id).filter(Boolean))];
    if (!ids.length) { setListings([]); setLoading(false); return; }
    const { data: rows, error: listingError } = await supabase.from('listings').select('*, seller:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at)').in('id', ids).neq('status','deleted');
    if (requestId !== requestRef.current) return;
    if (listingError) { setError('A mentett hirdetések betöltése nem sikerült.'); setLoading(false); return; }
    const byId = new Map((rows || []).map((l: any) => [l.id, l]));
    setListings(ids.map((id: string) => byId.get(id)).filter(Boolean).map((l: any) => ({ ...l, is_favorited: true })));
    setLoading(false);
    } catch {
      if (requestId !== requestRef.current) return;
      // Hálózati hiba esetén se maradjon örökre a betöltő állapot.
      setError('A kedvencek betöltése nem sikerült. Kérjük, próbáld újra.');
      setLoading(false);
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
        count={listings.length}
        countLabel="mentett hirdetés"
        showLiveCount={false}
        compact
      />

      {error && <div role="alert" className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">{error} <button type="button" onClick={fetchFavorites} className="inline-flex min-h-[44px] items-center px-2 font-bold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Újrapróbálás</button></div>}
      {error && !loading ? null : loading ? (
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
      ) : listings.length > 0 ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {listings.map((listing, i) => (
            <ListingCard key={listing.id} listing={listing} priority={i < 2} />
          ))}
        </div>
      ) : (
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
