import { useState, useEffect } from 'react';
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

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate('/login?next=/create-auction'); return; }
    fetchCategoriesResilient().then((result) => {
      setCategories(result.categories);
      setCategoriesError(result.error);
    });
  }, [user, authLoading, navigate]);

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
    setUploading(false);
    e.target.value = '';
    if (failed) showToast('error', 'Nem minden kép töltődött fel', 'A feltöltés közben hiba történt. Próbáld újra a hiányzó képeket.');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || uploading) return;
    const priceValue = Number(startingPrice);
    const reserveValue = reservePrice.trim() ? Number(reservePrice) : null;
    if (!user) { navigate('/login?next=/create-auction'); return; }
    // Aukciónál fotó, kikiáltási ár és kategória is kötelező (szabályzat).
    const missing = missingListingRequirements({
      type: 'auction', price: startingPrice, imageCount: imageUrls.length, categoryId,
    });
    if (title.trim().length < 3 || !Number.isInteger(priceValue) || priceValue < 1 || priceValue > 100_000_000 || missing.length > 0) {
      showToast('error', 'Hiányzó vagy hibás adat', `Add meg a termék nevét (legalább 3 karakter)${missing.length ? `, és töltsd ki ezt: ${missing.join(', ')}` : ' és egy egész forintösszegű kikiáltási árat'}.`);
      return;
    }
    const maxBid = Math.min(priceValue * 100, 100_000_000);
    if (reserveValue !== null && (!Number.isInteger(reserveValue) || reserveValue < priceValue || reserveValue > maxBid)) {
      showToast('error', 'Érvénytelen minimálár', `A minimálár egész forintösszeg legyen ${priceValue.toLocaleString('hu-HU')} és ${maxBid.toLocaleString('hu-HU')} Ft között.`);
      return;
    }
    if (priceValue + minIncrement > maxBid) {
      showToast('error', 'Túl nagy licitlépés', 'Ehhez a kikiáltási árhoz kisebb licitlépést válassz, különben nem lehet túllicitálni.');
      return;
    }
    const knownSettlement = findSettlement(settlement.trim());
    if (!settlement.trim() || (!knownSettlement && (!location.trim() || !/^[\p{L}][\p{L} .'-]{1,79}$/u.test(settlement.trim())))) {
      showToast('error', 'Hiányzó település vagy megye', 'Add meg a települést; ha nem szerepel a listában, a megyét is add meg.');
      return;
    }
    if (!selectedDelivery.length) {
      showToast('error', 'Hiányzó szállítási mód', 'Válaszd ki, hogyan juttatod el a terméket a nyertesnek: csak személyes átvétel, Posta, GLS, futár vagy csomagautomata.');
      return;
    }
    setLoading(true);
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
      const { error: activateError } = await supabase.from('listings').update({ status: 'active', moderation_status: 'active' }).eq('id', listing.id).eq('seller_id', user.id);
      if (activateError) { showToast('error', 'Aktiválás nem sikerült', 'Az aukció elkészült, de nem lett nyilvános. Próbáld újra vagy jelezd hibaként.'); setLoading(false); return; }
      navigate(`/auction/${listing.id}?share=1`);
    }
    } catch {
      showToast('error', 'Nem sikerült elindítani', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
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

      <form onSubmit={handleSubmit} className="space-y-6 piac-card rounded-3xl p-6">
        {/* Images */}
        <div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">
            <ImagePlus className="w-4 h-4 inline mr-1" />Képek (legfeljebb 5) — legalább egy fotó kötelező
          </label>
          <div className="grid grid-cols-4 gap-3">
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
              <label className="aspect-square rounded-2xl piac-subtle border-2 border-dashed border-white/10 hover:border-[#7a1f2b]/40 flex flex-col items-center justify-center cursor-pointer transition-all">
                <Upload className="w-6 h-6 text-[#6b5f52] mb-1" />
                <span className="text-xs text-[#6b5f52]">{uploading ? 'Feltöltés…' : 'Feltöltés'}</span>
                <input type="file" accept={IMAGE_ACCEPT} multiple onChange={handleImageUpload} className="hidden" disabled={uploading} />
              </label>
            )}
          </div>
        </div>

        {/* Title */}
        <div>
          <label htmlFor="auction-title" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            <Tag className="w-4 h-4 inline mr-1" />Termék neve
          </label>
          <input id="auction-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={100}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
            placeholder="pl. Vintage kerékpár" />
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
          <input id="auction-price" type="number" inputMode="numeric" value={startingPrice} onChange={(e) => setStartingPrice(e.target.value)} required min="1" step="1"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
            placeholder="pl. 10000" />
        </div>

        {/* Optional hidden reserve */}
        <div>
          <label htmlFor="auction-reserve" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            Minimálár (Ft, nem kötelező)
          </label>
          <input id="auction-reserve" type="number" inputMode="numeric" value={reservePrice}
            onChange={(e) => setReservePrice(e.target.value)} min={startingPrice || 1} step="1"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
            placeholder="pl. 25000" />
          <p className="text-xs text-[#6b5f52] mt-1.5">
            Az összeg nem látszik nyilvánosan. Ha a legmagasabb maximum nem éri el, a termék nem kel el; a felületen csak a „minimálár még nincs elérve” jelzés jelenik meg.
          </p>
        </div>

        {/* Min increment */}
        <div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">Minimum licitlépés</label>
          <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
            {BID_INCREMENTS.map((inc) => (
              <button key={inc} type="button" aria-pressed={minIncrement === inc} onClick={() => setMinIncrement(inc)}
                className={`py-2.5 rounded-xl text-sm font-medium transition-all ${minIncrement === inc ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
                {inc.toLocaleString('hu-HU')} Ft
              </button>
            ))}
          </div>
          <p className="text-xs text-[#5c5145] mt-1.5">Kiválasztott licitlépés: {minIncrement.toLocaleString('hu-HU')} Ft</p>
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
            Első licit határideje: {previewEndTime.toLocaleString('hu-HU', { dateStyle: 'short', timeStyle: 'short' })}. A lezárás az első licittől számított {durationHours} óra. Utolsó 2 percben érkező licit 2 perccel hosszabbít.
          </p>
        </div>

        {/* Category & Condition */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="auction-category" className="block text-sm font-medium text-[#211d1a] mb-1.5">Kategória (kötelező)</label>
            <select id="auction-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none transition-all">
              <option value="">Válassz kategóriát</option>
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
            {categoriesError && <p role="alert" className="text-xs text-red-700 mt-1.5">A kategórialista betöltése nem sikerült — frissítsd az oldalt, kategória nélkül aukció nem indítható.</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-[#211d1a] mb-2">Állapot</label>
            <div className="flex flex-wrap gap-1">
              {conditions.map((c) => (
                <button key={c.value} type="button" aria-pressed={condition === c.value} onClick={() => setCondition(c.value)}
                  title={c.label}
                  className={`flex-1 py-3 px-1 rounded-xl text-xs font-semibold transition-all ${condition === c.value ? 'piac-pill-active scale-[1.03]' : 'piac-pill opacity-80 hover:opacity-100'}`}>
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
            <input id="auction-settlement" type="text" value={settlement} required maxLength={80}
              list="piacpro-auction-settlements" autoComplete="off"
              onChange={(e) => { setSettlement(e.target.value); const found = findSettlement(e.target.value.trim()); if (found) setLocation(found.county); }}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all"
              placeholder="pl. Kesztölc" />
            <datalist id="piacpro-auction-settlements">
              {SETTLEMENTS.map((item) => <option key={item.name} value={item.name} />)}
            </datalist>
            <p className="text-xs text-[#6b5f52] mt-1.5">Itt van a termék — ez látszik majd az aukció kártyáján és oldalán is.</p>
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

        <fieldset>
          <legend className="block text-sm font-medium text-[#211d1a] mb-2">
            <Truck className="w-4 h-4 inline mr-1" />Hogyan juttatod el a nyertesnek? (kötelező, több is választható)
          </legend>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {DELIVERY_OPTIONS.map((opt) => {
              const active = selectedDelivery.includes(opt.id);
              const Icon = DELIVERY_ICONS[opt.id] ?? Truck;
              return (
                <button key={opt.id} type="button" aria-pressed={active}
                  onClick={() => setSelectedDelivery(active ? selectedDelivery.filter((d) => d !== opt.id) : [...selectedDelivery, opt.id])}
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
        </fieldset>

        <button type="submit" disabled={loading || uploading || !title.trim() || !startingPrice || !settlement.trim() || !selectedDelivery.length}
          className="w-full py-3 bg-[#7a1f2b] text-white font-semibold rounded-xl transition-all hover:bg-[#5f1620] disabled:opacity-50">
          {loading ? 'Aukció indítása…' : 'Aukció indítása'}
        </button>
      </form>
    </div>
  );
}
