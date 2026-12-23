import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useRouter } from '../lib/router';
import {
  fetchGlobalSearch, groupGlobalSearchItems, keywordSuggestions,
  type GlobalSearchItem,
} from '../lib/globalSearch';

/**
 * Globális keresőmező élő javaslatokkal: félig beírt szóra is feldobja
 * a lehetőségeket, kategóriánként csoportosítva (hirdetés, vállalkozás,
 * termelő, állás, álláskereső, közösségi). Enter = teljes keresés.
 */
export default function GlobalSearchBox({
  value, onChange, placeholder = 'Mit keresel?',
  ariaLabel = 'Globális keresés mindenhol', autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
}) {
  const { navigate } = useRouter();
  const [items, setItems] = useState<GlobalSearchItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  // Csak akkor nyíljon javaslatpanel, ha a felhasználó gépelt ebbe a mezőbe.
  // Keresési találati oldal betöltésekor (q a címben) a panel takarta a találatot.
  const typedRef = useRef(false);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      // A keresőgomb a panelen kívül van: mousedownra bezárva a panel
      // (mobilon statikus) elmozdítja a gombot, így az első kattintás
      // csak bezárt, keresés nem indult. Submit gombnál nem zárunk,
      // a form elküldése navigál.
      if (target.closest?.('button[type="submit"]')) return;
      if (ref.current && !ref.current.contains(target)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  useEffect(() => {
    const q = value.trim();
    if (q.length < 2 || !typedRef.current) { setItems([]); setOpen(false); setLoading(false); return; }
    // Azonnali kulcsszó-javaslat, amíg az élő találatok megérkeznek.
    setItems(keywordSuggestions(q));
    setOpen(true);
    setLoading(true);
    setActiveIndex(-1);
    const mySeq = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const result = await fetchGlobalSearch(q);
        if (seq.current !== mySeq) return;
        setItems(result);
      } catch {
        if (seq.current === mySeq) setItems(keywordSuggestions(q));
      } finally {
        if (seq.current === mySeq) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [value]);

  const groups = groupGlobalSearchItems(items);
  const flat = groups.flatMap((g) => g.items);

  function go(item: GlobalSearchItem) {
    setOpen(false);
    navigate(item.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    // Escape csak a panelt zárja, a beírt szöveget nem törli
    // (type=search esetén a böngésző alapból törölné).
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); return; }
    // Enter = teljes keresés: a javaslatpanel ne maradjon nyitva a találat fölött.
    if (e.key === 'Enter' && !(open && activeIndex >= 0 && flat[activeIndex])) setOpen(false);
    if (!open || flat.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, flat.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, -1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && flat[activeIndex]) {
      e.preventDefault();
      go(flat[activeIndex]);
    }
  }

  let flatIndex = -1;
  return (
    <div ref={ref} className="relative min-w-0 flex-1">
      <label className="piac-global-search flex min-h-[48px] min-w-0 items-center gap-2.5 px-3.5">
        <Search className="h-5 w-5 shrink-0" style={{ color: '#7a1f2b' }} aria-hidden="true" />
        <input
          value={value}
          onChange={(e) => { typedRef.current = true; onChange(e.target.value); }}
          onFocus={() => { if (typedRef.current && value.trim().length >= 2) setOpen(true); }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-autocomplete="list"
          role="combobox"
          autoComplete="off"
          autoFocus={autoFocus}
          type="text" inputMode="search" enterKeyHint="search"
          className="piac-global-search__input min-h-[44px] min-w-0 flex-1 py-2.5 text-[15px] leading-6 outline-none"
        />
        {value && (
          <button type="button" aria-label="Keresőszó törlése"
            onClick={() => { onChange(''); setOpen(false); }}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
            style={{ color: '#6b5f52' }}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </label>
      {open && (
        <div
          role="listbox" aria-label="Keresési javaslatok"
          className="max-sm:static sm:absolute sm:left-0 sm:right-0 sm:top-full z-40 mt-2 max-h-[70vh] overflow-y-auto rounded-2xl bg-[#fffdf8] p-2 text-left shadow-2xl sm:min-w-[420px]"
          style={{ border: '1px solid #e3d5bd' }}
        >
          <div className="flex items-center justify-between gap-2 px-3 pb-1 pt-2">
            <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: '#6b5f52' }}>Javaslatok</span>
            <button type="button" aria-label="Javaslatok bezárása" onClick={() => setOpen(false)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
              style={{ color: '#6b5f52' }}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {loading && <p className="px-3 py-2 text-sm" style={{ color: '#6b5f52' }}>Keresés mindenhol…</p>}
          {!loading && flat.length === 0 && (
            <p className="px-3 py-2 text-sm [overflow-wrap:anywhere]" style={{ color: '#6b5f52' }}>
              Nincs találat erre: „{value.trim()}”. Enterrel így is kereshetsz.
            </p>
          )}
          {groups.map((group) => (
            <div key={group.group} className="py-1">
              <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider" style={{ color: '#7a1f2b' }}>
                {group.label}
              </p>
              {group.items.map((item) => {
                flatIndex += 1;
                const idx = flatIndex;
                return (
                  <button
                    key={item.id} type="button" role="option" aria-selected={idx === activeIndex}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => go(item)}
                    className="flex min-h-[44px] w-full min-w-0 flex-col items-start justify-center rounded-xl px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]"
                    style={{ background: idx === activeIndex ? '#7a1f2b14' : 'transparent' }}
                  >
                    <span className="block max-w-full truncate text-[15px] font-semibold" style={{ color: '#211d1a' }}>{item.title}</span>
                    {item.subtitle && (
                      <span className="line-clamp-1 max-w-full text-sm" style={{ color: '#6b5f52' }}>{item.subtitle}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
