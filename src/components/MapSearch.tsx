import { useMemo, useState } from 'react';
import { LocateFixed, MapPin } from 'lucide-react';
import { SETTLEMENTS, distanceKm, findSettlement, type Settlement } from '../lib/settlements';
import {
  distanceLabel, listingPoint, listingSettlementName, nearestSettlement,
  requestGeolocation, type GeoPoint,
} from '../lib/community';
import { formatPrice } from '../lib/utils';
import { communityPriceLabel } from '../lib/community';
import { useRouter } from '../lib/router';
import type { Listing } from '../lib/types';

/**
 * Vázlatos térkép saját SVG-vel, koordinátákból vetítve — nincs külső
 * térkép-CDN (Leaflet / OSM csempe), így nincs külső kérés és követés.
 * Településszintű pontokat mutat, pontos címet sosem.
 */

const BURGUNDY = '#7a1f2b';
const INK = '#211d1a';
const LINE = '#e3d5bd';
const CREAM = '#f7f1e7';
const SERIF = "Georgia, 'Times New Roman', serif";
const W = 800;
const H = 360;
const PAD = 44;

interface Cluster {
  key: string;
  name: string;
  point: GeoPoint;
  listings: Listing[];
}

export default function MapSearch({
  listings,
  centerSettlement = '',
  radiusKm = 25,
  onSelectSettlement,
}: {
  listings: Listing[];
  centerSettlement?: string;
  radiusKm?: number;
  onSelectSettlement?: (name: string) => void;
}) {
  const { navigate } = useRouter();
  const [selectedCluster, setSelectedCluster] = useState<string | null>(null);
  const [settlementQuery, setSettlementQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [locateMessage, setLocateMessage] = useState('');

  const center = findSettlement(centerSettlement) ?? findSettlement('Esztergom')!;

  const clusters = useMemo<Cluster[]>(() => {
    const byKey = new Map<string, Cluster>();
    for (const listing of listings) {
      const point = listingPoint(listing);
      if (!point) continue;
      const name = listingSettlementName(listing) ?? nearestSettlement(point)?.settlement.name ?? 'Környék';
      const key = name;
      const existing = byKey.get(key);
      if (existing) existing.listings.push(listing);
      else byKey.set(key, { key, name, point, listings: [listing] });
    }
    return [...byKey.values()];
  }, [listings]);

  // Látható települések: a középpont környéke, hogy a helyi térkép olvasható maradjon.
  const visibleSettlements = useMemo(() => {
    const withDistance = SETTLEMENTS.map((settlement) => ({
      settlement,
      km: distanceKm(center, settlement),
    })).sort((a, b) => a.km - b.km);
    const near = withDistance.filter(({ km }) => km <= Math.max(radiusKm * 1.35, 22));
    return (near.length >= 6 ? near : withDistance.slice(0, 12)).slice(0, 18).map(({ settlement }) => settlement);
  }, [center, radiusKm]);

  const project = useMemo(() => {
    const points: GeoPoint[] = [
      center,
      ...visibleSettlements,
      ...clusters.map((c) => c.point),
    ];
    const cosLat = Math.cos((center.lat * Math.PI) / 180);
    const xs = points.map((p) => p.lng * cosLat);
    const ys = points.map((p) => p.lat);
    let minX = Math.min(...xs);
    let maxX = Math.max(...xs);
    let minY = Math.min(...ys);
    let maxY = Math.max(...ys);
    // Minimális kiterjedés, hogy egyetlen pontnál se essen szét a vetítés.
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
      // 1 fok szélesség ≈ 111 km, ebből adódik a sugár pixelben.
      kmToPx: (km: number) => (km / 111) * scale,
    };
  }, [center, visibleSettlements, clusters]);

  const centerXY = project.toXY(center);
  const activeCluster = clusters.find((c) => c.key === selectedCluster) ?? null;
  // Felirat-ütközés elkerülése: középpont és hirdetéses település elsőbbséget kap,
  // a többi csak akkor kap nevet, ha nem lóg rá egy már elhelyezett feliratra.
  const labelled = (() => {
    const placed: { x: number; y: number; half: number }[] = [];
    const names = new Set<string>();
    const candidates = [
      center.name,
      ...clusters.map((c) => c.name),
      ...visibleSettlements.map((s) => s.name),
    ];
    for (const name of candidates) {
      if (names.has(name)) continue;
      const settlement = visibleSettlements.find((s) => s.name === name)
        ?? (name === center.name ? center : null);
      const point = settlement ?? clusters.find((c) => c.name === name)?.point;
      if (!point) continue;
      const { x, y } = project.toXY(point);
      const half = Math.max(24, name.length * 4.2);
      const collides = placed.some((o) => Math.abs(o.x - x) < o.half + half && Math.abs(o.y - y) < 26);
      if (!collides) { names.add(name); placed.push({ x, y, half }); }
    }
    return names;
  })();

  const settlementMatches = useMemo(() => {
    const q = settlementQuery.trim().toLocaleLowerCase('hu-HU');
    const pool = q
      ? SETTLEMENTS.filter((s) => s.name.toLocaleLowerCase('hu-HU').includes(q))
      : visibleSettlements;
    return pool
      .map((settlement) => ({ settlement, km: distanceKm(center, settlement) }))
      .sort((a, b) => a.km - b.km)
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
          `A legközelebbi település: ${nearest.settlement.name} (${distanceLabel(nearest.km)}). ` +
            'A pontos helyzetedet nem tároljuk, csak a településnevet használjuk.',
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
  }

  return (
    <section
      aria-label="Térképes keresés"
      className="overflow-hidden rounded-3xl"
      style={{ background: '#fffdf8', border: `1px solid ${LINE}` }}
    >
      <div className="flex flex-wrap items-center gap-3 px-5 pt-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-xl [overflow-wrap:anywhere]" style={{ fontFamily: SERIF, color: INK }}>
            Térkép — {center.name} környéke
          </h2>
          <p className="text-sm" style={{ color: '#6b5f52' }}>
            {clusters.length > 0
              ? `${clusters.reduce((sum, c) => sum + c.listings.length, 0)} hirdetés ${clusters.length} településen, ${radiusKm} km-es körben. Településszintű pontok, pontos cím nélkül.`
              : `Ebben a körben még nincs hirdetés. Válassz másik települést, vagy böngéssz az összes hirdetés között.`}
          </p>
        </div>
        <button
          type="button"
          onClick={handleLocate}
          disabled={locating}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
          style={{ background: BURGUNDY }}
        >
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          {locating ? 'Helyzet keresése…' : 'Saját helyzetem'}
        </button>
      </div>

      {locateMessage && (
        <p role="status" className="mx-5 mt-3 rounded-2xl px-4 py-3 text-sm" style={{ background: CREAM, color: '#5f1620' }}>
          {locateMessage}
        </p>
      )}

      <div className="grid gap-0 lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]">
      <div className="relative min-w-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Vázlatos térkép ${center.name} környékéről, ${clusters.length} településen van hirdetés`}
        className="mt-2 block h-auto max-h-[420px] w-full"
        style={{ background: `linear-gradient(160deg, ${CREAM}, #f3e7cf)` }}
      >
        {/* Keresési sugár */}
        <circle
          cx={centerXY.x} cy={centerXY.y} r={project.kmToPx(radiusKm)}
          fill="rgba(122,31,43,0.07)" stroke={BURGUNDY} strokeWidth="1.5" strokeDasharray="6 5"
        />
        <text x={centerXY.x} y={centerXY.y - project.kmToPx(radiusKm) - 8} textAnchor="middle" fontSize="13" fontWeight="700" fill={BURGUNDY}>
          {radiusKm} km
        </text>

        {/* Települések */}
        {visibleSettlements.map((settlement) => {
          const { x, y } = project.toXY(settlement);
          const isCenter = settlement.name === center.name;
          return (
            <g key={settlement.name}>
              <circle
                cx={x} cy={y} r={isCenter ? 7 : 3.5}
                fill={isCenter ? BURGUNDY : '#fffdf8'} stroke={BURGUNDY} strokeWidth="2"
                style={{ cursor: 'pointer' }}
                onClick={() => pickSettlement(settlement)}
              >
                <title>{`${settlement.name} (${settlement.county}) — kattints a környék kereséséhez`}</title>
              </circle>
              {labelled.has(settlement.name) && (
                <text
                  x={x} y={y - 12} textAnchor="middle"
                  fontSize={isCenter ? 16 : 13}
                  fontWeight={isCenter ? 800 : 600}
                  fill={INK}
                  style={{ pointerEvents: 'none', fontFamily: SERIF }}
                >
                  {settlement.name}
                </text>
              )}
            </g>
          );
        })}

        {/* Hirdetés-csoportok */}
        {clusters.map((cluster) => {
          const { x, y } = project.toXY(cluster.point);
          const active = cluster.key === selectedCluster;
          return (
            <g
              key={cluster.key}
              style={{ cursor: 'pointer', outline: 'none' }}
              onClick={() => setSelectedCluster(active ? null : cluster.key)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedCluster(active ? null : cluster.key); } }}
              tabIndex={0}
              role="button"
              aria-pressed={active}
              aria-label={`${cluster.name}: ${cluster.listings.length} hirdetés`}
            >
              <circle cx={x} cy={y} r={active ? 20 : 16} fill={BURGUNDY} stroke="#fffdf8" strokeWidth="3" />
              <text x={x} y={y + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill="#fff" style={{ pointerEvents: 'none' }}>
                {cluster.listings.length}
              </text>
              <title>{`${cluster.name}: ${cluster.listings.length} hirdetés`}</title>
            </g>
          );
        })}
      </svg>
      {clusters.length === 0 && (
        <div className="pointer-events-none absolute inset-x-4 bottom-4 flex justify-center sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
          <p className="rounded-full px-4 py-2 text-center text-sm font-semibold shadow-sm" style={{ background: 'rgba(255,253,248,.94)', border: `1px solid ${LINE}`, color: '#5f1620' }}>
            {center.name} környékén még nincs hirdetés a térképen
          </p>
        </div>
      )}
      </div>

      {/* Településválasztó + távolságok */}
      <div className="space-y-3 px-5 pb-5 pt-4 lg:max-h-[440px] lg:overflow-y-auto lg:border-l lg:pt-5" style={{ borderColor: LINE }}>
        <label className="block">
          <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: '#6b5f52' }}>
            Település keresése
          </span>
          <input
            type="search"
            value={settlementQuery}
            onChange={(e) => setSettlementQuery(e.target.value)}
            placeholder="pl. Kesztölc, Dorog, Esztergom…"
            className="min-h-[44px] w-full rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]/40"
            style={{ background: CREAM, border: `1px solid ${LINE}`, color: INK }}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {settlementMatches.map(({ settlement, km }) => (
            <button
              key={settlement.name}
              type="button"
              onClick={() => pickSettlement(settlement)}
              aria-pressed={settlement.name === center.name}
              className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full px-3.5 py-1.5 text-left text-sm font-semibold [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-1"
              style={
                settlement.name === center.name
                  ? { background: BURGUNDY, color: '#fff', border: `1px solid ${BURGUNDY}` }
                  : { background: CREAM, color: '#5f1620', border: `1px solid ${LINE}` }
              }
            >
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              {settlement.name}
              <span className="text-xs opacity-75">{distanceLabel(km)}</span>
            </button>
          ))}
          {settlementMatches.length === 0 && (
            <p className="text-sm" style={{ color: '#6b5f52' }}>
              Ilyen település még nincs a listában. A távolságkeresés egyelőre az Esztergom–Dorog térségre és a nagyobb városokra működik.
            </p>
          )}
        </div>

        {activeCluster && (
          <div className="rounded-2xl p-4" style={{ background: CREAM, border: `1px solid ${LINE}` }}>
            <h3 className="font-bold" style={{ fontFamily: SERIF, color: INK }}>
              {activeCluster.name} — {activeCluster.listings.length} hirdetés
            </h3>
            <ul className="mt-2 divide-y" style={{ borderColor: LINE }}>
              {activeCluster.listings.slice(0, 8).map((listing) => (
                <li key={listing.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/listing/${listing.id}`)}
                    className="flex min-h-[44px] w-full items-center justify-between gap-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                    style={{ background: 'transparent', color: INK }}
                  >
                    <span className="min-w-0 truncate font-semibold">{listing.title}</span>
                    <span className="shrink-0 font-bold" style={{ color: BURGUNDY }}>
                      {communityPriceLabel(listing.listing_type, listing.price, formatPrice)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onSelectSettlement?.(activeCluster.name)}
              className="mt-2 inline-flex min-h-[44px] items-center text-sm font-bold [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] rounded-lg"
              style={{ color: BURGUNDY, background: 'transparent' }}
            >
              Keresés {activeCluster.name} környékén →
            </button>
          </div>
        )}
      </div>
      </div>
    </section>
  );
}
