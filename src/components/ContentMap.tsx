import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, Map as MapIcon, MapPin, X } from 'lucide-react';
import RealMap from './RealMap';
import { useRouter } from '../lib/router';
import {
  CONTENT_MAP_KIND_LABELS, clusterContentMapItems,
  type ContentMapItem, type ContentMapKind,
} from '../lib/contentMap';

/**
 * Egységes térképszakasz minden tartalmi oldalra.
 * - Alapból zárva, a lista után; csak a Térkép gombra nyílik ki.
 * - Jelölő településenként, darabszámmal; kattintásra az ottani
 *   találatok listája nyílik, találatra kattintva a részletoldal.
 * - Csak településszintű hely, pontos címet nem mutatunk.
 */
/** Egységes térkép-elérési pont minden tartalmi oldalon: azonos
 * felirat, ikon, méret és működés PC-n és mobilon. */
export function MapAccessButton({ targetId, label = 'Térkép' }: { targetId: string; label?: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        window.dispatchEvent(new CustomEvent('piac:open-map', { detail: { targetId } }));
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }}
      className="piac-map-access-button inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 py-3 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
      style={{ background: '#fffdf8', border: '2px solid #7a1f2b', color: '#7a1f2b' }}
    >
      <MapIcon className="h-5 w-5" aria-hidden="true" /> {label}
    </button>
  );
}

export default function ContentMap({
  title,
  items,
  loading = false,
  error = false,
  onRetry,
  emptyText,
  note,
  onOpenItem,
  id,
}: {
  title: string;
  items: ContentMapItem[];
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  emptyText: string;
  note?: string;
  onOpenItem?: (item: ContentMapItem) => void;
  id?: string;
}) {
  const { navigate } = useRouter();
  const [open, setOpen] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const onOpenMap = (event: Event) => {
      const targetId = (event as CustomEvent<{ targetId?: string }>).detail?.targetId;
      if (!id || targetId !== id) return;
      setOpen(true);
      requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    };
    window.addEventListener('piac:open-map', onOpenMap);
    return () => window.removeEventListener('piac:open-map', onOpenMap);
  }, [id]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const { clusters, mappedCount, unmappedCount } = useMemo(
    () => clusterContentMapItems(items),
    [items],
  );
  const kindCounts = useMemo(() => {
    const counts = new Map<ContentMapKind, number>();
    for (const cluster of clusters) {
      for (const item of cluster.items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    }
    return [...counts.entries()];
  }, [clusters]);
  const active = clusters.find((c) => c.key === selectedKey) ?? null;
  const kindBreakdown = (items: ContentMapItem[]) => {
    const counts = new Map<ContentMapKind, number>();
    for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
    return [...counts.entries()]
      .map(([kind, count]) => `${CONTENT_MAP_KIND_LABELS[kind]}: ${count}`)
      .join(' · ');
  };

  const center = clusters.length
    ? (() => {
        // Találatszámmal súlyozott középpont: egy távoli egyes találat
        // ne húzza országos zoomra a térképet a sűrű helyi találatokról.
        const weight = (c: (typeof clusters)[number]) => Math.sqrt(c.items.length);
        const total = clusters.reduce((s, c) => s + weight(c), 0);
        return {
          lat: clusters.reduce((s, c) => s + c.settlement.lat * weight(c), 0) / total,
          lng: clusters.reduce((s, c) => s + c.settlement.lng * weight(c), 0) / total,
        };
      })()
    : { lat: 47.7856, lng: 18.7403 };
  const spreadKm = clusters.length
    ? Math.max(8, ...clusters.map((c) => {
        const dLat = (c.settlement.lat - center.lat) * 111.32;
        const dLng = (c.settlement.lng - center.lng) * 111.32 * Math.cos((center.lat * Math.PI) / 180);
        return Math.sqrt(dLat * dLat + dLng * dLng) + 4;
      }))
    : 25;

  function openItem(item: ContentMapItem) {
    if (onOpenItem) onOpenItem(item);
    else if (item.href) navigate(item.href);
  }
  function selectCluster(key: string | null) {
    setSelectedKey(key);
    if (key) {
      // Mobilon a lista a térkép alatt nyílik: görgessünk oda, különben
      // úgy tűnik, a jelölőre kattintásra nem történt semmi. A fejléc és
      // az alsó navigáció magasságát scroll-margin kezeli (index.css).
      requestAnimationFrame(() => panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }

  return (
    <section
      ref={sectionRef}
      id={id}
      aria-label={title}
      data-hide-chat-launcher="true"
      className="piac-content-map overflow-hidden rounded-[2rem] border border-[#e3d5bd] bg-[#fffdf8] shadow-[0_24px_60px_-32px_rgba(38,34,31,0.45)]"
    >
      <div aria-hidden="true" className="h-1.5" style={{ background: 'linear-gradient(90deg,#7a1f2b,#c9a86a 55%,#7a1f2b)' }} />
      <div className="px-5 pb-5 pt-5 sm:px-7">
        <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-[#7a1f2b]">
          <MapIcon className="h-4 w-4" aria-hidden="true" /> Térkép · településszinten
        </p>
        <h2 className="mt-1 font-serif text-2xl leading-tight text-[#211d1a] [overflow-wrap:anywhere]">{title}</h2>
        <p role="status" className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#6b5f52] [overflow-wrap:anywhere]">
          {loading
            ? 'Találatok betöltése a térképre…'
            : error
              ? 'A térkép találatai most nem tölthetők be. Ez betöltési hiba, nem azt jelenti, hogy nincs találat.'
              : mappedCount > 0
                ? `${mappedCount} találat ${clusters.length} településen. Kattints egy jelölőre, és listázzuk az ottani találatokat. Pontos címet sosem mutatunk.`
                : emptyText}
          {!loading && !error && unmappedCount > 0 && (
            <> További {unmappedCount} betöltött találat helyadat nélkül nem tehető térképre, a listában ettől még megtalálod.</>
          )}
          {note ? <> {note}</> : null}
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id ? `${id}-body` : undefined}
          onClick={() => setOpen((value) => !value)}
          className="mt-4 inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
          style={{ background: '#7a1f2b' }}
        >
          <MapIcon className="h-5 w-5" aria-hidden="true" />
          {open ? 'Térkép bezárása' : 'Térkép megnyitása'}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
        {open && kindCounts.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Találattípusok a térképen">
            {kindCounts.map(([kind, count]) => (
              <li key={kind} className="rounded-full border border-[#e3d5bd] bg-[#f7f1e7] px-3 py-1.5 text-xs font-bold text-[#5f1620]">
                {CONTENT_MAP_KIND_LABELS[kind]}: {count}
              </li>
            ))}
          </ul>
        )}
      </div>

      {open && (
      <div id={id ? `${id}-body` : undefined} className={`grid items-start gap-0 ${clusters.length ? 'lg:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]' : 'lg:grid-cols-1'}`}>
        <div className="relative min-w-0 px-3 pb-3 pt-3 sm:px-5 sm:pb-5">
          <RealMap
            points={clusters.map((cluster) => ({
              id: cluster.key,
              lat: cluster.settlement.lat,
              lng: cluster.settlement.lng,
              title: `${cluster.settlement.name} — ${cluster.items.length} találat`,
              subtitle: kindBreakdown(cluster.items),
              badge: cluster.items.length > 99 ? '99+' : String(cluster.items.length),
            }))}
            center={center}
            radiusKm={spreadKm}
            height={420}
            selectedId={selectedKey}
            onSelect={(pt) => selectCluster(pt ? pt.id : null)}
            onOpen={(pt) => selectCluster(pt.id)}
          />
          {!loading && error && clusters.length === 0 && (
            <div className="absolute inset-x-6 bottom-20 flex justify-center sm:left-10 sm:justify-start">
              <div role="alert" className="max-w-sm rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 shadow-lg">
                <p className="font-serif font-bold text-[#211d1a]">A térkép most nem tölthető be</p>
                {onRetry && (
                  <button type="button" onClick={onRetry}
                    className="mt-3 inline-flex min-h-[44px] items-center rounded-full bg-[#7a1f2b] px-4 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                    Újrapróbálom
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className={`px-5 pb-5 pt-2 lg:pt-5 ${clusters.length ? 'lg:max-h-[460px] lg:overflow-y-auto' : 'lg:pb-5'}`}
          style={{ background: '#fffdf8' }}
          aria-label="Települések és találatok">
          {clusters.length > 0 ? (
            <ul className="space-y-1.5">
              {clusters.map((cluster) => {
                const isSelected = cluster.key === selectedKey;
                return (
                  <li key={cluster.key}>
                    <button type="button" onClick={() => selectCluster(isSelected ? null : cluster.key)}
                      aria-pressed={isSelected}
                      className="flex min-h-[48px] w-full items-center gap-2.5 rounded-2xl px-3.5 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                      style={isSelected
                        ? { background: '#7a1f2b', color: '#fff', border: '1px solid #c9a86a' }
                        : { background: '#fffdf8', color: '#211d1a', border: '1px solid #e3d5bd' }}>
                      <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" style={{ color: isSelected ? '#fff' : '#c9a86a' }} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-serif font-bold [overflow-wrap:anywhere]">{cluster.settlement.name}</span>
                        <span className="block text-xs opacity-80 [overflow-wrap:anywhere]">
                          {kindBreakdown(cluster.items)}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold"
                        style={{ background: '#c9a86a', color: '#26221f' }}
                        aria-label={`${cluster.items.length} találat`}>
                        {cluster.items.length}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm leading-relaxed text-[#6b5f52]">
              {loading ? 'Betöltés…' : 'Ha lesz helyadattal rendelkező találat, itt településenként listázzuk.'}
            </p>
          )}

          {active && (
            <div ref={panelRef} className="piac-content-map__panel mt-5 scroll-mt-28 rounded-3xl border border-[#c9a86a] bg-[#fffdf8] p-4">
              <div className="flex items-start gap-2">
                <h3 className="min-w-0 flex-1 font-serif text-lg font-bold text-[#211d1a] [overflow-wrap:anywhere]">
                  {active.settlement.name} — {active.items.length} találat
                </h3>
                <button type="button" onClick={() => setSelectedKey(null)}
                  aria-label={`${active.settlement.name} részleteinek bezárása`}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#f7f1e7] text-[#5f1620] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <ul className="mt-2 divide-y divide-[#e3d5bd]">
                {active.items.slice(0, 12).map((item) => (
                  <li key={`${item.kind}-${item.id}`}>
                    <a href={item.href || '#'} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); openItem(item); }}
                      className="flex min-h-[56px] w-full items-center gap-3 rounded-lg py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl border border-[#e3d5bd] object-cover" />
                      ) : (
                        <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#e3d5bd] bg-[#f7f1e7] font-serif text-base font-bold text-[#7a1f2b]">{item.title.trim().charAt(0).toUpperCase() || 'P'}</span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-[#211d1a] [overflow-wrap:anywhere]">{item.title}</span>
                        <span className="block text-xs text-[#6b5f52] [overflow-wrap:anywhere]">
                          {CONTENT_MAP_KIND_LABELS[item.kind]}{item.subtitle ? ` · ${item.subtitle}` : ''}
                        </span>
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-[#7a1f2b]" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
              {active.items.length > 12 && (
                <p className="mt-1 text-xs text-[#6b5f52]">+ {active.items.length - 12} további találat a listában.</p>
              )}
            </div>
          )}
          {!active && clusters.length > 0 && (
            <p className="mt-5 text-sm leading-relaxed text-[#6b5f52]">
              Kattints egy bordó jelvényre a térképen vagy egy településre, és itt listázzuk az ottani találatokat.
            </p>
          )}
        </aside>
      </div>
      )}
    </section>
  );
}
