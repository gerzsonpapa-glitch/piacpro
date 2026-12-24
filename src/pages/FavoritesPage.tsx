import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { PUBLIC_LISTING_COLUMNS } from '../lib/listingColumns';
import { useAuth } from '../contexts/AuthContext';
import type { Listing } from '../lib/types';
import ListingCard from '../components/ListingCard';
import { Folder, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useRouter } from '../lib/router';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import PiacLogo from '../components/PiacLogo';
import ContentMap, { MapAccessButton } from '../components/ContentMap';
import { runResilient, CORE_LISTING_COLUMNS, CORE_PROFILE_COLUMNS, MINIMAL_LISTING_COLUMNS } from '../lib/resilientQuery';
import FollowedFavoritesSection from '../components/profile/FollowedFavorites';

// Szerveroldali lapozás a favorites táblán: oldalanként PAGE_SIZE
// mentés töltődik range()-dzsel, a hozzájuk tartozó hirdetésekkel.
// Korábban az összes kedvenc + az összes hirdetés-ID egyetlen
// lekérdezésben ment, amit a PostgREST sorkorlátja némán levághatott.
const PAGE_SIZE = 48;
interface FavoriteFolder { id: string; name: string; }
type FolderFilter = 'all' | 'default' | string;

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
  const [folders, setFolders] = useState<FavoriteFolder[]>([]);
  const [foldersAvailable, setFoldersAvailable] = useState(true);
  const [folderFilter, setFolderFilter] = useState<FolderFilter>('all');
  const [folderMap, setFolderMap] = useState<Record<string, string | null>>({});
  const [newFolderName, setNewFolderName] = useState('');
  const [editingFolder, setEditingFolder] = useState<FavoriteFolder | null>(null);
  const [folderMessage, setFolderMessage] = useState('');
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<FavoriteFolder | null>(null);
  const [folderBusy, setFolderBusy] = useState(false);
  const [similar, setSimilar] = useState<Listing[]>([]);

  useEffect(() => {
    if (authLoading) return;
    if (user) { void fetchFolders(); fetchFavorites(0, 'all'); }
    else { requestRef.current += 1; setListings([]); setTotalCount(0); setFetchedCount(0); setLoading(false); }
  }, [user?.id, authLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const hasMore = fetchedCount < totalCount;

  async function fetchFolders() {
    if (!user) return;
    const { data, error } = await supabase.from('favorite_folders')
      .select('id,name').eq('user_id', user.id).order('created_at', { ascending: true });
    if (error) { setFoldersAvailable(false); setFolders([]); return; }
    setFoldersAvailable(true); setFolders((data || []) as FavoriteFolder[]);
  }

  async function createFolder() {
    if (!user || folderBusy) return;
    const name = newFolderName.trim().slice(0, 60);
    if (!name) { setFolderMessage('Adj nevet a mappának — üres névvel nem hozható létre.'); return; }
    setFolderBusy(true);
    try {
      const { data, error } = await supabase.from('favorite_folders')
        .insert({ user_id: user.id, name }).select('id,name').single();
      if (error) { setFolderMessage('A mappa létrehozása nem sikerült. Lehet, hogy ilyen nevű mappa már van, vagy az adatbázis-frissítés még nem futott le.'); return; }
      setFolders((prev) => [...prev, data as FavoriteFolder]); setNewFolderName(''); setFolderMessage('');
    } catch {
      setFolderMessage('A mappa létrehozása nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setFolderBusy(false);
    }
  }

  async function renameFolder() {
    if (!editingFolder || !user || folderBusy) return;
    const name = editingFolder.name.trim().slice(0, 60);
    if (!name) { setFolderMessage('Adj nevet a mappának — üres névvel nem menthető.'); return; }
    setFolderBusy(true);
    try {
      const { error } = await supabase.from('favorite_folders').update({ name })
        .eq('id', editingFolder.id).eq('user_id', user.id);
      if (error) { setFolderMessage('A mappa átnevezése nem sikerült.'); return; }
      setFolders((prev) => prev.map((f) => (f.id === editingFolder.id ? { ...f, name } : f)));
      setEditingFolder(null); setFolderMessage('');
    } catch {
      setFolderMessage('A mappa átnevezése nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setFolderBusy(false);
    }
  }

  async function deleteFolder(folder: FavoriteFolder) {
    if (!user || folderBusy) return;
    setFolderBusy(true);
    try {
      const { error } = await supabase.from('favorite_folders').delete()
        .eq('id', folder.id).eq('user_id', user.id);
      if (error) { setFolderMessage('A mappa törlése nem sikerült.'); return; }
      setFolders((prev) => prev.filter((f) => f.id !== folder.id));
      setFolderMap((prev) => Object.fromEntries(Object.entries(prev).map(([k, v]) => [k, v === folder.id ? null : v])));
      setConfirmDeleteFolder(null);
      if (folderFilter === folder.id) { setFolderFilter('all'); fetchFavorites(0, 'all'); }
      setFolderMessage('Mappa törölve, a kedvencek az Általános mappába kerültek.');
    } catch {
      setFolderMessage('A mappa törlése nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setFolderBusy(false);
    }
  }

  async function moveFavorite(listingId: string, folderId: string | null) {
    if (!user) return;
    const { error } = await supabase.from('favorites').update({ folder_id: folderId })
      .eq('user_id', user.id).eq('listing_id', listingId);
    if (error) { setFolderMessage('A mozgatás nem sikerült. Az adatbázis-frissítés után működik.'); return; }
    setFolderMap((prev) => ({ ...prev, [listingId]: folderId })); setFolderMessage('');
    if (folderFilter !== 'all') fetchFavorites(0, folderFilter);
  }

  function selectFolder(filter: FolderFilter) { setFolderFilter(filter); fetchFavorites(0, filter); }

  /** offset=0: első oldal; offset>0: következő oldal hozzáfűzése. */
  async function fetchFavorites(offset = 0, filter: FolderFilter = folderFilter) {
    const requestId = ++requestRef.current;
    const append = offset > 0;
    if (append) setLoadingMore(true); else setLoading(true);
    setError(''); setFailedOffset(null);
    try {
      const buildQuery = (withFolder: boolean) => {
        let q = supabase.from('favorites')
          .select(withFolder ? 'listing_id, created_at, folder_id' : 'listing_id, created_at', { count: 'exact' })
          .eq('user_id', user!.id);
        if (withFolder && filter === 'default') q = q.is('folder_id', null);
        else if (withFolder && filter !== 'all') q = q.eq('folder_id', filter);
        return q.order('created_at', { ascending: false })
          .order('listing_id', { ascending: true })
          .range(offset, offset + PAGE_SIZE - 1);
      };
      let { data: favs, error: favError, count } = await buildQuery(true);
      if (favError) {
        // SQL előtt folder_id még nincs: kedvencek mappák nélkül is működnek.
        setFoldersAvailable(false);
        ({ data: favs, error: favError, count } = await buildQuery(false));
      }
      if (requestId !== requestRef.current) return;
      if (favError) { setFailedOffset(offset); setError('A kedvencek betöltése nem sikerült. Kérjük, próbáld újra.'); if (!append) { setListings([]); setTotalCount(0); setFetchedCount(0); setSimilar([]); } setLoading(false); setLoadingMore(false); return; }
      const favRows = (favs || []) as unknown as Array<{ listing_id: string; folder_id?: string | null }>;
      setFolderMap((prev) => ({ ...(offset ? prev : {}), ...Object.fromEntries(favRows.map((f) => [f.listing_id, f.folder_id ?? null])) }));
      setTotalCount(count ?? offset + favRows.length);
      setFetchedCount(offset + favRows.length);
      const ids = [...new Set((favRows as { listing_id: string }[]).map((f) => f.listing_id).filter(Boolean))];
      if (!ids.length) {
        if (!append) setListings([]);
        setLoading(false); setLoadingMore(false);
        return;
      }
      const { data: rows, error: listingError } = await runResilient(
        (select) => supabase.from('listings').select(select).in('id', ids).neq('status', 'deleted'),
        `${PUBLIC_LISTING_COLUMNS}, seller:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,is_piacpro_owner,public_badge_role,created_at,updated_at)`,
        `${CORE_LISTING_COLUMNS}, seller:profiles(${CORE_PROFILE_COLUMNS})`,
        MINIMAL_LISTING_COLUMNS,
      );
      if (requestId !== requestRef.current) return;
      if (listingError) { setFailedOffset(offset); setError('A mentett hirdetések betöltése nem sikerült.'); if (!append) { setListings([]); setSimilar([]); } setLoading(false); setLoadingMore(false); return; }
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
      if (!append) { setListings([]); setTotalCount(0); setFetchedCount(0); setSimilar([]); }
      setLoading(false); setLoadingMore(false);
    }
  }

  useEffect(() => {
    const sold = listings.filter((l) => l.status === 'sold' || l.status === 'ended');
    if (!sold.length) { setSimilar([]); return; }
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('listings').select(PUBLIC_LISTING_COLUMNS)
        .eq('status', 'active').order('created_at', { ascending: false }).limit(80);
      if (cancelled || !data) return;
      const favIds = new Set(listings.map((l) => l.id));
      const scored = (data as unknown as Listing[]).filter((l) => !favIds.has(l.id)).map((l) => {
        let score = 0;
        for (const item of sold) {
          if (l.category_id && l.category_id === item.category_id) score += 3;
          if (l.settlement && item.settlement && l.settlement === item.settlement) score += 2;
          else if (l.location && item.location && l.location === item.location) score += 1;
          if (item.price > 0 && Math.abs(l.price - item.price) / item.price <= 0.35) score += 1;
        }
        return { l, score };
      }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 4).map((x) => x.l);
      setSimilar(scored);
    })();
    return () => { cancelled = true; };
  }, [listings]);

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
        subtitle="Mentett hirdetéseid, kedvenc termelőid és vállalkozóid egy helyen"
        count={totalCount}
        countLabel="mentett hirdetés"
        showLiveCount={false}
        compact
        actions={<MapAccessButton targetId="kedvencterkep" />}
      />

      <FollowedFavoritesSection userId={user.id} />

      <section aria-label="Kedvenc mappák" className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 font-bold text-[#211d1a]"><Folder className="h-4 w-4 text-[#7a1f2b]" aria-hidden="true" /> Mappák</span>
          {([['all', 'Összes'], ['default', 'Általános']] as const).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={folderFilter === value} onClick={() => selectFolder(value)}
              className={`min-h-[44px] rounded-full px-4 text-sm font-bold ${folderFilter === value ? 'bg-[#7a1f2b] text-white' : 'bg-[#f7f1e7] text-[#7a1f2b]'}`}>{label}</button>
          ))}
          {folders.map((folder) => (
            <span key={folder.id} className="flex max-w-full items-center gap-1">
              <button type="button" aria-pressed={folderFilter === folder.id} onClick={() => selectFolder(folder.id)}
                className={`min-h-[44px] min-w-0 rounded-full px-4 text-left text-sm font-bold [overflow-wrap:anywhere] ${folderFilter === folder.id ? 'bg-[#7a1f2b] text-white' : 'bg-[#f7f1e7] text-[#7a1f2b]'}`}>{folder.name}</button>
              <button type="button" aria-label={`${folder.name} mappa átnevezése`} onClick={() => { setEditingFolder(folder); setConfirmDeleteFolder(null); }} className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#7a1f2b]"><Pencil className="h-4 w-4" aria-hidden="true" /></button>
              <button type="button" aria-label={`${folder.name} mappa törlése`} onClick={() => { setConfirmDeleteFolder(folder); setEditingFolder(null); }} className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#7a1f2b]"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            </span>
          ))}
        </div>
        {confirmDeleteFolder && (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl px-4 py-3 text-sm" style={{ background: '#fbeaea', border: '1px solid #e5b8be', color: '#7a1f2b' }}>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              Biztosan törlöd a(z) „{confirmDeleteFolder.name}” mappát? A benne lévő kedvencek nem törlődnek, az Általános mappába kerülnek.
            </span>
            <button type="button" disabled={folderBusy} onClick={() => void deleteFolder(confirmDeleteFolder)}
              className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 font-bold text-white disabled:opacity-50">
              {folderBusy ? 'Törlés…' : 'Igen, törlöm'}
            </button>
            <button type="button" disabled={folderBusy} onClick={() => setConfirmDeleteFolder(null)}
              className="min-h-[44px] rounded-full px-4 font-bold text-[#7a1f2b] underline disabled:opacity-50">Mégsem</button>
          </div>
        )}
        {editingFolder ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <input aria-label="Mappa új neve" value={editingFolder.name} maxLength={60} disabled={folderBusy}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void renameFolder(); } }}
              onChange={(e) => setEditingFolder({ ...editingFolder, name: e.target.value })}
              className="min-h-[44px] flex-1 rounded-xl border border-[#e3d5bd] px-3" />
            <button type="button" disabled={folderBusy} onClick={() => void renameFolder()} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 font-bold text-white disabled:opacity-50">{folderBusy ? 'Mentés…' : 'Átnevezés'}</button>
            <button type="button" disabled={folderBusy} onClick={() => setEditingFolder(null)} className="min-h-[44px] rounded-full px-4 font-bold text-[#7a1f2b] underline disabled:opacity-50">Mégse</button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <input aria-label="Új mappa neve" placeholder="Például Otthon, Autó, Ajándék" value={newFolderName} maxLength={60} disabled={folderBusy}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void createFolder(); } }}
              onChange={(e) => setNewFolderName(e.target.value)}
              className="min-h-[44px] min-w-[220px] flex-1 rounded-xl border border-[#e3d5bd] px-3" />
            <button type="button" onClick={() => void createFolder()} disabled={folderBusy}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#7a1f2b] px-4 font-bold text-white disabled:opacity-50"><Plus className="h-4 w-4" aria-hidden="true" /> {folderBusy ? 'Létrehozás…' : 'Új mappa'}</button>
          </div>
        )}
        {!foldersAvailable && <p className="mt-2 text-sm text-[#6b5f52]">A mappák az adatbázis-frissítés lefutása után aktiválódnak, a kedvenceid addig is elérhetők.</p>}
        {folderMessage && <p role="alert" className="mt-2 text-sm font-medium text-[#5f1620] [overflow-wrap:anywhere]">{folderMessage}</p>}
      </section>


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
                  {(listing.status === 'sold' || listing.status === 'ended') && (
                    <p className="mb-2 rounded-full bg-[#211d1a] px-3 py-1 text-center text-xs font-bold uppercase tracking-wide text-white">Elkelt</p>
                  )}
                  <ListingCard listing={listing} priority={i < 2} />
                  <label className="mt-2 block text-xs font-semibold text-[#6b5f52]">Mappa
                    <select aria-label={`${listing.title} mozgatása mappába`} value={folderMap[listing.id] ?? 'default'}
                      onChange={(e) => void moveFavorite(listing.id, e.target.value === 'default' ? null : e.target.value)}
                      className="mt-1 min-h-[44px] w-full rounded-xl border border-[#e3d5bd] bg-[#fffdf8] px-2 text-sm text-[#211d1a]">
                      <option value="default">Általános</option>
                      {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select></label>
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
        <div className="piac-empty-compact text-center px-4 piac-card rounded-3xl">
          <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" className="h-16 w-16 rounded-2xl object-cover" /></div>
          <p className="font-serif text-2xl text-[#211d1a]">A mentett hirdetések már nem elérhetők</p>
          <p className="text-[#6b5f52] text-sm mt-1">A kedvenceid között szereplő hirdetéseket törölték vagy lezárták.</p>
          <button type="button" onClick={() => navigate('/search')} className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"><Search aria-hidden="true" className="h-4 w-4" />Hirdetések böngészése</button>
        </div>
      ) : error ? null : (
        <div className="piac-empty-compact text-center px-4 piac-card rounded-3xl">
          <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" className="h-16 w-16 rounded-2xl object-cover" /></div>
          <p className="font-serif text-2xl text-[#211d1a] [overflow-wrap:anywhere]">
            {folderFilter === 'all'
              ? 'Még nincs kedvenc hirdetésed'
              : `Ez a mappa még üres${folderFilter === 'default' ? ' (Általános)' : folders.find((f) => f.id === folderFilter) ? `: „${folders.find((f) => f.id === folderFilter)!.name}”` : ''}`}
          </p>
          <p className="text-[#6b5f52] text-sm mt-1">
            {folderFilter === 'all'
              ? 'Mentsd el azokat a hirdetéseket, amelyek tetszenek.'
              : 'Ebben a mappában még nincs mentett hirdetés. A kedvenceidnél a „Mappa” választóval mozgathatsz ide hirdetést, vagy nézd meg az Összes mappát.'}
          </p>
          <button type="button" onClick={() => navigate('/search')} className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"><Search aria-hidden="true" className="h-4 w-4" />Hirdetések böngészése</button>
        </div>
      )}
      {similar.length > 0 && (
        <section aria-labelledby="similar-favorites-title" className="space-y-3">
          <h2 id="similar-favorites-title" className="font-serif text-2xl text-[#211d1a]">Hasonló aktív hirdetések az elkelt kedvenceid helyett</h2>
          <p className="text-sm text-[#6b5f52]">Kategória, település és ár alapján válogattuk.</p>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {similar.map((listing) => <div key={listing.id} className="min-w-0"><ListingCard listing={listing} /></div>)}
          </div>
        </section>
      )}
      {/* Térkép: mentett hirdetések valós helyadat alapján. */}
      <ContentMap
        id="kedvencterkep"
        title="Kedvenceid térképen"
        loading={loading}
        error={Boolean(error) && listings.length === 0}
        onRetry={() => fetchFavorites(failedOffset ?? 0)}
        emptyText="A mentett hirdetéseid között még nincs térképre tehető, helyadattal rendelkező találat."
        note="A térkép a már betöltött kedvencekből dolgozik."
        items={listings.map((listing) => ({
          id: listing.id,
          kind: listing.listing_type === 'auction' ? 'auction' as const : 'favorite' as const,
          title: listing.title,
          settlement: listing.settlement, location: listing.location,
          lat: listing.lat, lng: listing.lng,
          href: listing.listing_type === 'auction' ? `/auction/${listing.id}` : `/listing/${listing.id}`, imageUrl: listing.images?.[0] ?? null,
        }))}
      />

    </div>
  );
}
