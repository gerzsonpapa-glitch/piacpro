import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, LocateFixed, MapPin, Search, X } from 'lucide-react';
import {
  SETTLEMENTS, distanceKm, findSettlement, searchSettlements, type Settlement,
} from '../lib/settlements';
import {
  communityPriceLabel, distanceLabel, nearestSettlement, requestGeolocation,
} from '../lib/community';
import { clusterListings } from '../lib/mapSearch';
import RealMap from './RealMap';
import { formatPrice } from '../lib/utils';
import { useRouter } from '../lib/router';
import { spaLinkClick } from '../lib/cardLink';
import type { Listing } from '../lib/types';

/**
 * Rendes, mozgatható OpenStreetMap térkép (RealMap) településszintű
 * hirdetés-jelölőkkel. Pontos címet sosem mutatunk; a jelölő a település
 * központján áll, kattintásra az oldalsáv listázza az ottani hirdetéseket.
 */

const BURGUNDY = '#7a1f2b';
const BURGUNDY_DARK = '#5f1620';
const GRAPHITE = '#26221f';
const INK = '#211d1a';
const GOLD = '#c9a86a';
const LINE = '#e3d5bd';
const CREAM = '#f7f1e7';
const IVORY = '#fffdf8';
const MUTED = '#6b5f52';
const SERIF = "Georgia, 'Times New Roman', serif";
const RADII = [5, 10, 25, 50];

function useIsNarrow(): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = () => setNarrow(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

export default function MapSearch({
  listings,
  centerSettlement = '',
  radiusKm = 25,
  onSelectSettlement,
  onRadiusChange,
  onBrowseAll,
  loading = false,
  totalCount,
  error = false,
  onRetry,
  scopeNote,
}: {
  listings: Listing[];
  centerSettlement?: string;
  radiusKm?: number;
  onSelectSettlement?: (name: string) => void;
  onRadiusChange?: (km: number) => void;
  onBrowseAll?: () => void;
  loading?: boolean;
  /** Összes találat, ha több van a betöltött/átadott hirdetéseknél. */
  totalCount?: number;
  /** Betöltési hiba: ilyenkor üres állapot helyett hiba + újrapróbálás jár. */
  error?: boolean;
  onRetry?: () => void;
  /** Őszinte hatókör-felirat: milyen szűrés találatait számolja a térkép. */
  scopeNote?: string;
}) {
  const { navigate } = useRouter();
  const narrow = useIsNarrow();
  const [selectedCluster, setSelectedCluster] = useState<string | null>(null);
  const [settlementQuery, setSettlementQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [locateMessage, setLocateMessage] = useState('');
  const asideRef = useRef<HTMLElement>(null);
  const clusterPanelRef = useRef<HTMLDivElement>(null);


  const requestedCenter = findSettlement(centerSettlement);
  const center = requestedCenter ?? findSettlement('Esztergom')!;
  const centerFallback = Boolean(centerSettlement.trim()) && !requestedCenter;

  const { inside: clusters, outsideCount, unmappedCount } = useMemo(
    () => clusterListings(listings, center, radiusKm),
    [listings, center, radiusKm],
  );
  const insideCount = clusters.reduce((sum, c) => sum + c.listings.length, 0);
  const clusterByName = useMemo(
    () => new Map(clusters.map((c) => [c.name, c])),
    [clusters],
  );

  // Középpont-/sugárváltáskor a régi kiválasztás ne maradjon lógva.
  useEffect(() => {
    if (selectedCluster && !clusterByName.has(selectedCluster)) setSelectedCluster(null);
  }, [clusterByName, selectedCluster]);

  const visibleSettlements = useMemo(() => {
    const sorted = SETTLEMENTS
      .map((settlement) => ({ settlement, km: distanceKm(center, settlement) }))
      .sort((a, b) => a.km - b.km);
    const near = sorted.filter(({ km }) => km <= Math.max(radiusKm, 9) * 1.4);
    return (near.length >= 8 ? near : sorted.slice(0, 10))
      .slice(0, narrow ? 14 : 18)
      .map(({ settlement }) => settlement);
  }, [center, radiusKm, narrow]);


  const activeCluster = clusters.find((c) => c.key === selectedCluster) ?? null;

  // Jelölőre kattintva a hirdetéslista az oldalsáv alján nyílik meg, a
  // településlista alatt — görgetés nélkül nem látszik, úgy tűnik, nem történt
  // semmi. Kiválasztáskor odagörgetünk: PC-n az oldalsávon belül, mobilon az
  // oldalon. Csak felhasználói kattintásra fut (selectedCluster változás),
  // betöltéskor nincs kiválasztás, tehát nem rántja el az oldalt.
  function scrollToClusterPanel() {
    const panel = clusterPanelRef.current;
    const aside = asideRef.current;
    if (!panel || !aside) return;
    const asideScrollable = aside.scrollHeight > aside.clientHeight + 4
      && getComputedStyle(aside).overflowY === 'auto';
    if (asideScrollable) {
      const top = aside.scrollTop
        + (panel.getBoundingClientRect().top - aside.getBoundingClientRect().top) - 12;
      aside.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    } else {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
  useEffect(() => {
    if (selectedCluster) scrollToClusterPanel();
  }, [selectedCluster]);


  const settlementMatches = useMemo(() => {
    const pool = settlementQuery.trim()
      ? searchSettlements(settlementQuery, 12)
      : visibleSettlements;
    return pool
      .map((settlement) => ({ settlement, km: distanceKm(center, settlement) }))
      .sort((a, b) => (settlementQuery.trim() ? 0 : a.km - b.km))
      .slice(0, 12);
  }, [settlementQuery, visibleSettlements, center]);


  async function handleLocate() {
    setLocating(true);
    setLocateMessage('');
    try {
      const point = await requestGeolocation();
      const nearest = nearestSettlement(point);
      if (nearest) {
        onSelectSettlement?.(nearest.settlement.name);
        setLocateMessage(
          `A legközelebbi település: ${nearest.settlement.name} (${distanceLabel(nearest.km)}). `
          + 'A pontos helyzetedet nem tároljuk, csak a településnevet használjuk.',
        );
      }
    } catch (err) {
      setLocateMessage(err instanceof Error ? err.message : 'A helymeghatározás nem sikerült.');
    } finally {
      setLocating(false);
    }
  }

  function pickSettlement(settlement: Settlement) {
    onSelectSettlement?.(settlement.name);
    setSettlementQuery('');
    setSelectedCluster(null);
  }

  const widerRadius = RADII.find((km) => km > radiusKm);
  const notShownCount = outsideCount + unmappedCount;
  const summary = loading
    ? 'Hirdetések betöltése a térképre…'
    : error
      ? 'A térkép hirdetései most nem tölthetők be. Ez betöltési hiba, nem azt jelenti, hogy nincs hirdetés.'
    : insideCount > 0
      ? `${insideCount} hirdetés ${clusters.length} településen, ${center.name} ${radiusKm} km-es körében.`
      : listings.length > 0
        ? `A betöltött hirdetések közül egy sincs ${center.name} ${radiusKm} km-es körében térképre tehető helyen.`
        : `Ehhez a kereséshez még nincs hirdetés a térképen.`;

  return (
    <section
      data-hide-chat-launcher="true"
      aria-label="Térképes keresés"
      className="overflow-hidden rounded-[2rem] shadow-[0_24px_60px_-32px_rgba(38,34,31,0.45)]"
      style={{ background: IVORY, border: `1px solid ${LINE}` }}
    >
      {/* Magyar mintás díszsáv */}
      <div aria-hidden="true" className="h-1.5" style={{
        background: `linear-gradient(90deg, ${BURGUNDY}, ${GOLD} 55%, ${BURGUNDY})`,
      }} />
      <div className="flex flex-wrap items-start gap-4 px-5 pt-5 sm:px-7">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em]" style={{ color: BURGUNDY }}>
            Közelben · településszinten
          </p>
          <h2 className="mt-1 text-2xl leading-tight [overflow-wrap:anywhere] sm:text-[1.7rem]"
            style={{ fontFamily: SERIF, color: INK }}>
            Térkép — {center.name} környéke
          </h2>
          <p role="status" className="mt-1.5 max-w-2xl text-sm leading-relaxed [overflow-wrap:anywhere]" style={{ color: MUTED }}>
            {summary} {scopeNote ? `${scopeNote} ` : ''}Pontos címet sosem mutatunk, a jelölők településszinten állnak. A térkép húzható, nagyítható.
            {centerFallback && ` „${centerSettlement.trim()}” nincs a településlistában, ezért ${center.name} a középpont.`}
            {!loading && notShownCount > 0 && (
              <> További {notShownCount} betöltött hirdetés nem szerepel rajta
                {outsideCount > 0 && unmappedCount > 0
                  ? ` (${outsideCount} a körön kívül, ${unmappedCount} helyadat nélkül)`
                  : outsideCount > 0 ? ' (a körön kívül)' : ' (helyadat nélkül)'}.</>
            )}
            {!loading && totalCount != null && totalCount > listings.length && (
              <> A térkép a betöltött {listings.length} hirdetésből dolgozik (összesen {totalCount} találat).</>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onRadiusChange && (
            <div role="group" aria-label="Keresési sugár" className="flex rounded-full p-1"
              style={{ background: CREAM, border: `1px solid ${LINE}` }}>
              {RADII.map((km) => (
                <button key={km} type="button" aria-pressed={radiusKm === km}
                  onClick={() => onRadiusChange(km)}
                  className="min-h-[44px] min-w-[44px] rounded-full px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                  style={radiusKm === km
                    ? { background: BURGUNDY, color: '#fff' }
                    : { background: 'transparent', color: BURGUNDY_DARK }}>
                  {km} km
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={handleLocate} disabled={locating}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
            style={{ background: GRAPHITE }}>
            <LocateFixed className="h-4 w-4" aria-hidden="true" />
            {locating ? 'Helyzet keresése…' : 'Saját helyzetem'}
          </button>
        </div>
      </div>

      {locateMessage && (
        <p role="status" className="mx-5 mt-3 rounded-2xl px-4 py-3 text-sm sm:mx-7"
          style={{ background: CREAM, border: `1px solid ${LINE}`, color: BURGUNDY_DARK }}>
          {locateMessage}
        </p>
      )}

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.85fr)]">
        <div className="relative min-w-0 px-3 pb-3 pt-3 sm:px-5 sm:pb-5">
          <RealMap
            points={clusters.map((cluster) => ({
              id: cluster.key,
              lat: cluster.point.lat,
              lng: cluster.point.lng,
              title: `${cluster.name} — ${cluster.listings.length} hirdetés`,
              subtitle: `${cluster.km < 1 ? 'Helyben' : distanceLabel(cluster.km)} ${center.name} központjától · településszintű hely`,
              badge: cluster.listings.length > 99 ? '99+' : String(cluster.listings.length),
            }))}
            center={center}
            radiusKm={radiusKm}
            height={narrow ? 460 : 540}
            selectedId={selectedCluster}
            onSelect={(pt) => setSelectedCluster(pt ? pt.id : null)}
            onOpen={(pt) => {
              // A kiválasztás-változásra futó görgetés viszi a hirdetéslistát
              // a szem elé PC-n és mobilon is (eddig PC-n nem történt semmi).
              if (pt.id === selectedCluster) {
                scrollToClusterPanel();
              } else {
                setSelectedCluster(pt.id);
              }
            }}
          />

          {!loading && error && clusters.length === 0 && (
            <div className="absolute inset-x-6 bottom-20 flex justify-center sm:inset-x-auto sm:left-10 sm:justify-start">
              <div role="alert" className="max-w-sm rounded-3xl p-4 shadow-lg"
                style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}>
                <p className="font-bold" style={{ fontFamily: SERIF, color: INK }}>A térkép most nem tölthető be</p>
                <p className="mt-1 text-sm leading-relaxed" style={{ color: MUTED }}>Ez betöltési hiba, nem azt jelenti, hogy nincs hirdetés a környéken.</p>
                {onRetry && (
                  <button type="button" onClick={onRetry}
                    className="mt-3 inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                    style={{ background: BURGUNDY }}>Újrapróbálom</button>
                )}
              </div>
            </div>
          )}
          {!loading && !error && clusters.length === 0 && (
            <div className="absolute inset-x-6 bottom-20 flex justify-center sm:inset-x-auto sm:left-10 sm:justify-start">
              <div className="max-w-sm rounded-3xl p-4 shadow-lg"
                style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}>
                <p className="font-bold" style={{ fontFamily: SERIF, color: INK }}>
                  {center.name} környékén még nincs hirdetés a térképen
                </p>
                <p className="mt-1 text-sm leading-relaxed" style={{ color: MUTED }}>
                  {listings.length > 0
                    ? 'Van betöltött hirdetés, csak nem ebben a körben vagy helyadat nélkül. Tágíts a sugáron, válassz másik települést, vagy nézd az összeset.'
                    : 'Ehhez a kereséshez nincs hirdetés. Válassz másik települést, vagy böngéssz az összes között — és te is feladhatod az elsőt.'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {onRadiusChange && widerRadius && (
                    <button type="button" onClick={() => onRadiusChange(widerRadius)}
                      className="inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                      style={{ background: BURGUNDY }}>
                      Tágítás {widerRadius} km-re
                    </button>
                  )}
                  {onBrowseAll && (
                    <button type="button" onClick={onBrowseAll}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                      style={{ background: CREAM, border: `1px solid ${LINE}`, color: BURGUNDY_DARK }}>
                      Összes hirdetés <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-x-5 gap-y-1.5 px-2 pt-3 text-[13px]" style={{ color: MUTED }}
            aria-label="Jelmagyarázat">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-extrabold text-white" style={{ background: BURGUNDY }}>3</span>
              hirdetések száma településenként
            </span>
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="h-4 w-4" aria-hidden="true" style={{ color: BURGUNDY }} />
              települést az oldalsávban választhatsz
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-0 w-6 border-t-2 border-dashed" style={{ borderColor: BURGUNDY }} />
              keresési kör ({radiusKm} km)
            </span>
          </div>
        </div>

        {/* Grafit oldalsáv: településválasztó + kiválasztott csoport */}
        <aside ref={asideRef} className="scroll-mt-4 px-5 pb-6 pt-5 lg:max-h-[640px] lg:overflow-y-auto"
          style={{ background: 'linear-gradient(170deg,#fffdf8,#f3e7cf)', color: INK }}
          aria-label="Településválasztó és hirdetésrészletek">
          <label className="block">
            <span className="mb-2 block text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color: BURGUNDY }}>
              Település keresése
            </span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: MUTED }} aria-hidden="true" />
              <input type="search" value={settlementQuery}
                onChange={(e) => setSettlementQuery(e.target.value)}
                placeholder="Település neve…"
                aria-describedby="piacpro-map-search-help"
                className="min-h-[48px] w-full rounded-2xl py-3 pl-10 pr-4 text-sm shadow-inner focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]/50"
                style={{ background: IVORY, border: `1px solid ${LINE}`, color: INK, paddingLeft: '2.75rem' }} />
            </span>
            <span id="piacpro-map-search-help" className="mt-1.5 block text-xs" style={{ color: MUTED }}>
              Ékezet nélkül is működik. A távolság {center.name} központjától értendő.
            </span>
          </label>

          <ul className="mt-4 space-y-1.5">
            {settlementMatches.map(({ settlement, km }) => {
              const cluster = clusterByName.get(settlement.name);
              const isCenter = settlement.name === center.name;
              const isSelected = cluster != null && cluster.key === selectedCluster;
              return (
                <li key={settlement.name}>
                  <button type="button" onClick={() => pickSettlement(settlement)}
                    aria-pressed={isCenter}
                    className="flex min-h-[48px] w-full items-center gap-2.5 rounded-2xl px-3.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a86a]"
                    style={isCenter
                      ? { background: BURGUNDY, color: '#fff', border: `1px solid ${GOLD}` }
                      : isSelected
                        ? { background: '#f3e7cf', color: INK, border: `2px solid ${BURGUNDY}` }
                        : { background: '#fffdf8', color: INK, border: `1px solid ${LINE}` }}>
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" style={{ color: isCenter ? '#fff' : GOLD }} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold [overflow-wrap:anywhere]" style={{ fontFamily: SERIF }}>{settlement.name}</span>
                      <span className="block text-xs opacity-75 [overflow-wrap:anywhere]">
                        {settlement.county}
                        {isCenter && ' · keresési középpont'}
                        {isSelected && !isCenter && ' · hirdetései lent látszanak'}
                        {isSelected && isCenter && ' · hirdetései lent látszanak'}
                      </span>
                    </span>
                    {cluster && (
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold"
                        style={{ background: GOLD, color: GRAPHITE }}
                        aria-label={`${cluster.listings.length} hirdetés`}>
                        {cluster.listings.length}
                      </span>
                    )}
                    <span className="shrink-0 text-xs font-semibold opacity-80">{distanceLabel(km)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {settlementMatches.length === 0 && (
            <p role="status" className="mt-3 rounded-2xl px-4 py-3 text-sm leading-relaxed"
              style={{ background: CREAM, border: `1px solid ${LINE}`, color: MUTED }}>
              Ilyen település még nincs a listában. A távolságkeresés egyelőre az
              Esztergom–Dorog térségre és a nagyobb városokra működik.
            </p>
          )}

          {activeCluster && (
            <div ref={clusterPanelRef} className="mt-5 scroll-mt-24 rounded-3xl p-4" style={{ background: IVORY, color: INK, border: `1px solid ${GOLD}` }}>
              <div className="flex items-start gap-2">
                <h3 className="min-w-0 flex-1 text-lg font-bold [overflow-wrap:anywhere]" style={{ fontFamily: SERIF }}>
                  {activeCluster.name} — {activeCluster.listings.length} hirdetés
                </h3>
                <button type="button" onClick={() => setSelectedCluster(null)}
                  aria-label={`${activeCluster.name} részleteinek bezárása`}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                  style={{ background: CREAM, color: BURGUNDY_DARK }}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <p className="text-xs" style={{ color: MUTED }}>
                {distanceLabel(activeCluster.km)} {center.name} központjától · településszintű hely
              </p>
              <ul className="mt-2 divide-y" style={{ borderColor: LINE }}>
                {activeCluster.listings.slice(0, 8).map((listing) => (
                  <li key={listing.id} style={{ borderColor: LINE }}>
                    <a href={`/listing/${listing.id}`} onClick={(e) => spaLinkClick(e, navigate, `/listing/${listing.id}`)}
                      className="flex min-h-[56px] w-full items-center gap-3 rounded-lg py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                      style={{ background: 'transparent', color: INK }}>
                      {listing.images?.[0] ? (
                        <img src={listing.images[0]} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl border border-[#e3d5bd] object-cover" />
                      ) : (
                        <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#e3d5bd] bg-[#f7f1e7] font-serif text-base font-bold text-[#7a1f2b]">{listing.title.trim().charAt(0).toUpperCase() || 'P'}</span>
                      )}
                      <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">{listing.title}</span>
                      <span className="shrink-0 font-bold" style={{ color: BURGUNDY }}>
                        {communityPriceLabel(listing.listing_type, listing.price, formatPrice)}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
              {activeCluster.listings.length > 8 && (
                <p className="mt-1 text-xs" style={{ color: MUTED }}>
                  + {activeCluster.listings.length - 8} további hirdetés a listában.
                </p>
              )}
              {activeCluster.known ? (
                <button type="button" onClick={() => onSelectSettlement?.(activeCluster.name)}
                  className="mt-2 inline-flex min-h-[44px] items-center gap-1 rounded-lg text-sm font-bold [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                  style={{ color: BURGUNDY, background: 'transparent' }}>
                  Keresés {activeCluster.name} környékén <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : onBrowseAll ? (
                <button type="button" onClick={onBrowseAll}
                  className="mt-2 inline-flex min-h-[44px] items-center gap-1 rounded-lg text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                  style={{ color: BURGUNDY, background: 'transparent' }}>
                  Összes hirdetés listában <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          )}
          {!activeCluster && clusters.length > 0 && (
            <p className="mt-5 text-sm leading-relaxed" style={{ color: MUTED }}>
              Kattints egy bordó jelvényre a térképen, és itt listázzuk az ottani hirdetéseket.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
