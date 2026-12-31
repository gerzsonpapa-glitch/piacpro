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
/**
 * Olyan zoom, amelynél a teljes keresési kör (átmérő) belefér a térképbe.
 * A régi fix tábla (25 km -> 11-es zoom) mellett a kör alja/teteje kilógott,
 * és a körön belüli jelölő (pl. Kesztölc Esztergom felől) eltűnt a kép alján.
 */
function fitZoomForRadius(lat: number, radiusKm: number, size: { w: number; h: number }) {
  const usable = Math.max(160, Math.min(size.w, size.h) - 48);
  const z = Math.log2((156543.03392 * Math.cos((lat * Math.PI) / 180) * usable) / (1400 * radiusKm));
  // Alapnézet ne országos legyen utcák nélkül: helyi körben legalább
  // település/utcaszint, távoli találatnál „Mutasd mindet” segít.
  const minInitial = radiusKm <= 10 ? 12 : radiusKm <= 25 ? 11 : radiusKm <= 60 ? 10 : 8;
  return Math.min(MAX_Z, Math.max(minInitial, Math.floor(z)));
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
  onSelect,
  selectedId,
  height = 460,
}: {
  points: MapPoint[];
  center?: { lat: number; lng: number } | null;
  radiusKm?: number;
  onOpen?: (p: MapPoint) => void;
  onSelect?: (p: MapPoint | null) => void;
  selectedId?: string | null;
  height?: number;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: height });
  const [zoom, setZoom] = useState(radiusKm && radiusKm<=10?12:11);
  const [view, setView] = useState<{ lat: number; lng: number }>(
    center ?? points[0] ?? { lat: 47.16, lng: 19.5 },
  );
  const [internalSelected, setInternalSelected] = useState<MapPoint | null>(null);
  const selected = selectedId !== undefined
    ? points.find((p) => p.id === selectedId) ?? null
    : internalSelected;
  const setSelected = (p: MapPoint | null) => { setInternalSelected(p); onSelect?.(p); };
  const drag = useRef<{ x: number; y: number; lat: number; lng: number; moved: boolean } | null>(null);
  // Húzás után a kattintás ne válasszon jelölőt (a click a pointerup után érkezik).
  const dragMovedRef = useRef(false);
  // Amíg a felhasználó nem nyúlt a térképhez, a nézet a körzethez illeszkedik
  // (méretváltozáskor is); kézi nagyítás/húzás után nem rántjuk vissza.
  const interactedRef = useRef(false);
  const lastWheelZoomRef = useRef(0);
  const lastTapRef = useRef<{t:number,x:number,y:number}|null>(null);
  const pointersRef = useRef(new Map<number,{x:number,y:number}>());
  const pinchRef = useRef<number|null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Középpont/sugár változáskor újra illeszkedünk a körzetre.
  useEffect(() => { interactedRef.current = false; }, [center?.lat, center?.lng, radiusKm]);
  useEffect(() => {
    if (center && !interactedRef.current) {
      setView(center);
      if (radiusKm) setZoom(fitZoomForRadius(center.lat, radiusKm, size));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.lat, center?.lng, radiusKm, size.w, size.h]);

  // Ctrl+görgő / csippentés: egy mozdulat sok wheel-eseményt küld, eseményenként
  // zoomolva a térkép több szintet ugrott és a jelölők eltűntek. 300 ms-onként
  // legfeljebb egy szint, nem-passzív figyelővel, hogy az oldal se zoomoljon.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheelZoomRef.current < 300) return;
      lastWheelZoomRef.current = now;
      interactedRef.current = true;
      setZoom((z) => Math.min(MAX_Z, Math.max(MIN_Z, z + (e.deltaY < 0 ? 1 : -1))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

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

  const zoomBy = (d: number) => {
    interactedRef.current = true;
    setZoom((z) => Math.min(MAX_Z, Math.max(MIN_Z, z + d)));
  };
  const zoomAt = (clientX:number, clientY:number, d:number) => {
    const el=boxRef.current; if(!el) return;
    const rect=el.getBoundingClientRect();
    const nz=Math.min(MAX_Z, Math.max(MIN_Z, zoom+d)); if(nz===zoom) return;
    const dx=clientX-rect.left-size.w/2, dy=clientY-rect.top-size.h/2;
    const factor=2**(nz-zoom);
    const c=project(view.lat,view.lng,zoom);
    interactedRef.current=true;
    setView(unproject(c.x+dx-dx/factor, c.y+dy-dy/factor, zoom));
    setZoom(nz);
  };

  // Vissza a körzethez: középpont ÉS a körzethez illő zoom (eddig csak a
  // középpont állt vissza, a túl közeli zoom miatt a jelölők kint maradtak).
  const resetView = () => {
    if (!center) return;
    interactedRef.current = false;
    setView(center);
    if (radiusKm) setZoom(fitZoomForRadius(center.lat, radiusKm, size));
  };

  // Minden jelölő látszódjon: a jelölők befoglaló téglalapjához illesztünk.
  const showAllPoints = () => {
    if (!points.length) { resetView(); return; }
    const lats = points.map((p) => p.lat);
    const lngs = points.map((p) => p.lng);
    const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const midLng = (Math.min(...lngs) + Math.max(...lngs)) / 2;
    const dxKm = (Math.max(...lngs) - Math.min(...lngs)) * 111.32 * Math.cos((midLat * Math.PI) / 180);
    const dyKm = (Math.max(...lats) - Math.min(...lats)) * 110.57;
    const needMpp = Math.max(
      (dxKm * 1000) / Math.max(160, size.w - 96),
      (dyKm * 1000) / Math.max(160, size.h - 140),
      1,
    );
    const z = Math.floor(Math.log2((156543.03392 * Math.cos((midLat * Math.PI) / 180)) / needMpp));
    interactedRef.current = true;
    setView({ lat: midLat, lng: midLng });
    setZoom(Math.min(MAX_Z, Math.max(MIN_Z, z)));
  };

  const offscreenCount = points.filter((p) => {
    const s = toScreen(p.lat, p.lng);
    return s.left < 0 || s.top < 0 || s.left > size.w || s.top > size.h;
  }).length;

  const radiusPx = center && radiusKm
    ? (radiusKm * 1000) / (156543.03392 * Math.cos((center.lat * Math.PI) / 180) / 2 ** zoom)
    : 0;
  const centerScreen = center ? toScreen(center.lat, center.lng) : null;
  // Átfedő jelölők szétcsúsztatása képernyő-térben, hogy mindegyik
  // kattintható maradjon; a popup farka a megjelenített jelölőre mutat.
  const markerPositions = (() => {
    const placed: { left: number; top: number }[] = [];
    const map = new Map<string, { left: number; top: number }>();
    for (const p of points) {
      const s = toScreen(p.lat, p.lng);
      let { left, top } = s;
      for (let attempt = 0; attempt < 12; attempt += 1) {
        const clash = placed.some((q) => Math.abs(q.left - left) < 48 && Math.abs(q.top - top) < 48);
        if (!clash) break;
        const angle = attempt * 2.399963;
        const dist = 34 + attempt * 10;
        left = s.left + Math.cos(angle) * dist;
        top = s.top + Math.sin(angle) * dist * 0.72;
      }
      placed.push({ left, top });
      map.set(p.id, { left, top });
    }
    return map;
  })();
  const selectedScreen = selected ? markerPositions.get(selected.id) ?? toScreen(selected.lat, selected.lng) : null;
  const popupWidth = Math.min(320, Math.max(240, size.w - 24));
  const popupLeft = selectedScreen
    ? Math.min(Math.max(12, selectedScreen.left - popupWidth / 2), Math.max(12, size.w - popupWidth - 12))
    : 12;
  const popupAbove = selectedScreen ? selectedScreen.top > size.h * 0.52 : false;
  const popupTailLeft = selectedScreen
    ? Math.min(Math.max(24, selectedScreen.left - popupLeft), popupWidth - 24)
    : popupWidth / 2;

  // Kiválasztáskor a jelölőt a popuphoz illő helyre hozzuk: középre és
  // kicsit lejjebb, így a popup nem tolódik el oldalra a markertől,
  // csak a térképen belül maradáshoz szükséges mértékben.
  const centeredSelectionRef = useRef<string | null>(null);
  const centerSelectedPoint = (point: MapPoint) => {
    const screen = toScreen(point.lat, point.lng);
    const desiredX = size.w / 2;
    const desiredY = size.h * 0.58;
    const dx = screen.left - desiredX;
    const dy = screen.top - desiredY;
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    interactedRef.current = true;
    setView(unproject(centerPx.x + dx, centerPx.y + dy, zoom));
  };
  useEffect(() => {
    if (!selected) { centeredSelectionRef.current = null; return; }
    if (centeredSelectionRef.current === selected.id) return;
    centeredSelectionRef.current = selected.id;
    centerSelectedPoint(selected);
    // Csak kiválasztásváltáskor igazítunk; húzáskor a popup követi a markert.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  return (
    <div
      ref={boxRef}
      className="piac-real-map relative w-full overflow-hidden rounded-[1.75rem] border border-[#e3d5bd] bg-[#f3ead8] shadow-[0_24px_55px_-28px_rgba(90,60,30,0.45)] ring-1 ring-white/60 select-none touch-none cursor-grab active:cursor-grabbing"
      style={{ height }}
      role="application"
      aria-label="Térkép jelölőkkel"
      onDoubleClick={(e)=>{e.preventDefault(); zoomAt(e.clientX,e.clientY,1);}}
      onPointerDown={(e) => {
        pointersRef.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(pointersRef.current.size===2){const a=[...pointersRef.current.values()]; pinchRef.current=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y); drag.current=null; return;}
        drag.current = { x: e.clientX, y: e.clientY, lat: view.lat, lng: view.lng, moved: false };
        dragMovedRef.current = false;
        try{(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);}catch{/* pointer capture nem kötelező */}
      }}
      onPointerMove={(e) => {
        if(pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(pointersRef.current.size===2 && pinchRef.current){
          const a=[...pointersRef.current.values()]; const dist=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);
          if(Math.abs(dist-pinchRef.current)>24){zoomAt((a[0].x+a[1].x)/2,(a[0].y+a[1].y)/2,dist>pinchRef.current?1:-1); pinchRef.current=dist;}
          return;
        }
        if (!drag.current) return;
        const dx = e.clientX - drag.current.x;
        const dy = e.clientY - drag.current.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) { drag.current.moved = true; interactedRef.current = true; }
        const start = project(drag.current.lat, drag.current.lng, zoom);
        setView(unproject(start.x - dx, start.y - dy, zoom));
      }}
      onPointerUp={(e) => {
        pointersRef.current.delete(e.pointerId); if(pointersRef.current.size<2) pinchRef.current=null;
        const moved=Boolean(drag.current?.moved); dragMovedRef.current=moved; drag.current=null;
        if(!moved && e.pointerType!=='mouse'){
          const now=Date.now(), last=lastTapRef.current;
          if(last && now-last.t<350 && Math.hypot(e.clientX-last.x,e.clientY-last.y)<48){zoomAt(e.clientX,e.clientY,1); lastTapRef.current=null;}
          else lastTapRef.current={t:now,x:e.clientX,y:e.clientY};
        }
      }}
      onPointerCancel={(e) => { pointersRef.current.delete(e.pointerId); pinchRef.current=null; drag.current = null; }}
    >
      {tiles.map((t) => (
        <img
          key={t.key}
          src={t.url}
          alt=""
          draggable={false}
          className="piac-real-map__tile absolute pointer-events-none"
          style={{ left: t.left, top: t.top, width: TILE, height: TILE }}
        />
      ))}


      {centerScreen && radiusPx > 0 && (
        <div
          aria-hidden="true"
          className="absolute z-[6] rounded-full border-2 border-dashed border-[#7a1f2b]/45 bg-transparent pointer-events-none"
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
          <span className="block w-4 h-4 rounded-full bg-[#7a1f2b] border-[3px] border-white shadow-[0_0_0_6px_rgba(122,31,43,0.18),0_4px_12px_rgba(0,0,0,0.3)]" />
        </div>
      )}

      {points.map((p) => {
        const s = markerPositions.get(p.id) ?? toScreen(p.lat, p.lng);
        if (s.left < -40 || s.top < -40 || s.left > size.w + 40 || s.top > size.h + 40) return null;
        const active = selected?.id === p.id;
        return (
          <button
            key={p.id}
            type="button"
            aria-label={p.title}
            onPointerDown={(e)=>e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); if (dragMovedRef.current) { dragMovedRef.current = false; return; } centeredSelectionRef.current = p.id; centerSelectedPoint(p); setSelected(p); }}
            className="absolute flex min-h-[44px] min-w-[44px] -translate-x-1/2 -translate-y-full flex-col items-center justify-end group"
            style={{ left: s.left, top: s.top, zIndex: active ? 35 : 20 }}
          >
            <span
              className={`flex items-center justify-center min-w-9 h-9 px-2 rounded-full border-[2.5px] border-[#fffdf8] text-xs font-black text-white shadow-[0_8px_20px_rgba(95,22,32,0.42)] ring-1 ring-[#c9a86a]/70 transition group-hover:-translate-y-0.5 group-hover:scale-110 group-focus-visible:outline-none group-focus-visible:ring-2 group-focus-visible:ring-[#7a1f2b] ${active ? 'scale-110' : ''}`}
              style={{ background: active ? 'linear-gradient(150deg,#7a1f2b,#4a1019)' : 'linear-gradient(150deg,#93303f,#6d1a26)' }}
            >
              {p.badge ?? '●'}
            </span>
            <span className="block w-2.5 h-2.5 mx-auto -mt-[7px] rotate-45 bg-[#6d1a26] border-r-2 border-b-2 border-[#fffdf8] shadow" />
          </button>
        );
      })}

      {offscreenCount > 0 && (
        <button
          type="button"
          onClick={showAllPoints}
          className="piac-real-map__offscreen absolute left-3 top-3 z-30 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#e3d5bd] bg-[#fffdf8]/95 px-4 py-2 text-[13px] font-bold text-[#5f1620] shadow-[0_12px_30px_rgba(90,60,30,0.22)] backdrop-blur transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
        >
          {offscreenCount} jelölő a térképen kívül · Mutasd mindet
        </button>
      )}

      <div className="absolute right-3 top-3 z-30 flex flex-col overflow-hidden rounded-2xl border border-[#e3d5bd] bg-[#fffdf8]/95 shadow-[0_12px_30px_rgba(90,60,30,0.22)] backdrop-blur">
        <button type="button" aria-label="Nagyítás" onClick={() => zoomBy(1)} className="flex h-11 w-11 items-center justify-center text-[#26221f] transition hover:bg-[#7a1f2b]/10 hover:text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a1f2b]"><Plus className="w-5 h-5" /></button>
        <span aria-hidden="true" className="mx-2.5 h-px bg-[#e3d5bd]" />
        <button type="button" aria-label="Kicsinyítés" onClick={() => zoomBy(-1)} className="flex h-11 w-11 items-center justify-center text-[#26221f] transition hover:bg-[#7a1f2b]/10 hover:text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a1f2b]"><Minus className="w-5 h-5" /></button>
        {center && (
          <>
            <span aria-hidden="true" className="mx-2.5 h-px bg-[#e3d5bd]" />
            <button type="button" aria-label="Körzet mutatása" title="Körzet mutatása" onClick={resetView} className="flex h-11 w-11 items-center justify-center text-[#7a1f2b] transition hover:bg-[#7a1f2b]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a1f2b]"><LocateFixed className="w-5 h-5" /></button>
          </>
        )}
      </div>

      {selected && (
        <div className="piac-real-map__popup absolute z-40 rounded-3xl bg-[#fffdf8] shadow-[0_20px_45px_rgba(90,60,30,0.38)] border-2 border-[#c9a86a]" style={{ width: popupWidth, left: popupLeft, ...(popupAbove ? { bottom: Math.max(56, size.h - (selectedScreen?.top ?? size.h) + 14) } : { top: Math.min(size.h - 150, (selectedScreen?.top ?? 0) + 14) }) }}>
          <span aria-hidden="true" className={`absolute h-4 w-4 rotate-45 border-[#c9a86a] bg-[#fffdf8] ${popupAbove ? '-bottom-2 border-b-2 border-r-2' : '-top-2 border-l-2 border-t-2'}`} style={{ left: popupTailLeft - 8 }} />
          <button type="button" aria-label="Bezárás" onClick={() => setSelected(null)} className="absolute right-1 top-1 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6b5f52] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"><X className="w-4 h-4" /></button>
          <div className="overflow-y-auto overscroll-contain rounded-3xl p-4" style={{ maxHeight: Math.max(140, size.h - 128) }}>
          <p className="font-bold text-[#26221f] pr-11 [overflow-wrap:anywhere]">{selected.title}</p>
          {selected.subtitle && <p className="text-sm text-[#6b5f52] mt-0.5 [overflow-wrap:anywhere]">{selected.subtitle}</p>}
          {onOpen && (
            <button
              type="button"
              onClick={() => onOpen(selected)}
              className="mt-3 min-h-[44px] rounded-full px-5 py-2.5 text-sm font-bold text-white shadow-[0_10px_24px_rgba(122,31,43,0.35)] transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" style={{ background: 'linear-gradient(150deg,#93303f,#6d1a26)' }}
            >
              Megnézem
            </button>
          )}
          </div>
        </div>
      )}

      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noreferrer"
        className="absolute right-2 bottom-2 z-30 inline-flex min-h-[44px] items-center rounded-full bg-[#fffdf8] px-3 py-0.5 text-[10px] text-[#6b5f52] shadow-sm"
      >
        © OpenStreetMap közreműködők
      </a>
      {points.length > 0 && (
        <span className="absolute left-2 bottom-14 z-30 max-w-[calc(100%-1rem)] rounded-full bg-[#fffdf8] px-2.5 py-1 text-[11px] font-semibold text-[#6b5f52] shadow-sm">
          Húzd a térképet · dupla koppintás: nagyítás
        </span>
      )}
    </div>
  );
}
