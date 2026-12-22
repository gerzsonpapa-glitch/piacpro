import { useEffect, useMemo, useRef, useState } from 'react';
import { LocateFixed, Minus, Plus, X } from 'lucide-react';

/**
 * Rendes, mozgatható térkép OpenStreetMap csempékkel, saját motorral
 * (nincs Leaflet/CDN könyvtár). Húzható, nagyítható gombbal és görgővel,
 * jelölők kattinthatók. Csempék: © OpenStreetMap közreműködők.
 * Csak településszintű/kerekített pontot kap, pontos címet nem mutat.
 */
export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  badge?: string;
  href?: string;
}

const TILE = 256;
const MIN_Z = 7;
const MAX_Z = 16;

function project(lat: number, lng: number, z: number) {
  const scale = TILE * 2 ** z;
  const x = ((lng + 180) / 360) * scale;
  const sin = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}
function unproject(x: number, y: number, z: number) {
  const scale = TILE * 2 ** z;
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

export default function RealMap({
  points,
  center,
  radiusKm,
  onOpen,
  height = 460,
}: {
  points: MapPoint[];
  center?: { lat: number; lng: number } | null;
  radiusKm?: number;
  onOpen?: (p: MapPoint) => void;
  height?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: height });
  const [zoom, setZoom] = useState(10);
  const [view, setView] = useState<{ lat: number; lng: number }>(
    center ?? points[0] ?? { lat: 47.16, lng: 19.5 },
  );
  const [selected, setSelected] = useState<MapPoint | null>(null);
  const drag = useRef<{ x: number; y: number; lat: number; lng: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Középpont/sugár változáskor illeszkedjünk a körzetre.
  useEffect(() => {
    if (center) {
      setView(center);
      if (radiusKm) setZoom(radiusKm <= 10 ? 12 : radiusKm <= 25 ? 11 : radiusKm <= 50 ? 10 : 9);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.lat, center?.lng, radiusKm]);

  const centerPx = project(view.lat, view.lng, zoom);
  const origin = { x: centerPx.x - size.w / 2, y: centerPx.y - size.h / 2 };

  const tiles = useMemo(() => {
    const list: { key: string; url: string; left: number; top: number }[] = [];
    const max = 2 ** zoom;
    const x0 = Math.floor(origin.x / TILE);
    const x1 = Math.floor((origin.x + size.w) / TILE);
    const y0 = Math.floor(origin.y / TILE);
    const y1 = Math.floor((origin.y + size.h) / TILE);
    for (let tx = x0; tx <= x1; tx += 1) {
      for (let ty = y0; ty <= y1; ty += 1) {
        if (ty < 0 || ty >= max) continue;
        const wrapped = ((tx % max) + max) % max;
        list.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://tile.openstreetmap.org/${zoom}/${wrapped}/${ty}.png`,
          left: tx * TILE - origin.x,
          top: ty * TILE - origin.y,
        });
      }
    }
    return list;
  }, [zoom, origin.x, origin.y, size.w, size.h]);

  const toScreen = (lat: number, lng: number) => {
    const p = project(lat, lng, zoom);
    return { left: p.x - origin.x, top: p.y - origin.y };
  };

  const zoomBy = (d: number) => setZoom((z) => Math.min(MAX_Z, Math.max(MIN_Z, z + d)));

  const radiusPx = center && radiusKm
    ? (radiusKm * 1000) / (156543.03392 * Math.cos((center.lat * Math.PI) / 180) / 2 ** zoom)
    : 0;
  const centerScreen = center ? toScreen(center.lat, center.lng) : null;

  return (
    <div
      ref={boxRef}
      className="relative w-full overflow-hidden rounded-3xl border border-[#e3d5bd] bg-[#eef0e6] select-none touch-none"
      style={{ height }}
      role="application"
      aria-label="Térkép jelölőkkel"
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, lat: view.lat, lng: view.lng, moved: false };
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const dx = e.clientX - drag.current.x;
        const dy = e.clientY - drag.current.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.current.moved = true;
        const start = project(drag.current.lat, drag.current.lng, zoom);
        setView(unproject(start.x - dx, start.y - dy, zoom));
      }}
      onPointerUp={() => { drag.current = null; }}
      onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1); } }}
    >
      {tiles.map((t) => (
        <img
          key={t.key}
          src={t.url}
          alt=""
          draggable={false}
          className="absolute pointer-events-none"
          style={{ left: t.left, top: t.top, width: TILE, height: TILE }}
        />
      ))}

      {centerScreen && radiusPx > 0 && (
        <div
          className="absolute rounded-full border-2 border-[#7a1f2b]/50 bg-[#7a1f2b]/10 pointer-events-none"
          style={{
            left: centerScreen.left - radiusPx,
            top: centerScreen.top - radiusPx,
            width: radiusPx * 2,
            height: radiusPx * 2,
          }}
        />
      )}
      {centerScreen && (
        <div
          className="absolute z-10 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ left: centerScreen.left, top: centerScreen.top }}
          aria-label="A helyzeted"
        >
          <span className="block w-4 h-4 rounded-full bg-[#2563eb] border-[3px] border-white shadow-lg" />
        </div>
      )}

      {points.map((p) => {
        const s = toScreen(p.lat, p.lng);
        if (s.left < -40 || s.top < -40 || s.left > size.w + 40 || s.top > size.h + 40) return null;
        const active = selected?.id === p.id;
        return (
          <button
            key={p.id}
            type="button"
            aria-label={p.title}
            onClick={() => setSelected(p)}
            className="absolute z-20 -translate-x-1/2 -translate-y-full group"
            style={{ left: s.left, top: s.top }}
          >
            <span
              className={`flex items-center justify-center min-w-8 h-8 px-1.5 rounded-full border-2 border-white shadow-lg text-xs font-black text-white transition-transform group-hover:scale-110 ${active ? 'bg-[#5f1620] scale-110' : 'bg-[#7a1f2b]'}`}
            >
              {p.badge ?? '●'}
            </span>
            <span className="block w-2.5 h-2.5 mx-auto -mt-1.5 rotate-45 bg-[#7a1f2b] border-r-2 border-b-2 border-white" />
          </button>
        );
      })}

      <div className="absolute right-3 top-3 z-30 flex flex-col gap-1.5">
        <button type="button" aria-label="Nagyítás" onClick={() => zoomBy(1)} className="w-10 h-10 rounded-xl bg-[#fffdf8] shadow border border-[#e3d5bd] flex items-center justify-center text-[#26221f]"><Plus className="w-5 h-5" /></button>
        <button type="button" aria-label="Kicsinyítés" onClick={() => zoomBy(-1)} className="w-10 h-10 rounded-xl bg-[#fffdf8] shadow border border-[#e3d5bd] flex items-center justify-center text-[#26221f]"><Minus className="w-5 h-5" /></button>
        {center && (
          <button type="button" aria-label="Vissza a helyzetemhez" onClick={() => setView(center)} className="w-10 h-10 rounded-xl bg-[#fffdf8] shadow border border-[#e3d5bd] flex items-center justify-center text-[#7a1f2b]"><LocateFixed className="w-5 h-5" /></button>
        )}
      </div>

      {selected && (
        <div className="absolute left-3 bottom-8 z-30 max-w-[calc(100%-1.5rem)] sm:max-w-sm rounded-2xl bg-[#fffdf8] shadow-xl border border-[#e3d5bd] p-4">
          <button type="button" aria-label="Bezárás" onClick={() => setSelected(null)} className="absolute right-2 top-2 text-[#6b5f52]"><X className="w-4 h-4" /></button>
          <p className="font-bold text-[#26221f] pr-6">{selected.title}</p>
          {selected.subtitle && <p className="text-sm text-[#6b5f52] mt-0.5">{selected.subtitle}</p>}
          {onOpen && (
            <button
              type="button"
              onClick={() => onOpen(selected)}
              className="mt-3 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white"
            >
              Megnyitom
            </button>
          )}
        </div>
      )}

      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="absolute right-2 bottom-1.5 z-30 rounded bg-white/85 px-1.5 py-0.5 text-[10px] text-[#211d1a]"
      >
        © OpenStreetMap közreműködők
      </a>
      <span className="absolute left-2 bottom-1.5 z-30 rounded bg-white/85 px-1.5 py-0.5 text-[10px] text-[#211d1a]">
        Húzd a térképet, jelölőre kattints
      </span>
    </div>
  );
}
