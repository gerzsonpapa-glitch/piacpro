import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, LocateFixed, MapPin, Search, X } from 'lucide-react';
import {
  SETTLEMENTS, distanceKm, findSettlement, searchSettlements, type Settlement,
} from '../lib/settlements';
import {
  communityPriceLabel, distanceLabel, nearestSettlement, requestGeolocation,
  type GeoPoint,
} from '../lib/community';
import { clusterListings, placeLabels, type LabelCandidate } from '../lib/mapSearch';
import { formatPrice } from '../lib/utils';
import { useRouter } from '../lib/router';
import type { Listing } from '../lib/types';

/**
 * Prémium, vázlatos térkép saját SVG-vel, koordinátákból vetítve — nincs
 * külső térkép-CDN (Leaflet / OSM csempe), így nincs külső kérés és követés.
 * Településszintű pontokat mutat, pontos címet sosem; nem útvonaltervezésre való.
 * Felirat-ütközés elkerülése: minden név ütközésmentes dobozba kerül, vagy elmarad.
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
}) {
  const { navigate } = useRouter();
  const narrow = useIsNarrow();
  const [selectedCluster, setSelectedCluster] = useState<string | null>(null);
  const [settlementQuery, setSettlementQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [locateMessage, setLocateMessage] = useState('');
  const [focusedKey, setFocusedKey] = useState<string | null>(null);

  // Mobilon álló, nagyobb betűs vászon: a feliratok nem zsugorodnak olvashatatlanná.
  const W = narrow ? 440 : 880;
  const H = narrow ? 520 : 540;
  const PAD = narrow ? 30 : 46;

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

  const project = useMemo(() => {
    const cosLat = Math.cos((center.lat * Math.PI) / 180);
    // A keresési kör egésze férjen a vászonra, különben a sugár hazudna;
    // a környező települések nem húzhatják szét a nézetet a kör rovására.
    const viewKm = Math.max(radiusKm, 9) * 1.32;
    const latSpan = viewKm / 111;
    const lngSpan = viewKm / (111 * cosLat);
    const points: GeoPoint[] = [
      { lat: center.lat - latSpan, lng: center.lng - lngSpan },
      { lat: center.lat + latSpan, lng: center.lng + lngSpan },
      ...clusters.map((c) => c.point),
    ];
    const xs = points.map((p) => p.lng * cosLat);
    const ys = points.map((p) => p.lat);
    let minX = Math.min(...xs); let maxX = Math.max(...xs);
    let minY = Math.min(...ys); let maxY = Math.max(...ys);
    if (maxX - minX < 0.08) { minX -= 0.04; maxX += 0.04; }
    if (maxY - minY < 0.06) { minY -= 0.03; maxY += 0.03; }
    const scale = Math.min((W - PAD * 2) / (maxX - minX), (H - PAD * 2) / (maxY - minY));
    const offsetX = (W - (maxX - minX) * scale) / 2;
    const offsetY = (H - (maxY - minY) * scale) / 2;
    return {
      toXY: (p: GeoPoint) => ({
        x: offsetX + (p.lng * cosLat - minX) * scale,
        y: H - (offsetY + (p.lat - minY) * scale),
      }),
      kmToPx: (km: number) => (km / 111) * scale,
    };
  }, [center, clusters, radiusKm, W, H, PAD]);

  const centerXY = project.toXY(center);
  const radiusPx = project.kmToPx(radiusKm);
  const activeCluster = clusters.find((c) => c.key === selectedCluster) ?? null;

  const labels = useMemo(() => {
    const candidates: LabelCandidate[] = [];
    const seen = new Set<string>();
    const add = (name: string, point: GeoPoint, priority: number, fontSize: number, reserve: number) => {
      if (seen.has(name)) return;
      seen.add(name);
      const { x, y } = project.toXY(point);
      candidates.push({ name, x, y, priority, fontSize, reserveRadius: reserve });
    };
    add(center.name, center, 100, narrow ? 17 : 18, clusterByName.has(center.name) ? 21 : 10);
    for (const cluster of clusters) {
      add(cluster.name, cluster.point, 80 + Math.min(cluster.listings.length, 10), 15, 21);
    }
    for (const settlement of visibleSettlements) {
      const { x, y } = project.toXY(settlement);
      if (x < 12 || x > W - 12 || y < 12 || y > H - 12) continue;
      const km = distanceKm(center, settlement);
      add(settlement.name, settlement, 50 - Math.min(km, 49), 13.5, 7);
    }
    return placeLabels(candidates, W, H, narrow ? 9 : 14);
  }, [center, clusters, clusterByName, visibleSettlements, project, W, H, narrow]);
  const labelByName = new Map(labels.map((l) => [l.name, l]));

  const settlementMatches = useMemo(() => {
    const pool = settlementQuery.trim()
      ? searchSettlements(settlementQuery, 12)
      : visibleSettlements;
    return pool
      .map((settlement) => ({ settlement, km: distanceKm(center, settlement) }))
      .sort((a, b) => (settlementQuery.trim() ? 0 : a.km - b.km))
      .slice(0, 12);
  }, [settlementQuery, visibleSettlements, center]);

  // Méretarány: a vászonhoz illő kerek távolság.
  const scaleKm = [50, 25, 10, 5, 2, 1].find((km) => project.kmToPx(km) <= W * 0.28) ?? 1;
  const scalePx = project.kmToPx(scaleKm);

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
    : insideCount > 0
      ? `${insideCount} hirdetés ${clusters.length} településen, ${center.name} ${radiusKm} km-es körében.`
      : listings.length > 0
        ? `A betöltött hirdetések közül egy sincs ${center.name} ${radiusKm} km-es körében térképre tehető helyen.`
        : `Ehhez a kereséshez még nincs hirdetés a térképen.`;

  return (
    <section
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
          <p role="status" className="mt-1.5 max-w-2xl text-sm leading-relaxed" style={{ color: MUTED }}>
            {summary} Pontos címet sosem mutatunk; a térkép vázlatos, nem útvonaltervezésre való.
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
                  className="min-h-[40px] rounded-full px-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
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
          <svg viewBox={`0 0 ${W} ${H}`} role="group"
            aria-label={`Vázlatos térkép ${center.name} környékéről. ${summary} A településpontok és jelvények billentyűzettel is elérhetők.`}
            className="block h-auto w-full rounded-[1.4rem]"
            style={{ background: `linear-gradient(155deg, #fffdf8 0%, #faf3e3 52%, #f1e2c6 100%)`, border: `1px solid ${LINE}`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.8), 0 18px 40px -24px rgba(90,60,30,0.45)' }}>
            <defs>
              <pattern id="piacpro-map-grid" width="44" height="44" patternUnits="userSpaceOnUse">
                <path d="M44 0H0V44" fill="none" stroke={GOLD} strokeOpacity="0.16" strokeWidth="1" />
              </pattern>
              <radialGradient id="piacpro-map-glow" cx="50%" cy="42%" r="65%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.75" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width={W} height={H} fill="url(#piacpro-map-grid)" aria-hidden="true" />
            <rect width={W} height={H} fill="url(#piacpro-map-glow)" aria-hidden="true" />
            {/* Szintvonal-szerű díszgyűrűk a középpont körül (nem terepadat). */}
            {[0.45, 0.75, 1.05].map((f) => (
              <circle key={f} cx={centerXY.x} cy={centerXY.y} r={radiusPx * f} fill="none"
                stroke={GOLD} strokeOpacity="0.35" strokeWidth="1" aria-hidden="true" />
            ))}
            <circle cx={centerXY.x} cy={centerXY.y} r={radiusPx}
              fill="rgba(122,31,43,0.06)" stroke={BURGUNDY} strokeWidth="1.8" strokeDasharray="7 6" />
            <g aria-hidden="true">
              <rect x={Math.min(Math.max(centerXY.x - 34, 8), W - 76)}
                y={Math.max(centerXY.y - radiusPx - 30, 8)} width="68" height="24" rx="12"
                fill={BURGUNDY} />
              <text x={Math.min(Math.max(centerXY.x, 42), W - 42)}
                y={Math.max(centerXY.y - radiusPx - 30, 8) + 16} textAnchor="middle"
                fontSize="13" fontWeight="800" fill="#fff">
                {radiusKm} km
              </text>
            </g>

            {/* Északjel + méretarány */}
            <g aria-hidden="true">
              <circle cx={W - 34} cy={36} r="19" fill={IVORY} stroke={LINE} />
              <path d={`M${W - 34} 24 L${W - 28} 40 L${W - 34} 36 L${W - 40} 40 Z`} fill={BURGUNDY} />
              <text x={W - 34} y={52} textAnchor="middle" fontSize="11" fontWeight="800" fill={GRAPHITE}>É</text>
              <line x1={24} y1={H - 22} x2={24 + scalePx} y2={H - 22} stroke={GRAPHITE} strokeWidth="3" />
              <line x1={24} y1={H - 28} x2={24} y2={H - 16} stroke={GRAPHITE} strokeWidth="2" />
              <line x1={24 + scalePx} y1={H - 28} x2={24 + scalePx} y2={H - 16} stroke={GRAPHITE} strokeWidth="2" />
              <text x={24 + scalePx / 2} y={H - 32} textAnchor="middle" fontSize="12" fontWeight="700" fill={GRAPHITE}>
                {scaleKm} km
              </text>
            </g>

            {/* Településpontok */}
            {visibleSettlements.map((settlement) => {
              const { x, y } = project.toXY(settlement);
              if (x < -8 || x > W + 8 || y < -8 || y > H + 8) return null;
              const isCenter = settlement.name === center.name;
              const hasCluster = clusterByName.has(settlement.name);
              const focusKey = `s:${settlement.name}`;
              return (
                <g key={settlement.name} role="button" tabIndex={0}
                  aria-label={`${settlement.name} (${settlement.county}), ${distanceLabel(distanceKm(center, settlement))}${isCenter ? ', jelenlegi középpont' : ''} — keresés a környékén`}
                  aria-pressed={isCenter}
                  style={{ cursor: 'pointer', outline: 'none' }}
                  onClick={() => pickSettlement(settlement)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickSettlement(settlement); }
                  }}
                  onFocus={() => setFocusedKey(focusKey)}
                  onBlur={() => setFocusedKey(null)}>
                  <circle cx={x} cy={y} r="22" fill="transparent" />
                  {focusedKey === focusKey && (
                    <circle cx={x} cy={y} r="15" fill="none" stroke={BURGUNDY} strokeWidth="2.5" strokeDasharray="4 3" />
                  )}
                  {isCenter && <circle cx={x} cy={y} r="13" fill="none" stroke={GOLD} strokeWidth="2.5" />}
                  <circle cx={x} cy={y} r={isCenter ? 7.5 : 4.5}
                    fill={isCenter ? BURGUNDY : IVORY} stroke={BURGUNDY} strokeWidth="2.2"
                    opacity={hasCluster && !isCenter ? 0 : 1} />
                  <title>{`${settlement.name} (${settlement.county}) — kattints a környék kereséséhez`}</title>
                </g>
              );
            })}

            {/* Hirdetés-jelvények */}
            {clusters.map((cluster) => {
              const { x, y } = project.toXY(cluster.point);
              const active = cluster.key === selectedCluster;
              const focusKey = `c:${cluster.key}`;
              return (
                <g key={cluster.key} role="button" tabIndex={0}
                  aria-label={`${cluster.name}: ${cluster.listings.length} hirdetés, ${distanceLabel(cluster.km)}. Részletek megnyitása vagy bezárása`}
                  aria-pressed={active}
                  style={{ cursor: 'pointer', outline: 'none' }}
                  onClick={() => setSelectedCluster(active ? null : cluster.key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedCluster(active ? null : cluster.key);
                    }
                  }}
                  onFocus={() => setFocusedKey(focusKey)}
                  onBlur={() => setFocusedKey(null)}>
                  <circle cx={x} cy={y} r="26" fill="transparent" />
                  {focusedKey === focusKey && (
                    <circle cx={x} cy={y} r="27" fill="none" stroke={GRAPHITE} strokeWidth="2.5" strokeDasharray="4 3" />
                  )}
                  <circle cx={x} cy={y} r={active ? 22 : 19}
                    fill={active ? GRAPHITE : BURGUNDY} stroke={IVORY} strokeWidth="3.5" />
                  <circle cx={x} cy={y} r={active ? 22 : 19} fill="none" stroke={GOLD} strokeWidth="1.2" />
                  <text x={x} y={y + 5.5} textAnchor="middle" fontSize="15" fontWeight="800"
                    fill="#fff" style={{ pointerEvents: 'none' }}>
                    {cluster.listings.length > 99 ? '99+' : cluster.listings.length}
                  </text>
                  <title>{`${cluster.name}: ${cluster.listings.length} hirdetés`}</title>
                </g>
              );
            })}

            {/* Feliratok legfelül, ütközésmentesen, olvashatósági kerettel */}
            {labels.map((label) => {
              const isCenter = label.name === center.name;
              const isCluster = clusterByName.has(label.name);
              return (
                <text key={label.name} x={label.x} y={label.y} textAnchor={label.anchor}
                  fontSize={label.fontSize}
                  fontWeight={isCenter || isCluster ? 800 : 600}
                  fill={isCenter ? BURGUNDY_DARK : INK}
                  stroke={IVORY} strokeWidth="3.5" paintOrder="stroke"
                  style={{ pointerEvents: 'none', fontFamily: SERIF }}>
                  {label.name}
                </text>
              );
            })}
          </svg>

          {!loading && clusters.length === 0 && (
            <div className="absolute inset-x-6 bottom-7 flex justify-center sm:inset-x-auto sm:left-10 sm:justify-start">
              <div className="max-w-sm rounded-3xl p-4 shadow-lg"
                style={{ background: 'rgba(255,253,248,0.96)', border: `1px solid ${LINE}` }}>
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
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: IVORY, border: `2px solid ${BURGUNDY}` }} />
              település — kattintásra középpont lesz
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-0 w-6 border-t-2 border-dashed" style={{ borderColor: BURGUNDY }} />
              keresési kör ({radiusKm} km)
            </span>
          </div>
        </div>

        {/* Grafit oldalsáv: településválasztó + kiválasztott csoport */}
        <aside className="px-5 pb-6 pt-5 lg:max-h-[640px] lg:overflow-y-auto"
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
              return (
                <li key={settlement.name}>
                  <button type="button" onClick={() => pickSettlement(settlement)}
                    aria-pressed={isCenter}
                    className="flex min-h-[48px] w-full items-center gap-2.5 rounded-2xl px-3.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a86a]"
                    style={isCenter
                      ? { background: BURGUNDY, color: '#fff', border: `1px solid ${GOLD}` }
                      : { background: '#fffdf8', color: INK, border: `1px solid ${LINE}` }}>
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" style={{ color: isCenter ? '#fff' : GOLD }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold" style={{ fontFamily: SERIF }}>{settlement.name}</span>
                      <span className="block truncate text-xs opacity-75">{settlement.county}</span>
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
            <div className="mt-5 rounded-3xl p-4" style={{ background: IVORY, color: INK, border: `1px solid ${GOLD}` }}>
              <div className="flex items-start gap-2">
                <h3 className="min-w-0 flex-1 text-lg font-bold [overflow-wrap:anywhere]" style={{ fontFamily: SERIF }}>
                  {activeCluster.name} — {activeCluster.listings.length} hirdetés
                </h3>
                <button type="button" onClick={() => setSelectedCluster(null)}
                  aria-label={`${activeCluster.name} részleteinek bezárása`}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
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
                    <button type="button" onClick={() => navigate(`/listing/${listing.id}`)}
                      className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                      style={{ background: 'transparent', color: INK }}>
                      <span className="min-w-0 truncate font-semibold">{listing.title}</span>
                      <span className="shrink-0 font-bold" style={{ color: BURGUNDY }}>
                        {communityPriceLabel(listing.listing_type, listing.price, formatPrice)}
                      </span>
                    </button>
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
              {labelByName.size < visibleSettlements.length
                && ' A zsúfolt részeken néhány településnév a lista kedvéért elmarad a térképről.'}
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
