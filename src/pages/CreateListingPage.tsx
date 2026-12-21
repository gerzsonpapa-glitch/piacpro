import { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { compressListingImage } from '../lib/imageUpload';
import { fetchCategoriesResilient } from '../lib/categories';
import { translateMessage } from '../lib/hu';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../lib/router';
import { useNotification } from '../contexts/NotificationContext';
import type { Category } from '../lib/types';
import { HUNGARIAN_COUNTIES } from '../lib/utils';
import {
  Upload, X, MapPin, Tag, FileText, ImagePlus, Phone, Mail,
  Truck, Package, Handshake, Video, Play, Shield,
  Image as Gift, Sparkles, Lock, ChevronLeft, ChevronRight, Star
} from 'lucide-react';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import { markChecklistItem } from '../lib/userOnboarding';
import { SETTLEMENTS, findSettlement } from '../lib/settlements';
import { COMMUNITY_TYPES, communityTypeMeta, isCommunityType, validateCommunityListing, validateEventFields } from '../lib/community';
import { SafeMeetingCard } from '../components/VerifiedBadge';
import { hungarianCategoryLabel } from '../lib/categoryLabels';
import { describeListingPublishError, newListingId, parseExplicitHufPrice, publishListing } from '../lib/listingPublish';
import { IMAGE_ACCEPT, VIDEO_ACCEPT, validateImageFiles, validateVideoDuration, validateVideoFile, videoExtension } from '../lib/uploadValidation';
import { listingRequirements, missingListingRequirements } from '../lib/listingRequirements';
import { assessListingRisk, type ListingRisk } from '../lib/listingRisk';
import { canModerate } from '../lib/roles';
import { logFailedOperation } from '../lib/siteErrorLog';
import { aiQuotaForProfile, aiQuotaTableText } from '../lib/aiQuota';
import { nextRankHint } from '../lib/rank';
import {
  clearLocalDraft, draftFromPayload, draftHasContent, draftPayload,
  loadLocalDraft, saveLocalDraft, type ListingDraft,
} from '../lib/listingDraft';
import { formatHuf, priceBand, priceTip, titleTips } from '../lib/listingHints';

const DELIVERY_OPTIONS = [
  {
    id: 'gls',
    name: 'GLS futár',
    price: 1790,
    sellerNote: 'A szállítási díjat és a feladás módját a vevővel egyeztetitek; az összeg tájékoztató.',
    Icon: Truck,
  },
  {
    id: 'magyar-posta',
    name: 'Magyar Posta',
    price: 1490,
    sellerNote: 'A feladást és a szállítási díj fizetőjét a vevővel egyeztetitek; az összeg tájékoztató.',
    Icon: Package,
  },
  {
    id: 'personal',
    name: 'Személyes átvétel',
    price: 0,
    sellerNote: 'Ingyenes — egyeztetett helyen és időpontban veszi át a vevő.',
    Icon: Handshake,
  },
  {
    id: 'courier',
    name: 'Futár',
    price: 1990,
    sellerNote: 'A futárcéget és a szállítási díjat a vevővel egyeztetitek; az összeg tájékoztató.',
    Icon: Truck,
  },
  {
    id: 'parcel-locker',
    name: 'Csomagautomata',
    price: 1290,
    sellerNote: 'A csomagautomata-hálózatot és a díjat a vevővel egyeztetitek; az összeg tájékoztató.',
    Icon: Package,
  },
];

const conditions = [
  { value: 'new', label: 'Új', desc: 'Bontatlan, eredeti csomagolásban' },
  { value: 'like-new', label: 'Újszerű', desc: 'Alig használt, hibátlan' },
  { value: 'used', label: 'Használt', desc: 'Jó állapot, nyomokkal' },
  { value: 'fair', label: 'Közepes', desc: 'Látható kopás, működik' },
  { value: 'poor', label: 'Rossz', desc: 'Javításra szorul' },
];

type Mode = 'manual' | 'ai';

export default function CreateListingPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const { navigate, search } = useRouter();
  const { showToast } = useNotification();

  const [mode, setMode] = useState<Mode>('manual');

  const [listingType, setListingType] = useState<string>(() => { const typeParam = new URLSearchParams(search).get('type') || ''; return isCommunityType(typeParam) ? typeParam : 'regular'; });
  const communityMeta = communityTypeMeta(listingType);
  const fields = listingRequirements(listingType);

  useEffect(() => {
    const params = new URLSearchParams(search);
    if (params.get('mode') === 'ai') setMode('ai');
    const typeParam = params.get('type') || '';
    if (isCommunityType(typeParam)) setListingType(typeParam);
  }, [search]);

  const aiQuota = aiQuotaForProfile(profile);
  const [aiUsedWeek, setAiUsedWeek] = useState<number | null>(null);
  // Újonc egy ingyen AI próba: null = még ellenőrizzük, szerver dönt végleg.
  const [aiTrialAvailable, setAiTrialAvailable] = useState<boolean | null>(null);
  const aiEligible = aiQuota.eligible || aiTrialAvailable !== false;
  useEffect(() => {
    if (!user || aiQuota.unlimited) { setAiUsedWeek(null); return; }
    let cancelled = false;
    const since = new Date(Date.now() - 7 * 86400000).toISOString();
    supabase.from('ai_usage').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).eq('kind', 'quota').gte('created_at', since)
      .then(({ count, error }) => { if (!cancelled) setAiUsedWeek(error ? null : (count ?? 0)); });
    supabase.from('ai_usage').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).eq('kind', 'trial')
      .then(({ count, error }) => { if (!cancelled) setAiTrialAvailable(error ? null : (count ?? 0) === 0); });
    return () => { cancelled = true; };
  }, [user, aiQuota.unlimited]);

  // --- Form fields ---
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [condition, setCondition] = useState('used');
  const [locationCounty, setLocationCounty] = useState('');
  const [locationCity, setLocationCity] = useState('');
  const [phone, setPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => {
    if (!profile) return;
    setPhone((v) => v || profile.phone || '');
    setContactEmail((v) => v || profile.contact_email || '');
    setLocationCity((v) => v || profile.settlement || '');
    setLocationCounty((v) => v || profile.location || '');
  }, [profile]);
  const [categoriesError, setCategoriesError] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState('');
  const [negotiable, setNegotiable] = useState(false);
  const [selectedDelivery, setSelectedDelivery] = useState<string[]>(['personal']);
  const [eventStartsAt, setEventStartsAt] = useState('');
  const [eventEndsAt, setEventEndsAt] = useState('');
  const [eventPlace, setEventPlace] = useState('');
  const [helpUrgencyRequested, setHelpUrgencyRequested] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [scamWarning, setScamWarning] = useState<string[]>([]);
  const [risk, setRisk] = useState<ListingRisk | null>(null);
  const [scamConfirmed, setScamConfirmed] = useState(false);
  // AI-generálás: elég egy kép + rövid leírás, a többit kitölti magától
  const [aiShortText, setAiShortText] = useState('');
  const [aiImageBase64, setAiImageBase64] = useState<string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiDone, setAiDone] = useState(false);
  const [submitError, setSubmitError] = useState('');
  // Ugyanaz az azonosító újraküldésnél is: nem keletkezik duplikátum.
  const publishIdRef = useRef(newListingId());
  const [draftOffer, setDraftOffer] = useState<ListingDraft | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [similarPrices, setSimilarPrices] = useState<number[]>([]);
  const dragImageRef = useRef<number | null>(null);

  useEffect(() => { void fetchCategories(); }, []);
  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login?next=/create');
  }, [user, authLoading, navigate]);

  // A gyanús tartalom megerősítése csak az ellenőrzött szövegre érvényes.
  useEffect(() => { if (listingType !== 'regular') setMode('manual'); }, [listingType]);
  useEffect(() => { setScamConfirmed(false); setRisk(null); setScamWarning([]); }, [title, description, price, listingType, imageUrls.length]);

  // Automatikus piszkozat: helyben és bejelentkezve szerveren is.
  // Elérhetőség és kép-base64 nem kerül bele.
  useEffect(() => {
    if (!user || draftReady) return;
    let cancelled = false;
    (async () => {
      const local = loadLocalDraft(user.id);
      let server: ListingDraft | null = null;
      const { data } = await supabase.from('listing_drafts')
        .select('payload,updated_at').eq('user_id', user.id).maybeSingle();
      if (data) server = draftFromPayload(data.payload, data.updated_at);
      if (cancelled) return;
      const newest = [local, server].filter(Boolean)
        .sort((a, b) => String(b!.savedAt).localeCompare(String(a!.savedAt)))[0] ?? null;
      if (newest && draftHasContent(newest)) setDraftOffer(newest);
      else setDraftReady(true);
    })();
    return () => { cancelled = true; };
  }, [user, draftReady]);

  useEffect(() => {
    if (!user || !draftReady) return;
    const draft: ListingDraft = {
      savedAt: new Date().toISOString(), listingType, title, description, price,
      categoryId, condition, locationCounty, locationCity, imageUrls, videoUrl,
      negotiable, selectedDelivery, aiShortText,
    };
    if (!draftHasContent(draft)) return;
    const timer = setTimeout(() => {
      saveLocalDraft(user.id, draft);
      setDraftSavedAt(draft.savedAt);
      void supabase.from('listing_drafts')
        .upsert({ user_id: user.id, payload: draftPayload(draft), updated_at: draft.savedAt })
        .then(() => undefined, () => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [user, draftReady, listingType, title, description, price, categoryId, condition,
    locationCounty, locationCity, imageUrls, videoUrl, negotiable, selectedDelivery, aiShortText]);

  function applyDraft(draft: ListingDraft) {
    setListingType(draft.listingType); setTitle(draft.title);
    setDescription(draft.description); setPrice(draft.price);
    setCategoryId(draft.categoryId); setCondition(draft.condition);
    setLocationCounty(draft.locationCounty); setLocationCity(draft.locationCity);
    setImageUrls(draft.imageUrls); setVideoUrl(draft.videoUrl);
    setNegotiable(draft.negotiable); setSelectedDelivery(draft.selectedDelivery.length ? draft.selectedDelivery : ['personal']);
    setAiShortText(draft.aiShortText);
    setDraftOffer(null); setDraftReady(true);
    showToast('success', 'Piszkozat betöltve', 'Folytathatod, ahol abbahagytad. Az elérhetőséget biztonságból nem mentettük.');
  }

  async function discardDraft() {
    if (user) {
      clearLocalDraft(user.id);
      await supabase.from('listing_drafts').delete().eq('user_id', user.id);
    }
    setDraftOffer(null); setDraftReady(true);
  }

  // Hasonló hirdetések ársávja valós adatból, ugyanabból a kategóriából.
  useEffect(() => {
    if (!categoryId) { setSimilarPrices([]); return; }
    let cancelled = false;
    supabase.from('listings').select('price')
      .eq('category_id', categoryId).eq('status', 'active').gt('price', 0).limit(100)
      .then(({ data, error }) => {
        if (!cancelled) setSimilarPrices(error || !data ? [] : data.map((r) => Number(r.price)));
      });
    return () => { cancelled = true; };
  }, [categoryId]);


  async function fetchCategories() {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await fetchCategoriesResilient();
      if (result.categories.length > 0 || !result.error) {
        setCategories(result.categories);
        setCategoriesError(result.error);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
    setCategoriesError(true);
  }

  // --- Image upload ---
  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !user) return;
    const { accepted, errors } = validateImageFiles(Array.from(files), { maxCount: 8, existingCount: imageUrls.length });
    const uploadErrors = [...errors];
    setUploading(true);
    const newUrls: string[] = [];
    for (const file of accepted) {
      let prepared;
      try {
        prepared = await compressListingImage(file);
      } catch (e) {
        uploadErrors.push(e instanceof Error ? e.message : `„${file.name}” tömörítése nem sikerült.`);
        continue;
      }
      const b64 = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(prepared.blob);
      });
      if (b64) setAiImageBase64((prev) => [...prev, b64].slice(0, 4));
      const fileName = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${prepared.ext}`;
      try {
        const { error } = await supabase.storage.from('listing-images').upload(fileName, prepared.blob, { contentType: prepared.contentType, cacheControl: '31536000' });
        if (!error) {
          const { data: urlData } = supabase.storage.from('listing-images').getPublicUrl(fileName);
          newUrls.push(urlData.publicUrl);
        } else {
          uploadErrors.push(`„${file.name}” feltöltése nem sikerült: ${translateMessage(error.message)}`);
        }
      } catch {
        uploadErrors.push(`„${file.name}” feltöltése hálózati hiba miatt nem sikerült.`);
      }
    }
    setImageUrls((prev) => [...prev, ...newUrls].slice(0, 8));
    setUploading(false);
    e.target.value = '';
    if (uploadErrors.length) showToast('error', 'Nem minden kép töltődött fel', uploadErrors.join(' '));
  }

  function removeImage(index: number) {
    setImageUrls((prev) => prev.filter((_, i) => i !== index));
    setAiImageBase64((prev) => prev.filter((_, i) => i !== index));
  }

  function moveImage(from: number, to: number) {
    if (to < 0 || to >= imageUrls.length || from === to) return;
    const reorder = <T,>(arr: T[]): T[] => {
      const next = [...arr];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    };
    setImageUrls((prev) => reorder(prev));
    setAiImageBase64((prev) => (prev.length === imageUrls.length ? reorder(prev) : prev));
  }

  async function handleVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    const videoError = validateVideoFile(file) || await validateVideoDuration(file);
    if (videoError) {
      showToast('error', 'A videó nem tölthető fel', videoError);
      e.target.value = '';
      return;
    }
    setUploadingVideo(true);
    try {
      const ext = videoExtension(file);
      const fileName = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
      const { error } = await supabase.storage.from('listing-videos').upload(fileName, file);
      if (!error) {
        const { data: urlData } = supabase.storage.from('listing-videos').getPublicUrl(fileName);
        setVideoUrl(urlData.publicUrl);
      } else {
        showToast('error', 'A videó feltöltése nem sikerült', `${translateMessage(error.message)} Próbáld újra, vagy tedd közzé videó nélkül.`);
      }
    } catch {
      showToast('error', 'A videó feltöltése nem sikerült', 'Ellenőrizd a kapcsolatot, és próbáld újra, vagy tedd közzé videó nélkül.');
    }
    setUploadingVideo(false);
    e.target.value = '';
  }


  // Az AI magyar kategórianevet ad vissza, a kategóriák neve viszont lehet angol is.
  function matchCategoryId(aiCategory: string): string {
    if (!aiCategory || categories.length === 0) return '';
    const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const target = norm(aiCategory);
    const exact = categories.find((c) => norm(c.name) === target);
    if (exact) return exact.id;
    const partial = categories.find((c) => target.includes(norm(c.name)) || norm(c.name).includes(target.split(' ')[0]));
    if (partial) return partial.id;
    const keywords: Record<string, string[]> = {
      elektronika: ['electronics', 'elektronika'],
      'szamitogep': ['computer', 'it', 'electronics'],
      butor: ['furniture', 'home', 'butor','otthon'], kanape: ['home','otthon','furniture'], fotel: ['home','otthon'],
      otthon: ['home', 'garden', 'otthon'],
      ruhazat: ['clothing', 'fashion', 'ruh'],
      sport: ['sport'],
      jatek: ['toy', 'kids', 'jatek', 'gyerek'],
      konyv: ['book', 'konyv'],
      auto: ['car', 'vehicle', 'auto'],
      ingatlan: ['real estate', 'property', 'ingatlan'],
      allat: ['pet', 'animal', 'allat'],
      elelmiszer: ['food', 'elelmiszer'],
      egyeb: ['other', 'egyeb'],
    };
    for (const [key, words] of Object.entries(keywords)) {
      if (target.includes(key)) {
        const hit = categories.find((c) => words.some((w) => norm(c.name).includes(w)));
        if (hit) return hit.id;
      }
    }
    return '';
  }

  async function handleAiGenerate() {
    setAiError('');
    setAiDone(false);
    if (!aiShortText.trim() && aiImageBase64.length === 0 && imageUrls.length === 0) {
      setAiError('Tölts fel egy képet, vagy írj pár szót a termékről — ennyi elég, a többit kitöltöm.');
      return;
    }
    setAiLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setAiError('A generáláshoz bejelentkezés szükséges. Lépj be újra, utána próbáld megint.');
        return;
      }
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-listing-assistant`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
            Apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            userText: aiShortText.trim(),
            imageBase64List: aiImageBase64,
            mode: 'generate',
          }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.error || !json.data) {
        setAiError(json.error || `Az AI-generálás nem sikerült (hiba: ${res.status}). Próbáld újra pár másodperc múlva.`);
        return;
      }
      const r = json.data;
      // Felhasználó által írt címet/leírást/árat AI nem ír felül.
      if (r.title && !title.trim()) setTitle(String(r.title).slice(0, 100));
      if (r.description && !description.trim()) setDescription(String(r.description));
      // A szövegben megadott ár (pl. 1100 Ft) az irányadó: az AI
      // javaslata (pl. 1086) csak akkor tölt, ha nincs megadott ár.
      const explicitPrice = parseExplicitHufPrice(aiShortText);
      if (explicitPrice && !price.trim()) setPrice(String(explicitPrice));
      else if (typeof r.suggestedPrice === 'number' && r.suggestedPrice > 0 && !price.trim()) setPrice(String(Math.round(r.suggestedPrice)));
      const catId = matchCategoryId(String(r.category || aiShortText || title || ''));
      if (catId && !categoryId) setCategoryId(catId);
      const hint = `${aiShortText} ${r.description || ''}`.toLowerCase();
      if (/alkuképes|alkukepes|alku/.test(hint)) setNegotiable(true);
      if (/személyes átvétel|szemelyes atvetel|átvétel|atvetel/.test(hint)) setSelectedDelivery((prev) => prev.includes('personal') ? prev : [...prev, 'personal']);
      const settlementHint = ['Kesztölc','Esztergom','Dorog','Budapest'].find((n) => hint.includes(n.toLowerCase()));
      if (settlementHint && !locationCity.trim()) { setLocationCity(settlementHint); if (!locationCounty) setLocationCounty(settlementHint === 'Budapest' ? 'Budapest' : 'Komárom-Esztergom'); }
      setAiDone(true);
      if (json.aiQuota?.trial) setAiTrialAvailable(false);
      else setAiUsedWeek((v) => (v == null ? v : v + 1));
      showToast('success', 'Kész, kitöltöttem a hirdetést', 'Nézd át a címet, leírást és árat, javítsd, ha kell, utána közzéteheted.');
    } catch {
      setAiError('Hálózati hiba történt a generálás közben. Ellenőrizd a netet, és próbáld újra.');
    } finally {
      setAiLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || loading || uploading || uploadingVideo) return;

    // Automatikus figyelő: gyanús szavak, link/telefon a szövegben,
    // túl alacsony ár, ismétlés, ütem és új fiók korlát. Közepes
    // kockázatnál jelzést mutatunk; magasnál a hirdetés ellenőrzésre
    // vár (nem nyilvános), és moderátor/admin/tulajdonos dönt róla.
    let assessed = risk;
    if (!scamConfirmed || !assessed) {
      const { data: recent } = await supabase.from('listings')
        .select('id,title,description,price,created_at,status')
        .eq('seller_id', user.id).neq('status', 'deleted')
        .order('created_at', { ascending: false }).limit(50);
      assessed = assessListingRisk({
        title, description,
        price: listingType === 'free' ? 0 : price.trim() === '' ? null : Number(price),
        listingType, imageCount: imageUrls.length,
        accountCreatedAt: user.created_at,
        accountVerified: profile?.verified,
        accountTotalSales: profile?.total_sales,
        accountTotalReviews: profile?.total_reviews,
        trustedRole: canModerate(profile),
        recentListings: (recent || []) as never[],
      });
      setRisk(assessed);
      if (assessed.level !== 'ok' && !scamConfirmed) {
        setScamWarning(assessed.reasons.map((r) => r.label));
        return;
      }
    }

    setSubmitError('');
    const missing: string[] = [];
    if (!title.trim()) missing.push('cím');
    // Fotó/ár/kategória kötelezősége típusonként, a szabályzattal egyezően
    // (listingRequirements). Üres ár nem lesz csendben 0 Ft.
    missing.push(...missingListingRequirements({
      type: listingType, price, imageCount: imageUrls.length, categoryId,
    }));
    if (!locationCounty) missing.push('megye');
    if (missing.length > 0) {
      const text = `Töltsd ki ezt: ${missing.join(', ')}.`;
      setSubmitError(text);
      showToast('error', 'Még hiányzik valami', text);
      return;
    }
    if (fields.showCategory && categoryId && categories.length > 0 && !categories.some((c) => c.id === categoryId)) {
      const text = 'A kiválasztott kategória már nem létezik. Frissítsd az oldalt, és válassz kategóriát újra.';
      setSubmitError(text);
      showToast('error', 'Érvénytelen kategória', text);
      return;
    }

    // Ingyenes hirdetésnél az ár mindig 0 Ft.
    const finalPrice = listingType === 'free' ? 0 : price.trim() === '' ? 0 : Number(price);
    if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim())) {
      showToast('error', 'Érvénytelen e-mail-cím', 'Adj meg érvényes kapcsolattartási e-mail-címet, vagy hagyd üresen.');
      return;
    }
    const eventError = listingType === 'event'
      ? validateEventFields(eventStartsAt, eventEndsAt, eventPlace) : null;
    if (eventError) {
      setSubmitError(eventError);
      showToast('error', 'Esemény adatai hiányosak', eventError);
      return;
    }
    const typeError = validateCommunityListing(listingType, finalPrice);
    if (typeError || !Number.isFinite(finalPrice) || finalPrice < 0 || !Number.isInteger(finalPrice)) {
      showToast('error', 'Érvénytelen ár', typeError ?? 'Adj meg egész forintösszeget.');
      return;
    }
    setLoading(true);
    try {
      const settlement = findSettlement(locationCity.trim());
      const { id, error, droppedCommunityFields } = await publishListing({
        id: publishIdRef.current,
        sellerId: user.id,
        title,
        description,
        price: finalPrice,
        categoryId: fields.showCategory ? categoryId || null : null,
        condition: fields.showCondition ? condition : 'used',
        location: locationCity.trim() ? `${locationCity.trim()}, ${locationCounty}` : locationCounty,
        settlement: settlement?.name ?? (locationCity.trim() || null),
        lat: settlement?.lat ?? null,
        lng: settlement?.lng ?? null,
        phone,
        contactEmail,
        images: imageUrls,
        videoUrl,
        negotiable: listingType === 'regular' ? negotiable : false,
        deliveryOptions: fields.showDelivery ? selectedDelivery : ['personal'],
        listingType,
        eventStartsAt: listingType === 'event' && eventStartsAt ? new Date(eventStartsAt).toISOString() : null,
        eventEndsAt: listingType === 'event' && eventEndsAt ? new Date(eventEndsAt).toISOString() : null,
        eventPlace: listingType === 'event' ? eventPlace : null,
        helpUrgencyRequested: listingType === 'help' && helpUrgencyRequested,
        moderationStatus: assessed?.holdForReview ? 'pending' : 'active',
      });
      if (error) {
        logFailedOperation('Hirdetés közzététele', error);
        const text = describeListingPublishError(error);
        setSubmitError(text);
        showToast('error', 'Nem sikerült közzétenni', text);
      } else {
        clearLocalDraft(user.id);
        void supabase.from('listing_drafts').delete().eq('user_id', user.id);
        if (droppedCommunityFields) {
          showToast('success', 'Hirdetés közzétéve', 'A közösségi külön mezők az adatbázis-frissítés után aktiválódnak; a leírásod megmaradt.');
        } else if (listingType === 'help' && helpUrgencyRequested) {
          showToast('success', 'Sürgősség ellenőrzésre küldve', 'A „Sürgős segítség” jelölés moderátori jóváhagyás után jelenik meg.');
        }
        markChecklistItem('createdListing');
        if (assessed?.holdForReview) {
          showToast('success', 'Hirdetés ellenőrzésre küldve', 'A rendszer gyanús jeleket talált, ezért a hirdetés csak jóváhagyás után jelenik meg nyilvánosan. A profilodban látod az állapotát.');
          navigate('/profile');
        } else {
          if (assessed?.level === 'watch') showToast('success', 'Hirdetés közzétéve', 'A figyelőrendszer jelzést küldött az adminoknak ellenőrzésre; ez nem jelenti azt, hogy baj van a hirdetéssel.');
          navigate(`/listing/${id}?share=1`);
        }
      }
    } catch (thrown) {
      logFailedOperation('Hirdetés közzététele', thrown instanceof Error ? thrown : 'network error');
      const text = describeListingPublishError({
        message: thrown instanceof Error ? thrown.message : 'network error',
      });
      setSubmitError(text);
      showToast('error', 'Nem sikerült közzétenni', text);
    }
    setLoading(false);
  }

  if (authLoading || !user) return <div role="status" className="py-20 text-center text-[#6b5f52]">{authLoading ? 'Betöltés…' : 'Bejelentkezés szükséges.'}</div>;
  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <WorldZonePageHeader zoneId="marketplace" title="Új hirdetés" subtitle="Add fel a hirdetésedet a PiacPróra" showLiveCount={false} compact />

      {draftOffer && (
        <div className="rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
          <p className="text-sm text-[#211d1a]">
            <strong>Félbehagytál egy hirdetést</strong>
            {draftOffer.title ? <>: „{draftOffer.title}”</> : null}
            <span className="block text-xs text-[#6b5f52]">Automatikusan mentettük {new Date(draftOffer.savedAt).toLocaleString('hu-HU')} időpontban. Folytatod?</span>
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => applyDraft(draftOffer)} className="min-h-[44px] px-4 rounded-xl bg-[#7a1f2b] text-white text-sm font-semibold">Folytatom</button>
            <button type="button" onClick={() => void discardDraft()} className="min-h-[44px] px-4 rounded-xl glass-pill text-sm font-semibold">Eldobom</button>
          </div>
        </div>
      )}
      {!draftOffer && draftSavedAt && (
        <p className="text-xs text-[#6b5f52]" role="status">Piszkozat automatikusan mentve {new Date(draftSavedAt).toLocaleTimeString('hu-HU')}. Közzététel után törlődik.</p>
      )}

      {/* Mode toggle: AI kitöltés csak eladó termékhirdetéshez */}
      {listingType === 'regular' && (<div className="glass rounded-2xl p-1.5 flex gap-1.5 mb-6">
        <button
          type="button"
          onClick={() => setMode('manual')}
          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === 'manual' ? 'bg-[#7a1f2b] text-white shadow-sm' : 'text-[#6b5f52] hover:text-[#211d1a]'
          }`}
        >
          Saját szöveg
        </button>
        <button
          type="button"
          onClick={() => setMode('ai')}
          className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition-all duration-200 ${
            mode === 'ai'
              ? aiEligible
                ? 'bg-[#7a1f2b] border border-[#7a1f2b] text-white shadow-sm'
                : 'bg-amber-500/10 border border-[#e3d5bd] text-[#7a1f2b] shadow-sm'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          AI-generálás
          {!aiEligible && <Lock className="w-3.5 h-3.5 opacity-70" />}
        </button>
      </div>)}

      {/* AI locked panel */}
      {listingType === 'regular' && mode === 'ai' && !aiQuota.eligible && aiTrialAvailable === false && (
        <div className="glass rounded-2xl p-6 mb-6 text-center space-y-4">
          <div className="w-12 h-12 bg-amber-500/10 border border-[#e3d5bd] rounded-2xl flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-[#7a1f2b]" />
          </div>
          <div>
            <p className="text-zinc-100 font-semibold text-sm">Az ingyen AI próbádat már felhasználtad</p>
            <p className="text-zinc-500 text-xs mt-1">
              Jelenlegi rangod: <strong>{aiQuota.rank.title}</strong>. Újoncként egy ingyen AI próba jár az első
              hirdetésre, utána Aktív PiacPro tag rangtól (5 sikeres eladás és 5 értékelés) heti 1 alkalom.
            </p>
          </div>
          <div className="px-4 py-3 bg-[#f7f1e7] border border-[#e3d5bd] rounded-xl text-sm" style={{ color: '#5c554d' }}>
            {nextRankHint(profile) ?? 'Gyűjts sikeres eladásokat és értékeléseket a következő ranghoz.'}
          </div>
          <p className="text-zinc-600 text-xs">{aiQuotaTableText()}</p>
        </div>
      )}


      {/* AI-generálás: egy kép + rövid leírás, a többit kitölti */}
      {listingType === 'regular' && mode === 'ai' && (aiQuota.eligible || aiTrialAvailable !== false) && (
        <div className="rounded-3xl p-6 mb-6 space-y-4" style={{ background: '#fffaf0', border: '1px solid #e3d5bd' }}>
          <div>
            <p className="font-semibold text-base" style={{ color: '#211d1a', fontFamily: "Georgia, 'Times New Roman', serif" }}>
              AI-generálás — elég egy kép és pár szó
            </p>
            <p className="text-sm mt-1" style={{ color: '#5c554d' }}>
              1. Tölts fel lent legalább egy képet a termékről. 2. Írj ide röviden róla pár szót.
              3. Nyomd meg a gombot — a címet, leírást, kategóriát és javasolt árat kitöltöm helyetted.
              Utána átnézheted és javíthatod, semmi nem megy ki magától.
            </p>
            <p className="text-xs mt-1" style={{ color: '#5c554d' }}>
              A gomb megnyomásával a feltöltött képet és a rövid leírást az OpenAI AI-szolgáltatásának küldjük el javaslatkészítésre (részletek az Adatvédelem oldalon). Ha ezt nem szeretnéd, töltsd ki kézzel a mezőket lent.
            </p>
            <p className="text-sm px-4 py-3 rounded-xl" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5c554d' }}>
              {aiQuota.unlimited
                ? <>Rangod: <strong>{aiQuota.rank.title}</strong> · AI kereted: <strong>korlátlan</strong> (admin/tulajdonos).</>
                : !aiQuota.eligible
                  ? <>Rangod: <strong>{aiQuota.rank.title}</strong> · <strong>Egy ingyen AI próbád van</strong> az első hirdetésedre. Utána rangkeret jár: Aktív PiacPro tagtól heti 1.</>
                  : <>Rangod: <strong>{aiQuota.rank.title}</strong> · Heti AI kereted: <strong>{aiQuota.quota}</strong>
                    {aiUsedWeek != null && <> · Felhasználva az elmúlt 7 napban: <strong>{aiUsedWeek}</strong> · Maradék: <strong>{Math.max(0, (aiQuota.quota ?? 0) - aiUsedWeek)}</strong></>}
                  </>}
              <span className="block text-xs mt-1">{aiQuotaTableText()}</span>
            </p>
          </div>
          <textarea
            value={aiShortText}
            onChange={(e) => setAiShortText(e.target.value)}
            rows={2}
            maxLength={300}
            placeholder="pl. használt iPhone 13, 128 GB, karcmentes, dobozzal és töltővel"
            className="w-full px-4 py-3 rounded-xl text-sm focus:outline-none resize-none"
            style={{ background: '#ffffff', border: '1px solid #e3d5bd', color: '#211d1a' }}
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleAiGenerate}
              disabled={aiLoading || uploading}
              className="px-5 py-3 rounded-xl font-semibold text-sm disabled:opacity-50"
              style={{ background: '#7a1f2b', color: '#fffaf0' }}
            >
              {aiLoading ? 'Generálás folyamatban…' : 'Töltsd ki automatikusan'}
            </button>
            <span className="text-xs" style={{ color: '#5c554d' }}>
              {imageUrls.length > 0 ? `${imageUrls.length} kép feltöltve — jó, ezt is megnézem.` : 'Még nincs kép feltöltve (lent tudsz feltölteni).'}
            </span>
          </div>
          {aiError && (
            <p className="text-sm px-4 py-3 rounded-xl" style={{ background: '#fbeaea', color: '#7a1f2b', border: '1px solid #e5b8be' }}>{aiError}</p>
          )}
          {aiDone && !aiError && (
            <p className="text-sm px-4 py-3 rounded-xl" style={{ background: '#eef6ee', color: '#245c2e', border: '1px solid #bcd8bc' }}>
              Kész — kitöltöttem a hirdetést lent. Nézd át, javítsd, ha kell, és utána tedd közzé.
            </p>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6 glass rounded-3xl p-6">
        {/* Listing type: regular + community */}
        <div>
          <span className="block text-sm font-medium text-zinc-300 mb-2">Mit adsz fel?</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Hirdetéstípus">
            <button
              type="button"
              aria-pressed={listingType === 'regular'}
              onClick={() => setListingType('regular')}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition-all ${listingType === 'regular' ? 'bg-[#7a1f2b] text-white' : 'glass-pill text-zinc-400'}`}
            >
              Eladó hirdetés
            </button>
            {COMMUNITY_TYPES.map((meta) => (
              <button
                key={meta.type}
                type="button"
                aria-pressed={listingType === meta.type}
                onClick={() => setListingType(meta.type)}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition-all ${listingType === meta.type ? 'bg-[#7a1f2b] text-white' : 'glass-pill text-zinc-400'}`}
              >
                {meta.label}
              </button>
            ))}
          </div>
          {communityMeta && (
            <p className="mt-2 text-sm text-zinc-500">{communityMeta.description} {communityMeta.priceHint}</p>
          )}
        </div>
        {/* Image Upload */}
        <div>
          <label className="block text-sm font-medium text-zinc-300 mb-2">
            <ImagePlus className="w-4 h-4 inline mr-1" />
            Képek (max 8){listingRequirements(listingType).photoRequired ? ' — legalább egy fotó kötelező' : ' — opcionális'}
          </label>
          <div className="grid grid-cols-4 gap-3">
            {imageUrls.map((url, i) => (
              <div key={`${url}-${i}`} draggable
                onDragStart={() => { dragImageRef.current = i; }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (dragImageRef.current != null) moveImage(dragImageRef.current, i); dragImageRef.current = null; }}
                className="relative aspect-square rounded-2xl overflow-hidden glass-bubble">
                <img src={url} alt={`${i + 1}. kép${i === 0 ? ' (borítókép)' : ''}`} className="w-full h-full object-cover" />
                <button type="button" aria-label={`${i + 1}. kép törlése`} onClick={() => removeImage(i)}
                  className="absolute top-1 right-1 w-8 h-8 bg-red-500/80 rounded-full flex items-center justify-center hover:bg-red-500 transition-colors"
                >
                  <X className="w-3.5 h-3.5 text-white" />
                </button>
                {i === 0 ? (
                  <span className="absolute top-1 left-1 text-[10px] glass-pill-active text-white px-1.5 py-0.5 rounded-lg font-medium">
                    Borítókép
                  </span>
                ) : (
                  <button type="button" aria-label={`${i + 1}. kép legyen a borítókép`} onClick={() => moveImage(i, 0)}
                    className="absolute top-1 left-1 min-h-[32px] px-1.5 rounded-lg bg-black/55 text-white text-[10px] font-medium flex items-center gap-0.5">
                    <Star className="w-3 h-3" />Borító
                  </button>
                )}
                <div className="absolute bottom-1 inset-x-1 flex justify-between">
                  <button type="button" aria-label={`${i + 1}. kép balra mozgatása`} disabled={i === 0} onClick={() => moveImage(i, i - 1)}
                    className="w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center disabled:opacity-30">
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button type="button" aria-label={`${i + 1}. kép jobbra mozgatása`} disabled={i === imageUrls.length - 1} onClick={() => moveImage(i, i + 1)}
                    className="w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center disabled:opacity-30">
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            {imageUrls.length < 8 && (
              <label className="aspect-square rounded-2xl glass-subtle border-2 border-dashed border-white/10 hover:border-[#7a1f2b]/40 flex flex-col items-center justify-center cursor-pointer transition-all">
                <Upload className="w-6 h-6 text-zinc-500 mb-1" />
                <span className="text-xs text-zinc-500">{uploading ? 'Feltöltés…' : 'Feltöltés'}</span>
                <input type="file" accept={IMAGE_ACCEPT} multiple onChange={handleImageUpload} className="hidden" disabled={uploading} />
              </label>
            )}
          </div>
          {imageUrls.length > 1 && <p className="text-xs text-zinc-500 mt-2">Az első kép a borítókép. Nyilakkal vagy húzással rendezheted, csillaggal borítót választhatsz. A sorrend közzétételkor így mentődik.</p>}
        </div>

        {/* Video Upload */}
        <div>
          <label className="block text-sm font-medium text-zinc-300 mb-2">
            <Video className="w-4 h-4 inline mr-1" />
            Videó (opcionális, max 100 MB)
          </label>
          {videoUrl ? (
            <div className="relative rounded-2xl overflow-hidden glass-bubble">
              <video src={videoUrl} controls className="w-full rounded-2xl max-h-52 object-cover" />
              <button aria-label="Videó eltávolítása"
                type="button"
                onClick={() => setVideoUrl('')}
                className="absolute top-2 right-2 w-7 h-7 bg-red-500/80 rounded-full flex items-center justify-center hover:bg-red-500 transition-colors"
              >
                <X className="w-3.5 h-3.5 text-white" />
              </button>
              <span className="absolute bottom-2 left-2 text-[10px] glass-pill-active text-white px-1.5 py-0.5 rounded-lg font-medium flex items-center gap-1">
                <Play className="w-2.5 h-2.5" />Videó feltöltve
              </span>
            </div>
          ) : (
            <label className={`flex flex-col items-center justify-center gap-2 py-8 rounded-2xl glass-subtle border-2 border-dashed border-white/10 hover:border-[#7a1f2b]/40 cursor-pointer transition-all ${uploadingVideo ? 'opacity-60 pointer-events-none' : ''}`}>
              <div className="w-12 h-12 glass-bubble rounded-2xl flex items-center justify-center">
                <Video className="w-6 h-6 text-zinc-400" />
              </div>
              <div className="text-center">
                <p className="text-sm text-zinc-300 font-medium">{uploadingVideo ? 'Feltöltés…' : 'Videó hozzáadása'}</p>
                <p className="text-xs text-zinc-600 mt-0.5">MP4, MOV, AVI, WebM — max 100 MB</p>
              </div>
              <input type="file" accept={VIDEO_ACCEPT} onChange={handleVideoUpload} className="hidden" disabled={uploadingVideo} />
            </label>
          )}
        </div>

        {/* Title */}
        <div>
          <label htmlFor="create-title" className="block text-sm font-medium text-zinc-300 mb-1.5">
            <Tag className="w-4 h-4 inline mr-1" />
            {communityMeta ? 'Cím' : 'Termék neve'}
          </label>
          <input
            id="create-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={100}
            className="w-full px-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all"
            placeholder={communityMeta?.titlePlaceholder ?? 'pl. iPhone 15 Pro Max 256GB'}
          />
          <ul className="mt-1.5 space-y-0.5">
            {titleTips(title).map((tip) => <li key={tip} className="text-xs text-[#6b5f52]">{tip}</li>)}
          </ul>
        </div>

        {/* Description */}
        <div>
          <label htmlFor="create-desc" className="block text-sm font-medium text-zinc-300 mb-1.5">
            <FileText className="w-4 h-4 inline mr-1" />
            Leírás
          </label>
          <textarea
            id="create-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            className="w-full px-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none resize-none transition-all"
            placeholder={communityMeta?.descriptionPlaceholder ?? 'Írd le a termék állapotát, tartozékait…'}
          />
        </div>

        {listingType === 'event' && (
          <div className="rounded-2xl p-4 space-y-3" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
            <p className="font-semibold text-sm text-[#211d1a]">Esemény időpontja és helye</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="event-starts" className="block text-sm font-medium text-zinc-300 mb-1.5">Kezdés (kötelező)</label>
                <input id="event-starts" type="datetime-local" required value={eventStartsAt}
                  onChange={(e) => setEventStartsAt(e.target.value)}
                  className="min-h-[44px] w-full px-4 py-3 glass-input rounded-xl text-zinc-100 focus:outline-none" />
              </div>
              <div>
                <label htmlFor="event-ends" className="block text-sm font-medium text-zinc-300 mb-1.5">Vége (opcionális)</label>
                <input id="event-ends" type="datetime-local" value={eventEndsAt}
                  onChange={(e) => setEventEndsAt(e.target.value)}
                  className="min-h-[44px] w-full px-4 py-3 glass-input rounded-xl text-zinc-100 focus:outline-none" />
              </div>
            </div>
            <div>
              <label htmlFor="event-place" className="block text-sm font-medium text-zinc-300 mb-1.5">Pontos helyszín neve</label>
              <input id="event-place" type="text" maxLength={160} value={eventPlace}
                onChange={(e) => setEventPlace(e.target.value)}
                placeholder="pl. Művelődési ház, Fő tér"
                className="min-h-[44px] w-full px-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none" />
              <p className="mt-1 text-xs text-[#6b5f52]">Nyilvános eseményhelyet adj meg, ne magánlakcímet.</p>
            </div>
          </div>
        )}

        {listingType === 'help' && (
          <button type="button" aria-pressed={helpUrgencyRequested}
            onClick={() => setHelpUrgencyRequested((v) => !v)}
            className={`flex min-h-[44px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all ${helpUrgencyRequested ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/30' : 'glass-pill border-transparent'}`}>
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${helpUrgencyRequested ? 'bg-[#7a1f2b] border-[#7a1f2b]' : 'border-zinc-600'}`}>
              {helpUrgencyRequested && <span className="block h-2 w-2 rounded-full bg-white" />}
            </span>
            <span>
              <span className="block text-sm font-semibold text-[#211d1a]">Sürgős segítség jelölést kérek</span>
              <span className="mt-0.5 block text-xs text-[#6b5f52]">
                Csak valóban sürgős esetben használd. Moderátor hagyja jóvá, felhasználónként hetente legfeljebb egy kérhető.
              </span>
            </span>
          </button>
        )}

        {/* Price: ingyenesnél nincs ármező, máshol típus szerinti jelentés */}
        {fields.showPrice && (<div>
          <label className="block text-sm font-medium text-zinc-300 mb-1.5">
            <span className="mr-1 inline-flex rounded bg-[#7a1f2b]/10 px-1.5 py-0.5 text-[11px] font-bold text-[#7a1f2b]">Ft</span>
            {fields.priceLabel}{listingType === 'regular' ? ' (kötelező)' : ' (opcionális)'}
          </label>
          <input
            type="number"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            min="0"
            className="w-full px-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all"
            placeholder={listingType === 'free' ? 'Ingyenes — az ár automatikusan 0 Ft' : communityMeta ? communityMeta.priceHint : 'pl. 15000 — ingyenes átadáshoz válaszd az „Ingyen elvihető” típust'}
            disabled={listingType === 'free'}
          />
          {listingType === 'regular' && (price === '' || price === '0') && (
            <div className="mt-2 flex items-start gap-2.5 px-3.5 py-3 bg-[#7a1f2b]/8 border border-[#7a1f2b]/20 rounded-xl">
              <Gift className="w-4 h-4 text-[#7a1f2b] flex-shrink-0 mt-0.5" />
              <p className="text-xs text-[#5f1620] leading-relaxed">
                Eladó hirdetésnél az ár kötelező. Ha ingyen adod oda, válaszd fent az <strong>Ingyen elvihető</strong> típust.
              </p>
            </div>
          )}
        </div>)}

        {fields.showPrice && listingType === 'regular' && price.trim() !== '' && Number(price) > 0 && (
          <p className="text-xs text-[#6b5f52] -mt-4">Megadott ár: <strong>{formatHuf(Number(price))}</strong>{negotiable ? ' (alkuképes)' : ''}</p>
        )}
        {fields.showPrice && listingType === 'regular' && priceTip(price, priceBand(similarPrices)) && (
          <p className="text-xs px-3.5 py-2.5 rounded-xl -mt-4" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5c554d' }}>
            {priceTip(price, priceBand(similarPrices))}
          </p>
        )}

        {/* Negotiable toggle: csak eladó hirdetésnél */}
        {fields.showNegotiable && (<div>
          <button
            type="button"
            onClick={() => setNegotiable((v) => !v)}
            className={`flex items-center gap-3 w-full px-4 py-3 rounded-2xl border transition-all ${
              negotiable ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/30' : 'glass-pill border-transparent hover:border-white/10'
            }`}
          >
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${negotiable ? 'bg-[#7a1f2b]/20' : 'glass-bubble'}`}>
              <span className={`text-sm font-bold ${negotiable ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`}>Ft</span>
            </div>
            <div className="flex-1 text-left">
              <p className={`font-medium text-sm ${negotiable ? 'text-[#5f1620]' : 'text-[#211d1a]'}`}>Alkuképes ár</p>
              <p className="text-xs text-zinc-500 mt-0.5">A vevők alkudozhatnak az áron</p>
            </div>
            <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all ${negotiable ? 'bg-[#7a1f2b] border-[#7a1f2b]' : 'border-zinc-600'}`}>
              {negotiable && <span className="w-2 h-2 rounded-full bg-white block" />}
            </div>
          </button>
        </div>)}

        {/* Category: termékkategória csak termék jellegű típusnál */}
        {fields.showCategory && (<div>
          <label className="block text-sm font-medium text-zinc-300 mb-1.5">Kategória{listingRequirements(listingType).categoryRequired ? ' (kötelező)' : ' (opcionális)'}</label>
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full px-4 py-3 glass-input rounded-xl text-zinc-100 focus:outline-none transition-all"
          >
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
          {categoriesError && <p role="alert" className="text-sm text-red-700 mt-1.5">A kategórialista betöltése nem sikerült — frissítsd az oldalt.</p>}
        </div>)}

        {/* Condition: használt/új csak tárgynál, eseménynél/segítségnél nem */}
        {fields.showCondition && (<div>
          <label className="block text-sm font-medium text-zinc-300 mb-2">Állapot</label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {conditions.map((c) => (
              <button
                key={c.value}
                type="button"
                aria-pressed={condition === c.value} onClick={() => setCondition(c.value)}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-2xl text-center transition-all ${
                  condition === c.value ? 'glass-pill-active text-white scale-[1.02]' : 'glass-pill text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className="text-xs font-medium">{c.label}</span>
              </button>
            ))}
          </div>
          {conditions.find((c) => c.value === condition) && (
            <p className="text-xs text-zinc-500 mt-2 text-center">{conditions.find((c) => c.value === condition)?.desc}</p>
          )}
        </div>)}

        {/* Location */}
        <div className="space-y-2">
          <label className="block text-sm font-medium text-zinc-300">
            <MapPin className="w-4 h-4 inline mr-1" />
            Helyszín
          </label>
          <select
            value={locationCounty}
            onChange={(e) => setLocationCounty(e.target.value)}
            className="w-full px-4 py-3 glass-input rounded-xl text-zinc-100 focus:outline-none transition-all"
          >
            <option value="">Válassz megyét</option>
            {HUNGARIAN_COUNTIES.map((county) => (
              <option key={county} value={county}>{county}</option>
            ))}
          </select>
          <div className="relative">
            <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              type="text"
              value={locationCity}
              onChange={(e) => setLocationCity(e.target.value)}
              placeholder="Település (pl. Kesztölc) — ez alapján működik a távolságkeresés"
              className="w-full pl-10 pr-4 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none transition-all text-sm"
              maxLength={80}
              list="piacpro-settlements"
            />
            <datalist id="piacpro-settlements">
              {SETTLEMENTS.map((settlement) => (
                <option key={settlement.name} value={settlement.name} />
              ))}
            </datalist>
          </div>
          <p className="text-xs text-zinc-600">Csak a települést add meg, pontos lakcímet ne. A térképen településszintű pont jelenik meg.</p>
        </div>

        {/* Delivery Options: csak eladásnál/ingyen átadásnál/cserénél */}
        {fields.showDelivery && (<div>
          <label className="block text-sm font-medium text-zinc-300 mb-1">
            <Truck className="w-4 h-4 inline mr-1" />
            {listingType === 'regular' ? 'Szállítási módok' : 'Átadás módja'}
          </label>
          <p className="text-xs text-zinc-500 mb-3">Válaszd ki, melyeket ajánlod a másik félnek. Legalább egyet kötelező.</p>
          <div className="space-y-2">
            {DELIVERY_OPTIONS.map((opt) => {
              const Icon = opt.Icon;
              const active = selectedDelivery.includes(opt.id);
              return (
                <div key={opt.id}>
                  <button
                    type="button"
                    onClick={() => {
                      if (active) {
                        if (selectedDelivery.length > 1) setSelectedDelivery(selectedDelivery.filter((d) => d !== opt.id));
                      } else {
                        setSelectedDelivery([...selectedDelivery, opt.id]);
                      }
                    }}
                    className={`w-full flex items-center gap-4 p-4 rounded-2xl transition-all border ${
                      active ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/30' : 'glass-pill border-transparent hover:border-white/10'
                    }`}
                  >
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${active ? 'bg-[#7a1f2b]/20' : 'glass-bubble'}`}>
                      <Icon className={`w-5 h-5 ${active ? 'text-[#7a1f2b]' : 'text-zinc-400'}`} />
                    </div>
                    <div className="flex-1 text-left">
                      <p className={`font-medium text-sm ${active ? 'text-[#5f1620]' : 'text-[#211d1a]'}`}>{opt.name}</p>
                      <p className="text-xs text-zinc-500 mt-0.5">{opt.price === 0 ? 'Ingyenes' : `tájékoztató díj: kb. ${opt.price.toLocaleString('hu-HU')} Ft`}</p>
                    </div>
                    <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 flex items-center justify-center transition-all ${active ? 'bg-[#7a1f2b] border-[#7a1f2b]' : 'border-zinc-600'}`}>
                      {active && <span className="w-2 h-2 rounded-full bg-white block" />}
                    </div>
                  </button>
                  {active && (
                    <div className="mx-1 -mt-1 mb-1 px-4 py-2.5 bg-[#f7f1e7] border border-[#e3d5bd] rounded-b-2xl flex items-start gap-2">
                      <span className="text-[#7a1f2b] mt-0.5 flex-shrink-0 text-xs font-bold">A te feladatod:</span>
                      <p className="text-xs text-[#5c554d] leading-relaxed">{opt.sellerNote}</p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>)}

        {/* Contact Info */}
        <div>
          <span className="block text-sm font-medium text-zinc-300 mb-2">Elérhetőség</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                id="create-phone" type="tel" autoComplete="tel" aria-label="Telefonszám"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Telefonszám"
                className="w-full pl-9 pr-3 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm transition-all"
              />
            </div>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                id="create-email" type="email" autoComplete="email" aria-label="E-mail-cím"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="E-mail cím"
                className="w-full pl-9 pr-3 py-3 glass-input rounded-xl text-zinc-100 placeholder-zinc-500 focus:outline-none text-sm transition-all"
              />
            </div>
          </div>
          <p className="text-xs text-zinc-600 mt-1.5">A megadott elérhetőséget bejelentkezett felhasználók láthatják. Módosíthatod vagy üresen hagyhatod.</p>
        </div>

        {/* Scam warning */}
        {scamWarning.length > 0 && (
          <div role="alert" className="bg-red-500/10 border border-red-500/25 rounded-2xl p-4 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 bg-red-500/15 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
                <Shield className="w-4 h-4 text-red-400" />
              </div>
              <div>
                <p className="text-sm font-semibold text-red-400 mb-1">Gyanús tartalom észlelve</p>
                <p className="text-xs text-zinc-400 leading-relaxed">{risk?.holdForReview ? 'A figyelőrendszer több gyanús jelet talált. A hirdetés feladható, de csak moderátor/admin jóváhagyása után jelenik meg nyilvánosan. Javíthatod is a szöveget, és újra próbálhatod.' : 'A figyelőrendszer gyanús jelet talált, ezért jelzést kapnak az adminok. Ha valódi a hirdetésed, erősítsd meg és tedd közzé.'}</p>
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {scamWarning.map((kw) => (
                    <span key={kw} className="px-2 py-0.5 bg-red-500/20 border border-red-500/30 rounded-lg text-[11px] text-red-300 font-medium">"{kw}"</span>
                  ))}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => { setScamConfirmed(true); setScamWarning([]); }}
              className="w-full py-2.5 bg-red-500/15 border border-red-500/25 text-red-400 text-sm font-medium rounded-xl hover:bg-red-500/25 transition-colors"
            >
              {risk?.holdForReview ? 'Értem — ellenőrzésre küldöm, utána nyomd meg újra a Közzététel gombot' : 'Megértettem — utána nyomd meg újra a Közzététel gombot'}
            </button>
          </div>
        )}

        {submitError && (
          <p role="alert" className="px-4 py-3 rounded-xl text-sm" style={{ background: '#fbeaea', color: '#7a1f2b', border: '1px solid #e5b8be' }}>
            <strong>Nem sikerült közzétenni.</strong> {submitError}
          </p>
        )}
        <button
          type="submit"
          disabled={loading || uploading || uploadingVideo || aiLoading || !title.trim()}
          className="w-full py-3 glass-pill-active text-white font-semibold rounded-xl transition-all hover:scale-[1.01] disabled:opacity-50"
        >
          {loading ? 'Közzététel…' : communityMeta ? `${communityMeta.label} közzététele` : 'Hirdetés közzététele'}
        </button>
      </form>

      <SafeMeetingCard settlement={locationCity.trim() || null} />
    </div>
  );
}
