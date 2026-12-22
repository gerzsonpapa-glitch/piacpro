import { useEffect, useRef, useState } from 'react';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { supabase } from '../lib/supabase';
import { meaningfulTextError, isMeaningfulText } from '../lib/meaningfulText';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import type { Producer, ProducerProduct } from '../lib/types';
import { MapPin, Star, CheckCircle2, Leaf, MessageCircle, Phone, Mail, Award, Clock, Package, Plus, Trash2, X, Save, ToggleLeft, ToggleRight, Sprout, Sun, Apple, Egg, Beef, MilkOff, FlaskConical, UtensilsCrossed, Tag, User, Camera, ImagePlus, CreditCard as Edit2, ChevronRight, ChevronLeft as ChevLeft, ShoppingCart, Minus, Send, Search, Loader2, Lock, Flag } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { useConfirm } from '../components/ConfirmModal';
import { useSEO } from '../lib/seo';
import { openConversationWithMessage, resolveConversationOpenUrl, isRpcFallbackError } from '../lib/conversations';
import Breadcrumb from '../components/navigation/Breadcrumb';
import FlowInfoBar from '../components/navigation/FlowInfoBar';
import { IMAGE_ACCEPT, validateImageFile, validateImageFiles } from '../lib/uploadValidation';
import { prepareImageForUpload, type ImageUploadProfile } from '../lib/imageUpload';
import { producerColumns, PRODUCER_PRODUCT_COLUMNS } from '../lib/publicColumns';
import { PUBLIC_PROFILE_COLUMNS } from '../lib/profileColumns';
import { runResilient, badColumnFromError, CORE_PRODUCER_COLUMNS, CORE_PROFILE_COLUMNS } from '../lib/resilientQuery';
import ShareButton from '../components/ShareButton';
import FollowButton from '../components/profile/FollowButton';
import ModalPortal from '../components/ModalPortal';
import ReportModal from '../components/ReportModal';
import { roundCoordinate } from '../lib/coordinates';
import { userStorageKey } from '../lib/userStorage';
import { PRODUCER_CATEGORIES } from '../lib/categoryTree';
import PageArtwork from '../components/PageArtwork';
import { DEFAULT_ARTWORK, isLegacyZoneImage } from '../lib/defaultArtwork';

// ── Hungarian counties ─────────────────────────────────────────────────────────
const HU_COUNTIES = [
  'Bács-Kiskun', 'Baranya', 'Békés', 'Borsod-Abaúj-Zemplén', 'Budapest',
  'Csongrád-Csanád', 'Fejér', 'Győr-Moson-Sopron', 'Hajdú-Bihar', 'Heves',
  'Jász-Nagykun-Szolnok', 'Komárom-Esztergom', 'Nógrád', 'Pest', 'Somogy',
  'Szabolcs-Szatmár-Bereg', 'Tolna', 'Vas', 'Veszprém', 'Zala',
];

interface LocationValue {
  county: string;
  city: string;
  street: string;
  housenumber: string;
  display: string;
  lat: number | null;
  lng: number | null;
}

function parseInitialLocation(raw: string, lat?: number | null, lng?: number | null): LocationValue {
  // A meglévő koordináta is bekerül: érintetlen helyszínnél megmarad,
  // átíráskor viszont nullázódik, amíg az új geokódolás nem kész.
  return { county: '', city: '', street: '', housenumber: '', display: raw, lat: lat ?? null, lng: lng ?? null };
}

// ── LocationPicker component ───────────────────────────────────────────────────
function LocationPicker({ value, onChange }: {
  value: LocationValue;
  onChange: (v: LocationValue) => void;
}) {
  const [citySuggestions, setCitySuggestions] = useState<string[]>([]);
  const [streetSuggestions, setStreetSuggestions] = useState<string[]>([]);
  const [geocoding, setGeocoding] = useState(false);
  const [cityInput, setCityInput] = useState(value.city);
  const [streetInput, setStreetInput] = useState(value.street);
  const cityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const geocodeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const geocodeSeq = useRef(0);
  const citySeq = useRef(0);
  const streetSeq = useRef(0);

  useEffect(() => () => {
    if (cityTimer.current) clearTimeout(cityTimer.current);
    if (streetTimer.current) clearTimeout(streetTimer.current);
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    geocodeSeq.current += 1;
  }, []);

  async function geocodeAndSet(county: string, city: string, street: string, housenumber: string) {
    const seq = ++geocodeSeq.current;
    const parts = [housenumber, street, city, county ? `${county} megye` : '', 'Magyarország'].filter(Boolean);
    const q = parts.join(', ');
    setGeocoding(true);
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}&countrycodes=hu`, {
        headers: { 'Accept-Language': 'hu' },
      });
      const data = await res.json();
      if (seq !== geocodeSeq.current) return; // elavult válasz nem ír felül
      const hit = data[0];
      const displayParts = [city, county ? `${county} megye` : ''].filter(Boolean);
      onChange({
        county, city, street, housenumber,
        display: displayParts.join(', '),
        // Pontos cím koordinátája nem tárolható: ~100 m-es rácsra kerekítve.
        lat: hit ? roundCoordinate(parseFloat(hit.lat)) : null,
        lng: hit ? roundCoordinate(parseFloat(hit.lon)) : null,
      });
    } catch {
      if (seq !== geocodeSeq.current) return;
      // Hiba esetén sem maradhat a régi hely koordinátája az új címhez.
      onChange({ county, city, street, housenumber, display: [city, county ? `${county} megye` : ''].filter(Boolean).join(', '), lat: null, lng: null });
    } finally {
      if (seq === geocodeSeq.current) setGeocoding(false);
    }
  }

  // Gépelés közben nem minden billentyűre geokódolunk.
  function scheduleGeocode(county: string, city: string, street: string, housenumber: string) {
    if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
    geocodeSeq.current += 1; // a függőben lévő válasz már elavult
    if (!city.trim()) return;
    geocodeTimer.current = setTimeout(() => { void geocodeAndSet(county, city, street, housenumber); }, 700);
  }

  function searchCities(county: string, q: string) {
    if (cityTimer.current) clearTimeout(cityTimer.current);
    const seq = ++citySeq.current;
    if (q.length < 2) { setCitySuggestions([]); return; }
    cityTimer.current = setTimeout(async () => {
      const countyQ = county ? `${county} megye, Magyarország` : 'Magyarország';
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=8&q=${encodeURIComponent(q + ', ' + countyQ)}&addressdetails=1&countrycodes=hu`, {
          headers: { 'Accept-Language': 'hu' },
        });
        const data = await res.json();
        if (seq !== citySeq.current) return;
        const cities = [...new Set<string>(data.map((d: { address: { city?: string; town?: string; village?: string; municipality?: string } }) =>
          d.address?.city || d.address?.town || d.address?.village || d.address?.municipality
        ).filter(Boolean))];
        setCitySuggestions(cities);
      } catch { if (seq === citySeq.current) setCitySuggestions([]); }
    }, 350);
  }

  function searchStreets(city: string, q: string) {
    if (streetTimer.current) clearTimeout(streetTimer.current);
    const seq = ++streetSeq.current;
    if (q.length < 3 || !city) { setStreetSuggestions([]); return; }
    streetTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=8&q=${encodeURIComponent(q + ', ' + city + ', Magyarország')}&addressdetails=1&countrycodes=hu`, {
          headers: { 'Accept-Language': 'hu' },
        });
        const data = await res.json();
        if (seq !== streetSeq.current) return;
        const streets = [...new Set<string>(data.map((d: { address: { road?: string } }) => d.address?.road).filter(Boolean))];
        setStreetSuggestions(streets);
      } catch { if (seq === streetSeq.current) setStreetSuggestions([]); }
    }, 350);
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-[#6b5f52] flex items-center gap-1.5">
        <MapPin className="w-3.5 h-3.5 text-[#7a1f2b]" />
        Helyszín
        {geocoding && <Loader2 className="w-3 h-3 animate-spin text-[#6b5f52] ml-1" />}
        {value.lat && value.lng && !geocoding && (
          <span className="text-[#7a1f2b] text-[10px]">· Helyszín rögzítve, kerekített koordinátával ({value.lat.toFixed(3)}, {value.lng.toFixed(3)})</span>
        )}
      </p>

      {/* County */}
      <select
        value={value.county}
        onChange={(e) => {
          const county = e.target.value;
          if (geocodeTimer.current) clearTimeout(geocodeTimer.current);
          geocodeSeq.current += 1;
          onChange({ ...value, county, city: '', street: '', housenumber: '', display: county ? `${county} megye` : '', lat: null, lng: null });
          setCityInput('');
          setStreetInput('');
          setCitySuggestions([]);
        }}
        className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] text-sm focus:outline-none bg-transparent"
      >
        <option value="">Megye kiválasztása</option>
        {HU_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>

      {/* City */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#6b5f52] pointer-events-none" />
        <input
          value={cityInput}
          onChange={(e) => {
            const city = e.target.value;
            setCityInput(city);
            setStreetInput('');
            // A beírt (nem csak listából választott) érték is mentődik;
            // változáskor a régi koordináta nullázódik.
            onChange({
              ...value, city, street: '', housenumber: '',
              display: [city.trim(), value.county ? `${value.county} megye` : ''].filter(Boolean).join(', '),
              lat: null, lng: null,
            });
            searchCities(value.county, city);
            scheduleGeocode(value.county, city.trim(), '', '');
          }}
          onBlur={() => setTimeout(() => setCitySuggestions([]), 200)}
          placeholder="Város / Falu keresése…"
          className="w-full pl-9 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none"
        />
        {citySuggestions.length > 0 && (
          <div className="absolute z-10 top-full mt-1 w-full bg-[#fffdf8] rounded-xl overflow-hidden shadow-xl border border-[#e3d5bd]">
            {citySuggestions.map((city) => (
              <button key={city} type="button"
                onMouseDown={() => {
                  setCityInput(city);
                  setCitySuggestions([]);
                  setStreetInput('');
                  geocodeAndSet(value.county, city, '', '');
                }}
                className="w-full min-h-[44px] text-left px-4 py-2.5 text-sm text-[#211d1a] hover:bg-[#7a1f2b]/10 hover:text-[#7a1f2b] transition-colors"
              >
                {city}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Street + housenumber — only if city set */}
      {value.city && (
        <div className="grid grid-cols-3 gap-2">
          <div className="relative col-span-2">
            <input
              value={streetInput}
              onChange={(e) => {
                const street = e.target.value;
                setStreetInput(street);
                onChange({ ...value, street, lat: null, lng: null });
                searchStreets(value.city, street);
                scheduleGeocode(value.county, value.city, street.trim(), value.housenumber);
              }}
              onBlur={() => setTimeout(() => setStreetSuggestions([]), 200)}
              placeholder="Utca (opcionális)"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none"
            />
            {streetSuggestions.length > 0 && (
              <div className="absolute z-10 top-full mt-1 w-full bg-[#fffdf8] rounded-xl overflow-hidden shadow-xl border border-[#e3d5bd]">
                {streetSuggestions.map((street) => (
                  <button key={street} type="button"
                    onMouseDown={() => {
                      setStreetInput(street);
                      setStreetSuggestions([]);
                      geocodeAndSet(value.county, value.city, street, value.housenumber);
                    }}
                    className="w-full min-h-[44px] text-left px-4 py-2.5 text-sm text-[#211d1a] hover:bg-[#7a1f2b]/10 hover:text-[#7a1f2b] transition-colors"
                  >
                    {street}
                  </button>
                ))}
              </div>
            )}
          </div>
          <input
            value={value.housenumber}
            onChange={(e) => {
              onChange({ ...value, housenumber: e.target.value, lat: null, lng: null });
              scheduleGeocode(value.county, value.city, streetInput.trim(), e.target.value.trim());
            }}
            placeholder="Házszám"
            className="px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none"
          />
        </div>
      )}

      {/* Summary chip */}
      {value.display && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20">
          <MapPin className="w-3.5 h-3.5 text-[#7a1f2b] flex-shrink-0" />
          <span className="text-xs text-[#7a1f2b] truncate">{value.display}</span>
        </div>
      )}
    </div>
  );
}

interface CartItem {
  product: ProducerProduct;
  quantity: number;
}

interface StoredCartItem {
  productId: string;
  quantity: number;
}

function cartStorageKey(producerId: string) {
  // Fiókonkénti névtér: közös eszközön a kosár nem öröklődik át.
  return userStorageKey(`piacpro_producer_cart_${producerId}`);
}

function loadStoredCart(producerId: string): StoredCartItem[] {
  try {
    const raw = localStorage.getItem(cartStorageKey(producerId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Sérült/kézzel módosított tárolt érték ne kerüljön a kosárba:
    // csak szöveges azonosító és pozitív egész mennyiség érvényes,
    // duplikált sorok összevonva, ésszerű felső korláttal.
    const byId = new Map<string, number>();
    for (const row of parsed) {
      if (!row || typeof row.productId !== 'string' || !row.productId) continue;
      // Tört mennyiség (pl. 0,5 kg) is érvényes, két tizedesre kerekítve.
      const qty = Math.round(Number(row.quantity) * 100) / 100;
      if (!Number.isFinite(qty) || qty <= 0) continue;
      byId.set(row.productId, Math.min(999, Math.round(((byId.get(row.productId) ?? 0) + qty) * 100) / 100));
    }
    return [...byId.entries()].map(([productId, quantity]) => ({ productId, quantity }));
  } catch {
    return [];
  }
}

function saveStoredCart(producerId: string, items: StoredCartItem[]) {
  try {
    if (items.length === 0) {
      localStorage.removeItem(cartStorageKey(producerId));
      return;
    }
    localStorage.setItem(cartStorageKey(producerId), JSON.stringify(items));
  } catch {
    // Tárolási hiba (kvóta/privát mód) ne törje meg a rendelési folyamatot.
  }
}

function maxOrderQty(product: ProducerProduct, currentQty: number) {
  if (product.stock_quantity == null) return Infinity;
  return Math.max(0, product.stock_quantity - currentQty);
}

// Súly/folyadék egységnél tört mennyiség is rendelhető (0,5 kg/lépés),
// darabosnál egész. A készlet ennél kisebb is lehet (pl. 0,3 kg).
function quantityStep(product: ProducerProduct) {
  return ['kg', 'liter', 'l'].includes((product.unit || '').toLowerCase()) ? 0.5 : 1;
}
function roundQty(qty: number) {
  return Math.round(qty * 100) / 100;
}
function formatQty(qty: number) {
  return new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 2 }).format(qty);
}

const CAT_LABELS: Record<string, string> = Object.fromEntries(PRODUCER_CATEGORIES.map((c) => [c.key, c.label]));
const CAT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  vegetable: Sprout, fruit: Apple, honey: Sun, egg: Egg,
  meat: Beef, dairy: MilkOff, bio: FlaskConical, homemade: UtensilsCrossed,
};
const CATEGORIES = Object.entries(CAT_LABELS).map(([key, label]) => ({ key, label, icon: CAT_ICONS[key] ?? Tag }));

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;

async function uploadImage(file: File, path: string, profile: ImageUploadProfile): Promise<string | null> {
  if (validateImageFile(file)) return null;
  let error: { message?: string } | null = null;
  let fullPath = '';
  try {
    const prepared = await prepareImageForUpload(file, profile);
    fullPath = `${path}.${prepared.ext}`;
    ({ error } = await supabase.storage.from('producer-images').upload(fullPath, prepared.blob, { upsert: true, contentType: prepared.contentType }));
  } catch {
    return null;
  }
  if (error) return null;
  return `${SUPABASE_URL}/storage/v1/object/public/producer-images/${fullPath}`;
}

function StarRow({ rating, count }: { rating: number; count: number }) {
  return (
    <div className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`w-3.5 h-3.5 ${i <= Math.round(rating) ? 'text-[#8a5a00] fill-amber-400' : 'text-[#5c5145]'}`} />
      ))}
      <span className="text-sm text-[#6b5f52] ml-1">{rating.toFixed(1)} ({count} értékelés)</span>
    </div>
  );
}

// ── Image gallery with navigation ─────────────────────────────────────────────
function ImageGallery({ images, alt }: { images: string[]; alt: string }) {
  const [idx, setIdx] = useState(0);
  if (images.length === 0) return (
    <div className="w-full aspect-video bg-[#fffaf0] rounded-2xl flex items-center justify-center">
      <Package className="w-10 h-10 text-[#5c5145]" />
    </div>
  );
  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#fffaf0] aspect-video">
      {images.map((src, i) => (
        <img key={src} src={src} alt={alt}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${i === idx ? 'opacity-100' : 'opacity-0'}`} />
      ))}
      {images.length > 1 && (
        <>
          <button
            aria-label="Előző kép" onClick={() => setIdx((i) => (i - 1 + images.length) % images.length)}
            className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/50 flex items-center justify-center text-white hover:bg-black/70 transition-colors z-10"
          >
            <ChevLeft className="w-4 h-4" />
          </button>
          <button
            aria-label="Következő kép" onClick={() => setIdx((i) => (i + 1) % images.length)}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/50 flex items-center justify-center text-white hover:bg-black/70 transition-colors z-10"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1 z-10">
            {images.map((_, i) => (
              <button aria-label={`${i + 1}. kép kiválasztása`} key={i} onClick={() => setIdx(i)} className="flex h-11 min-w-[44px] items-center justify-center">
                <span className={`block h-1.5 rounded-full transition-all ${i === idx ? 'bg-white w-3' : 'w-1.5 bg-white/40'}`} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ── Product card (view mode) ───────────────────────────────────────────────────
function ProductCard({ product, producerId, producerName, isOwner, onEdit, onDelete, onReport, cartQty, onAddToCart, onChangeQty }: {
  product: ProducerProduct; producerId: string; producerName: string; isOwner: boolean;
  onEdit: () => void; onDelete: () => void; onReport?: () => void;
  cartQty: number;
  onAddToCart: () => void;
  onChangeQty: (delta: number) => void;
}) {
  const CatIcon = product.category_tag ? (CAT_ICONS[product.category_tag] ?? Tag) : Tag;
  const inCart = cartQty > 0;

  return (
    <div id={`termek-${product.id}`}
      className={`piac-bubble scroll-mt-32 rounded-2xl overflow-hidden group flex flex-col transition-all duration-200 ${inCart ? 'ring-1 ring-[#7a1f2b]/40' : ''}`}>
      <ImageGallery images={product.images ?? []} alt={product.name} />
      <div className="p-4 flex flex-col gap-2 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="font-semibold text-[#211d1a] text-sm leading-snug break-words [overflow-wrap:anywhere]">{product.name}</p>
          {!isOwner && onReport && (
            <button aria-label="Termék jelentése" title="Termék jelentése" onClick={onReport} className="flex h-11 w-11 items-center justify-center rounded-lg piac-bubble text-[#6b5f52] hover:text-[#b42318] transition-colors flex-shrink-0">
              <Flag className="w-3.5 h-3.5" />
            </button>
          )}
          {isOwner && (
            <div className="flex gap-1 flex-shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <button aria-label="Szerkesztés" onClick={onEdit} className="flex h-11 w-11 items-center justify-center rounded-lg piac-bubble text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <button aria-label="Törlés" onClick={onDelete} className="flex h-11 w-11 items-center justify-center rounded-lg piac-bubble text-[#6b5f52] hover:text-[#b42318] transition-colors">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
        {product.price != null ? (
          <p className="text-[#7a1f2b] font-bold text-base">
            {new Intl.NumberFormat('hu-HU').format(product.price)} Ft
            <span className="text-[#6b5f52] font-normal text-sm"> / {product.unit}</span>
          </p>
        ) : (
          <p className="text-sm font-medium text-[#6b5f52]">Ár nincs megadva — egyeztetés alapján</p>
        )}
        {product.description && (
          <p className="text-xs text-[#6b5f52] leading-relaxed">{product.description}</p>
        )}
        <div className="flex flex-wrap gap-1 mt-1">
          {product.category_tag && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#d8c8ab]/50 text-[#6b5f52] flex items-center gap-0.5">
              <CatIcon className="w-2.5 h-2.5" /> {CAT_LABELS[product.category_tag] ?? product.category_tag}
            </span>
          )}
          {product.is_fresh_harvest && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-green-500/15 text-green-400 border border-green-500/20">Frissen szüretelt</span>
          )}
          {product.is_seasonal && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/15 text-[#8a5a00] border border-amber-500/20">Szezonális</span>
          )}
          {!product.is_available && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#d8c8ab]/50 text-[#6b5f52]">Nem elérhető</span>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {product.stock_quantity != null && (
            <span className={`text-xs font-medium px-2 py-0.5 rounded-lg ${product.stock_quantity <= 0 ? 'bg-red-500/15 text-[#b42318]' : product.stock_quantity <= 5 ? 'bg-amber-500/15 text-[#8a5a00]' : 'bg-[#d8c8ab]/50 text-[#6b5f52]'}`}>
              {product.stock_quantity <= 0 ? 'Elfogyott' : `${formatQty(product.stock_quantity)} ${product.unit} készleten`}
            </span>
          )}
          {product.stock_note && <p className="text-xs text-[#5c5145]">{product.stock_note}</p>}
        </div>
        {product.availability_note && (
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#7a1f2b]">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {product.availability_note}
          </p>
        )}
        <div>
          <ShareButton
            label="Termék megosztása"
            target={{
              path: `/producers/${producerId}#termek-${product.id}`,
              title: `${product.name} – ${producerName}`,
              text: `${product.name}${product.price != null ? `, ${new Intl.NumberFormat('hu-HU').format(product.price)} Ft/${product.unit}` : ''} – ${producerName} termelőnél`,
            }}
          />
        </div>

        {/* Cart controls — only for non-owners */}
        {!isOwner && product.is_available && (product.stock_quantity == null || product.stock_quantity > 0) && (
          <div className="mt-auto pt-2">
            {!inCart ? (
              <button
                onClick={onAddToCart}
                className="w-full min-h-[44px] py-2 rounded-xl piac-bubble text-[#211d1a] hover:text-[#7a1f2b] text-xs font-medium transition-all flex items-center justify-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Kosárba
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button aria-label="Mennyiség csökkentése"
                  onClick={() => onChangeQty(-1)}
                  className="w-11 h-11 rounded-xl piac-bubble flex items-center justify-center text-[#6b5f52] hover:text-[#b42318] transition-colors flex-shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <div className="flex-1 text-center">
                  <span className="font-bold text-[#7a1f2b] text-sm">{formatQty(cartQty)}</span>
                  <span className="text-[#6b5f52] text-xs ml-1">{product.unit}</span>
                </div>
                <button aria-label="Mennyiség növelése"
                  onClick={() => onChangeQty(1)}
                  className="w-11 h-11 rounded-xl piac-bubble flex items-center justify-center text-[#6b5f52] hover:text-[#7a1f2b] transition-colors flex-shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Order request modal ────────────────────────────────────────────────────────
function OrderModal({ cart, producer, onClose, onSent, onSetQty }: {
  cart: CartItem[]; producer: Producer;
  onClose: () => void; onSent: (convId: string) => void;
  onSetQty: (productId: string, quantity: number) => void;
}) {
  const { user } = useAuth();
  const { showToast } = useNotification();
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  // Küldés közben a modal nem zárható (Escape, háttér, X): a rendelés
  // állapota különben bizonytalan lenne a felhasználónak.
  useEscapeClose(onClose, !sending);
  const sendingRef = useRef(false);
  // Idempotencia-kulcs: ugyanebből a modalból minden újrapróbálás ugyanazt
  // a rendelést jelenti, dupla kattintás/hálózati retry nem duplikál.
  const clientRequestIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = Math.floor(Math.random() * 16);
          return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
        }),
  );

  const total = cart.reduce((sum, item) =>
    sum + (item.product.price != null ? item.product.price * item.quantity : 0), 0);
  const hasUnpriced = cart.some((item) => item.product.price == null);

  async function send() {
    if (!user || sendingRef.current || user.id === producer.user_id || cart.length === 0) return;
    const unavailable = cart.find((item) => !item.product.is_available
      || (item.product.stock_quantity != null && item.product.stock_quantity < item.quantity));
    if (unavailable) {
      showToast('error', 'Nem rendelhető tétel',
        `A(z) ${unavailable.product.name} jelenleg nem elérhető vagy nincs belőle elég készlet. Frissítsd a kosarat.`);
      return;
    }
    sendingRef.current = true;
    setSending(true);
    const items = cart.map((item) => ({ product_id: item.product.id, quantity: item.quantity }));
    try {
      // Atomi út: beszélgetés + üzenet + rendeléssor egy tranzakcióban,
      // szerveroldali ár/készlet/aktív ellenőrzéssel.
      const { data, error } = await supabase.rpc('place_producer_order', {
        p_producer_id: producer.id,
        p_items: items,
        p_note: note.trim() || null,
        p_client_request_id: clientRequestIdRef.current,
      });
      const result = data as { success?: boolean; conversation_id?: string; already_exists?: boolean } | null;
      if (!error && result?.success && result.conversation_id) {
        showToast('success', result.already_exists ? 'A rendelés már elküldve' : 'Megrendelés elküldve!',
          'A termelő hamarosan válaszol.');
        onSent(result.conversation_id);
        return;
      }
      if (error && !isRpcFallbackError(error)) {
        showToast('error', 'A megrendelés nem mentődött el',
          /[áéíóöőüű]/i.test(error.message ?? '') ? error.message : 'Ellenőrizd a kapcsolatot, és próbáld újra. Duplikátum nem jött létre.');
        return;
      }
      // Tartalék út csak addig, amíg az atomi RPC SQL-je nem futott le.
      const lines = cart.map((item) => {
        const price = item.product.price != null
          ? ` — ${new Intl.NumberFormat('hu-HU').format(item.product.price * item.quantity)} Ft`
          : ' — ár egyeztetés alapján';
        return `• ${item.product.name}: ${formatQty(item.quantity)} ${item.product.unit}${price}`;
      });
      const totalLine = total > 0
        ? `\n\nBecsült összeg${hasUnpriced ? ' (csak az árazott tételek)' : ''}: ${new Intl.NumberFormat('hu-HU').format(total)} Ft`
        : '';
      const noteText = note.trim() ? `\n\nMegjegyzés: ${note.trim()}` : '';
      const { conversationId, error: convError } = await openConversationWithMessage({
        buyerId: user.id,
        sellerId: producer.user_id,
        context: { kind: 'producer', producerId: producer.id },
        message: `Szia! Szeretnék rendelni:\n\n${lines.join('\n')}${totalLine}${noteText}`,
      });
      if (convError || !conversationId) {
        showToast('error', 'Hiba', convError ?? 'Nem sikerült elküldeni a megrendelést');
        return;
      }
      const { error: orderError } = await supabase.rpc('create_producer_order', {
        p_conversation_id: conversationId,
        p_producer_id: producer.id,
        p_items: items,
        p_total: total > 0 ? total : null,
        p_note: note.trim() || null,
      });
      if (orderError) {
        showToast('error', 'Az üzenet elment, a rendelés nem rögzült',
          'A termelő az üzenetet megkapja, de rendelésállapot nem jött létre. Egyeztessetek a beszélgetésben, és ne küldd el újra ugyanazt.');
        onSent(conversationId);
        return;
      }
      showToast('success', 'Megrendelés elküldve!', 'A termelő hamarosan válaszol.');
      onSent(conversationId);
    } catch {
      showToast('error', 'A megrendelés nem mentődött el',
        'Ellenőrizd a kapcsolatot, és próbáld újra. Ugyanaz a rendelés nem duplikálódik.');
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  }
  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex overflow-y-auto overscroll-contain p-0 sm:p-4 bg-black/70 backdrop-blur-sm" onClick={() => { if (!sending) onClose(); }}>
      <div className="relative m-auto w-full sm:max-w-md piac-card rounded-t-3xl sm:rounded-3xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <button aria-label="Bezárás" onClick={onClose} disabled={sending} className="sticky top-4 float-right z-10 flex h-11 w-11 piac-bubble rounded-full items-center justify-center text-[#6b5f52] hover:text-[#211d1a] disabled:opacity-50">
          <X className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-3">
          <ShoppingCart className="w-5 h-5 text-[#7a1f2b]" />
          <h3 className="font-bold text-[#211d1a] text-lg">Megrendelés</h3>
        </div>
        <p className="text-xs text-[#6b5f52]">Elküldöd {producer.name} termelőnek:</p>
        {cart.length === 0 && <p role="status" className="text-sm text-[#6b5f52]">A kosár üres — zárj be, és válassz terméket.</p>}

        {/* Items */}
        <div className="space-y-2">
          {cart.map(({ product, quantity }) => (
            <div key={product.id} className="py-2 border-b border-white/5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  {product.images?.[0]
                    ? <img src={product.images[0]} alt={product.name} className="w-8 h-8 rounded-lg object-cover flex-shrink-0" />
                    : <div className="w-8 h-8 rounded-lg bg-[#fffaf0] flex items-center justify-center flex-shrink-0"><Package className="w-3.5 h-3.5 text-[#5c5145]" /></div>
                  }
                  <div className="min-w-0">
                    <p className="text-sm text-[#211d1a] break-words [overflow-wrap:anywhere]">{product.name}</p>
                    {product.price != null ? (
                      <p className="text-[10px] text-[#6b5f52]">{new Intl.NumberFormat('hu-HU').format(product.price)} Ft / {product.unit}</p>
                    ) : (
                      <p className="text-[10px] font-medium text-[#7a1f2b]">Ár nincs megadva — egyeztetés alapján</p>
                    )}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm font-semibold text-[#7a1f2b]">{formatQty(quantity)} {product.unit}</p>
                  {product.price != null && (
                    <p className="text-xs text-[#6b5f52]">{new Intl.NumberFormat('hu-HU').format(product.price * quantity)} Ft</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" aria-label={`${product.name} mennyiségének csökkentése`} disabled={sending}
                  onClick={() => onSetQty(product.id, roundQty(quantity - quantityStep(product)))}
                  className="flex h-11 w-11 items-center justify-center rounded-xl piac-bubble text-[#6b5f52] hover:text-[#b42318] disabled:opacity-50">
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  key={`${product.id}-${quantity}`}
                  type="number" min="0" step={quantityStep(product)} inputMode="decimal"
                  defaultValue={quantity} disabled={sending}
                  aria-label={`${product.name} mennyisége (${product.unit})`}
                  onBlur={(e) => {
                    const parsed = Number(e.target.value.replace(',', '.'));
                    if (Number.isFinite(parsed)) onSetQty(product.id, roundQty(parsed));
                    else e.target.value = String(quantity);
                  }}
                  className="min-h-[44px] w-24 px-3 py-2 piac-input rounded-xl text-center text-sm text-[#211d1a] focus:outline-none"
                />
                <span className="text-xs text-[#6b5f52]">{product.unit}</span>
                <button type="button" aria-label={`${product.name} mennyiségének növelése`} disabled={sending}
                  onClick={() => onSetQty(product.id, roundQty(quantity + quantityStep(product)))}
                  className="flex h-11 w-11 items-center justify-center rounded-xl piac-bubble text-[#6b5f52] hover:text-[#7a1f2b] disabled:opacity-50">
                  <Plus className="w-4 h-4" />
                </button>
                {product.stock_quantity != null && (
                  <span className="text-[11px] text-[#5c5145]">max. {formatQty(product.stock_quantity)} {product.unit}</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {hasUnpriced && (
          <p role="status" className="text-xs text-[#7a1f2b]">Van árazatlan tétel a kosárban — annak ára egyeztetés alapján dől el, a becsült összeg nem tartalmazza.</p>
        )}
        {total > 0 && (
          <div className="flex items-center justify-between pt-1">
            <span className="text-sm text-[#6b5f52]">Becsült összeg{hasUnpriced ? ' (árazott tételek)' : ''}</span>
            <span className="font-bold text-[#7a1f2b]">{new Intl.NumberFormat('hu-HU').format(total)} Ft</span>
          </div>
        )}

        <textarea
          value={note} disabled={sending}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Megjegyzés a termelőnek (szállítás, átvétel, egyéb kérés…)" aria-label="Megjegyzés a termelőnek"
          rows={3} maxLength={1000}
          className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none resize-none"
        />

        <button
          onClick={send}
          disabled={sending || cart.length === 0}
          className="w-full min-h-[44px] py-3 piac-pill-active text-white rounded-xl font-medium text-sm hover:scale-[1.02] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
        >
          <Send className="w-4 h-4" />
          {sending ? 'Küldés…' : 'Megrendelés elküldése'}
        </button>
      </div>
    </div></ModalPortal>
  );
}

// ── Product edit/add modal ─────────────────────────────────────────────────────
interface ProductFormData {
  name: string; description: string; price: string; unit: string;
  category_tag: string; stock_note: string; stock_quantity: string; availability_note: string;
  is_seasonal: boolean; is_fresh_harvest: boolean; is_available: boolean;
  existingImages: string[]; newImageFiles: File[]; newImagePreviews: string[];
}

function ProductModal({
  producerId, product, onClose, onSaved,
}: {
  producerId: string; product: ProducerProduct | null;
  onClose: () => void; onSaved: () => void;
}) {
  useEscapeClose(onClose);
  const { showToast } = useNotification();
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ProductFormData>({
    name: product?.name ?? '',
    description: product?.description ?? '',
    price: product?.price != null ? String(product.price) : '',
    unit: product?.unit ?? 'kg',
    category_tag: product?.category_tag ?? '',
    stock_note: product?.stock_note ?? '',
    stock_quantity: product?.stock_quantity != null ? String(product.stock_quantity) : '',
    availability_note: product?.availability_note ?? '',
    is_seasonal: product?.is_seasonal ?? false,
    is_fresh_harvest: product?.is_fresh_harvest ?? false,
    is_available: product?.is_available ?? true,
    existingImages: product?.images ?? [],
    newImageFiles: [],
    newImagePreviews: [],
  });

  function addImages(files: FileList | null) {
    if (!files) return;
    const existing = form.existingImages.length + form.newImageFiles.length;
    const { accepted: arr, errors } = validateImageFiles(Array.from(files), { maxCount: 8, existingCount: existing });
    if (errors.length) showToast('error', 'Nem minden kép tölthető fel', errors[0]);
    if (!arr.length) return;
    const previews = arr.map((f) => URL.createObjectURL(f));
    setForm((f) => ({
      ...f,
      newImageFiles: [...f.newImageFiles, ...arr],
      newImagePreviews: [...f.newImagePreviews, ...previews],
    }));
  }

  function removeExisting(idx: number) {
    setForm((f) => ({ ...f, existingImages: f.existingImages.filter((_, i) => i !== idx) }));
  }
  function removeNew(idx: number) {
    setForm((f) => ({
      ...f,
      newImageFiles: f.newImageFiles.filter((_, i) => i !== idx),
      newImagePreviews: f.newImagePreviews.filter((_, i) => i !== idx),
    }));
  }

  async function save() {
    if (!user) { showToast('error', 'Bejelentkezés szükséges'); return; }
    if (saving) return;
    if (!form.name.trim()) { showToast('error', 'Add meg a termék nevét'); return; }
    const descError = meaningfulTextError(form.description); if (descError) { showToast('error', descError); return; }
    const priceValue = form.price ? Number(form.price.replace(/\s/g, '').replace(',', '.')) : null;
    const stockValue = form.stock_quantity ? Number(form.stock_quantity.replace(/\s/g, '').replace(',', '.')) : null;
    if ((priceValue != null && (!Number.isFinite(priceValue) || priceValue < 0)) || (stockValue != null && (!Number.isFinite(stockValue) || stockValue < 0))) {
      showToast('error', 'Érvénytelen ár vagy készlet', 'Az ár és a készlet csak nullánál nem kisebb szám lehet.');
      return;
    }
    setSaving(true);

    // Upload new images
    const uploadedUrls: string[] = [];
    for (let i = 0; i < form.newImageFiles.length; i++) {
      const file = form.newImageFiles[i];
      const path = `${user!.id}/${Date.now()}-${i}`;
      const url = await uploadImage(file, path, 'standard');
      if (url) uploadedUrls.push(url);
    }
    if (uploadedUrls.length < form.newImageFiles.length) {
      showToast('error', 'Nem minden kép töltődött fel', 'A termék a feltöltött képekkel mentődik; a hiányzót próbáld újra.');
    }

    const images = [...form.existingImages, ...uploadedUrls];
    const payload = {
      producer_id: producerId,
      name: form.name.trim(),
      description: form.description.trim(),
      price: priceValue,
      unit: form.unit.trim() || 'db',
      category_tag: form.category_tag || null,
      stock_note: form.stock_note.trim() || null,
      stock_quantity: stockValue,
      availability_note: form.availability_note.trim() || null,
      is_seasonal: form.is_seasonal,
      is_fresh_harvest: form.is_fresh_harvest,
      is_available: form.is_available,
      images,
    };

    // Élő sémaeltérés (hiányzó opcionális oszlop) ne akadályozza a
    // termék mentését: a hibás opcionális mezőt elhagyjuk és újrapróbáljuk.
    // Kötelező mezőt (producer_id, name) sosem hagyunk el, és a mentést
    // visszaolvasott sorral igazoljuk — hamis siker nincs.
    let error: { message?: string; code?: string } | null = null;
    let savedRows: { id: string }[] | null = null;
    const mutablePayload: Record<string, unknown> = { ...payload };
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        if (product) {
          ({ data: savedRows, error } = await supabase.from('producer_products').update(mutablePayload).eq('id', product.id).eq('producer_id', producerId).select('id'));
        } else {
          ({ data: savedRows, error } = await supabase.from('producer_products').insert(mutablePayload).select('id'));
        }
      } catch {
        error = { message: 'network' };
      }
      if (!error && savedRows?.length) break;
      if (!error) { error = { message: 'no rows', code: '42501' }; break; }
      const bad = badColumnFromError(error);
      if (!bad || !(bad in mutablePayload) || bad === 'producer_id' || bad === 'name') break;
      delete mutablePayload[bad];
    }
    setSaving(false);
    if (error || !savedRows?.length) {
      const denied = error?.code === '42501' || /permission|policy|row-level/i.test(error?.message ?? '');
      showToast('error', 'Hiba', denied
        ? 'A termék mentését a jogosultság utasította el. Ellenőrizd, hogy a saját termelői profilodon vagy, majd próbáld újra.'
        : 'A termék mentése nem történt meg. Kérjük, próbáld újra pár perc múlva.');
      return;
    }
    showToast('success', product ? 'Termék frissítve' : 'Termék hozzáadva');
    onSaved();
    onClose();
  }

  const allImages = [
    ...form.existingImages.map((url) => ({ url, isNew: false, idx: form.existingImages.indexOf(url) })),
    ...form.newImagePreviews.map((url, idx) => ({ url, isNew: true, idx })),
  ];

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex overflow-y-auto overscroll-contain p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div className="relative m-auto w-full max-w-lg piac-card rounded-3xl p-6 space-y-4" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={product ? 'Termék szerkesztése' : 'Új termék'}>
        <div className="piac-modal-header flex items-center justify-between gap-3">
          <h3 className="font-bold text-[#211d1a] text-lg">{product ? 'Termék szerkesztése' : 'Új termék'}</h3>
          <button aria-label="Bezárás" onClick={onClose} className="flex h-11 w-11 shrink-0 piac-bubble rounded-full items-center justify-center text-[#6b5f52] hover:text-[#211d1a]">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Image upload area */}
        <div className="space-y-2">
          <p className="text-xs text-[#6b5f52]">Képek (több is feltölthető)</p>
          <div className="grid grid-cols-3 gap-2">
            {allImages.map(({ url, isNew, idx }) => (
              <div key={url} className="relative aspect-square rounded-xl overflow-hidden bg-[#fffaf0]">
                <img src={url} alt="" className="w-full h-full object-cover" />
                <button aria-label="Kép eltávolítása"
                  onClick={() => isNew ? removeNew(idx) : removeExisting(idx)}
                  className="absolute top-0 right-0 flex h-11 w-11 items-start justify-end p-1 text-white"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/60 hover:bg-red-500/80 transition-colors">
                    <X className="w-3.5 h-3.5" />
                  </span>
                </button>
              </div>
            ))}
            <button
              onClick={() => fileRef.current?.click()}
              className="aspect-square rounded-xl border-2 border-dashed border-[#d8c8ab] hover:border-[#7a1f2b]/50 flex flex-col items-center justify-center gap-1 text-[#5c5145] hover:text-[#7a1f2b] transition-colors"
            >
              <ImagePlus className="w-5 h-5" />
              <span className="text-[10px]">Kép hozzáadása</span>
            </button>
          </div>
          <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple className="hidden" onChange={(e) => addImages(e.target.files)} />
        </div>

        <div className="piac-modal-field">
          <label htmlFor="producer-product-name">Termék neve</label>
          <input id="producer-product-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Pl. Akácméz" className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
        </div>
        <div className="piac-modal-field">
          <label htmlFor="producer-product-description">Leírás</label>
          <textarea id="producer-product-description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Méret, szín, íz, felhasználás, termelési mód…" rows={3}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none resize-none" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="piac-modal-field">
            <label htmlFor="producer-product-price">Ár (Ft)</label>
            <input id="producer-product-price" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })}
              placeholder="Pl. 3500" type="number" min="0" step="1" inputMode="numeric"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
          </div>
          <div className="piac-modal-field">
            <label htmlFor="producer-product-unit">Mértékegység</label>
            <select id="producer-product-unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] text-sm focus:outline-none bg-transparent">
            {[
              { label: 'Súly', options: ['kg', 'dkg', 'g', 'tonna'] },
              { label: 'Folyadék', options: ['liter', 'dl', 'ml'] },
              { label: 'Darab', options: ['db', 'csomag', 'köteg', 'láda', 'rekesz', 'zsák', 'doboz'] },
              { label: 'Egyéb', options: ['üveg', 'tégely', 'palack', 'csomó', 'adag'] },
            ].map(({ label, options }) => (
              <optgroup key={label} label={label}>
                {options.map((u) => <option key={u} value={u}>{u}</option>)}
              </optgroup>
            ))}
            </select>
          </div>
        </div>
        <div className="piac-modal-field">
          <label htmlFor="producer-product-category">Kategória</label>
          <select id="producer-product-category" value={form.category_tag} onChange={(e) => setForm({ ...form, category_tag: e.target.value })}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] text-sm focus:outline-none bg-transparent">
            <option value="">Kategória kiválasztása</option>
            {Object.entries(CAT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="piac-modal-field">
            <label htmlFor="producer-product-stock">Készlet mennyisége</label>
            <div className="relative">
              <input id="producer-product-stock" value={form.stock_quantity} onChange={(e) => setForm({ ...form, stock_quantity: e.target.value })}
                placeholder="Pl. 20" type="number" min="0" step="0.1" inputMode="decimal"
                className="w-full pl-4 pr-14 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#7a1f2b] pointer-events-none">
                {form.unit || 'kg'}
              </span>
            </div>
          </div>
          <div className="piac-modal-field">
            <label htmlFor="producer-product-stock-note">Megjegyzés</label>
            <input id="producer-product-stock-note" value={form.stock_note} onChange={(e) => setForm({ ...form, stock_note: e.target.value })}
              placeholder="Pl. heti szüret"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
          </div>
        </div>

        <div className="piac-modal-field">
          <label htmlFor="producer-product-availability">Szezon / elérhetőség</label>
          <input id="producer-product-availability" value={form.availability_note} onChange={(e) => setForm({ ...form, availability_note: e.target.value })}
            placeholder="Pl. Most van méz, tojás pénteken" maxLength={300}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
        </div>
        <div className="flex flex-wrap gap-4">
          {[
            { key: 'is_seasonal', label: 'Szezonális' },
            { key: 'is_fresh_harvest', label: 'Frissen szüretelt' },
            { key: 'is_available', label: 'Elérhető' },
          ].map(({ key, label }) => (
            <button key={key} aria-label={label} aria-pressed={Boolean(form[key as keyof ProductFormData])} type="button"
              onClick={() => setForm((f) => ({ ...f, [key]: !f[key as keyof ProductFormData] }))}
              className="flex min-h-[44px] items-center gap-2 cursor-pointer text-left">
              <span className="flex h-11 w-11 items-center justify-center text-[#6b5f52]">
                {form[key as keyof ProductFormData]
                  ? <ToggleRight className="w-6 h-6 text-[#7a1f2b]" />
                  : <ToggleLeft className="w-6 h-6" />}
              </span>
              <span className="text-sm text-[#6b5f52]">{label}</span>
            </button>
          ))}
        </div>

        <div className="piac-modal-footer flex gap-3">
          <button type="button" onClick={onClose} disabled={saving}
            className="min-h-[48px] flex-1 rounded-xl border border-[#e3d5bd] bg-white px-4 py-3 font-medium text-sm text-[#5c5145] disabled:opacity-50">
            Mégse
          </button>
          <button type="button" onClick={save} disabled={saving}
            className="min-h-[48px] flex-[2] py-3 piac-pill-active text-white rounded-xl font-medium text-sm disabled:opacity-50 flex items-center justify-center gap-2">
            <Save className="w-4 h-4" />
            {saving ? 'Mentés…' : product ? 'Változtatások mentése' : 'Termék hozzáadása'}
          </button>
        </div>
      </div>
    </div></ModalPortal>
  );
}

// ── Profile edit modal ─────────────────────────────────────────────────────────
function ProfileEditModal({ producer, onClose, onSaved }: {
  producer: Producer; onClose: () => void; onSaved: () => void;
}) {
  useEscapeClose(onClose);
  const { showToast } = useNotification();
  const { user } = useAuth();
  const avatarRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: producer.name,
    bio: producer.bio ?? '',
    contact_phone: producer.contact_phone ?? '',
    contact_email: producer.contact_email ?? '',
    categories: producer.categories ?? [],
    is_available_today: producer.is_available_today,
    availability_note: producer.availability_note ?? '',
    pickup_info: producer.pickup_info ?? '',
  });
  const [locationVal, setLocationVal] = useState<LocationValue>(
    parseInitialLocation(producer.location ?? '', producer.lat, producer.lng)
  );
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(producer.avatar_url);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(producer.cover_url);

  function toggleCategory(key: string) {
    setForm((f) => ({
      ...f,
      categories: f.categories.includes(key) ? f.categories.filter((c) => c !== key) : [...f.categories, key],
    }));
  }

  async function save() {
    if (!user || user.id !== producer.user_id) { showToast('error', 'Ez a profil nem a tiéd.'); return; }
    if (saving) return;
    if (form.name.trim().length < 2) { showToast('error', 'Add meg a termelő nevét'); return; }
    if (form.contact_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) {
      showToast('error', 'Adj meg érvényes e-mail-címet, vagy hagyd üresen.');
      return;
    }
    const bioError = meaningfulTextError(form.bio); if (bioError) { showToast('error', bioError); return; }
    setSaving(true);

    let avatar_url = producer.avatar_url;
    let cover_url = producer.cover_url;

    if (avatarFile) {
      const path = `${user!.id}/avatar`;
      const url = await uploadImage(avatarFile, path, 'profile');
      if (url) avatar_url = url;
      else showToast('error', 'A profilkép nem töltődött fel', 'A többi adat mentődik; a képet próbáld újra.');
    }
    if (coverFile) {
      const path = `${user!.id}/cover`;
      const url = await uploadImage(coverFile, path, 'cover');
      if (url) cover_url = url;
      else showToast('error', 'A borítókép nem töltődött fel', 'A többi adat mentődik; a képet próbáld újra.');
    }

    let updatedProducer: { id: string }[] | null = null;
    let error: { message?: string } | null = null;
    try {
      const producerPayload: Record<string, unknown> = {
      name: form.name.trim(),
      bio: form.bio.trim(),
      location: locationVal.display || locationVal.city || producer.location,
      // Nincs visszaesés a régi koordinátára: átírt helyszínnél a
      // LocationPicker nulláz, és csak az új geokódolás adhat pontot.
      lat: roundCoordinate(locationVal.lat),
      lng: roundCoordinate(locationVal.lng),
      contact_phone: form.contact_phone.trim() || null,
      contact_email: form.contact_email.trim() || null,
      categories: form.categories,
      is_available_today: form.is_available_today,
      avatar_url,
      cover_url,
      availability_note: form.availability_note.trim() || null,
      pickup_info: form.pickup_info.trim() || null,
      };
      ({ data: updatedProducer, error } = await supabase.from('producers').update(producerPayload).eq('id', producer.id).eq('user_id', user.id).select('id'));
      if (error && /availability_note|pickup_info|column|schema cache/i.test(error.message ?? '')) {
        delete producerPayload.availability_note;
        delete producerPayload.pickup_info;
        ({ data: updatedProducer, error } = await supabase.from('producers').update(producerPayload).eq('id', producer.id).eq('user_id', user.id).select('id'));
      }
    } catch {
      error = { message: 'network' };
    }
    setSaving(false);
    if (error || !updatedProducer?.length) { showToast('error', 'Hiba', 'A mentés nem történt meg: a profil nem található vagy nem a tiéd.'); return; }
    showToast('success', 'Profil frissítve');
    onSaved();
    onClose();
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex overflow-y-auto overscroll-contain p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div className="relative m-auto w-full max-w-lg piac-card rounded-3xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="piac-modal-header flex items-center justify-between gap-3">
          <h3 className="font-bold text-[#211d1a] text-lg">Profil szerkesztése</h3>
          <button aria-label="Bezárás" onClick={onClose} className="flex h-11 w-11 shrink-0 piac-bubble rounded-full items-center justify-center text-[#6b5f52] hover:text-[#211d1a]">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cover + avatar upload */}
        <div className="relative">
          <button
            type="button"
            aria-label="Borítókép cseréje"
            className="group relative block h-32 w-full overflow-hidden rounded-2xl bg-[#f3e7cf]"
            onClick={() => coverRef.current?.click()}
          >
            {coverPreview
              ? <img src={coverPreview} alt="borítókép" className="w-full h-full object-cover" />
              : <div className="w-full h-full flex items-center justify-center"><Leaf className="w-10 h-10 text-[#5c5145]" /></div>
            }
            <div className="absolute inset-0 bg-[#7a1f2b]/75 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center justify-center gap-2 text-white text-sm font-medium">
              <Camera className="w-4 h-4" /> Borítókép csere
            </div>
          </button>
          <button
            type="button"
            aria-label="Profilkép cseréje"
            className="group absolute -bottom-5 left-4 h-14 w-14 overflow-hidden rounded-2xl border-2 border-[#fffdf8] bg-[#fffaf0]"
            onClick={() => avatarRef.current?.click()}
          >
            {avatarPreview
              ? <img src={avatarPreview} alt="avatar" className="w-full h-full object-cover" />
              : <div className="w-full h-full flex items-center justify-center"><User className="w-6 h-6 text-[#6b5f52]" /></div>
            }
            <div className="absolute inset-0 bg-black/60 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center justify-center">
              <Camera className="w-4 h-4 text-white" />
            </div>
          </button>
          <input ref={coverRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) { setCoverFile(f); setCoverPreview(URL.createObjectURL(f)); }
          }} />
          <input ref={avatarRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) { setAvatarFile(f); setAvatarPreview(URL.createObjectURL(f)); }
          }} />
        </div>

        <div className="pt-6 space-y-3">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Termelő neve" className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
          <textarea value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })}
            placeholder="Bemutatkozás — gazdaságod, termelési módszerek, specialitások…" rows={4}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none resize-none" />
          <LocationPicker value={locationVal} onChange={setLocationVal} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
              placeholder="Telefon" className="w-full min-w-0 px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
            <input value={form.contact_email} onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
              placeholder="E-mail" className="w-full min-w-0 px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
          </div>
        </div>

        <div>
          <p className="text-xs text-[#6b5f52] mb-2">Kategóriák</p>
          <div className="flex flex-wrap gap-2">
            {CATEGORIES.map(({ key, label, icon: Icon }) => (
              <button key={key} type="button" onClick={() => toggleCategory(key)}
                className={`flex min-h-[44px] items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium transition-all ${
                  form.categories.includes(key) ? 'piac-pill-active text-white' : 'piac-bubble text-[#6b5f52] hover:text-[#211d1a]'
                }`}>
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <input value={form.availability_note} onChange={(e) => setForm({ ...form, availability_note: e.target.value })}
            placeholder="Szezon / elérhetőség (pl. Most van méz, tojás pénteken)" aria-label="Szezon és elérhetőség" maxLength={300}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
          <input value={form.pickup_info} onChange={(e) => setForm({ ...form, pickup_info: e.target.value })}
            placeholder="Átvételi idők és hely (pl. Péntek 16–18, Kesztölc, Szabadság tér)" aria-label="Átvételi idők és hely" maxLength={300}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none" />
        </div>
        <button aria-label="Elérhetőnek jelölve" aria-pressed={form.is_available_today} type="button" className="flex min-h-[44px] w-full items-center gap-3 cursor-pointer text-left" onClick={() => setForm({ ...form, is_available_today: !form.is_available_today })}>
          <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center">
            {form.is_available_today
              ? <ToggleRight className="w-6 h-6 text-[#7a1f2b]" />
              : <ToggleLeft className="w-6 h-6 text-[#6b5f52]" />}
          </span>
          <span>
            <span className="block text-sm text-[#211d1a] font-medium">Elérhetőnek jelölve</span>
            <span className="block text-xs text-[#5c5145]">Jelöld be, ha személyesen vagy átvételre elérhető vagy. Nem jár le magától — kapcsold ki, ha már nem igaz.</span>
          </span>
        </button>

        <div className="piac-modal-footer flex gap-3">
          <button type="button" onClick={onClose} disabled={saving}
            className="min-h-[48px] flex-1 rounded-xl border border-[#e3d5bd] bg-white px-4 py-3 font-medium text-sm text-[#5c5145] disabled:opacity-50">Mégse</button>
          <button type="button" onClick={save} disabled={saving}
            className="min-h-[48px] flex-[2] py-3 piac-pill-active text-white rounded-xl font-medium text-sm disabled:opacity-50 flex items-center justify-center gap-2">
            <Save className="w-4 h-4" />
            {saving ? 'Mentés…' : 'Profil mentése'}
          </button>
        </div>
      </div>
    </div></ModalPortal>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function ProducerProfilePage() {
  const { askConfirm, confirmModal } = useConfirm();
  const { params, navigate } = useRouter();
  const { user } = useAuth();
  const { showToast } = useNotification();
  const producerId = params?.id as string;
  const [producer, setProducer] = useState<Producer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const producerMissing = !loading && !producer;

  useSEO({
    title: producer ? producer.name : producerMissing ? 'A termelői profil nem található' : 'Termelő profil',
    noindex: producerMissing,
    description: producer
      ? `${producer.name} – helyi termelő${producer.location ? ', ' + producer.location : ''}${producer.bio ? ' | ' + producer.bio.slice(0, 100) : ''} | PiacPro Termelők`
      : undefined,
    image: [producer?.cover_url, producer?.avatar_url].find((url) => url && !isLegacyZoneImage(url)) || DEFAULT_ARTWORK.producers,
    path: `/producers/${producerId}`,
  });
  const [products, setProducts] = useState<ProducerProduct[]>([]);
  const [productsError, setProductsError] = useState(false);
  const [producerReviews, setProducerReviews] = useState<Array<{ id: string; rating: number; comment: string; created_at: string }>>([]);
  const producerRequestSeqRef = useRef(0);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProducerProduct | null | 'new'>('new');
  const [showProductModal, setShowProductModal] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [reportProduct, setReportProduct] = useState<ProducerProduct | null>(null);
  const cartHydratedRef = useRef(false);

  const isOwner = !!user && !!producer?.user_id && user.id === producer.user_id;

  function getCartQty(productId: string) {
    return cart.find((c) => c.product.id === productId)?.quantity ?? 0;
  }

  function addToCart(product: ProducerProduct) {
    if (!product.is_available) {
      showToast('error', 'Nem elérhető', 'Ez a termék jelenleg nem rendelhető.');
      return;
    }
    if (product.stock_quantity != null && product.stock_quantity <= 0) {
      showToast('error', 'Elfogyott', 'Ez a termék jelenleg nincs készleten.');
      return;
    }
    setCart((prev) => {
      const exists = prev.find((c) => c.product.id === product.id);
      const currentQty = exists?.quantity ?? 0;
      const room = maxOrderQty(product, currentQty);
      if (room <= 0) {
        showToast('error', 'Készletkorlát', product.stock_quantity != null
          ? `Maximum ${formatQty(product.stock_quantity)} ${product.unit} rendelhető.`
          : 'Nincs több készlet.');
        return prev;
      }
      // Tört készletnél (pl. 0,3 kg) sem kerülhet a készletnél több a kosárba.
      const addQty = roundQty(Math.min(quantityStep(product), room));
      if (exists) {
        return prev.map((c) => c.product.id === product.id ? { ...c, quantity: roundQty(c.quantity + addQty) } : c);
      }
      return [...prev, { product, quantity: addQty }];
    });
  }

  function changeQty(productId: string, delta: number) {
    setCart((prev) => {
      const item = prev.find((c) => c.product.id === productId);
      if (!item) return prev;
      const step = quantityStep(item.product) * Math.sign(delta);
      if (delta > 0 && maxOrderQty(item.product, item.quantity) <= 0) {
        showToast('error', 'Készletkorlát', item.product.stock_quantity != null
          ? `Maximum ${formatQty(item.product.stock_quantity)} ${item.product.unit} rendelhető.`
          : 'Nincs több készlet.');
        return prev;
      }
      const cap = item.product.stock_quantity ?? Infinity;
      const nextQty = roundQty(Math.min(cap, Math.max(0, item.quantity + step)));
      const updated = prev.map((c) => c.product.id === productId ? { ...c, quantity: nextQty } : c);
      return updated.filter((c) => c.quantity > 0);
    });
  }

  // Mennyiség közvetlen szerkesztése a rendelésmodalban, készletre vágva.
  function setCartQty(productId: string, quantity: number) {
    setCart((prev) => prev
      .map((c) => {
        if (c.product.id !== productId) return c;
        const cap = c.product.stock_quantity ?? Infinity;
        if (quantity > cap) {
          showToast('error', 'Készletkorlát', `Maximum ${formatQty(cap)} ${c.product.unit} rendelhető.`);
        }
        return { ...c, quantity: roundQty(Math.min(cap, Math.max(0, quantity))) };
      })
      .filter((c) => c.quantity > 0));
  }

  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);

  useEffect(() => {
    if (producerId) fetchProducer();
  }, [producerId, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Fiókváltáskor is: az előző fiók kosara nem maradhat a felületen,
    // és nem íródhat át az új fiók névterébe.
    cartHydratedRef.current = false;
    setCart([]);
  }, [producerId, user?.id]);

  useEffect(() => {
    if (!producerId || isOwner || products.length === 0 || cartHydratedRef.current) return;
    cartHydratedRef.current = true;
    const stored = loadStoredCart(producerId);
    if (stored.length === 0) { setCart([]); return; }
    const hydrated: CartItem[] = [];
    for (const row of stored) {
      const product = products.find((p) => p.id === row.productId);
      if (!product || !product.is_available) continue;
      // 0 készletű tétel tárolt kosárból sem kerülhet vissza.
      if (product.stock_quantity != null && product.stock_quantity <= 0) continue;
      const quantity = roundQty(Math.min(row.quantity, product.stock_quantity ?? row.quantity));
      if (quantity > 0) hydrated.push({ product, quantity });
    }
    setCart(hydrated);
  }, [producerId, isOwner, products, user?.id]);

  useEffect(() => {
    if (!producerId || isOwner || !cartHydratedRef.current) return;
    saveStoredCart(producerId, cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })));
  }, [cart, producerId, isOwner]);

  // Megosztott terméklink (#termek-<id>): görgessünk a termékhez és
  // emeljük ki, hogy a látogató azonnal lássa, mit osztottak meg vele.
  useEffect(() => {
    if (products.length === 0) return;
    const hash = window.location.hash;
    if (!hash.startsWith('#termek-')) return;
    const element = document.getElementById(hash.slice(1));
    if (!element) return;
    const timer = window.setTimeout(() => {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      element.style.outline = '3px solid #7a1f2b';
      element.style.outlineOffset = '3px';
      window.setTimeout(() => {
        element.style.outline = '';
        element.style.outlineOffset = '';
      }, 3500);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [products]);

  async function fetchProducer() {
    const seq = ++producerRequestSeqRef.current;
    setLoading(true);
    setLoadError(false);
    setProductsError(false);
    try {
      // Join nélkül, fokozatokban (mint a termelőlista és a vállalkozás-
      // profil): korábban egyetlen lekérdezés kérte a termelőt + termék-
      // join + kontaktoszlopokat, így egyetlen hiányzó/nem engedélyezett
      // oszlop vagy kapcsolat az egész profilt eldobta
      // („A termelői profil betöltése nem sikerült”).
      const result = await runResilient(
        (select) => supabase.from('producers').select(select).eq('id', producerId).limit(1),
        producerColumns(Boolean(user)),
        CORE_PRODUCER_COLUMNS,
        'id,user_id,name,bio,avatar_url,location',
      );
      if (seq !== producerRequestSeqRef.current) return;
      const rows = (result.data as unknown as Producer[] | null) ?? [];
      const prod = rows.find((row) => row.id === producerId) ?? rows[0] ?? null;
      setLoadError(Boolean(result.error));
      if (!prod) {
        setProducer(null);
        setProducts([]);
        return;
      }
      // A profil azonnal megjelenik; a termékek és a tulajdonosi profil
      // best-effort, külön lekérdezésben csatolódnak — hibájuk nem
      // döntheti el az egész oldalt.
      setProducer(prod);
      void supabase.from('producer_reviews')
        .select('id,rating,comment,created_at')
        .eq('producer_id', prod.id)
        .order('created_at', { ascending: false })
        .limit(20)
        .then(({ data }) => {
          if (seq === producerRequestSeqRef.current) setProducerReviews(data ?? []);
        }, () => undefined);
      const [productsResult, profileResult] = await Promise.all([
        runResilient(
          (select, _core, minimal) => {
            const q = supabase.from('producer_products').select(select).eq('producer_id', prod.id);
            return minimal ? q.limit(200) : q.order('created_at', { ascending: false }).limit(200);
          },
          PRODUCER_PRODUCT_COLUMNS,
          'id,producer_id,name,description,images,price,unit,is_available,created_at',
          'id,producer_id,name,price',
        ),
        prod.user_id
          ? runResilient(
            (select) => supabase.from('profiles').select(select).eq('id', prod.user_id).limit(1),
            PUBLIC_PROFILE_COLUMNS,
            CORE_PROFILE_COLUMNS,
            'id,username,full_name,avatar_url',
          )
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (seq !== producerRequestSeqRef.current) return;
      setProductsError(Boolean(productsResult.error));
      setProducts(((productsResult.data as unknown as ProducerProduct[] | null) ?? []));
      const profileRows = (profileResult.data as unknown as Array<Record<string, unknown>> | null) ?? [];
      if (profileRows[0]) {
        setProducer({ ...prod, profile: profileRows[0] } as unknown as Producer);
      }
    } catch {
      if (seq === producerRequestSeqRef.current) setLoadError(true);
    } finally {
      if (seq === producerRequestSeqRef.current) setLoading(false);
    }
  }

  function deleteProduct(productId: string) {
    if (!producer || !isOwner) return;
    askConfirm({ title: 'Termék törlése', description: 'Biztosan törlöd ezt a terméket?', confirmLabel: 'Igen, törlöm', danger: true, onConfirm: () => performDeleteProduct(productId) });
  }
  async function performDeleteProduct(productId: string) {
    if (!producer || !isOwner) return;
    let deleted: { id: string }[] | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data: deleted, error } = await supabase.from('producer_products').delete().eq('id', productId).eq('producer_id', producer.id).select('id'));
    } catch {
      error = { message: 'network' };
    }
    if (error || !deleted?.length) { showToast('error', 'Hiba', 'A törlés nem történt meg. Kérjük, próbáld újra.'); return; }
    setProducts((prev) => prev.filter((p) => p.id !== productId));
    showToast('success', 'Termék törölve');
  }

  async function startChat() {
    if (!user) { navigate('/login?next=' + encodeURIComponent(window.location.pathname)); return; }
    if (!producer || user.id === producer.user_id || chatBusy) return;
    setChatBusy(true);
    let url: string | null = null;
    let error: string | null = null;
    try {
      ({ url, error } = await resolveConversationOpenUrl({
        buyerId: user.id,
        sellerId: producer.user_id,
        context: { kind: 'general', tag: `producer_contact:${producer.id}` },
      }));
    } catch {
      error = 'network';
    }
    setChatBusy(false);
    if (error || !url) {
      showToast('error', 'Hiba', 'A beszélgetés megnyitása sikertelen. Próbáld újra.');
      return;
    }
    navigate(url);
  }

  if (loading) {
    return (
      <div role="status" aria-label="Termelői profil betöltése" className="max-w-5xl mx-auto space-y-4 animate-pulse">
        <div className="h-56 piac-card rounded-3xl" />
        <div className="h-32 piac-card rounded-3xl" />
        <div className="grid grid-cols-2 gap-4">
          <div className="h-64 piac-card rounded-2xl" />
          <div className="h-64 piac-card rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!producer) {
    return (
      <div className="max-w-5xl mx-auto piac-card rounded-3xl p-8 sm:p-12 text-center space-y-3">
        <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <p role={loadError ? 'alert' : undefined} className="font-medium">{loadError ? 'A termelői profil betöltése nem sikerült.' : 'Ez a termelői profil nem található.'}</p>
        {loadError
          ? <button type="button" onClick={fetchProducer} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
          : <button type="button" onClick={() => navigate('/producers')} className="inline-flex min-h-[44px] items-center px-2 text-sm text-[#7a1f2b] hover:underline">Vissza a termelőkhöz</button>}
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <Breadcrumb items={[
        { label: 'Főoldal', path: '/' },
        { label: 'Termelők', path: '/producers' },
        { label: producer.name },
      ]} />

      {/* ── Cover + header ── */}
      <div className="piac-card rounded-3xl overflow-hidden">
        <div className="relative h-56 bg-gradient-to-br from-[#f7f1e7] to-[#e9dcc3]">
          {producer.cover_url && !isLegacyZoneImage(producer.cover_url)
            ? <img src={producer.cover_url} alt={producer.name} className="w-full h-full object-cover" />
            : <PageArtwork variant="producers" label={producer.categories?.[0] || producer.name} />
          }
          <div className="absolute inset-0 bg-gradient-to-t from-[#211d1a]/25 to-transparent" />
          <div className="absolute top-4 right-4 flex gap-2">
            {producer.is_verified && (
              <span className="text-xs px-3 py-1 rounded-full bg-[#7a1f2b]/90 text-white font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Admin által jóváhagyott
              </span>
            )}
            {producer.is_local_favorite && (
              <span className="text-xs px-3 py-1 rounded-full bg-amber-500/90 text-white font-semibold flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5" /> Helyi kedvenc
              </span>
            )}
          </div>
          <div className="absolute -bottom-8 left-6">
            <div className="w-16 h-16 rounded-2xl border-2 border-[#fffdf8] overflow-hidden bg-[#fffaf0] shadow-xl">
              {producer.avatar_url
                ? <img src={producer.avatar_url} alt={producer.name} className="w-full h-full object-cover" />
                : <div className="w-full h-full flex items-center justify-center"><User className="w-8 h-8 text-[#6b5f52]" /></div>
              }
            </div>
          </div>
        </div>

        <div className="px-6 pt-12 pb-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold text-[#211d1a] break-words [overflow-wrap:anywhere]">{producer.name}</h1>
                {producer.is_available_today && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-green-500/20 text-green-400 border border-green-500/30 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Elérhetőnek jelölve
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 text-[#6b5f52] text-sm">
                <MapPin className="w-3.5 h-3.5" /> {producer.location || 'Helyszín nem megadott'}
              </div>
              {producer.avg_rating != null && producer.avg_rating > 0 && <StarRow rating={producer.avg_rating} count={producer.review_count} />}
            </div>
            <div className="flex gap-2 flex-wrap">
              <ShareButton
                showQr
                qrTitle={`${producer.name} – PiacPro termelő`}
                target={{
                  path: `/producers/${producer.id}`,
                  title: `${producer.name} – helyi termelő`,
                  text: `${producer.name} helyi termelő${producer.location ? ` (${producer.location})` : ''}${producer.availability_note ? ` – ${producer.availability_note}` : ''}`,
                }}
              />
              <FollowButton
                targetType="producer"
                targetId={producer.id}
                targetUserId={producer.user_id}
                targetName={producer.name}
              />
              {isOwner ? (
                <button
                  onClick={() => setShowEditProfile(true)}
                  className="flex min-h-[44px] items-center gap-2 px-4 py-2 rounded-xl piac-bubble text-[#6b5f52] hover:text-[#211d1a] text-sm font-medium transition-all"
                >
                  <Edit2 className="w-3.5 h-3.5" /> Profil szerkesztése
                </button>
              ) : (
                <button
                  onClick={startChat} disabled={chatBusy}
                  className="flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl piac-pill-active text-white text-sm font-medium transition-all hover:scale-[1.02] disabled:opacity-60"
                >
                  <MessageCircle className="w-4 h-4" /> {chatBusy ? 'Megnyitás…' : 'Üzenet küldése'}
                </button>
              )}
            </div>
          </div>

          <p className="text-[#6b5f52] text-sm leading-relaxed max-w-2xl">{isMeaningfulText(producer.bio) ? producer.bio : 'Helyi termelő a PiacPrón. Termékei és átvételi lehetőségei alább láthatók.'}</p>
          {(producer.availability_note || producer.pickup_info) && (
            <div className="flex flex-wrap gap-2">
              {producer.availability_note && (
                <span className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#7a1f2b]" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {producer.availability_note}
                </span>
              )}
              {producer.pickup_info && (
                <span className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#4a4239]" style={{ background: '#fffdf8', border: '1px solid #e3d5bd' }}>
                  <MapPin className="h-3.5 w-3.5 text-[#7a1f2b]" aria-hidden="true" /> Átvétel: {producer.pickup_info}
                </span>
              )}
            </div>
          )}

          {(!user || producer.contact_phone || producer.contact_email) && (
            <div className="flex flex-wrap gap-4 text-sm">
              {user ? (
                <>
                  {producer.contact_phone && (
                    <a href={`tel:${producer.contact_phone}`} className="flex min-h-[44px] items-center gap-1.5 px-2 -ml-2 text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                      <Phone className="w-3.5 h-3.5" /> {producer.contact_phone}
                    </a>
                  )}
                  {producer.contact_email && (
                    <a href={`mailto:${producer.contact_email}`} className="flex min-h-[44px] items-center gap-1.5 px-2 -ml-2 text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                      <Mail className="w-3.5 h-3.5" /> {producer.contact_email}
                    </a>
                  )}
                </>
              ) : (
                <button onClick={() => navigate('/login?next=' + encodeURIComponent(window.location.pathname))} className="flex min-h-[44px] items-center gap-1.5 px-2 -ml-2 text-[#5c5145] hover:text-[#7a1f2b] transition-colors text-xs">
                  <Lock className="w-3.5 h-3.5" /> Bejelentkezés az elérhetőség megtekintéséhez
                </button>
              )}
            </div>
          )}

          {(producer.categories ?? []).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {(producer.categories ?? []).map((cat) => {
                const Icon = CAT_ICONS[cat] ?? Tag;
                return (
                  <span key={cat} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-xl piac-bubble text-[#6b5f52]">
                    <Icon className="w-3 h-3" /> {CAT_LABELS[cat] ?? cat}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* ── Products ── */}
      <div className="space-y-4">
        {!isOwner && products.length > 0 && <FlowInfoBar variant="producer" />}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#211d1a] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#7a1f2b]" /> Termékek
            <span className="text-sm font-normal text-[#6b5f52]">({products.length})</span>
          </h2>
          {isOwner && (
            <button
              onClick={() => { setEditingProduct(null); setShowProductModal(true); }}
              className="flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-xl piac-pill-active text-white text-sm font-medium hover:scale-[1.02] transition-all"
            >
              <Plus className="w-4 h-4" /> Új termék
            </button>
          )}
        </div>

        {productsError && products.length === 0 ? (
          <div role="alert" className="piac-card rounded-2xl p-8 sm:p-10 text-center space-y-3">
            <p className="text-[#6b5f52] text-sm">A termékek betöltése nem sikerült.</p>
            <button type="button" onClick={fetchProducer} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
          </div>
        ) : products.length === 0 ? (
          <div className="piac-card rounded-2xl p-8 sm:p-10 text-center space-y-3">
            <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="text-[#6b5f52] text-sm">
              {isOwner ? 'Adj hozzá terméket a profilodhoz!' : 'Ez a termelő még nem adott hozzá termékeket.'}
            </p>
            {isOwner && (
              <button
                onClick={() => { setEditingProduct(null); setShowProductModal(true); }}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-xl piac-pill-active text-white text-sm font-medium"
              >
                <Plus className="w-4 h-4" /> Termék hozzáadása
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {products.map((p) => (
              <ProductCard
                key={p.id}
                product={p}
                producerId={producer.id}
                producerName={producer.name}
                isOwner={isOwner}
                onEdit={() => { setEditingProduct(p); setShowProductModal(true); }}
                onDelete={() => deleteProduct(p.id)}
                onReport={() => setReportProduct(p)}
                cartQty={getCartQty(p.id)}
                onAddToCart={() => addToCart(p)}
                onChangeQty={(delta) => changeQty(p.id, delta)}
              />
            ))}
          </div>
        )}
      </div>

      {producerReviews.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-bold text-[#211d1a] flex items-center gap-2">
            <Star className="w-5 h-5 text-[#7a1f2b]" /> Értékelések
            <span className="text-sm font-normal text-[#6b5f52]">({producerReviews.length})</span>
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {producerReviews.map((review) => (
              <div key={review.id} className="piac-card rounded-2xl p-4 space-y-1.5">
                <p aria-label={`${review.rating} csillag`} className="flex gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star key={star} className={`h-4 w-4 ${star <= review.rating ? 'fill-amber-400 text-[#8a5a00]' : 'text-[#5c5145]'}`} aria-hidden="true" />
                  ))}
                </p>
                {review.comment && <p className="text-sm text-[#6b5f52]">{review.comment}</p>}
                <p className="text-xs text-[#5c5145]">{new Date(review.created_at).toLocaleDateString('hu-HU')}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Floating cart bar ── */}
      {!isOwner && cartCount > 0 && (
        <div className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-sm px-4">
          <button
            onClick={() => {
              if (!user) { navigate('/login?next=' + encodeURIComponent(window.location.pathname)); return; }
              setShowOrderModal(true);
            }}
            className="w-full min-h-[44px] py-3.5 px-5 rounded-2xl bg-[#7a1f2b] hover:bg-[#7a1f2b] text-white font-semibold text-sm shadow-2xl shadow-[#7a1f2b]/50 transition-all hover:scale-[1.02] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5" />
              <span>Rendelés áttekintése</span>
            </div>
            <span className="bg-white/20 rounded-xl px-2.5 py-0.5 text-sm font-bold">{cart.length} tétel</span>
          </button>
        </div>
      )}

      {reportProduct && producer && (
        <ReportModal
          userId={producer.user_id}
          initialDescription={`Termelői termék jelentése: ${reportProduct.name} (${producer.name})`}
          onClose={() => setReportProduct(null)}
        />
      )}
      {/* ── Modals ── */}
      {showEditProfile && (
        <ProfileEditModal
          producer={producer}
          onClose={() => setShowEditProfile(false)}
          onSaved={fetchProducer}
        />
      )}
      {showProductModal && (
        <ProductModal
          producerId={producer.id}
          product={editingProduct instanceof Object && editingProduct !== null ? editingProduct as ProducerProduct : null}
          onClose={() => setShowProductModal(false)}
          onSaved={fetchProducer}
        />
      )}
      {showOrderModal && producer && (
        <OrderModal
          cart={cart}
          producer={producer}
          onSetQty={setCartQty}
          onClose={() => setShowOrderModal(false)}
          onSent={(convId) => {
            setShowOrderModal(false);
            setCart([]);
            if (producerId) saveStoredCart(producerId, []);
            navigate(`/chat/${convId}`);
          }}
        />
      )}
      {confirmModal}
    </div>
  );
}
