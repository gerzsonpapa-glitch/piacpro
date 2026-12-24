import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { compressListingImage } from '../lib/imageUpload';
import { fetchCategoriesResilient } from '../lib/categories';
import { PUBLIC_LISTING_COLUMNS, fetchListingContact } from '../lib/listingColumns';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import type { Category, Listing } from '../lib/types';
import { HUNGARIAN_COUNTIES } from '../lib/utils';
import { hungarianCategoryLabel } from '../lib/categoryLabels';
import { findSettlement } from '../lib/settlements';
import { roundCoordinate } from '../lib/coordinates';
import { validateCommunityListing } from '../lib/community';
import { listingRequirements, missingListingRequirements } from '../lib/listingRequirements';
import { IMAGE_ACCEPT, VIDEO_ACCEPT, validateImageFiles, validateVideoDuration, validateVideoFile, videoExtension } from '../lib/uploadValidation';
import { Upload, X, MapPin, Tag, FileText, Phone, Mail, Save, Truck, Package, Handshake, Video, Play } from 'lucide-react';
import PiacLogo from '../components/PiacLogo';
import { assessListingRiskSafe, RISK_RECENT_TIMEOUT_MS } from '../lib/listingRisk';
import { canModerate } from '../lib/roles';
import { runResilient, withTimeout, CORE_LISTING_DETAIL_COLUMNS, MINIMAL_LISTING_DETAIL_COLUMNS } from '../lib/resilientQuery';
import { logFailedOperation } from '../lib/siteErrorLog';
import { DELIVERY_CLARIFICATION } from '../lib/deliveryOptions';

const DELIVERY_OPTIONS = [
  {
    id: 'gls',
    name: 'GLS futár',
    feeLabel: 'Díját a vevővel egyeztetitek',
    sellerNote: 'Te adod fel magad a GLS-nél — a PiacPro nem rendeli meg helyetted. A díjat és ki fizeti, a vevővel egyeztetitek.',
    Icon: Truck,
  },
  {
    id: 'magyar-posta',
    name: 'Magyar Posta',
    feeLabel: 'Díját a vevővel egyeztetitek',
    sellerNote: 'Te adod fel magad a Postán — a PiacPro nem intézi helyetted. A díjat és ki fizeti, a vevővel egyeztetitek.',
    Icon: Package,
  },
  {
    id: 'personal',
    name: 'Személyes átvétel',
    feeLabel: 'Nincs szállítási díj',
    sellerNote: 'Nincs szállítási díj — egyeztetett helyen és időpontban veszi át a vevő.',
    Icon: Handshake,
  },
  {
    id: 'courier',
    name: 'Futár',
    feeLabel: 'Díját a vevővel egyeztetitek',
    sellerNote: 'Te rendeled és adod fel magad a választott futárnál — a PiacPro nem rendel futárt. A céget, a díjat és ki fizeti, a vevővel egyeztetitek.',
    Icon: Truck,
  },
  {
    id: 'parcel-locker',
    name: 'Csomagautomata',
    feeLabel: 'Díját a vevővel egyeztetitek',
    sellerNote: 'Te adod fel magad a csomagautomatában — a PiacPro nem intézi helyetted. A hálózatot, a díjat és ki fizeti, a vevővel egyeztetitek.',
    Icon: Package,
  },
];

const conditions = [
  { value: 'new', label: 'Új' },
  { value: 'like-new', label: 'Újszerű' },
  { value: 'used', label: 'Használt' },
  { value: 'fair', label: 'Közepes' },
  { value: 'poor', label: 'Rossz' },
];

export default function EditListingPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const { params, navigate } = useRouter();
  const id = params.id;

  const [listing, setListing] = useState<Listing | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [condition, setCondition] = useState('used');
  const [locationCounty, setLocationCounty] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [phone, setPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [selectedDelivery, setSelectedDelivery] = useState<string[]>(['personal']);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [negotiable, setNegotiable] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoriesError, setCategoriesError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState('');
  const fields = listingRequirements(listing?.listing_type);
  const [loadError, setLoadError] = useState(false);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { navigate(`/login?next=${encodeURIComponent(`/edit-listing/${id}`)}`); return; }
    if (!id) { setNotFound(true); setPageLoading(false); return; }

    Promise.all([
      runResilient(
        (select) => supabase.from('listings').select(select).eq('id', id).maybeSingle(),
        PUBLIC_LISTING_COLUMNS, CORE_LISTING_DETAIL_COLUMNS, MINIMAL_LISTING_DETAIL_COLUMNS,
      ) as Promise<{ data: Listing | null; error: { message?: string; code?: string } | null }>,
      fetchCategoriesResilient(),
      fetchListingContact(supabase, id),
    ]).then(([{ data: listingData, error: listingError }, { categories: catData, error: catError }, { contact, error: contactError }]) => {
      setCategoriesError(Boolean(catError));
      if (listingError || contactError) { setLoadError(true); setPageLoading(false); return; }
      if (!listingData || listingData.seller_id !== user.id) { setNotFound(true); setPageLoading(false); return; }

      setListing(listingData);
      setTitle(listingData.title);
      setDescription(listingData.description || '');
      setPrice(listingData.price == null ? '' : String(listingData.price));
      setCategoryId(listingData.category_id || '');
      setCondition(listingData.condition || 'used');
      {
        const raw = listingData.location || '';
        const commaIdx = raw.lastIndexOf(', ');
        const suffix = commaIdx > -1 ? raw.slice(commaIdx + 2) : raw;
        if ((HUNGARIAN_COUNTIES as readonly string[]).includes(suffix)) {
          setLocationCounty(suffix);
          setLocationCity(commaIdx > -1 ? raw.slice(0, commaIdx) : '');
        } else {
          setLocationCounty('');
          setLocationCity(raw);
        }
      }
      setPhone(contact.phone || '');
      setContactEmail(contact.contact_email || '');
      setImageUrls(listingData.images || []);
      setVideoUrl(listingData.video_url || '');
      setNegotiable(listingData.negotiable || false);
      setSelectedDelivery(listingData.delivery_options?.length ? listingData.delivery_options : ['personal']);
      setCategories(catData || []);
      setPageLoading(false);
    }, () => { setLoadError(true); setPageLoading(false); });
  }, [user, authLoading, id, navigate]);

  async function handleVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    const videoError = validateVideoFile(file) || await validateVideoDuration(file);
    if (videoError) { setError(videoError); e.target.value = ''; return; }
    setUploadingVideo(true);
    try {
    const ext = videoExtension(file);
    const fileName = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;

    const { error } = await supabase.storage
      .from('listing-videos')
      .upload(fileName, file);

    if (!error) {
      const { data: urlData } = supabase.storage
        .from('listing-videos')
        .getPublicUrl(fileName);
      setVideoUrl(urlData.publicUrl);
    } else {
      setError('A videó feltöltése nem sikerült. Próbáld újra.');
    }
    } catch {
      setError('A videó feltöltése nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setUploadingVideo(false);
    e.target.value = '';
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !user || uploading || !listing || listing.seller_id !== user.id) return;
    const { accepted, errors } = validateImageFiles(Array.from(files), { maxCount: 5, existingCount: imageUrls.length });
    if (errors.length) setError(errors[0]);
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
        newUrls.push(`${u.publicUrl}?t=${Date.now()}`);
      } else failed++;
    }
    } catch {
      failed++;
    }
    setImageUrls((prev) => [...prev, ...newUrls].slice(0, 5));
    setUploading(false);
    e.target.value = '';
    if (failed) setError('Nem minden kép töltődött fel. Próbáld újra a hiányzó képeket.');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || !listing || listing.seller_id !== user.id || loading || uploading || uploadingVideo) return;
    if (listing.listing_type === 'auction') {
      setError('Aukciós hirdetés itt nem szerkeszthető, mert az ár és a licitállapot az aukcióhoz tartozik.');
      return;
    }
    if (listing.status === 'deleted') {
      setError('Törölt hirdetés nem szerkeszthető.');
      return;
    }
    const priceValue = listing.listing_type === 'free' ? 0 : Number(price);
    const typeError = validateCommunityListing(listing.listing_type ?? 'regular', priceValue);
    // Szerkesztésnél ugyanaz a fotó/ár/kategória-szabály, mint feladásnál
    // és a szabályzatban (régi, fotó/ár nélküli hirdetés mentéskor pótlandó).
    const missing = missingListingRequirements({
      type: listing.listing_type ?? 'regular', price, imageCount: imageUrls.length, categoryId,
    });
    if (!title.trim() || missing.length > 0 || !locationCounty || !Number.isFinite(priceValue) || priceValue < 0 || !Number.isInteger(priceValue) || typeError) {
      setError(typeError ?? `Töltsd ki ezt: ${[!title.trim() ? 'cím' : '', ...missing, !locationCounty ? 'megye' : ''].filter(Boolean).join(', ')}.`);
      return;
    }
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      setError('Adj meg érvényes e-mail-címet, vagy hagyd üresen.');
      return;
    }
    if (phone.trim() && !/^[+0-9][0-9\s()/-]{5,19}$/.test(phone.trim())) {
      setError('Adj meg érvényes telefonszámot, vagy hagyd üresen.');
      return;
    }
    setLoading(true);
    setError('');
    try {

    const settlement = findSettlement(locationCity.trim());
    const recentRes = await withTimeout(
      supabase.from('listings')
        .select('id,title,description,price,created_at,status')
        .eq('seller_id', user.id).neq('status', 'deleted')
        .order('created_at', { ascending: false }).limit(50),
      RISK_RECENT_TIMEOUT_MS,
      { data: null, error: { message: 'timeout', code: 'timeout', details: '', hint: '', name: 'PostgrestError' }, count: null, status: 0, statusText: 'timeout' },
    ).catch(() => ({ data: null, error: { message: 'network', code: 'network', details: '', hint: '', name: 'PostgrestError' }, count: null, status: 0, statusText: 'timeout' }));
    if (recentRes.error) logFailedOperation('Csalásfigyelő korábbi hirdetések (szerkesztés)', recentRes.error);
    const recent = recentRes.data;
    const safeRisk = assessListingRiskSafe({
      title, description, price: priceValue, listingType: listing.listing_type,
      imageCount: imageUrls.length, accountCreatedAt: user.created_at,
      accountVerified: profile?.verified, accountTotalSales: profile?.total_sales,
      accountTotalReviews: profile?.total_reviews, trustedRole: canModerate(profile),
      recentListings: (recent || []) as never[], excludeListingId: listing.id,
    });
    const risk = safeRisk.risk;
    if (safeRisk.degraded) logFailedOperation('Csalásfigyelő értékelés (szerkesztés)', 'risk_check_failed');
    const payload: Record<string, unknown> = {
        ...(risk.holdForReview ? { moderation_status: 'pending' } : {}),
        title: title.trim(),
        description: description.trim(),
        price: priceValue,
        category_id: fields.showCategory ? categoryId || null : null,
        condition: fields.showCondition ? condition : 'used',
        location: locationCity.trim() ? `${locationCity.trim()}, ${locationCounty}` : locationCounty,
        phone: phone.trim() || null,
        contact_email: contactEmail.trim() || null,
        images: imageUrls,
        video_url: videoUrl || null,
        negotiable: fields.showNegotiable ? negotiable : false,
        delivery_options: fields.showDelivery ? selectedDelivery : ['personal'],
        settlement: settlement?.name ?? (locationCity.trim() || null),
        lat: roundCoordinate(settlement?.lat ?? null),
        lng: roundCoordinate(settlement?.lng ?? null),
        updated_at: new Date().toISOString(),
    };
    let { data: updatedRows, error: updateError } = await supabase.from('listings').update(payload).eq('id', listing.id).eq('seller_id', user.id).select('id');
    if (updateError && /settlement|\blat\b|\blng\b|column|schema cache/i.test(updateError.message || '')) {
      const { settlement: _s, lat: _lat, lng: _lng, ...rest } = payload;
      ({ data: updatedRows, error: updateError } = await supabase.from('listings').update(rest).eq('id', listing.id).eq('seller_id', user.id).select('id'));
    }
    if (!updateError && !updatedRows?.length) {
      setError('A mentés nem történt meg: a hirdetés nem található vagy nem a tiéd.');
      setLoading(false);
      return;
    }

    if (updateError) {
      setError('Hiba a mentés során. Kérjük, próbáld újra.');
    } else if (risk.holdForReview) {
      setError('Mentve, de a figyelőrendszer gyanús jeleket talált, ezért a hirdetés jóváhagyásig nem nyilvános.');
      navigate('/profile');
    } else {
      navigate(`/listing/${listing.id}`);
    }
    } catch {
      setError('Hiba a mentés során. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setLoading(false);
  }

  if (loadError || notFound) {
    return (
      <div className="text-center py-20 px-4">
        <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <p role={loadError ? 'alert' : undefined} className="text-lg font-medium">{loadError ? 'A hirdetés betöltése nem sikerült.' : 'Ez a hirdetés nem található vagy nem a tiéd.'}</p>
        {loadError
          ? <button type="button" onClick={() => window.location.reload()} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
          : <button type="button" onClick={() => navigate('/search')} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Hirdetések böngészése</button>}
      </div>
    );
  }
  if (listing && (listing.listing_type === 'auction' || listing.status === 'deleted')) {
    const isAuction = listing.listing_type === 'auction';
    return (
      <div className="text-center py-20 px-4">
        <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <p role="alert" className="text-lg font-medium">
          {isAuction ? 'Aukciós hirdetés itt nem szerkeszthető.' : 'Törölt hirdetés nem szerkeszthető.'}
        </p>
        <p className="mt-1 text-sm text-[#6b5f52]">
          {isAuction
            ? 'Az ár és a licitállapot az aukcióhoz tartozik, ezért ezt a hirdetést ezen az oldalon nem lehet módosítani.'
            : 'Ez a hirdetés törölve lett, ezért már nem módosítható.'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => navigate(isAuction ? `/auction/${id}` : '/search')}
            className="min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white">
            {isAuction ? 'Aukció megnyitása' : 'Hirdetések böngészése'}
          </button>
          <button type="button" onClick={() => navigate('/profile')}
            className="min-h-[44px] rounded-full px-6 py-3 text-sm font-bold text-[#7a1f2b]" style={{ border: '1px solid #e3d5bd', background: '#fffdf8' }}>
            Profilom
          </button>
        </div>
      </div>
    );
  }
  if (pageLoading) {
    return (
      <div role="status" aria-label="Hirdetés betöltése" className="max-w-2xl mx-auto animate-pulse space-y-4">
        <div className="h-8 bg-white/5 rounded w-1/3" />
        <div className="h-64 piac-bubble rounded-3xl" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold mb-8">Hirdetés szerkesztése</h1>

      <form onSubmit={handleSubmit} className="space-y-6 piac-card rounded-3xl p-4 sm:p-6">
        {/* Images */}
        <div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">
            Képek (legfeljebb 5)
          </label>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
            {imageUrls.map((url, i) => (
              <div key={i} className="relative aspect-square rounded-2xl overflow-hidden piac-bubble">
                <img src={url} alt={`Feltöltött kép ${i + 1}`} className="w-full h-full object-cover" />
                <button type="button" aria-label={`${i + 1}. kép törlése`} onClick={() => setImageUrls((p) => p.filter((_, j) => j !== i))}
                  className="absolute top-1 right-1 w-11 h-11 bg-red-500/80 rounded-full flex items-center justify-center hover:bg-red-500 transition-colors">
                  <X className="w-3 h-3 text-white" />
                </button>
                {i === 0 && <span className="absolute bottom-1 left-1 text-[10px] piac-pill-active text-[#7a1f2b] px-1.5 py-0.5 rounded-lg font-medium">Borító</span>}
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

        {/* Video Upload */}
        <div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">
            <Video className="w-4 h-4 inline mr-1" />
            Videó (opcionális, max. 20 MB, legfeljebb 30 másodperc)
          </label>
          {videoUrl ? (
            <div className="relative rounded-2xl overflow-hidden piac-bubble">
              <video
                src={videoUrl}
                controls
                className="w-full rounded-2xl max-h-52 object-cover"
              />
              <button
                type="button" aria-label="Videó törlése"
                onClick={() => setVideoUrl('')}
                className="absolute top-2 right-2 w-11 h-11 bg-red-500/80 rounded-full flex items-center justify-center hover:bg-red-500 transition-colors"
              >
                <X className="w-3.5 h-3.5 text-white" />
              </button>
              <span className="absolute bottom-2 left-2 text-[10px] piac-pill-active text-[#7a1f2b] px-1.5 py-0.5 rounded-lg font-medium flex items-center gap-1">
                <Play className="w-2.5 h-2.5" />Videó feltöltve
              </span>
            </div>
          ) : (
            <label className={`flex flex-col items-center justify-center gap-2 py-8 rounded-2xl piac-card border-2 border-dashed border-white/10 hover:border-[#7a1f2b]/40 cursor-pointer transition-all ${uploadingVideo ? 'opacity-60 pointer-events-none' : ''}`}>
              <div className="w-12 h-12 piac-bubble rounded-2xl flex items-center justify-center">
                <Video className="w-6 h-6 text-[#6b5f52]" />
              </div>
              <div className="text-center">
                <p className="text-sm text-[#211d1a] font-medium">
                  {uploadingVideo ? 'Feltöltés…' : 'Videó hozzáadása'}
                </p>
                <p className="text-xs text-[#5c5145] mt-0.5">MP4, MOV, WebM vagy OGG — max. 20 MB</p>
              </div>
              <input
                type="file"
                accept={VIDEO_ACCEPT}
                onChange={handleVideoUpload}
                className="hidden"
                disabled={uploadingVideo}
              />
            </label>
          )}
        </div>

        {/* Title */}
        <div>
          <label htmlFor="edit-title" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            <Tag className="w-4 h-4 inline mr-1" />{listing?.listing_type === 'regular' || !listing?.listing_type ? 'Termék neve' : 'Cím'}
          </label>
          <input id="edit-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={100}
            className="min-h-[44px] w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all" />
        </div>

        {/* Description */}
        <div>
          <label htmlFor="edit-desc" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            <FileText className="w-4 h-4 inline mr-1" />Leírás
          </label>
          <textarea id="edit-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={4}
            className="min-h-[44px] w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none transition-all" />
        </div>

        {/* Price */}
        {fields.showPrice && (<div>
          <label htmlFor="edit-price" className="block text-sm font-medium text-[#211d1a] mb-1.5">
            <span className="mr-1 font-bold text-[#7a1f2b]">Ft</span>{fields.priceLabel}{fields.price === 'positive' ? ' (kötelező)' : ' (opcionális)'}
          </label>
          <input id="edit-price" type="number" inputMode="numeric" step="1" value={listing?.listing_type === 'free' ? '0' : price} onChange={(e) => setPrice(e.target.value)} required={fields.price === 'positive'} min="0" disabled={listing?.listing_type === 'free'}
            className="min-h-[44px] w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all" />
        </div>)}

        {/* Negotiable toggle */}
        {fields.showNegotiable && (<div>
          <button
            type="button"
            aria-pressed={negotiable} onClick={() => setNegotiable((v) => !v)}
            className={`flex items-center gap-3 w-full px-4 py-3 rounded-2xl border transition-all ${
              negotiable
                ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/30'
                : 'piac-pill border-transparent hover:border-white/10'
            }`}
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${negotiable ? 'bg-[#7a1f2b]/20' : 'piac-bubble'}`}>
              <span className={`text-sm font-bold ${negotiable ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`}>Ft</span>
            </div>
            <div className="flex-1 text-left">
              <p className={`font-medium text-sm ${negotiable ? 'text-[#7a1f2b]' : 'text-[#211d1a]'}`}>Alkuképes ár</p>
              <p className="text-xs text-[#6b5f52] mt-0.5">A vevők alkudozhatnak az áron</p>
            </div>
            <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all ${
              negotiable ? 'bg-[#7a1f2b] border-[#7a1f2b]' : 'border-[#d8c8ab]'
            }`}>
              {negotiable && <span className="w-2 h-2 rounded-full bg-white block" />}
            </div>
          </button>
        </div>)}

        {/* Category */}
        {fields.showCategory && (<div>
          <label htmlFor="edit-category" className="block text-sm font-medium text-[#211d1a] mb-1.5">Kategória{listingRequirements(listing?.listing_type).categoryRequired ? ' (kötelező)' : ' (opcionális)'}</label>
          <select id="edit-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}
            className="min-h-[44px] w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none transition-all">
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
            {categoriesError && <p role="alert" className="text-sm text-red-700 mt-1.5">A kategórialista betöltése nem sikerült — a meglévő kategória megmarad, de változtatáshoz frissítsd az oldalt.</p>}
        </div>)}

        {/* Condition */}
        {fields.showCondition && (<div>
          <label className="block text-sm font-medium text-[#211d1a] mb-2">Állapot</label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {conditions.map((c) => (
              <button key={c.value} type="button" aria-pressed={condition === c.value} onClick={() => setCondition(c.value)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1.5 py-3 rounded-2xl text-center transition-all ${condition === c.value ? 'piac-pill-active text-[#7a1f2b] scale-[1.02]' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
                <span className="text-xs font-medium">{c.label}</span>
              </button>
            ))}
          </div>
        </div>)}

        {/* Location */}
        <div className="space-y-2">
          <label className="block text-sm font-medium text-[#211d1a]">
            <MapPin className="w-4 h-4 inline mr-1" />Helyszín
          </label>
          <select id="edit-county" aria-label="Megye" value={locationCounty} onChange={(e) => setLocationCounty(e.target.value)}
            className="min-h-[44px] w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none transition-all">
            <option value="">Válassz megyét</option>
            {HUNGARIAN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <div className="relative">
            <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
            <input
              type="text"
              value={locationCity}
              onChange={(e) => setLocationCity(e.target.value)}
              placeholder="Város / falu / kerület (opcionális)" aria-label="Település"
              className="min-h-[44px] w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none transition-all text-sm"
              maxLength={80}
            />
          </div>
        </div>

        {/* Delivery Options */}
        {fields.showDelivery && (<div>
          <label className="block text-sm font-medium text-[#211d1a] mb-1">
            <Truck className="w-4 h-4 inline mr-1" />
            {listing?.listing_type === 'regular' ? 'Szállítási módok' : 'Átadás módja'}
          </label>
          <p className="text-xs text-[#6b5f52] mb-2">Válaszd ki, melyeket ajánlod a másik félnek. Legalább egyet kötelező.</p>
          <p className="mb-3 rounded-xl px-3.5 py-2.5 text-xs leading-relaxed text-[#5c554d]" style={{ background: '#fffaf0', border: '1px solid #e3d5bd' }}>{DELIVERY_CLARIFICATION}</p>
          <div className="space-y-2">
            {DELIVERY_OPTIONS.map((opt) => {
              const Icon = opt.Icon;
              const active = selectedDelivery.includes(opt.id);
              return (
                <div key={opt.id}>
                  <button
                    type="button" aria-pressed={active}
                    onClick={() => {
                      if (active) {
                        if (selectedDelivery.length > 1) setSelectedDelivery(selectedDelivery.filter((d) => d !== opt.id));
                      } else {
                        setSelectedDelivery([...selectedDelivery, opt.id]);
                      }
                    }}
                    className={`w-full flex items-center gap-4 p-4 rounded-2xl transition-all border ${
                      active ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/30' : 'piac-pill border-transparent hover:border-white/10'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${active ? 'bg-[#7a1f2b]/20' : 'piac-bubble'}`}>
                      <Icon className={`w-5 h-5 ${active ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`} />
                    </div>
                    <div className="flex-1 text-left">
                      <p className={`font-medium text-sm ${active ? 'text-[#7a1f2b]' : 'text-[#211d1a]'}`}>{opt.name}</p>
                      <p className="text-xs text-[#6b5f52] mt-0.5">{opt.feeLabel}</p>
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all ${active ? 'bg-[#7a1f2b] border-[#7a1f2b]' : 'border-[#d8c8ab]'}`}>
                      {active && <span className="w-2 h-2 rounded-full bg-white block" />}
                    </div>
                  </button>
                  {active && (
                    <div className="mx-1 -mt-1 mb-1 px-4 py-2.5 bg-[#f7f1e7] border border-[#e3d5bd] rounded-b-2xl flex items-start gap-2">
                      <span className="text-[#7a1f2b] mt-0.5 flex-shrink-0 text-xs font-bold">A te feladatod:</span>
                      <p className="text-xs text-[#6b5f52] leading-relaxed">{opt.sellerNote}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>)}

        {/* Contact Info */}
        <div>
          <span className="block text-sm font-medium text-[#211d1a] mb-2">Elérhetőség</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input id="edit-phone" type="tel" autoComplete="tel" aria-label="Telefonszám" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Telefonszám"
                className="min-h-[44px] w-full pl-9 pr-3 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm transition-all" />
            </div>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input id="edit-email" type="email" autoComplete="email" aria-label="E-mail-cím" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="E-mail cím"
                className="min-h-[44px] w-full pl-9 pr-3 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm transition-all" />
            </div>
          </div>
        </div>

        {error && (
          <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">
            {error}
          </div>
        )}

        <div className="flex gap-3">
          <button type="button" onClick={() => navigate(`/listing/${id}`)}
            className="min-h-[44px] flex-1 py-3 piac-pill text-[#6b5f52] font-semibold rounded-xl transition-all hover:text-[#211d1a]">
            Mégse
          </button>
          <button type="submit" disabled={loading || uploading || uploadingVideo || !title.trim() || (fields.price === 'positive' && !price.trim())}
            className="min-h-[44px] flex-1 py-3 piac-pill-active text-[#7a1f2b] font-semibold rounded-xl transition-all hover:scale-[1.01] disabled:opacity-50 flex items-center justify-center gap-2">
            <Save className="w-4 h-4" />
            {loading ? 'Mentés…' : 'Változások mentése'}
          </button>
        </div>
      </form>
    </div>
  );
}
