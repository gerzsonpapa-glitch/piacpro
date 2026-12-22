import { useState, useEffect, useRef, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { compressListingImage } from '../lib/imageUpload';
import { fetchCategoriesResilient } from '../lib/categories';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { useNotification } from '../contexts/NotificationContext';
import type { Category } from '../lib/types';
import { HUNGARIAN_COUNTIES } from '../lib/utils';
import { hungarianCategoryLabel } from '../lib/categoryLabels';
import { IMAGE_ACCEPT, validateImageFiles } from '../lib/uploadValidation';
import { missingListingRequirements } from '../lib/listingRequirements';
import { Upload, X, MapPin, Gavel, Tag, FileText, ImagePlus, Clock, TrendingUp, Truck, Package, Handshake } from 'lucide-react';
import { SETTLEMENTS, findSettlement } from '../lib/settlements';
import { DELIVERY_OPTIONS, DELIVERY_CLARIFICATION_SHORT } from '../lib/deliveryOptions';

const DELIVERY_ICONS: Record<string, typeof Truck> = { personal: Handshake, 'magyar-posta': Package, gls: Truck, courier: Truck, 'parcel-locker': Package };

const conditions = [
  { value: 'new', label: 'Új' },
  { value: 'like-new', label: 'Újszerű' },
  { value: 'used', label: 'Használt' },
  { value: 'fair', label: 'Közepes' },
  { value: 'poor', label: 'Rossz' },
];

const BID_INCREMENTS = [100, 250, 500, 1000, 2500, 5000, 10000];

export default function CreateAuctionPage() {
  const { user, loading: authLoading } = useAuth();
  const { navigate } = useRouter();
  const { showToast } = useNotification();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startingPrice, setStartingPrice] = useState('');
  const [minIncrement, setMinIncrement] = useState(500);
  const [durationHours, setDurationHours] = useState<1 | 6 | 24 | 48 | 72>(24);
  const [reservePrice, setReservePrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [condition, setCondition] = useState('used');
  const [location, setLocation] = useState('');
  const [settlement, setSettlement] = useState('');
  const [selectedDelivery, setSelectedDelivery] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [categoriesError, setCategoriesError] = useState(false);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  // Ha az aukció elkészült, de az aktiválás hibázott, újrapróbáláskor
  // ugyanazt a hirdetést aktiváljuk — nem hozunk létre duplikátumot.
  const [pendingActivationId, setPendingActivationId] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true);
    try {
      const result = await fetchCategoriesResilient();
      setCategories(result.categories);
      setCategoriesError(result.error);
    } catch {
      setCategoriesError(true);
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate('/login?next=/create-auction'); return; }
    void loadCategories();
  }, [user, authLoading, navigate, loadCategories]);

  function clearFieldError(key: string) {
    setFormErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }
  function fieldError(key: string) {
    return formErrors[key]
      ? <p role="alert" className="mt-1.5 text-xs font-semibold text-red-700">{formErrors[key]}</p>
      : null;
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !user || uploading) return;
    const { accepted, errors } = validateImageFiles(Array.from(files), { maxCount: 5, existingCount: imageUrls.length });
    if (errors.length) showToast('error', 'Nem minden kép tölthető fel', errors[0]);
    if (!accepted.length) { e.target.value = ''; return; }
    setUploading(true);
    const newUrls: string[] = [];
    let failed = 0;
    try {
    for (const file of accepted) {
      let prepared;
      try { prepared = await compressListingImage(file); }
      catch { failed++; continue; }
      const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${prepared.ext}`;
      const { error } = await supabase.storage.from('listing-images').upload(path, prepared.blob, { contentType: prepared.contentType, cacheControl: '31536000' });
      if (!error) {
        const { data: u } = supabase.storage.from('listing-images').getPublicUrl(path);
        newUrls.push(u.publicUrl);
      } else failed++;
    }
    } catch {
      failed++;
    }
    setImageUrls((prev) => [...prev, ...newUrls].slice(0, 5));
    if (newUrls.length) clearFieldError('images');
    setUploading(false);
    e.target.value = '';
    if (failed) showToast('error', 'Nem minden kép töltődött fel', 'A feltöltés közben hiba történt. Próbáld újra a hiányzó képeket.');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || uploading) return;
    if (!user) { navigate('/login?next=/create-auction'); return; }
    // Aktiválási hiba utáni újrapróbálás: csak aktiválunk, új aukció nem készül.
    if (pendingActivationId) {
      setLoading(true);
      setSubmitError('');
      const { error: retryError } = await supabase.from('listings')
        .update({ status: 'active', moderation_status: 'active' })
        .eq('id', pendingActivationId).eq('seller_id', user.id);
      setLoading(false);
      if (retryError) {
        setSubmitError('Az aktiválás újra sem sikerült. Az aukciód elkészült, de még nem nyilvános — próbáld újra, vagy jelezd hibaként. Új aukciót nem hoztunk létre.');
        return;
      }
      setPendingActivationId(null);
      navigate(`/auction/${pendingActivationId}?share=1`);
      return;
    }
    const priceValue = Number(startingPrice);
    const reserveValue = reservePrice.trim() ? Number(reservePrice) : null;
    const knownSettlement = findSettlement(settlement.trim());
    const maxBid = Math.min(priceValue * 100, 100_000_000);
    // Inline hibák mezőnként; a fókusz az első hibás mezőre ugrik.
    const errors: Record<string, string> = {};
    if (imageUrls.length === 0) errors.images = 'Legalább egy fotó kötelező.';
    if (title.trim().length < 3) errors.title = 'Add meg a termék nevét, legalább 3 karakterben.';
    if (!Number.isInteger(priceValue) || priceValue < 1 || priceValue > 100_000_000) {
      errors.price = 'A kikiáltási ár egész forintösszeg legyen 1 és 100 000 000 Ft között.';
    } else if (priceValue + minIncrement > maxBid) {
      errors.increment = 'Ehhez a kikiáltási árhoz kisebb licitlépést válassz, különben nem lehet túllicitálni.';
    }
    if (reserveValue !== null && (!Number.isInteger(reserveValue) || reserveValue < priceValue || reserveValue > maxBid)) {
      errors.reserve = `A minimálár egész forintösszeg legyen ${priceValue.toLocaleString('hu-HU')} és ${maxBid.toLocaleString('hu-HU')} Ft között.`;
    }
    if (!categoryId) errors.category = categoriesError
      ? 'A kategórialista nem töltődött be — próbáld újra a kategória melletti gombbal.'
      : 'Válassz kategóriát.';
    if (!settlement.trim() || (!knownSettlement && (!location.trim() || !/^[\p{L}][\p{L} .'-]{1,79}$/u.test(settlement.trim())))) {
      errors.settlement = 'Add meg a települést; ha nem szerepel a listában, a megyét is add meg.';
    }
    if (!selectedDelivery.length) errors.delivery = 'Válaszd ki, hogyan juttatod el a terméket a nyertesnek.';
    // A közös kötelező-mező ellenőrzés is fusson (fotó/ár/kategória).
    const missing = missingListingRequirements({
      type: 'auction', price: startingPrice, imageCount: imageUrls.length, categoryId,
    });
    if (missing.length > 0 && Object.keys(errors).length === 0) {
      errors.title = `Hiányzó adat: ${missing.join(', ')}.`;
    }
    setFormErrors(errors);
    const firstKey = ['images', 'title', 'price', 'reserve', 'increment', 'category', 'settlement', 'delivery']
      .find((key) => errors[key]);
    if (firstKey) {
      const targetId = {
        images: 'auction-images', title: 'auction-title', price: 'auction-price',
        reserve: 'auction-reserve', increment: 'auction-increment', category: 'auction-category',
        settlement: 'auction-settlement', delivery: 'auction-delivery',
      }[firstKey as 'images' | 'title' | 'price' | 'reserve' | 'increment' | 'category' | 'settlement' | 'delivery'];
      document.getElementById(targetId)?.focus();
      return;
    }
    setSubmitError('');
    setLoading(true);
    let activationPending = false;
    try {
    const endsAt = new Date(Date.now() + durationHours * 3600 * 1000).toISOString();

    // Create listing first. A moderation_status explicit 'active':
    // enélkül az élő alapérték 'pending' is lehet, és a nyilvános
    // SELECT policy elrejti a hirdetést (lista 0, részletező nem
    // található, adminban viszont látszik). Sémaeltérésnél (hiányzó
    // opcionális oszlop) az alapmezőkkel próbáljuk újra.
    const listingPayload = {
      seller_id: user.id,
      title: title.trim(),
      description: description.trim(),
      price: priceValue,
      category_id: categoryId || null,
      condition,
      location: knownSettlement?.county || location.trim(),
      settlement: knownSettlement?.name || settlement.trim(),
      lat: knownSettlement?.lat ?? null,
      lng: knownSettlement?.lng ?? null,
      delivery_options: selectedDelivery,
      images: imageUrls,
      listing_type: 'auction',
      status: 'pending',
      moderation_status: 'pending',
      currency: 'HUF',
    };
    let { data: listing, error: listingError } = await supabase
      .from('listings')
      .insert(listingPayload)
      .select('id')
      .single();
    if (listingError && /42703|pgrst204|column|schema cache/i.test(`${listingError.code ?? ''} ${listingError.message ?? ''}`)) {
      const { moderation_status: _m, currency: _c, ...basePayload } = listingPayload;
      ({ data: listing, error: listingError } = await supabase
        .from('listings')
        .insert(basePayload)
        .select('id')
        .single());
    }

    if (listingError || !listing) {
      showToast('error', 'Nem sikerült elindítani', 'Kérjük, ellenőrizd az adatokat, és próbáld újra.');
      setLoading(false);
      return;
    }

    // Create auction record. A minimálár összege csak az eladónak/adminnak
    // látszik később; nyilvánosan csak az jelenik meg, teljesült-e.
    const auctionPayload: Record<string, unknown> = {
      listing_id: listing.id,
      seller_id: user.id,
      starting_price: priceValue,
      current_price: priceValue,
      min_bid_increment: minIncrement,
      duration_hours: durationHours,
      ends_at: endsAt,
      status: 'active',
    };
    if (reserveValue !== null) auctionPayload.reserve_price = reserveValue;
    const { error: auctionError } = await supabase
      .from('auctions')
      .insert(auctionPayload);

    if (auctionError) {
      // Clean up orphan listing if auction creation failed
      const { error: cleanupError } = await supabase.from('listings').update({ status: 'deleted' }).eq('id', listing.id).eq('seller_id', user.id);
      if (cleanupError) showToast('error', 'Takarítás nem sikerült', 'A félkész aukciót admin felületen ellenőrizni kell.');
      const needsDbUpdate = reserveValue !== null || ![24, 48].includes(durationHours);
      showToast('error', 'Nem sikerült elindítani', needsDbUpdate
        ? 'A villámlicit és a minimálár az adatbázis-frissítés után lesz elérhető. Addig 24 vagy 48 órás, minimálár nélküli aukció indítható.'
        : 'Kérjük, próbáld újra pár perc múlva.');
    } else {
      // Már az aktiválás előtt rögzítjük: hálózati kivételnél is
      // ugyanazt az aukciót próbáljuk újra, nem duplikálunk.
      activationPending = true;
      setPendingActivationId(listing.id);
      const { error: activateError } = await supabase.from('listings').update({ status: 'active', moderation_status: 'active' }).eq('id', listing.id).eq('seller_id', user.id);
      if (activateError) {
        setSubmitError('Az aukció elkészült, de az aktiválás nem sikerült, ezért még nem nyilvános. Az „Aktiválás újrapróbálása” gomb ugyanazt az aukciót aktiválja, nem hoz létre újat. A mezők módosítása ilyenkor már nem mentődik.');
        setLoading(false);
        return;
      }
      navigate(`/auction/${listing.id}?share=1`);
    }
    } catch {
      if (activationPending) {
        setSubmitError('Az aukció elkészült, de az aktiválás eredménye nem igazolható. Az „Aktiválás újrapróbálása” gomb ugyanazt az aukciót aktiválja, nem hoz létre újat.');
      } else {
        showToast('error', 'Nem sikerült elindítani', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
      }
    }
    setLoading(false);
  }

  const previewEndTime = new Date(Date.now() + durationHours * 3600 * 1000);

  if (authLoading || !user) return <div role="status" className="py-20 text-center text-[#6b5f52]">{authLoading ? 'Betöltés…' : 'Bejelentkezés szükséges.'}</div>;
  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 piac-bubble rounded-xl flex items-center justify-center">
          <Gavel className="w-5 h-5 text-[#7a1f2b]" />
        </div>
        <h1 className="text-2xl font-bold">Aukció indítása</h1>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6 piac-card rounded-3xl p-6">
        {/* Images */}
        <div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">
            <ImagePlus className="w-4 h-4 inline mr-1" />Képek (legfeljebb 5) — legalább egy fotó kötelező
          </label>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {imageUrls.map((url, i) => (
              <div key={i} className="relative aspect-square rounded-2xl overflow-hidden piac-bubble">
                <img src={url} alt={`Feltöltött kép ${i + 1}`} className="w-full h-full object-cover" />
                <button type="button" aria-label={`${i + 1}. kép törlése`} onClick={() => setImageUrls((p) => p.filter((_, j) => j !== i))}
                  className="absolute top-0 right-0 flex h-11 w-11 items-center justify-center"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-600/90 transition-colors hover:bg-red-500">
                  <X className="w-3 h-3 text-white" /></span>
                </button>
                {i === 0 && <span className="absolute bottom-1 left-1 text-[10px] piac-pill-active text-white px-1.5 py-0.5 rounded-lg font-medium">Borító</span>}
              </div>
            ))}
            {imageUrls.length < 5 && (
              <button type="button" id="auction-images" disabled={uploading}
                onClick={() => imageInputRef.current?.click()}
                aria-label="Kép feltöltése"
                className="aspect-square min-h-[44px] rounded-2xl piac-subtle border-2 border-dashed border-white/10 hover:border-[#7a1f2b]/40 flex flex-col items-center justify-center cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] disabled:opacity-60">
                <Upload className="w-6 h-6 text-[#6b5f52] mb-1" />
                <span className="text-xs text-[#6b5f52]">{uploading ? 'Feltöltés…' : 'Feltöltés'}</span>
              </button>
            )}
          </div>
          <input ref={imageInputRef} type="file" accept={IMAGE_ACCEPT} multiple onChange={handleImageUpload}
            className="hidden" disabled={uploading} aria-label="Képek kiválasztása" tabIndex={-1} />
          {fieldError('images')}
        </div>

        {/* Title */}
        <div>
          <label htmlFor="auction-title" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            <Tag className="w-4 h-4 inline mr-1" />Termék neve
          </label>
          <input id="auction-title" type="text" value={title} onChange={(e) => { setTitle(e.target.value); clearFieldError('title'); }} maxLength={100} aria-invalid={!!formErrors.title}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
            placeholder="pl. Vintage kerékpár" />
          {fieldError('title')}
        </div>

        {/* Description */}
        <div>
          <label htmlFor="auction-description" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            <FileText className="w-4 h-4 inline mr-1" />Leírás
          </label>
          <textarea id="auction-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={5000}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none transition-all"
            placeholder="Írd le az állapotát, méretét és az átvétel lehetőségeit…" />
        </div>

        {/* Starting price */}
        <div>
          <label htmlFor="auction-price" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            <TrendingUp className="w-4 h-4 inline mr-1" />Kikiáltási ár (Ft, kötelező)
          </label>
          <input id="auction-price" type="number" inputMode="numeric" value={startingPrice} onChange={(e) => { setStartingPrice(e.target.value); clearFieldError('price'); }} min="1" step="1" aria-invalid={!!formErrors.price}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
            placeholder="pl. 10000" />
          {fieldError('price')}
        </div>

        {/* Optional hidden reserve */}
        <div>
          <label htmlFor="auction-reserve" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            Minimálár (Ft, nem kötelező)
          </label>
          <input id="auction-reserve" type="number" inputMode="numeric" value={reservePrice}
            onChange={(e) => { setReservePrice(e.target.value); clearFieldError('reserve'); }} min={startingPrice || 1} step="1" aria-invalid={!!formErrors.reserve}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
            placeholder="pl. 25000" />
          <p className="text-xs text-[#6b5f52] mt-1.5">
            Az összeg nem látszik nyilvánosan. Ha a legmagasabb maximum nem éri el, a termék nem kel el; a felületen csak a „minimálár még nincs elérve” jelzés jelenik meg.
          </p>
          {fieldError('reserve')}
        </div>

        {/* Min increment */}
        <div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">Minimum licitlépés</label>
          <div id="auction-increment" tabIndex={-1} className="grid grid-cols-3 gap-2 sm:grid-cols-7">
            {BID_INCREMENTS.map((inc) => (
              <button key={inc} type="button" aria-pressed={minIncrement === inc} onClick={() => { setMinIncrement(inc); clearFieldError('increment'); }}
                className={`min-h-[44px] py-2.5 rounded-xl text-sm font-medium transition-all ${minIncrement === inc ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
                {inc.toLocaleString('hu-HU')} Ft
              </button>
            ))}
          </div>
          <p className="text-xs text-[#5c5145] mt-1.5">Kiválasztott licitlépés: {minIncrement.toLocaleString('hu-HU')} Ft</p>
          {fieldError('increment')}
        </div>

        {/* Duration */}
        <div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">
            <Clock className="w-4 h-4 inline mr-1" />Aukció időtartama
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {([
              { hours: 1, label: '1 óra', note: 'villám' },
              { hours: 6, label: '6 óra', note: 'villám' },
              { hours: 24, label: '24 óra', note: '1 nap' },
              { hours: 48, label: '48 óra', note: '2 nap' },
              { hours: 72, label: '72 óra', note: '3 nap' },
            ] as const).map(({ hours, label, note }) => (
              <button key={hours} type="button" aria-pressed={durationHours === hours} onClick={() => setDurationHours(hours)}
                className={`flex min-h-[64px] flex-col items-center justify-center rounded-2xl px-1 py-3 transition-all ${durationHours === hours ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
                <span className="text-base font-bold">{label}</span>
                <span className="text-xs">{note}</span>
              </button>
            ))}
          </div>
          <p className="text-xs text-[#6b5f52] mt-2 text-center">
            Az óra az első licittel indul: ha most érkezne az első licit, a lezárás kb. {previewEndTime.toLocaleString('hu-HU', { dateStyle: 'short', timeStyle: 'short' })} lenne ({durationHours} óra az első licittől). Utolsó 2 percben érkező licit 2 perccel hosszabbít.
          </p>
        </div>

        {/* Category & Condition */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="auction-category" className="block text-sm font-medium text-[#211d1a] mb-1.5">Kategória (kötelező)</label>
            <select id="auction-category" value={categoryId} disabled={categoriesLoading}
              onChange={(e) => { setCategoryId(e.target.value); clearFieldError('category'); }}
              aria-invalid={!!formErrors.category}
              className="w-full min-h-[44px] px-4 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none transition-all disabled:opacity-60">
              <option value="">{categoriesLoading ? 'Kategóriák betöltése…' : 'Válassz kategóriát'}</option>
              {categories.filter((c) => !c.parent_id).map((parent) => {
                const children = categories.filter((c) => c.parent_id === parent.id);
                return children.length > 0 ? (
                  <optgroup key={parent.id} label={hungarianCategoryLabel(parent.name)}>
                    <option value={parent.id}>{hungarianCategoryLabel(parent.name)} — összes</option>
                    {children.map((child) => (
                      <option key={child.id} value={child.id}>{hungarianCategoryLabel(child.name)}</option>
                    ))}
                  </optgroup>
                ) : (
                  <option key={parent.id} value={parent.id}>{hungarianCategoryLabel(parent.name)}</option>
                );
              })}
            </select>
            {categoriesLoading && <p role="status" className="text-xs text-[#6b5f52] mt-1.5">Kategóriák betöltése…</p>}
            {categoriesError && !categoriesLoading && (
              <div role="alert" className="mt-1.5 flex flex-wrap items-center gap-2">
                <p className="text-xs text-red-700">A kategórialista betöltése nem sikerült, kategória nélkül aukció nem indítható.</p>
                <button type="button" onClick={() => void loadCategories()}
                  className="min-h-[44px] rounded-full border border-[#7a1f2b]/40 px-4 py-2 text-xs font-bold text-[#7a1f2b]">
                  Kategóriák újrapróbálása
                </button>
              </div>
            )}
            {fieldError('category')}
          </div>
          <div>
            <label className="block text-sm font-medium text-[#211d1a] mb-2">Állapot</label>
            <div className="flex flex-wrap gap-1">
              {conditions.map((c) => (
                <button key={c.value} type="button" aria-pressed={condition === c.value} onClick={() => setCondition(c.value)}
                  title={c.label}
                  className={`min-h-[44px] flex-1 py-3 px-1 rounded-xl text-xs font-semibold transition-all ${condition === c.value ? 'piac-pill-active scale-[1.03]' : 'piac-pill opacity-80 hover:opacity-100'}`}>
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Település + szállítás: kötelező, hogy a licitáló tudja, hol van
            a termék és hogyan jut el hozzá (pl. Kesztölcről ne licitáljon
            vakon egy csak személyesen átvehető debreceni órára). */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="auction-settlement" className="block text-sm font-medium text-[#211d1a] mb-1.5">
              <MapPin className="w-4 h-4 inline mr-1" />Település (kötelező)
            </label>
            <input id="auction-settlement" type="text" value={settlement} maxLength={80} aria-invalid={!!formErrors.settlement}
              list="piacpro-auction-settlements" autoComplete="off"
              onChange={(e) => { setSettlement(e.target.value); clearFieldError('settlement'); const found = findSettlement(e.target.value.trim()); if (found) setLocation(found.county); }}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
              placeholder="pl. Kesztölc" />
            <datalist id="piacpro-auction-settlements">
              {SETTLEMENTS.map((item) => <option key={item.name} value={item.name} />)}
            </datalist>
            <p className="text-xs text-[#6b5f52] mt-1.5">Itt van a termék — ez látszik majd az aukció kártyáján és oldalán is.</p>
            {fieldError('settlement')}
          </div>
          <div>
            <label htmlFor="auction-county" className="block text-sm font-medium text-[#211d1a] mb-1.5">
              Megye
            </label>
            <select id="auction-county" value={location} onChange={(e) => setLocation(e.target.value)}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none transition-all">
              <option value="">Válassz megyét</option>
              {HUNGARIAN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>

        <fieldset id="auction-delivery" tabIndex={-1}>
          <legend className="block text-sm font-medium text-[#211d1a] mb-2">
            <Truck className="w-4 h-4 inline mr-1" />Hogyan juttatod el a nyertesnek? (kötelező, több is választható)
          </legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {DELIVERY_OPTIONS.map((opt) => {
              const active = selectedDelivery.includes(opt.id);
              const Icon = DELIVERY_ICONS[opt.id] ?? Truck;
              return (
                <button key={opt.id} type="button" aria-pressed={active}
                  onClick={() => { clearFieldError('delivery'); setSelectedDelivery(active ? selectedDelivery.filter((d) => d !== opt.id) : [...selectedDelivery, opt.id]); }}
                  className={`flex min-h-[52px] items-center justify-center gap-2 rounded-2xl px-2 py-3 text-sm font-semibold transition-all ${active ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
                  <Icon className="w-4 h-4 shrink-0" />{opt.name}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-[#6b5f52] mt-1.5">
            {selectedDelivery.length === 1 && selectedDelivery[0] === 'personal'
              ? 'Csak személyes átvétel — ezt külön kiemeljük a licitálóknak.'
              : `${DELIVERY_CLARIFICATION_SHORT} A feladás részleteit a nyertessel egyeztetitek.`}
          </p>
          {fieldError('delivery')}
        </fieldset>

        {submitError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">{submitError}</p>}
        <button type="submit" disabled={loading || uploading}
          className="w-full min-h-[48px] py-3 bg-[#7a1f2b] text-white font-semibold rounded-xl transition-all hover:bg-[#5f1620] disabled:opacity-50">
          {loading ? (pendingActivationId ? 'Aktiválás…' : 'Aukció indítása…') : pendingActivationId ? 'Aktiválás újrapróbálása' : 'Aukció indítása'}
        </button>
      </form>
    </div>
  );
}
