import PiacLogo from '../components/PiacLogo';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { businessColumns, BUSINESS_ITEM_COLUMNS } from '../lib/publicColumns';
import { runResilient, CORE_BUSINESS_COLUMNS, MINIMAL_BUSINESS_COLUMNS } from '../lib/resilientQuery';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { LocalBusiness, LocalBusinessItem, BusinessType, BusinessReview } from '../lib/types';
import { BUSINESS_TYPE_LABELS } from '../lib/types';
import { safeExternalUrl } from '../lib/utils';
import {
  ArrowLeft, MapPin, Star, CheckCircle, Zap, Heart, Globe,
  Phone, Mail, Sprout, Scissors, Store, Briefcase, Home, UserCheck,
  MessageCircle, Package, X, Banknote, Search,
  Pencil, Trash2, PlusCircle, AlertCircle, Tag, Leaf
} from 'lucide-react';
import { useSEO } from '../lib/seo';
import ShareButton from '../components/ShareButton';
import FollowButton from '../components/profile/FollowButton';
import { IMAGE_ACCEPT, validateImageFiles } from '../lib/uploadValidation';
import { prepareImageForUpload } from '../lib/imageUpload';
import { openConversationWithMessage } from '../lib/conversations';
import { BusinessQuoteList, BusinessQuoteModal } from '../components/business/BusinessQuotePanel';
import ModalPortal from '../components/ModalPortal';

// ── Helpers ───────────────────────────────────────────────────────────────────

const TYPE_ICONS: Record<BusinessType, React.ComponentType<{ className?: string }>> = {
  producer: Sprout,
  craftsman: Scissors,
  shop: Store,
  service: Briefcase,
  family: Home,
  specialist: UserCheck,
};

const TYPE_COLORS: Record<BusinessType, string> = {
  producer: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  craftsman: 'text-[#8a5a00] bg-amber-500/10 border-amber-500/20',
  shop: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  service: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  family: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
  specialist: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
};

function formatPrice(price: number | null, compareAt: number | null, unit: string) {
  if (!price) return null;
  const fmt = (n: number) => new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 }).format(n) + ' Ft';
  const unitLabel = unit && unit !== 'db' ? `/${unit}` : '';
  if (compareAt && compareAt > price) {
    return { current: fmt(price) + unitLabel, original: fmt(compareAt) + unitLabel, discount: Math.round((1 - price / compareAt) * 100) };
  }
  return { current: fmt(price) + unitLabel, original: null, discount: null };
}

// ── Item card ─────────────────────────────────────────────────────────────────

function ItemCard({ item, isOwner, onEdit, onDelete }: {
  item: LocalBusinessItem;
  isOwner: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const priceInfo = formatPrice(item.price, item.compare_at_price, item.unit);

  return (
    <div className="piac-card rounded-2xl overflow-hidden group hover:border-white/8 border border-transparent transition-all">
      {(item.images?.length ?? 0) > 0 && (
        <div className="relative h-40 overflow-hidden bg-[#fffaf0]">
          <img src={item.images[0]} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
          {item.is_featured && (
            <span className="absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-amber-500/80 text-amber-100">Kiemelt</span>
          )}
          {item.is_fresh && (
            <span className="absolute top-2 right-2 flex items-center gap-0.5 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#7a1f2b]/80 text-white">
              <Leaf className="w-2.5 h-2.5" />Friss
            </span>
          )}
          {isOwner && (
            <div className="absolute bottom-2 right-2 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <button aria-label="Szerkesztés" onClick={onEdit} className="w-7 h-7 bg-black/70 rounded-lg flex items-center justify-center text-[#211d1a] hover:text-[#7a1f2b] transition-colors">
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button aria-label="Törlés" onClick={onDelete} className="w-7 h-7 bg-black/70 rounded-lg flex items-center justify-center text-[#211d1a] hover:text-[#b42318] transition-colors">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
      <div className="p-3 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium text-[#211d1a] text-sm line-clamp-2 leading-snug">{item.name}</p>
          {isOwner && (item.images?.length ?? 0) === 0 && (
            <div className="flex gap-1 flex-shrink-0">
              <button aria-label="Szerkesztés" onClick={onEdit} className="p-1 piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Pencil className="w-3 h-3" /></button>
              <button aria-label="Törlés" onClick={onDelete} className="p-1 piac-pill rounded-lg text-[#6b5f52] hover:text-[#b42318] transition-colors"><Trash2 className="w-3 h-3" /></button>
            </div>
          )}
        </div>
        {item.description && <p className="text-xs text-[#5c5145] line-clamp-2">{item.description}</p>}
        <div className="flex items-center justify-between">
          {priceInfo ? (
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold text-[#7a1f2b]">{priceInfo.current}</span>
              {priceInfo.original && (
                <>
                  <span className="text-xs text-[#5c5145] line-through">{priceInfo.original}</span>
                  <span className="text-[10px] font-bold text-rose-400 bg-rose-500/10 px-1.5 py-0.5 rounded-md">-{priceInfo.discount}%</span>
                </>
              )}
            </div>
          ) : (
            <span className="text-xs text-[#5c5145]">Ár: egyedi</span>
          )}
          {item.is_seasonal && (
            <span className="text-[10px] text-[#8a5a00] bg-amber-500/10 px-2 py-0.5 rounded-md">Szezonális</span>
          )}
        </div>
        {item.stock_note && <p className="text-[10px] text-[#5c5145]">{item.stock_note}</p>}
        {!item.is_available && (
          <p className="text-[10px] text-[#b42318] font-medium">Nem elérhető</p>
        )}
      </div>
    </div>
  );
}

// ── Item form modal ────────────────────────────────────────────────────────────

interface ItemFormState {
  name: string; description: string; price: string; compareAt: string;
  unit: string; categoryTag: string; isAvailable: boolean; isFeatured: boolean;
  isSeasonal: boolean; isFresh: boolean; stockNote: string; stockQty: string;
}

const EMPTY_ITEM: ItemFormState = {
  name: '', description: '', price: '', compareAt: '', unit: 'db',
  categoryTag: '', isAvailable: true, isFeatured: false, isSeasonal: false,
  isFresh: false, stockNote: '', stockQty: '',
};

const UNIT_OPTIONS = ['db', 'kg', 'g', 'l', 'dl', 'csomag', 'doboz', 'üveg', 'óra', 'alkalom', 'hónap'];

function ItemModal({ initial, onSave, onClose }: {
  initial: ItemFormState;
  onSave: (d: ItemFormState, images: File[]) => Promise<void>;
  onClose: () => void;
  businessId: string;
}) {
  useEscapeClose(onClose);
  const [d, setD] = useState<ItemFormState>(initial);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const canSave = d.name.trim().length >= 2;

  const [imageError, setImageError] = useState('');
  function handleImages(e: React.ChangeEvent<HTMLInputElement>) {
    const { accepted, errors } = validateImageFiles(Array.from(e.target.files || []), { maxCount: 5 });
    setImageError(errors[0] ?? '');
    setImageFiles(accepted);
    setPreviews(accepted.map((f) => URL.createObjectURL(f)));
    e.target.value = '';
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave || saving) return;
    setSaving(true);
    try {
      await onSave(d, imageFiles);
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex overflow-y-auto overscroll-contain p-0 sm:p-4 bg-black/70 backdrop-blur-sm">
      <div className="m-auto piac-card rounded-t-3xl sm:rounded-3xl w-full sm:max-w-lg">
        <div className="sticky top-0 piac-card rounded-t-3xl sm:rounded-t-3xl px-6 py-4 flex items-center justify-between border-b border-white/5">
          <h3 className="font-semibold text-[#211d1a]">Termék / Szolgáltatás</h3>
          <button aria-label="Bezárás" onClick={onClose} className="w-8 h-8 piac-pill rounded-xl flex items-center justify-center text-[#6b5f52] hover:text-[#211d1a]"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Megnevezés *</label>
            <input type="text" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} maxLength={100}
              placeholder="pl. Házi lekvár"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Leírás</label>
            <textarea value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} rows={3} maxLength={500}
              placeholder="Rövid leírás…"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm resize-none" />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs text-[#6b5f52] mb-1.5">Ár (Ft)</label>
              <div className="relative">
                <Banknote className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
                <input type="number" value={d.price} onChange={(e) => setD({ ...d, price: e.target.value })} min="0"
                  placeholder="0"
                  className="w-full pl-9 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#6b5f52] mb-1.5">Egység</label>
              <select value={d.unit} onChange={(e) => setD({ ...d, unit: e.target.value })}
                className="w-full min-w-0 px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none">
                {UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Eredeti ár (kedvezmény előtt, opcionális)</label>
            <input type="number" value={d.compareAt} onChange={(e) => setD({ ...d, compareAt: e.target.value })} min="0"
              placeholder="0"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Kategória / Címke</label>
            <div className="relative">
              <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input type="text" value={d.categoryTag} onChange={(e) => setD({ ...d, categoryTag: e.target.value })} maxLength={50}
                placeholder="pl. Befőtt, Ékszer, Burkolás"
                className="w-full pl-9 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Képek (max 5)</label>
            <input type="file" accept={IMAGE_ACCEPT} multiple onChange={handleImages}
              className="w-full text-sm text-[#6b5f52] file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-medium file:piac-pill file:text-[#211d1a] hover:file:text-[#211d1a]" />
            {imageError && <p role="alert" className="mt-1.5 text-xs text-red-700">{imageError}</p>}
            {previews.length > 0 && (
              <div className="flex gap-2 mt-2 overflow-x-auto pb-1">
                {previews.map((p, i) => (
                  <img key={i} src={p} alt="" className="h-16 w-16 object-cover rounded-xl flex-shrink-0" />
                ))}
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Készlet megjegyzés (opcionális)</label>
            <input type="text" value={d.stockNote} onChange={(e) => setD({ ...d, stockNote: e.target.value })} maxLength={100}
              placeholder="pl. Korlátozott készlet, Előrendelésre"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
          <div className="flex flex-wrap gap-3">
            {[
              { key: 'isAvailable', label: 'Elérhető', color: 'bg-[#7a1f2b]' },
              { key: 'isFeatured', label: 'Kiemelt', color: 'bg-amber-500' },
              { key: 'isSeasonal', label: 'Szezonális', color: 'bg-orange-500' },
              { key: 'isFresh', label: 'Friss', color: 'bg-[#7a1f2b]' },
            ].map(({ key, label, color }) => (
              <label key={key} className="flex min-h-[44px] items-center gap-2 cursor-pointer select-none">
                <div role="switch" aria-checked={Boolean(d[key as keyof ItemFormState])} aria-label={label} tabIndex={0} onClick={() => setD({ ...d, [key]: !d[key as keyof ItemFormState] })} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setD({ ...d, [key]: !d[key as keyof ItemFormState] }); } }}
                  className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-all ${d[key as keyof ItemFormState] ? color : 'bg-[#d8c8ab]'}`}>
                  <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${d[key as keyof ItemFormState] ? 'left-6' : 'left-1'}`} />
                </div>
                <span className="text-xs text-[#6b5f52]">{label}</span>
              </label>
            ))}
          </div>
          <div className="sticky bottom-0 z-20 -mx-6 -mb-6 flex gap-2 border-t border-[#e3d5bd] bg-[#fffdf8] px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            <button type="submit" disabled={!canSave || saving}
              className="flex-1 py-3 piac-pill-active text-white rounded-xl font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed">
              {saving ? 'Mentés…' : 'Mentés'}
            </button>
            <button type="button" onClick={onClose}
              className="px-5 py-3 piac-pill text-[#6b5f52] rounded-xl font-medium text-sm hover:text-[#211d1a]">
              Mégse
            </button>
          </div>
        </form>
      </div>
    </div></ModalPortal>
  );
}

// ── Contact / Message modal ────────────────────────────────────────────────────

function ContactModal({ business, onClose }: { business: LocalBusiness; onClose: () => void }) {
  useEscapeClose(onClose);
  const { user } = useAuth();
  const { showToast } = useNotification();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  async function handleSend() {
    if (!user || !message.trim() || sending || user.id === business.owner_id) return;
    if (message.trim().length > 2000) { showToast('error', 'Hiba', 'Az üzenet legfeljebb 2000 karakter lehet.'); return; }
    setSending(true);
    let error: string | null = null;
    try {
      ({ error } = await openConversationWithMessage({
        buyerId: user.id,
        sellerId: business.owner_id,
        context: { kind: 'general', tag: `business_contact:${business.id}` },
        message: message.trim(),
      }));
    } catch {
      error = 'Az üzenet küldése sikertelen. Ellenőrizd a kapcsolatot, és próbáld újra.';
    }
    setSending(false);
    if (error) {
      showToast('error', 'Hiba', error);
      return;
    }
    showToast('success', 'Üzenet elküldve', 'A vállalkozó az üzenetek között válaszolhat.');
    onClose();
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="piac-card rounded-3xl p-6 w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[#211d1a] flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-[#7a1f2b]" />Üzenet küldése
          </h3>
          <button aria-label="Bezárás" onClick={onClose} className="w-8 h-8 piac-pill rounded-xl flex items-center justify-center text-[#6b5f52] hover:text-[#211d1a]"><X className="w-4 h-4" /></button>
        </div>
        <div className="piac-bubble rounded-2xl p-3">
          <p className="text-sm font-medium text-[#211d1a]">{business.name}</p>
          {business.location && <p className="text-xs text-[#6b5f52] mt-0.5">{business.location}</p>}
        </div>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={2000}
          placeholder="Üzeneted a vállalkozónak…" aria-label="Üzenet a vállalkozónak"
          className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm resize-none" />
        <div className="flex gap-2">
          <button onClick={handleSend} disabled={!message.trim() || sending || !user}
            className="flex-1 py-3 piac-pill-active text-white rounded-xl font-medium text-sm disabled:opacity-40 flex items-center justify-center gap-2">
            <MessageCircle className="w-4 h-4" />{sending ? 'Küldés…' : 'Küldés'}
          </button>
          <button onClick={onClose} className="px-5 py-3 piac-pill text-[#6b5f52] rounded-xl font-medium text-sm hover:text-[#211d1a]">Mégse</button>
        </div>
        {!user && <p className="text-xs text-[#6b5f52] text-center">Bejelentkezés szükséges az üzenethez.</p>}
      </div>
    </div></ModalPortal>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function BusinessProfilePage({ id }: { id: string }) {
  const { user } = useAuth();
  const { navigate, goBack } = useRouter();
  const { showToast } = useNotification();

  const [business, setBusiness] = useState<LocalBusiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const businessMissing = !loading && !business;

  useSEO({
    title: business ? business.name : businessMissing ? 'A vállalkozás nem található' : 'Helyi vállalkozás',
    noindex: businessMissing,
    description: business
      ? `${business.name}${business.tagline ? ' – ' + business.tagline : ''}${business.location ? ' | ' + business.location : ''} | PiacPro Helyi vállalkozások`
      : undefined,
    image: business?.cover_url ?? business?.logo_url ?? undefined,
    path: `/helyi-vallalkozasok/${id}`,
  });
  const [items, setItems] = useState<LocalBusinessItem[]>([]);
  const [itemsError, setItemsError] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [showQuote, setShowQuote] = useState(false);
  const [quoteRefresh, setQuoteRefresh] = useState(0);
  const [coverErr, setCoverErr] = useState(false);
  const [editingItem, setEditingItem] = useState<LocalBusinessItem | null | 'new'>(null);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);
  const [itemSearch, setItemSearch] = useState('');
  const [reviews, setReviews] = useState<BusinessReview[]>([]);
  const [myRating, setMyRating] = useState(0);
  const [myComment, setMyComment] = useState('');
  const [reviewSending, setReviewSending] = useState(false);

  const fetchBusinessRef = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => { void fetchBusinessRef.current(); }, [id, user?.id]);

  async function fetchBusiness() {
    setLoading(true);
    try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    // Kontaktoszlop csak bejelentkezettnek; hiányzó oszlop (pl. settlement)
    // ne döntse el az egész profilt: teljes -> core -> minimal fokozat.
    const result = await runResilient(
      (select, _core, minimal) => {
        let q = supabase.from('local_businesses').select(select);
        if (!minimal || isUuid) q = q.eq(isUuid ? 'id' : 'slug', id);
        return q.limit(1);
      },
      `${businessColumns(Boolean(user))}, owner:profiles(id, username, full_name, avatar_url)`,
      CORE_BUSINESS_COLUMNS,
      MINIMAL_BUSINESS_COLUMNS,
    );
    const rows = (result.data as unknown as LocalBusiness[] | null) ?? [];
    const data = rows.find((b) => isUuid ? b.id === id : b.slug === id) ?? null;
    setLoadError(Boolean(result.error));
    if (data) {
      setBusiness(data);
      // Kiszállási terület/elérhetőség SQL előtt hiányozhat: külön, best-effort.
      void supabase.from('local_businesses').select('service_area,availability_note').eq('id', data.id).maybeSingle()
        .then(({ data: extra }) => {
          if (extra) setBusiness((prev) => prev && prev.id === data.id ? { ...prev, ...(extra as object) } : prev);
        });
      await Promise.all([fetchItems(data.id), fetchReviews(data.id)]);
    }
    } catch {
      setLoadError(true);
    }
    setLoading(false);
  }
  fetchBusinessRef.current = fetchBusiness;

  async function fetchItems(businessId: string) {
    try {
    const { data, error } = await supabase
      .from('local_business_items')
      .select(BUSINESS_ITEM_COLUMNS)
      .eq('business_id', businessId)
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(500);
    setItemsError(Boolean(error));
    setItems((data || []) as LocalBusinessItem[]);
    } catch {
      setItemsError(true);
      setItems([]);
    }
  }

  async function fetchReviews(businessId: string) {
    const { data } = await supabase.from('business_reviews')
      .select('id,business_id,reviewer_id,rating,comment,created_at, reviewer:profiles(id,username,full_name,avatar_url)')
      .eq('business_id', businessId).order('created_at', { ascending: false }).limit(100);
    setReviews(((data || []) as unknown as BusinessReview[]).map((r) => ({ ...r, reviewer: Array.isArray(r.reviewer) ? r.reviewer[0] : r.reviewer })));
  }

  async function submitReview() {
    if (!user || !business || user.id === business.owner_id || reviewSending || myRating < 1 || myComment.trim().length < 3) return;
    setReviewSending(true);
    const { error } = await supabase.from('business_reviews').upsert(
      { business_id: business.id, reviewer_id: user.id, rating: myRating, comment: myComment.trim().slice(0, 500) },
      { onConflict: 'business_id,reviewer_id' });
    setReviewSending(false);
    if (error) { showToast('error', 'Hiba', 'Az értékelés mentése nem sikerült.'); return; }
    showToast('success', 'Köszönjük', 'Értékelésed megjelent.');
    setMyComment('');
    await Promise.all([fetchReviews(business.id), fetchBusiness()]);
  }

  async function uploadItemImages(files: File[], itemId: string): Promise<string[]> {
    if (!user || !business || business.owner_id !== user.id) return [];
    const { accepted } = validateImageFiles(files, { maxCount: 5 });
    const urls: string[] = [];
    for (let i = 0; i < accepted.length; i++) {
      let error: { message?: string } | null = null;
      let path = '';
      try {
        const prepared = await prepareImageForUpload(accepted[i], 'standard');
        path = `${user.id}/${business.id}/${itemId}-${i}.${prepared.ext}`;
        ({ error } = await supabase.storage.from('business-images').upload(path, prepared.blob, { upsert: true, contentType: prepared.contentType }));
      } catch {
        error = { message: 'network' };
      }
      if (!error) {
        const { data } = supabase.storage.from('business-images').getPublicUrl(path);
        urls.push(data.publicUrl + `?t=${Date.now()}`);
      }
    }
    return urls;
  }

  async function handleItemSave(d: ItemFormState, imageFiles: File[]) {
    if (!business || !user || business.owner_id !== user.id) return;
    const priceValue = d.price ? Number(d.price) : null;
    const compareValue = d.compareAt ? Number(d.compareAt) : null;
    const stockValue = d.stockQty ? Number(d.stockQty) : null;
    if ((priceValue != null && (!Number.isFinite(priceValue) || priceValue < 0))
      || (compareValue != null && (!Number.isFinite(compareValue) || compareValue < 0))
      || (stockValue != null && (!Number.isInteger(stockValue) || stockValue < 0))) {
      showToast('error', 'Érvénytelen ár vagy készlet', 'Az ár és a készlet csak nullánál nem kisebb szám lehet.');
      return;
    }
    if (priceValue != null && compareValue != null && compareValue < priceValue) {
      showToast('error', 'Érvénytelen eredeti ár', 'Az eredeti ár nem lehet kisebb a jelenlegi árnál.');
      return;
    }
    const payload = {
      business_id: business.id,
      name: d.name.trim(),
      description: d.description.trim(),
      price: priceValue,
      compare_at_price: compareValue,
      unit: d.unit,
      category_tag: d.categoryTag.trim(),
      is_available: d.isAvailable,
      is_featured: d.isFeatured,
      is_seasonal: d.isSeasonal,
      is_fresh: d.isFresh,
      stock_note: d.stockNote.trim(),
      stock_quantity: stockValue,
    };
    if (editingItem === 'new') {
      const { data: newItem, error: insertError } = await supabase.from('local_business_items').insert(payload).select().single();
      if (insertError || !newItem) { showToast('error', 'Hiba', 'Az elem hozzáadása nem sikerült.'); return; }
      if (imageFiles.length > 0) {
        const urls = await uploadItemImages(imageFiles, newItem.id);
        if (urls.length) {
          const { data: imgRows, error: imgError } = await supabase.from('local_business_items').update({ images: urls }).eq('id', newItem.id).eq('business_id', business.id).select('id');
          if (imgError || !imgRows?.length) showToast('error', 'A képek mentése nem sikerült', 'Az elem kép nélkül lett hozzáadva.');
        } else showToast('error', 'A képek nem töltődtek fel', 'Az elem kép nélkül lett hozzáadva.');
      }
      showToast('success', 'Hozzáadva', 'Az elem sikeresen hozzáadva.');
    } else if (editingItem) {
      let images = editingItem.images ?? [];
      if (imageFiles.length > 0) {
        const urls = await uploadItemImages(imageFiles, editingItem.id);
        if (urls.length) images = urls;
        else showToast('error', 'A képek nem töltődtek fel', 'A korábbi képek megmaradtak.');
      }
      const { data: updatedItem, error: updateError } = await supabase.from('local_business_items').update({ ...payload, images }).eq('id', editingItem.id).eq('business_id', business.id).select('id');
      if (updateError || !updatedItem?.length) { showToast('error', 'Hiba', 'Az elem mentése nem sikerült.'); return; }
      showToast('success', 'Mentve', 'Az elem frissítve.');
    }
    setEditingItem(null);
    await fetchItems(business.id);
  }

  async function handleItemDelete(itemId: string) {
    if (!business || !user || business.owner_id !== user.id) { setDeletingItemId(null); return; }
    let deletedItem: { id: string }[] | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data: deletedItem, error } = await supabase.from('local_business_items').delete().eq('id', itemId).eq('business_id', business.id).select('id'));
    } catch {
      error = { message: 'network' };
    }
    setDeletingItemId(null);
    if (error || !deletedItem?.length) { showToast('error', 'Hiba', 'Az elem törlése nem sikerült.'); return; }
    showToast('success', 'Törölve', 'Az elem eltávolítva.');
    if (business) await fetchItems(business.id);
  }

  if (loading) {
    return (
      <div role="status" aria-label="Vállalkozás betöltése" className="max-w-3xl mx-auto space-y-4">
        <div className="piac-card rounded-3xl h-48 animate-pulse" />
        <div className="piac-card rounded-3xl h-32 animate-pulse" />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="piac-card rounded-2xl h-44 animate-pulse" />)}
        </div>
      </div>
    );
  }

  if (!business) {
    return (
      <div className="text-center py-24 px-4 space-y-4">
        <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <p role={loadError ? 'alert' : undefined} className="font-medium">{loadError ? 'A vállalkozás betöltése nem sikerült.' : 'A vállalkozás nem található.'}</p>
        {loadError
          ? <button type="button" onClick={fetchBusiness} className="rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
          : <button type="button" onClick={() => navigate('/helyi-vallalkozasok')} className="piac-pill px-4 py-2 rounded-xl text-sm">Vissza a listához</button>}
      </div>
    );
  }

  const isOwner = !!user && !!business.owner_id && user.id === business.owner_id;
  const TypeIcon = TYPE_ICONS[business.business_type] ?? Store;
  const typeColor = TYPE_COLORS[business.business_type] ?? TYPE_COLORS.shop;
  const websiteUrl = safeExternalUrl(business.website);

  const filteredItems = items.filter((item) => {
    if (!itemSearch) return true;
    const q = itemSearch.toLowerCase();
    return (item.name || '').toLowerCase().includes(q) || (item.description || '').toLowerCase().includes(q) || (item.category_tag || '').toLowerCase().includes(q);
  });

  const initialForm: ItemFormState = editingItem && editingItem !== 'new' ? {
    name: editingItem.name,
    description: editingItem.description,
    price: editingItem.price?.toString() || '',
    compareAt: editingItem.compare_at_price?.toString() || '',
    unit: editingItem.unit,
    categoryTag: editingItem.category_tag,
    isAvailable: editingItem.is_available,
    isFeatured: editingItem.is_featured,
    isSeasonal: editingItem.is_seasonal,
    isFresh: editingItem.is_fresh,
    stockNote: editingItem.stock_note,
    stockQty: editingItem.stock_quantity?.toString() || '',
  } : EMPTY_ITEM;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Back */}
      <button
        onClick={() => goBack('/helyi-vallalkozasok')}
        className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] transition-colors text-sm"
      >
        <ArrowLeft className="w-4 h-4" />Vissza
      </button>

      {/* Hero / cover */}
      <div className="piac-card rounded-3xl overflow-hidden">
        <div className="relative h-44 bg-[#fffaf0]/60">
          {business.cover_url && !coverErr ? (
            <img src={business.cover_url} alt={business.name} onError={() => setCoverErr(true)} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <TypeIcon className="w-14 h-14 text-[#211d1a]" />
            </div>
          )}
          {/* Status badges */}
          <div className="absolute top-3 left-3 flex gap-1.5 flex-wrap">
            {business.is_verified && (
              <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-[#7a1f2b] border border-[#7a1f2b]/30">
                <CheckCircle className="w-3 h-3" />Ellenőrzött
              </span>
            )}
            {business.is_local_favorite && (
              <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-[#8a5a00] border border-amber-500/30">
                <Heart className="w-3 h-3" />Helyi kedvenc
              </span>
            )}
            {business.is_available_today && (
              <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-sm text-[#7a1f2b] border border-[#7a1f2b]/30">
                <Zap className="w-3 h-3" />Elérhetőnek jelölve
              </span>
            )}
          </div>
          {/* Logo */}
          <div className="absolute -bottom-6 left-5">
            {business.logo_url ? (
              <img src={business.logo_url} alt={business.name} className="w-16 h-16 rounded-2xl border-2 border-[#fffdf8] object-cover shadow-xl" />
            ) : (
              <div className="w-16 h-16 rounded-2xl border-2 border-[#fffdf8] bg-[#fffaf0] flex items-center justify-center shadow-xl">
                <TypeIcon className="w-7 h-7 text-[#6b5f52]" />
              </div>
            )}
          </div>
          {/* Owner actions */}
          {isOwner && (
            <div className="absolute top-3 right-3">
              <button
                onClick={() => navigate('/vallalkozasom')}
                className="flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-sm text-[#211d1a] hover:text-white border border-white/10 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />Szerkesztés
              </button>
            </div>
          )}
        </div>

        <div className="pt-9 pb-5 px-5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-[#211d1a]">{business.name}</h1>
              {business.tagline && <p className="text-[#6b5f52] text-sm mt-0.5">{business.tagline}</p>}
            </div>
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl border text-xs font-semibold flex-shrink-0 ${typeColor}`}>
              <TypeIcon className="w-3.5 h-3.5" />
              {BUSINESS_TYPE_LABELS[business.business_type] ?? 'Vállalkozás'}
            </span>
          </div>

          {business.description && (
            <p className="text-[#6b5f52] text-sm leading-relaxed">{business.description}</p>
          )}

          <div className="flex flex-wrap gap-3 text-sm text-[#6b5f52]">
            {business.location && (
              <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4 text-[#5c5145]" />{business.location}</span>
            )}
            {business.service_area && (
              <span className="flex items-center gap-1.5"><MapPin className="w-4 h-4 text-[#5c5145]" />Kiszállási terület: {business.service_area}</span>
            )}
            {business.availability_note && <span>{business.availability_note}</span>}
            {business.avg_rating != null && business.avg_rating > 0 && (
              <span className="flex items-center gap-1.5 text-[#8a5a00]">
                <Star className="w-4 h-4 fill-amber-400" />
                {Number(business.avg_rating).toFixed(1).replace('.', ',')} ({business.review_count} értékelés)
              </span>
            )}
          </div>

          {(business.categories?.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(business.categories ?? []).map((cat) => (
                <span key={cat} className="text-xs px-2.5 py-1 rounded-xl piac-pill text-[#6b5f52]">{cat}</span>
              ))}
            </div>
          )}

          {/* Contact row */}
          <div className="flex flex-wrap gap-2 pt-1">
            <ShareButton
              showQr
              qrTitle={`${business.name} – PiacPro vállalkozás`}
              target={{
                path: `/helyi-vallalkozasok/${business.slug || business.id}`,
                title: business.name,
                text: `${business.name}${business.tagline ? ` – ${business.tagline}` : ''}${business.location ? ` (${business.location})` : ''}`,
              }}
            />
            <FollowButton
              targetType="business"
              targetId={business.id}
              targetUserId={business.owner_id}
              targetName={business.name}
            />
            {!isOwner && !user && (
              <button
                onClick={() => navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`)}
                className="flex min-h-[44px] items-center gap-2 piac-pill-active text-white px-4 py-2 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all"
              >
                <MessageCircle className="w-4 h-4" />Árajánlatot kérek
              </button>
            )}
            {isOwner && user && (
              <button type="button" onClick={() => setShowQuote(true)} className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-sm font-bold">
                <MessageCircle className="w-4 h-4" />Árajánlat űrlap előnézete
              </button>
            )}
            {!isOwner && user && (
              <button
                onClick={() => setShowQuote(true)}
                className="flex min-h-[44px] items-center gap-2 piac-pill-active text-white px-4 py-2 rounded-xl text-sm font-bold hover:scale-[1.02] transition-all"
              >
                <MessageCircle className="w-4 h-4" />Árajánlatot kérek
              </button>
            )}
            {!isOwner && user && (
              <button
                onClick={() => setShowContact(true)}
                className="flex items-center gap-2 piac-pill-active text-white px-4 py-2 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all"
              >
                <MessageCircle className="w-4 h-4" />Kapcsolatfelvétel
              </button>
            )}
            {business.contact_phone && (
              <a href={`tel:${business.contact_phone}`} className="flex items-center gap-1.5 piac-pill text-[#6b5f52] hover:text-[#211d1a] px-3 py-2 rounded-xl text-sm transition-colors">
                <Phone className="w-3.5 h-3.5" />{business.contact_phone}
              </a>
            )}
            {business.contact_email && (
              <a href={`mailto:${business.contact_email}`} className="flex items-center gap-1.5 piac-pill text-[#6b5f52] hover:text-[#211d1a] px-3 py-2 rounded-xl text-sm transition-colors">
                <Mail className="w-3.5 h-3.5" />{business.contact_email}
              </a>
            )}
            {websiteUrl && (
              <a href={websiteUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 piac-pill text-[#6b5f52] hover:text-[#211d1a] px-3 py-2 rounded-xl text-sm transition-colors">
                <Globe className="w-3.5 h-3.5" />Weboldal
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Services, references, opening hours — premium business profile */}
      {(business.services?.length ?? 0) > 0 && (
        <section className="piac-card rounded-3xl p-5 space-y-3">
          <h2 className="font-semibold text-[#211d1a] flex items-center gap-2"><Briefcase className="w-5 h-5 text-[#7a1f2b]" />Szolgáltatások és árak</h2>
          <div className="divide-y divide-white/5">
            {business.services!.map((s, i) => (
              <div key={i} className="py-3 flex items-start justify-between gap-4">
                <div><p className="font-medium text-[#211d1a]">{s.name}</p>{s.description && <p className="text-sm text-[#6b5f52] mt-0.5">{s.description}</p>}</div>
                {s.price != null && <p className="font-bold text-[#7a1f2b] whitespace-nowrap">{new Intl.NumberFormat('hu-HU').format(s.price)} Ft{s.price_note ? <span className="text-xs font-normal text-[#6b5f52]"> {s.price_note}</span> : null}</p>}
              </div>
            ))}
          </div>
        </section>
      )}

      <BusinessQuoteList business={business} userId={user?.id ?? null} refreshKey={quoteRefresh} showToast={showToast} navigate={navigate} />

      {(business.reference_gallery?.length ?? 0) > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold text-[#211d1a] flex items-center gap-2"><CheckCircle className="w-5 h-5 text-[#7a1f2b]" />Referenciák</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {business.reference_gallery!.map((r, i) => (
              <article key={i} className="piac-card rounded-3xl overflow-hidden">
                {r.image_url && <img src={r.image_url} alt={r.title} className="h-44 w-full object-cover" loading="lazy" />}
                <div className="p-4"><p className="font-semibold text-[#211d1a]">{r.title}{r.year ? <span className="text-[#6b5f52] font-normal text-sm"> · {r.year}</span> : null}</p>
                {r.description && <p className="text-sm text-[#6b5f52] mt-1 leading-relaxed">{r.description}</p>}</div>
              </article>
            ))}
          </div>
        </section>
      )}

      {business.opening_hours && Object.values(business.opening_hours).some(Boolean) && (
        <section className="piac-card rounded-3xl p-5 space-y-2">
          <h2 className="font-semibold text-[#211d1a]">Nyitvatartás</h2>
          {['Hétfő','Kedd','Szerda','Csütörtök','Péntek','Szombat','Vasárnap'].filter((d) => business.opening_hours?.[d]).map((d) => (
            <div key={d} className="flex justify-between text-sm py-1 border-b border-white/5 last:border-0"><span className="text-[#6b5f52]">{d}</span><span className="text-[#211d1a] font-medium">{business.opening_hours![d]}</span></div>
          ))}
        </section>
      )}

      <section className="piac-card rounded-3xl p-5 space-y-4">
        <h2 className="font-semibold text-[#211d1a] flex items-center gap-2"><Star className="w-5 h-5 text-[#8a5a00]" />Értékelések {business.review_count > 0 && <span className="text-sm font-normal text-[#6b5f52]">{Number(business.avg_rating).toFixed(1).replace('.', ',')} · {business.review_count} értékelés</span>}</h2>
        {reviews.length === 0 && <p className="text-sm text-[#6b5f52]">Még nincs értékelés. Dolgoztál vele? Írd meg elsőként.</p>}
        {reviews.map((r) => (
          <div key={r.id} className="border-b border-white/5 pb-3 last:border-0">
            <p className="text-sm"><span className="text-[#8a5a00]">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span> <span className="font-medium text-[#211d1a]">{r.reviewer?.full_name || r.reviewer?.username || 'PiacPro felhasználó'}</span></p>
            {r.comment && <p className="text-sm text-[#6b5f52] mt-1">{r.comment}</p>}
          </div>
        ))}
        {user && !isOwner && (
          <div className="space-y-3 pt-1">
            <div className="flex gap-1" role="radiogroup" aria-label="Csillag értékelés">
              {[1,2,3,4,5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={myRating === n} aria-label={`${n} csillag`} onClick={() => setMyRating(n)} className={`text-2xl leading-none ${n <= myRating ? 'text-[#8a5a00]' : 'text-[#5c5145]'}`}>★</button>
              ))}
            </div>
            <textarea value={myComment} onChange={(e) => setMyComment(e.target.value)} rows={2} maxLength={500} placeholder="Írj rövid véleményt (kötelező)" aria-label="Értékelés szövege" className="w-full px-4 py-3 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none" />
            <button type="button" onClick={submitReview} disabled={reviewSending || myRating < 1 || myComment.trim().length < 3} className="px-5 py-2.5 rounded-xl piac-pill-active text-white text-sm font-medium disabled:opacity-40">{reviewSending ? 'Mentés…' : 'Értékelés küldése'}</button>
          </div>
        )}
        {!user && <p className="text-xs text-[#5c5145]">Értékeléshez jelentkezz be.</p>}
      </section>

      {/* Items section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold text-[#211d1a] flex items-center gap-2">
            <Package className="w-5 h-5 text-[#7a1f2b]" />
            Kínálat
            <span className="text-[#5c5145] font-normal text-sm">({items.length})</span>
          </h2>
          {isOwner && (
            <button
              onClick={() => setEditingItem('new')}
              className="flex items-center gap-1.5 piac-pill-active text-white px-3 py-2 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all"
            >
              <PlusCircle className="w-4 h-4" />Hozzáadás
            </button>
          )}
        </div>

        {items.length > 3 && (
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
            <input type="text" value={itemSearch} onChange={(e) => setItemSearch(e.target.value)}
              placeholder="Keresés a termékek között…" aria-label="Keresés a termékek között"
              className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
        )}

        {itemsError ? (
          <div role="alert" className="text-center py-12 piac-card rounded-2xl px-4">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="font-medium">A termékek betöltése nem sikerült.</p>
            <button type="button" onClick={() => fetchItems(business.id)} className="mt-3 rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="text-center py-12 piac-card rounded-2xl px-4">
            <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
            <p className="text-[#6b5f52] text-sm">
              {itemSearch ? 'Nincs találat erre a keresésre.' : isOwner ? 'Még nincs termék. Adj hozzá egyet!' : 'Még nincsenek termékek.'}
            </p>
            {isOwner && (
              <button onClick={() => setEditingItem('new')}
                className="mt-3 piac-pill-active text-white px-4 py-2 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all inline-flex items-center gap-2">
                <PlusCircle className="w-4 h-4" />Első termék hozzáadása
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {filteredItems.map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                isOwner={isOwner}
                onEdit={() => setEditingItem(item)}
                onDelete={() => setDeletingItemId(item.id)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Modals */}
      {showContact && business && <ContactModal business={business} onClose={() => setShowContact(false)} />}
      {showQuote && business && user && (
        <BusinessQuoteModal preview={isOwner} business={business} userId={user.id} onClose={() => setShowQuote(false)}
          onSent={() => setQuoteRefresh((v) => v + 1)} showToast={showToast} navigate={navigate} />
      )}

      {editingItem !== null && (
        <ItemModal
          initial={initialForm}
          onSave={handleItemSave}
          onClose={() => setEditingItem(null)}
          businessId={business.id}
        />
      )}

      {deletingItemId && (
        <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="piac-card rounded-3xl p-6 w-full max-w-sm space-y-4">
            <div className="w-12 h-12 bg-red-500/15 rounded-2xl flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6 text-[#b42318]" />
            </div>
            <div className="text-center">
              <h3 className="font-bold text-[#211d1a] mb-1">Törlés megerősítése</h3>
              <p className="text-[#6b5f52] text-sm">Biztosan törlöd ezt az elemet?</p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => handleItemDelete(deletingItemId)}
                className="flex-1 py-3 bg-red-500/20 border border-red-500/30 text-[#b42318] rounded-xl font-medium text-sm hover:bg-red-500/30 transition-colors">
                Törlés
              </button>
              <button onClick={() => setDeletingItemId(null)}
                className="flex-1 py-3 piac-pill text-[#6b5f52] rounded-xl font-medium text-sm hover:text-[#211d1a] transition-colors">
                Mégse
              </button>
            </div>
          </div>
        </div></ModalPortal>
      )}
    </div>
  );
}
