import { useState, useEffect, useRef } from 'react';
import { emailGateMessage, needsEmailConfirmation } from '../lib/emailGate';
import EmailConfirmGate from '../components/EmailConfirmGate';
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
  Upload, X, MapPin, Phone, Mail,
  Truck, Package, Handshake, Video, Play, Shield,
  Image as Gift, Sparkles, Lock, ChevronLeft, ChevronRight, Star,
  Check, Plus, Eye, ArrowRight, Bookmark, ShieldCheck, Users
} from 'lucide-react';
import { markChecklistItem } from '../lib/userOnboarding';
import { SETTLEMENTS, findSettlement } from '../lib/settlements';
import { COMMUNITY_TYPES, communityTypeMeta, isCommunityType, validateCommunityListing, validateEventFields } from '../lib/community';
import { SafeMeetingCard } from '../components/VerifiedBadge';
import { hungarianCategoryLabel } from '../lib/categoryLabels';
import { describeListingPublishError, newListingId, parseExplicitHufPrice, publishListing } from '../lib/listingPublish';
import { IMAGE_ACCEPT, VIDEO_ACCEPT, validateImageFiles, validateVideoDuration, validateVideoFile, videoExtension } from '../lib/uploadValidation';
import { listingRequirements, missingListingRequirements } from '../lib/listingRequirements';
import { assessListingRiskSafe, RISK_RECENT_TIMEOUT_MS, type ListingRisk } from '../lib/listingRisk';
import { withTimeout } from '../lib/resilientQuery';
import { canModerate } from '../lib/roles';
import { logFailedOperation } from '../lib/siteErrorLog';
import { aiQuotaForProfile, aiQuotaTableText } from '../lib/aiQuota';
import { nextRankHint } from '../lib/rank';
import {
  clearLocalDraft, draftFromPayload, draftHasContent, draftPayload,
  loadLocalDraft, saveLocalDraft, MAX_LISTING_IMAGES, type ListingDraft,
} from '../lib/listingDraft';
import { formatHuf, priceBand, priceTip, titleTips } from '../lib/listingHints';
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
  const [categoriesLoading, setCategoriesLoading] = useState(true);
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
  const aiPanelRef = useRef<HTMLDivElement | null>(null);
  const aiTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const aiFocusPendingRef = useRef(false);

  useEffect(() => { void fetchCategories(); }, []);
  useEffect(() => {
    if (authLoading) return;
    if (!user) navigate('/login?next=/create');
  }, [user, authLoading, navigate]);

  // A gyanús tartalom megerősítése csak az ellenőrzött szövegre érvényes.
  useEffect(() => { if (listingType !== 'regular') setMode('manual'); }, [listingType]);
  // AI mód megnyitásakor (gombbal vagy ?mode=ai linkkel) a panel
  // látható helyre görget és a rövid leírás mező kap fókuszt, mobilon
  // sem kell keresgélni. Bezáráskor nem mozdítjuk a nézetet.
  useEffect(() => {
    if (mode !== 'ai') return;
    const timer = window.setTimeout(() => {
      aiPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (aiTextareaRef.current) {
        aiTextareaRef.current.focus({ preventScroll: true });
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [mode, aiEligible]);
  // AI kész: a kitöltött címhez görgetünk és oda tesszük a fókuszt,
  // hogy az átnézés ott folytatódjon, ahol a szöveg megjelent.
  useEffect(() => {
    if (!aiDone || !aiFocusPendingRef.current) return;
    aiFocusPendingRef.current = false;
    const timer = window.setTimeout(() => {
      titleInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      titleInputRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [aiDone]);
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
    setCategoriesLoading(true);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await fetchCategoriesResilient();
      if (result.categories.length > 0 || !result.error) {
        setCategories(result.categories);
        setCategoriesError(result.error);
        setCategoriesLoading(false);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
    setCategoriesError(true);
    setCategoriesLoading(false);
  }

  // --- Image upload ---
  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !user) return;
    const { accepted, errors } = validateImageFiles(Array.from(files), { maxCount: MAX_LISTING_IMAGES, existingCount: imageUrls.length });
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
    setImageUrls((prev) => [...prev, ...newUrls].slice(0, MAX_LISTING_IMAGES));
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


  async function handleAiGenerate() {
    setAiError('');
    setAiDone(false);
    if (!aiShortText.trim() && aiImageBase64.length === 0) {
      // Piszkozatból visszaállított kép URL-je megvan, de a kép tartalma
      // nincs nálunk (base64 nem mentődik), az AI azt nem látja.
      setAiError(imageUrls.length > 0
        ? 'A hirdetésben lévő kép piszkozatból jött, azt az AI nem látja. Írj pár szót a termékről, vagy töltsd fel újra a képet — akkor megnézi.'
        : 'Tölts fel egy képet, vagy írj pár szót a termékről — ennyi elég a szöveg megírásához.');
      return;
    }
    aiFocusPendingRef.current = true;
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
      // Csak a szövegben kifejezetten megadott ár (pl. 1100 Ft) töltheti
      // az ármezőt. AI által becsült/kitalált ár sosem kerül be automatikusan:
      // az eladó ára az eladó döntése, nem a modellé.
      const explicitPrice = parseExplicitHufPrice(aiShortText);
      if (explicitPrice && !price.trim()) setPrice(String(explicitPrice));
      // Döntés: az AI csak írássegítés, csak a szövegrészt segíti (cím és
      // leírás). Kategóriát, átvételt, települést és alkuképességet nem
      // állít be a felhasználó helyett — azok az ő döntései maradnak.
      setAiDone(true);
      if (json.aiQuota?.trial) setAiTrialAvailable(false);
      else setAiUsedWeek((v) => (v == null ? v : v + 1));
      showToast('success', 'Kész, megírtam a szöveget', 'Nézd át a címet és a leírást, javítsd, ha kell. A többi mezőt te töltöd ki.');
    } catch {
      setAiError('Hálózati hiba történt a generálás közben. Ellenőrizd a netet, és próbáld újra.');
    } finally {
      setAiLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!user || loading || uploading || uploadingVideo) return;
    if (needsEmailConfirmation(user as never)) { setSubmitError('Az első hirdetés előtt erősítsd meg az e-mail-címedet.'); return; }

    // Automatikus figyelő: gyanús szavak, link/telefon a szövegben,
    // túl alacsony ár, ismétlés, ütem és új fiók korlát. Közepes
    // kockázatnál jelzést mutatunk; magasnál a hirdetés ellenőrzésre
    // vár (nem nyilvános), és moderátor/admin/tulajdonos dönt róla.
    let assessed = risk;
    if (!scamConfirmed || !assessed) {
      // Időkorlát + hibakezelés: elakadt lekérdezés nem ragaszthatja be
      // a közzétételt; hiba esetén szöveg alapján értékelünk és naplózunk.
      const recentRes = await withTimeout(
        supabase.from('listings')
          .select('id,title,description,price,created_at,status')
          .eq('seller_id', user.id).neq('status', 'deleted')
          .order('created_at', { ascending: false }).limit(50),
        RISK_RECENT_TIMEOUT_MS,
        { data: null, error: { message: 'timeout', code: 'timeout', details: '', hint: '', name: 'PostgrestError' }, count: null, status: 0, statusText: 'timeout' },
      ).catch(() => ({ data: null, error: { message: 'network', code: 'network', details: '', hint: '', name: 'PostgrestError' }, count: null, status: 0, statusText: 'timeout' }));
      if (recentRes.error) logFailedOperation('Csalásfigyelő korábbi hirdetések', recentRes.error);
      const recent = recentRes.data;
      const safe = assessListingRiskSafe({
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
      assessed = safe.risk;
      if (safe.degraded) logFailedOperation('Csalásfigyelő értékelés', 'risk_check_failed');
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
    if (fields.showCategory && (categoriesLoading || categoriesError)
      && (listingRequirements(listingType).categoryRequired || categoryId)) {
      const text = categoriesLoading
        ? 'A kategórialista még töltődik — várj egy pillanatot, utána tedd közzé.'
        : 'A kategórialista betöltése nem sikerült, ezért most nem tudjuk ellenőrizni a kategóriát. Próbáld újra a kategóriáknál.';
      setSubmitError(text);
      showToast('error', 'Kategória nem ellenőrizhető', text);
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
      const text = 'Adj meg érvényes kapcsolattartási e-mail-címet, vagy hagyd üresen.';
      setSubmitError(text);
      showToast('error', 'Érvénytelen e-mail-cím', text);
      return;
    }
    if (phone.trim() && !/^[+0-9][0-9\s()/-]{5,19}$/.test(phone.trim())) {
      const text = 'Adj meg érvényes telefonszámot, vagy hagyd üresen.';
      setSubmitError(text);
      showToast('error', 'Érvénytelen telefonszám', text);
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
      const text = typeError ?? 'Adj meg egész forintösszeget.';
      setSubmitError(text);
      showToast('error', 'Érvénytelen ár', text);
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
        images: imageUrls.slice(0, MAX_LISTING_IMAGES),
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
        // Szerveroldali e-mail kapu (trigger): magyar kapuüzenet a
        // generikus adatbázis-hiba helyett.
        const text = emailGateMessage(error) ?? describeListingPublishError(error);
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
      const text = emailGateMessage(thrown instanceof Error ? thrown.message : null)
        ?? describeListingPublishError({
          message: thrown instanceof Error ? thrown.message : 'network error',
        });
      setSubmitError(text);
      showToast('error', 'Nem sikerült közzétenni', text);
    }
    setLoading(false);
  }


  // „Piszkozat mentése” gomb: azonnali mentés (az automatikus mentés mellett).
  function saveDraftNow() {
    if (!user) return;
    if (draftOffer) {
      showToast('error', 'Előbb dönts a félbehagyott hirdetésről', 'Folytasd vagy dobd el a fent felajánlott piszkozatot, utána tudsz újat menteni.');
      return;
    }
    const draft: ListingDraft = {
      savedAt: new Date().toISOString(), listingType, title, description, price,
      categoryId, condition, locationCounty, locationCity, imageUrls, videoUrl,
      negotiable, selectedDelivery, aiShortText,
    };
    if (!draftHasContent(draft)) {
      showToast('error', 'Még nincs mit menteni', 'Adj meg legalább egy képet, címet vagy leírást, utána mentheted piszkozatként.');
      return;
    }
    saveLocalDraft(user.id, draft);
    setDraftSavedAt(draft.savedAt);
    setDraftReady(true);
    void supabase.from('listing_drafts')
      .upsert({ user_id: user.id, payload: draftPayload(draft), updated_at: draft.savedAt })
      .then(() => undefined, () => undefined);
    showToast('success', 'Piszkozat mentve', 'Később folytathatod, ahol abbahagytad. Az elérhetőséget biztonságból nem mentettük.');
  }

  const selectedCategory = categories.find((c) => c.id === categoryId);
  const parentCategory = selectedCategory?.parent_id
    ? categories.find((c) => c.id === selectedCategory.parent_id) : undefined;
  const conditionLabel = conditions.find((c) => c.value === condition)?.label ?? '';
  const publishDisabledReason = loading
    ? 'Közzététel folyamatban…'
    : uploading || uploadingVideo
      ? 'Várd meg a feltöltés végét, utána tudsz közzétenni.'
      : aiLoading
        ? 'Várd meg az AI-generálás végét, utána tudsz közzétenni.'
        : !title.trim()
          ? 'A közzétételhez add meg a hirdetés címét.'
          : fields.showCategory && categoriesLoading && listingRequirements(listingType).categoryRequired
            ? 'A kategórialista még töltődik.'
            : fields.showCategory && categoriesError && (listingRequirements(listingType).categoryRequired || categoryId)
              ? 'A kategórialista nem tölthető be — próbáld újra a kategóriáknál, utána tedd közzé.'
              : '';
  const stepStates = [
    { n: 1, label: 'Kép', done: imageUrls.length > 0 },
    { n: 2, label: 'Mi ez?', done: title.trim().length > 0 },
    { n: 3, label: 'Ár és hely', done: (listingType !== 'regular' || Number(price) > 0) && locationCity.trim().length > 0 },
  ];
  const currentStep = stepStates.find((s) => !s.done)?.n ?? 3;
  const stepsIndicator = (
    <ol className="flex items-start" aria-label="Hirdetésfeladás lépései: 1. Kép, 2. Mi ez?, 3. Ár és hely">
      {stepStates.map((step, i) => (
        <li key={step.n} className={`flex items-start ${i < stepStates.length - 1 ? 'flex-1' : ''}`}>
          <div className="flex flex-col items-center gap-1.5 text-center">
            <span
              aria-current={step.n === currentStep && !step.done ? 'step' : undefined}
              className={`flex h-11 w-11 items-center justify-center rounded-full border text-base font-bold ${
                step.done || step.n === currentStep
                  ? 'border-[#7a1f2b] bg-[#7a1f2b] text-white'
                  : 'border-[#d8c9ae] bg-[#fffdf8] text-[#211d1a]'
              }`}
            >
              {step.done ? <Check className="h-5 w-5" /> : step.n}
            </span>
            <span className={`whitespace-nowrap text-sm ${step.done || step.n === currentStep ? 'font-semibold text-[#7a1f2b]' : 'text-[#5c554d]'}`}>
              {step.label}
            </span>
          </div>
          {i < stepStates.length - 1 && (
            <span aria-hidden="true" className={`mx-2 mt-[22px] h-px flex-1 ${step.done ? 'bg-[#7a1f2b]' : 'bg-[#d8c9ae]'}`} />
          )}
        </li>
      ))}
    </ol>
  );

  if (authLoading || !user) return <div role="status" className="py-20 text-center text-[#6b5f52]">{authLoading ? 'Betöltés…' : 'Bejelentkezés szükséges.'}</div>;
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-1">
      {/* Fejléc a tervkép szerint: morzsamenü, nagy cím, alcím */}
      <header>
        <nav aria-label="Morzsamenü" className="text-sm text-[#6b5f52]">
          <button type="button" onClick={() => navigate('/')} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:text-[#7a1f2b] hover:underline">Főoldal</button>
          <span aria-hidden="true" className="mx-2 text-[#b8a888]">/</span>
          <span className="font-medium text-[#211d1a]">Hirdetés feladása</span>
        </nav>
        <h1 className="mt-3 text-4xl font-bold leading-tight text-[#211d1a] sm:text-5xl" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
          Hirdetés feladása
        </h1>
        <p className="mt-2 text-base text-[#5c554d]">Adj meg néhány adatot, a többit mi segítünk rendbe tenni.</p>
        <div className="mt-5 max-w-md lg:hidden">{stepsIndicator}</div>
      </header>

      {/* E-mail kapu: megerősítetlen címnél itt látszik az újraküldés gomb,
          az űrlapon kívül, hogy a kattintás ne küldje be a hirdetést. */}
      <EmailConfirmGate />

      {draftOffer && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
          <p className="text-sm text-[#211d1a]">
            <strong>Félbehagytál egy hirdetést</strong>
            {draftOffer.title ? <>: „{draftOffer.title}”</> : null}
            <span className="block text-xs text-[#6b5f52]">Automatikusan mentettük {new Date(draftOffer.savedAt).toLocaleString('hu-HU')} időpontban. Folytatod?</span>
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => applyDraft(draftOffer)} className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-4 text-sm font-semibold text-white">Folytatom</button>
            <button type="button" onClick={() => void discardDraft()} className="min-h-[44px] rounded-xl border border-[#d8c9ae] bg-[#fffdf8] px-4 text-sm font-semibold text-[#211d1a]">Eldobom</button>
          </div>
        </div>
      )}
      {!draftOffer && draftSavedAt && (
        <p className="text-xs text-[#6b5f52]" role="status">Piszkozat automatikusan mentve {new Date(draftSavedAt).toLocaleTimeString('hu-HU')}. Közzététel után törlődik.</p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* Bal széles oszlop: űrlap */}
        <form onSubmit={handleSubmit} className="min-w-0 space-y-5">
          {/* Hirdetéstípus: a tervképen nincs rajta, de meglévő funkció — kompakt sorban marad */}
          <div>
            <span className="mb-2 block text-sm font-semibold text-[#211d1a]">Mit adsz fel?</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Hirdetéstípus">
              <button
                type="button"
                aria-pressed={listingType === 'regular'}
                onClick={() => setListingType('regular')}
                className={`min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold transition-all ${listingType === 'regular' ? 'bg-[#7a1f2b] text-white' : 'border border-[#d8c9ae] bg-[#fffdf8] text-[#5c554d]'}`}
              >
                Eladó hirdetés
              </button>
              {COMMUNITY_TYPES.map((meta) => (
                <button
                  key={meta.type}
                  type="button"
                  aria-pressed={listingType === meta.type}
                  onClick={() => setListingType(meta.type)}
                  className={`min-h-[44px] rounded-full px-4 py-2 text-sm font-semibold transition-all ${listingType === meta.type ? 'bg-[#7a1f2b] text-white' : 'border border-[#d8c9ae] bg-[#fffdf8] text-[#5c554d]'}`}
                >
                  {meta.label}
                </button>
              ))}
            </div>
            {communityMeta && (
              <p className="mt-2 text-sm text-[#6b5f52]">{communityMeta.description} {communityMeta.priceHint}</p>
            )}
          </div>

          {/* 1. lépés: Fényképek kártya */}
          <section aria-label="Fényképek" className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-xl font-bold text-[#211d1a]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>Fényképek</h2>
              <p className="text-xs text-[#6b5f52]">
                <span aria-hidden="true" className="mr-1 inline-block h-2 w-2 rounded-full bg-[#7a1f2b] align-middle" />
                Több kép = több érdeklődő <span aria-hidden="true">•</span> max. {MAX_LISTING_IMAGES} kép
                {listingRequirements(listingType).photoRequired ? ' · legalább egy fotó kötelező' : ' · opcionális'}
              </p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {imageUrls.map((url, i) => (
                <div key={`${url}-${i}`} draggable
                  onDragStart={() => { dragImageRef.current = i; }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => { if (dragImageRef.current != null) moveImage(dragImageRef.current, i); dragImageRef.current = null; }}
                  className={`relative aspect-[4/3] overflow-hidden rounded-2xl border ${i === 0 ? 'col-span-2 border-2 border-[#7a1f2b]' : 'border-[#e3d5bd]'}`}>
                  <img src={url} alt={`${i + 1}. kép${i === 0 ? ' (borítókép)' : ''}`} className="h-full w-full object-cover" />
                  <button type="button" aria-label={`${i + 1}. kép törlése`} onClick={() => removeImage(i)}
                    className="absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#7a1f2b] shadow-sm transition-colors hover:bg-white">
                    <X className="h-4 w-4" />
                  </button>
                  {i === 0 ? (
                    <span className="absolute left-1.5 top-1.5 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-[#211d1a] shadow-sm">
                      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#7a1f2b]" />Borító
                    </span>
                  ) : (
                    <button type="button" aria-label={`${i + 1}. kép legyen a borítókép`} onClick={() => moveImage(i, 0)}
                      className="absolute left-1.5 top-1.5 flex min-h-[44px] items-center gap-0.5 rounded-full bg-black/55 px-3 text-[11px] font-medium text-white">
                      <Star className="h-3 w-3" />Borító
                    </button>
                  )}
                  <div className="absolute inset-x-1.5 bottom-1.5 flex justify-between">
                    <button type="button" aria-label={`${i + 1}. kép balra mozgatása`} disabled={i === 0} onClick={() => moveImage(i, i - 1)}
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-30">
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button type="button" aria-label={`${i + 1}. kép jobbra mozgatása`} disabled={i === imageUrls.length - 1} onClick={() => moveImage(i, i + 1)}
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white disabled:opacity-30">
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
              {imageUrls.length < MAX_LISTING_IMAGES && (
                <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-[#cbb894] bg-[#fbf6ec] text-[#6b5f52] transition-colors hover:border-[#7a1f2b]/50" style={{ borderColor: '#cbb894' }}>
                  <Plus className="h-6 w-6" />
                  <span className="text-sm">{uploading ? 'Feltöltés…' : 'Új kép'}</span>
                  <input type="file" accept={IMAGE_ACCEPT} multiple onChange={handleImageUpload} className="hidden" disabled={uploading} />
                </label>
              )}
            </div>
            {imageUrls.length > 1 && <p className="mt-2 text-xs text-[#6b5f52]">Az első kép a borítókép. Nyilakkal vagy húzással rendezheted, csillaggal borítót választhatsz. A sorrend közzétételkor így mentődik.</p>}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              {imageUrls.length < MAX_LISTING_IMAGES ? (
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[#7a1f2b]/40 bg-white px-4 py-2.5 text-sm font-semibold text-[#7a1f2b] transition-colors hover:bg-[#7a1f2b]/5">
                  <Upload className="h-4 w-4" />
                  {uploading ? 'Feltöltés…' : 'Kép hozzáadása'}
                  <input type="file" accept={IMAGE_ACCEPT} multiple onChange={handleImageUpload} className="hidden" disabled={uploading} />
                </label>
              ) : (
                <p className="text-sm font-semibold text-[#7a1f2b]">Megvan a {MAX_LISTING_IMAGES} kép — ennyi a maximum.</p>
              )}
              <p className="text-xs text-[#6b5f52]">JPG, PNG, WebP • legfeljebb 15 MB / kép • {imageUrls.length}/{MAX_LISTING_IMAGES}</p>
            </div>

            {/* Videó: meglévő funkció, a fényképek kártyában marad */}
            <div className="mt-5 border-t border-[#efe4cf] pt-4">
              <span className="mb-2 block text-sm font-semibold text-[#211d1a]">
                <Video className="mr-1 inline h-4 w-4" />
                Videó (opcionális, max. 20 MB, legfeljebb 30 másodperc)
              </span>
              {videoUrl ? (
                <div className="relative overflow-hidden rounded-2xl">
                  <video src={videoUrl} controls className="max-h-52 w-full rounded-2xl object-cover" />
                  <button aria-label="Videó eltávolítása"
                    type="button"
                    onClick={() => setVideoUrl('')}
                    className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#7a1f2b] shadow-sm">
                    <X className="h-4 w-4" />
                  </button>
                  <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white">
                    <Play className="h-2.5 w-2.5" />Videó feltöltve
                  </span>
                </div>
              ) : (
                <label className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-[#d8c9ae] bg-[#fbf6ec] px-4 py-5 transition-colors hover:border-[#7a1f2b]/50 ${uploadingVideo ? 'pointer-events-none opacity-60' : ''}`}>
                  <Video className="h-6 w-6 text-[#6b5f52]" />
                  <span className="text-sm font-medium text-[#211d1a]">{uploadingVideo ? 'Feltöltés…' : 'Videó hozzáadása'}</span>
                  <span className="text-xs text-[#6b5f52]">MP4, MOV, WebM vagy OGG — max. 20 MB</span>
                  <input type="file" accept={VIDEO_ACCEPT} onChange={handleVideoUpload} className="hidden" disabled={uploadingVideo} />
                </label>
              )}
            </div>
          </section>

          {/* 2–3. lépés: egy kártyában cím, leírás, kategória/állapot, ár/település, átadás, AI, gombok */}
          <section aria-label="Hirdetés adatai" className="space-y-5 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 sm:p-6">
            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <label htmlFor="create-title" className="text-sm font-semibold text-[#211d1a]">
                  {communityMeta ? 'Cím' : 'Hirdetés címe'}
                </label>
                <span className="text-xs text-[#6b5f52]">{title.length} / 100</span>
              </div>
              <input
                ref={titleInputRef}
                id="create-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                maxLength={100}
                className="w-full rounded-xl border border-[#d8c9ae] bg-white px-4 py-3 text-[#211d1a] placeholder-[#9a8c74] focus:border-[#7a1f2b] focus:outline-none"
                placeholder={communityMeta?.titlePlaceholder ?? 'pl. iPhone 15 Pro Max 256GB'}
              />
              <ul className="mt-1.5 space-y-0.5">
                {titleTips(title).map((tip) => <li key={tip} className="text-xs text-[#6b5f52]">{tip}</li>)}
              </ul>
            </div>

            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-2">
                <label htmlFor="create-desc" className="text-sm font-semibold text-[#211d1a]">Leírás</label>
                <span className="text-xs text-[#6b5f52]">{description.length} karakter</span>
              </div>
              <textarea
                id="create-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={4}
                className="w-full resize-none rounded-xl border border-[#d8c9ae] bg-white px-4 py-3 text-[#211d1a] placeholder-[#9a8c74] focus:border-[#7a1f2b] focus:outline-none"
                placeholder={communityMeta?.descriptionPlaceholder ?? 'Írd le a termék állapotát, tartozékait…'}
              />
            </div>

            {listingType === 'event' && (
              <div className="space-y-3 rounded-2xl p-4" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
                <p className="text-sm font-semibold text-[#211d1a]">Esemény időpontja és helye</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="event-starts" className="mb-1.5 block text-sm font-medium text-[#211d1a]">Kezdés (kötelező)</label>
                    <input id="event-starts" type="datetime-local" required value={eventStartsAt}
                      onChange={(e) => setEventStartsAt(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#d8c9ae] bg-white px-4 py-3 text-[#211d1a] focus:outline-none" />
                  </div>
                  <div>
                    <label htmlFor="event-ends" className="mb-1.5 block text-sm font-medium text-[#211d1a]">Vége (opcionális)</label>
                    <input id="event-ends" type="datetime-local" value={eventEndsAt}
                      onChange={(e) => setEventEndsAt(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#d8c9ae] bg-white px-4 py-3 text-[#211d1a] focus:outline-none" />
                  </div>
                </div>
                <div>
                  <label htmlFor="event-place" className="mb-1.5 block text-sm font-medium text-[#211d1a]">Pontos helyszín neve</label>
                  <input id="event-place" type="text" maxLength={160} value={eventPlace}
                    onChange={(e) => setEventPlace(e.target.value)}
                    placeholder="pl. Művelődési ház, Fő tér"
                    className="min-h-[44px] w-full rounded-xl border border-[#d8c9ae] bg-white px-4 py-3 text-[#211d1a] placeholder-[#9a8c74] focus:outline-none" />
                  <p className="mt-1 text-xs text-[#6b5f52]">Nyilvános eseményhelyet adj meg, ne magánlakcímet.</p>
                </div>
              </div>
            )}

            {listingType === 'help' && (
              <button type="button" aria-pressed={helpUrgencyRequested}
                onClick={() => setHelpUrgencyRequested((v) => !v)}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-all ${helpUrgencyRequested ? 'border-[#7a1f2b]/40 bg-[#7a1f2b]/5' : 'border-[#d8c9ae] bg-[#fbf6ec]'}`}>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${helpUrgencyRequested ? 'border-[#7a1f2b] bg-[#7a1f2b]' : 'border-[#b8a888]'}`}>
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

            {/* Kategória + Állapot egymás mellett */}
            {(fields.showCategory || fields.showCondition) && (
              <div className="grid gap-5 sm:grid-cols-2">
                {fields.showCategory && (
                  <div className="min-w-0">
                    <label htmlFor="create-category" className="mb-1.5 block text-sm font-semibold text-[#211d1a]">
                      Kategória{listingRequirements(listingType).categoryRequired ? ' (kötelező)' : ' (opcionális)'}
                    </label>
                    <select
                      id="create-category"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      disabled={categoriesLoading || categoriesError}
                      aria-describedby={categoriesLoading || categoriesError ? 'create-category-status' : undefined}
                      className="min-h-[48px] w-full rounded-xl border border-[#d8c9ae] bg-white px-4 py-3 text-[#211d1a] focus:border-[#7a1f2b] focus:outline-none disabled:opacity-60"
                    >
                      <option value="">{categoriesLoading ? 'Kategóriák betöltése…' : categoriesError ? 'Kategóriák nem tölthetők be' : 'Válassz kategóriát'}</option>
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
                    {selectedCategory && (
                      <p className="mt-1.5 text-xs text-[#6b5f52]">
                        {parentCategory ? `${hungarianCategoryLabel(parentCategory.name)} › ` : ''}{hungarianCategoryLabel(selectedCategory.name)}
                      </p>
                    )}
                    {categoriesLoading && <p id="create-category-status" role="status" className="mt-1.5 text-sm text-[#6b5f52]">Kategóriák betöltése…</p>}
                    {categoriesError && !categoriesLoading && (
                      <p id="create-category-status" role="alert" className="mt-1.5 text-sm text-red-700">
                        A kategórialista betöltése nem sikerült, a választó ezért le van tiltva.{' '}
                        <button type="button" onClick={() => void fetchCategories()} className="inline-flex min-h-[44px] items-center px-2 font-bold underline">
                          Újrapróbálom
                        </button>
                      </p>
                    )}
                  </div>
                )}
                {fields.showCondition && (
                  <div className="min-w-0">
                    <span className="mb-1.5 block text-sm font-semibold text-[#211d1a]">Állapot</span>
                    <div className="flex flex-wrap overflow-hidden rounded-xl border border-[#d8c9ae] bg-[#fbf6ec] p-1" role="group" aria-label="Állapot">
                      {conditions.map((c) => (
                        <button
                          key={c.value}
                          type="button"
                          aria-pressed={condition === c.value}
                          onClick={() => setCondition(c.value)}
                          className={`min-h-[44px] flex-1 whitespace-nowrap rounded-lg px-2 py-2 text-sm transition-all ${
                            condition === c.value ? 'bg-[#7a1f2b] font-semibold text-white shadow-sm' : 'text-[#5c554d] hover:text-[#211d1a]'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                    {conditions.find((c) => c.value === condition) && (
                      <p className="mt-1.5 text-xs text-[#6b5f52]">{conditions.find((c) => c.value === condition)?.desc}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Ár + Település egymás mellett */}
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="min-w-0">
                {fields.showPrice ? (
                  <>
                    <label htmlFor="create-price" className="mb-1.5 block text-sm font-semibold text-[#211d1a]">
                      {fields.priceLabel}{listingType === 'regular' ? ' (kötelező)' : ' (opcionális)'}
                    </label>
                    <div className="flex overflow-hidden rounded-xl border border-[#d8c9ae] bg-white focus-within:border-[#7a1f2b]">
                      <input
                        id="create-price"
                        type="number"
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        min="0"
                        className="min-w-0 flex-1 px-4 py-3 text-[#211d1a] placeholder-[#9a8c74] focus:outline-none"
                        placeholder={listingType === 'free' ? 'Ingyenes — 0 Ft' : communityMeta ? communityMeta.priceHint : 'pl. 15000'}
                        disabled={listingType === 'free'}
                      />
                      <span className="flex items-center border-l border-[#e3d5bd] bg-[#fbf6ec] px-3 text-sm font-semibold text-[#6b5f52]">Ft</span>
                    </div>
                    {listingType === 'regular' && (price === '' || price === '0') && (
                      <div className="mt-2 flex items-start gap-2.5 rounded-xl border border-[#7a1f2b]/20 bg-[#7a1f2b]/5 px-3.5 py-3">
                        <Gift className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#7a1f2b]" />
                        <p className="text-xs leading-relaxed text-[#5f1620]">
                          Eladó hirdetésnél az ár kötelező. Ha ingyen adod oda, válaszd fent az <strong>Ingyen elvihető</strong> típust.
                        </p>
                      </div>
                    )}
                    {listingType === 'regular' && price.trim() !== '' && Number(price) > 0 && (
                      <p className="mt-1.5 text-xs text-[#6b5f52]">Megadott ár: <strong>{formatHuf(Number(price))}</strong>{negotiable ? ' (alkuképes)' : ''} · Reális árért gyorsabb eladás.</p>
                    )}
                    {listingType === 'regular' && priceTip(price, priceBand(similarPrices)) && (
                      <p className="mt-2 rounded-xl px-3.5 py-2.5 text-xs" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5c554d' }}>
                        {priceTip(price, priceBand(similarPrices))}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-[#6b5f52]">Ennél a típusnál nincs ár.</p>
                )}
                {fields.showNegotiable && (
                  <button
                    type="button"
                    aria-pressed={negotiable}
                    onClick={() => setNegotiable((v) => !v)}
                    className={`mt-3 flex min-h-[44px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                      negotiable ? 'border-[#7a1f2b]/40 bg-[#7a1f2b]/5' : 'border-[#d8c9ae] bg-[#fbf6ec]'
                    }`}
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${negotiable ? 'border-[#7a1f2b] bg-[#7a1f2b]' : 'border-[#b8a888]'}`}>
                      {negotiable && <span className="block h-2 w-2 rounded-full bg-white" />}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-[#211d1a]">Alkuképes ár</span>
                      <span className="block text-xs text-[#6b5f52]">A vevők alkudozhatnak az áron</span>
                    </span>
                  </button>
                )}
              </div>

              <div className="min-w-0 space-y-2">
                <label htmlFor="create-city" className="block text-sm font-semibold text-[#211d1a]">Település</label>
                <div className="relative">
                  <MapPin className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9a8c74]" />
                  <input
                    id="create-city"
                    type="text"
                    value={locationCity}
                    onChange={(e) => setLocationCity(e.target.value)}
                    placeholder="Település (pl. Kesztölc)"
                    className="w-full rounded-xl border border-[#d8c9ae] bg-white py-3 pl-10 pr-4 text-sm text-[#211d1a] placeholder-[#9a8c74] focus:border-[#7a1f2b] focus:outline-none"
                    maxLength={80}
                    list="piacpro-settlements"
                  />
                  <datalist id="piacpro-settlements">
                    {SETTLEMENTS.map((settlement) => (
                      <option key={settlement.name} value={settlement.name} />
                    ))}
                  </datalist>
                </div>
                <label htmlFor="create-county" className="sr-only">Megye (kötelező)</label>
                <select
                  id="create-county"
                  value={locationCounty}
                  onChange={(e) => setLocationCounty(e.target.value)}
                  className="min-h-[48px] w-full rounded-xl border border-[#d8c9ae] bg-white px-4 py-3 text-[#211d1a] focus:border-[#7a1f2b] focus:outline-none"
                >
                  <option value="">Válassz megyét (kötelező)</option>
                  {HUNGARIAN_COUNTIES.map((county) => (
                    <option key={county} value={county}>{county}</option>
                  ))}
                </select>
                <p className="text-xs text-[#6b5f52]">Csak a települést add meg, pontos lakcímet ne. Ez alapján működik a távolságkeresés, a térképen településszintű pont jelenik meg.</p>
              </div>
            </div>

            {/* Átadás / Szállítás sorban */}
            {fields.showDelivery && (
              <div>
                <span className="mb-1 block text-sm font-semibold text-[#211d1a]">
                  {listingType === 'regular' ? 'Átadás / Szállítás' : 'Átadás módja'}
                </span>
                <p className="mb-2 text-xs text-[#6b5f52]">Válaszd ki, melyeket ajánlod a másik félnek. Legalább egyet kötelező.</p>
                <p className="mb-3 rounded-xl px-3.5 py-2.5 text-xs leading-relaxed text-[#5c554d]" style={{ background: '#fffaf0', border: '1px solid #e3d5bd' }}>{DELIVERY_CLARIFICATION}</p>
                <div className="flex flex-wrap gap-2">
                  {DELIVERY_OPTIONS.map((opt) => {
                    const Icon = opt.Icon;
                    const active = selectedDelivery.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          if (active) {
                            if (selectedDelivery.length > 1) setSelectedDelivery(selectedDelivery.filter((d) => d !== opt.id));
                          } else {
                            setSelectedDelivery([...selectedDelivery, opt.id]);
                          }
                        }}
                        className={`flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-all ${
                          active ? 'border-[#7a1f2b]/50 bg-[#7a1f2b]/5' : 'border-[#d8c9ae] bg-white hover:border-[#7a1f2b]/30'
                        }`}
                      >
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${active ? 'border-[#7a1f2b] bg-[#7a1f2b] text-white' : 'border-[#b8a888] text-transparent'}`}>
                          <Check className="h-3 w-3" />
                        </span>
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`} />
                        <span>
                          <span className={`block text-sm font-semibold ${active ? 'text-[#5f1620]' : 'text-[#211d1a]'}`}>{opt.name}</span>
                          <span className="block text-xs text-[#6b5f52]">{opt.feeLabel}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {DELIVERY_OPTIONS.filter((opt) => selectedDelivery.includes(opt.id)).map((opt) => (
                  <p key={opt.id} className="mt-2 rounded-xl px-3.5 py-2.5 text-xs leading-relaxed text-[#5c554d]" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd' }}>
                    <strong className="text-[#7a1f2b]">{opt.name} — a te feladatod:</strong> {opt.sellerNote}
                  </p>
                ))}
              </div>
            )}

            {/* Elérhetőség */}
            <div>
              <span className="mb-2 block text-sm font-semibold text-[#211d1a]">Elérhetőség</span>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9a8c74]" />
                  <input
                    id="create-phone" type="tel" autoComplete="tel" aria-label="Telefonszám"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Telefonszám"
                    className="w-full rounded-xl border border-[#d8c9ae] bg-white py-3 pl-9 pr-3 text-sm text-[#211d1a] placeholder-[#9a8c74] focus:border-[#7a1f2b] focus:outline-none"
                  />
                </div>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9a8c74]" />
                  <input
                    id="create-email" type="email" autoComplete="email" aria-label="E-mail-cím"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="E-mail cím"
                    className="w-full rounded-xl border border-[#d8c9ae] bg-white py-3 pl-9 pr-3 text-sm text-[#211d1a] placeholder-[#9a8c74] focus:border-[#7a1f2b] focus:outline-none"
                  />
                </div>
              </div>
              <p className="mt-1.5 text-xs text-[#6b5f52]">A megadott elérhetőséget bejelentkezett felhasználók láthatják. Módosíthatod vagy üresen hagyhatod.</p>
            </div>

            {/* AI-segítő sáv: azért van, hogy senki ne szégyellje magát az írás miatt */}
            {listingType === 'regular' && (
              <div ref={aiPanelRef} className="scroll-mt-24 rounded-2xl border border-[#e3d5bd] bg-[#fffaf0] p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#7a1f2b]/10 text-[#7a1f2b]">
                    <Sparkles className="h-5 w-5" />
                  </span>
                  <div className="min-w-[200px] flex-1">
                    <p className="text-sm font-bold text-[#211d1a]">AI segít megírni</p>
                    <p className="text-xs leading-relaxed text-[#5c554d]">
                      Nem kell tökéletesen írnod — az AI segít szépen, érthetően megfogalmazni,
                      hogy mindenki egységesen, szépen adhasson fel hirdetést. Átnézheted közzététel előtt.
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={mode === 'ai'}
                    onClick={() => setMode(mode === 'ai' ? 'manual' : 'ai')}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-[#7a1f2b] hover:bg-[#7a1f2b]/5"
                  >
                    {mode === 'ai' ? 'Bezárás' : 'AI segít megírni'}
                    {!aiEligible && <Lock className="h-3.5 w-3.5 opacity-70" />}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                {mode === 'ai' && !aiQuota.eligible && aiTrialAvailable === false && (
                  <div className="mt-4 space-y-3 border-t border-[#efe4cf] pt-4 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7]">
                      <Lock className="h-6 w-6 text-[#7a1f2b]" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#211d1a]">Az ingyen AI próbádat már felhasználtad</p>
                      <p className="mt-1 text-xs text-[#5c554d]">
                        Jelenlegi rangod: <strong>{aiQuota.rank.title}</strong>. Újoncként egy ingyen AI próba jár az első
                        hirdetésre, utána Aktív PiacPro tag rangtól (5 sikeres eladás és 5 értékelés) heti 1 alkalom.
                      </p>
                    </div>
                    <div className="rounded-xl px-4 py-3 text-sm" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5c554d' }}>
                      {nextRankHint(profile) ?? 'Gyűjts sikeres eladásokat és értékeléseket a következő ranghoz.'}
                    </div>
                    <p className="text-xs text-[#6b5f52]">{aiQuotaTableText()}</p>
                  </div>
                )}

                {mode === 'ai' && (aiQuota.eligible || aiTrialAvailable !== false) && (
                  <div className="mt-4 space-y-3 border-t border-[#efe4cf] pt-4">
                    <p className="text-sm leading-relaxed text-[#5c554d]">
                      Tölts fel fent egy képet, írj ide pár szót úgy, ahogy tudod — az AI csak a
                      szövegben segít: szépen, érthetően megfogalmazza a címet és a leírást.
                      Kategóriát, árat és a többi mezőt te állítod be. Utána átnézheted és javíthatod, semmi nem megy ki magától.
                    </p>
                    <p className="text-xs text-[#5c554d]">
                      A gomb megnyomásával a rövid leírást és az ebben a munkamenetben feltöltött képet az OpenAI AI-szolgáltatásának küldjük el javaslatkészítésre (részletek az Adatvédelem oldalon). Piszkozatból visszaállított képet nem küldünk el, azt az AI nem látja. Ha ezt nem szeretnéd, töltsd ki kézzel a mezőket.
                    </p>
                    <p className="rounded-xl px-4 py-3 text-sm" style={{ background: '#f7f1e7', border: '1px solid #e3d5bd', color: '#5c554d' }}>
                      {aiQuota.unlimited
                        ? <>{aiQuota.rank.isOwner ? 'Jelvényed' : 'Rangod'}: <strong>{aiQuota.rank.title}</strong> · AI kereted: <strong>korlátlan</strong>.</>
                        : !aiQuota.eligible
                          ? <>Rangod: <strong>{aiQuota.rank.title}</strong> · <strong>Egy ingyen AI próbád van</strong> az első hirdetésedre. Utána rangkeret jár: Aktív PiacPro tagtól heti 1.</>
                          : <>Rangod: <strong>{aiQuota.rank.title}</strong> · Heti AI kereted: <strong>{aiQuota.quota}</strong>
                            {aiUsedWeek != null && <> · Felhasználva az elmúlt 7 napban: <strong>{aiUsedWeek}</strong> · Maradék: <strong>{Math.max(0, (aiQuota.quota ?? 0) - aiUsedWeek)}</strong></>}
                          </>}
                      <span className="mt-1 block text-xs">{aiQuotaTableText()}</span>
                    </p>
                    <textarea
                      ref={aiTextareaRef}
                      aria-label="Rövid leírás az AI segítséghez"
                      value={aiShortText}
                      onChange={(e) => setAiShortText(e.target.value)}
                      rows={2}
                      maxLength={300}
                      placeholder="pl. használt iPhone 13, 128 GB, karcmentes, dobozzal és töltővel"
                      className="w-full resize-none rounded-xl border border-[#e3d5bd] bg-white px-4 py-3 text-sm text-[#211d1a] placeholder-[#9a8c74] focus:border-[#7a1f2b] focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={handleAiGenerate}
                        disabled={aiLoading || uploading}
                        className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-5 py-3 text-sm font-semibold text-[#fffaf0] disabled:opacity-50"
                      >
                        {aiLoading ? 'Írás folyamatban…' : 'Írd meg szépen'}
                      </button>
                      <span className="text-xs text-[#5c554d]">
                        {aiImageBase64.length > 0
                          ? `${aiImageBase64.length} kép feltöltve ebben a munkamenetben — ezt az AI is megnézi.`
                          : imageUrls.length > 0
                            ? 'Kép van a hirdetésben, de piszkozatból jött: azt az AI nem látja. Írj pár szót, vagy töltsd fel újra a képet.'
                            : 'Még nincs kép feltöltve (fent tudsz feltölteni).'}
                      </span>
                    </div>
                    {aiError && (
                      <p className="rounded-xl px-4 py-3 text-sm" style={{ background: '#fbeaea', color: '#7a1f2b', border: '1px solid #e5b8be' }}>{aiError}</p>
                    )}
                    {aiDone && !aiError && (
                      <p className="rounded-xl px-4 py-3 text-sm" style={{ background: '#eef6ee', color: '#245c2e', border: '1px solid #bcd8bc' }}>
                        Kész — kitöltöttem a hirdetést. Nézd át fent a címet, leírást és árat, javítsd, ha kell, és utána tedd közzé.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {scamWarning.length > 0 && (
              <div role="alert" className="space-y-3 rounded-2xl border border-red-500/25 bg-red-500/10 p-4">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-red-500/15">
                    <Shield className="h-4 w-4 text-red-700" />
                  </div>
                  <div>
                    <p className="mb-1 text-sm font-semibold text-red-700">Gyanús tartalom észlelve</p>
                    <p className="text-xs leading-relaxed text-[#5c554d]">{risk?.holdForReview ? 'A figyelőrendszer több gyanús jelet talált. A hirdetés feladható, de csak moderátor/admin jóváhagyása után jelenik meg nyilvánosan. Javíthatod is a szöveget, és újra próbálhatod.' : 'A figyelőrendszer gyanús jelet talált, ezért jelzést kapnak az adminok. Ha valódi a hirdetésed, erősítsd meg és tedd közzé.'}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {scamWarning.map((kw) => (
                        <span key={kw} className="rounded-lg border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-800">"{kw}"</span>
                      ))}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setScamConfirmed(true); setScamWarning([]); }}
                  className="min-h-[44px] w-full rounded-xl border border-red-500/25 bg-red-500/10 py-2.5 text-sm font-medium text-red-700 transition-colors hover:bg-red-500/15"
                >
                  {risk?.holdForReview ? 'Értem — ellenőrzésre küldöm, utána nyomd meg újra a Közzététel gombot' : 'Megértettem — utána nyomd meg újra a Közzététel gombot'}
                </button>
              </div>
            )}

            {submitError && (
              <p role="alert" className="rounded-xl px-4 py-3 text-sm" style={{ background: '#fbeaea', color: '#7a1f2b', border: '1px solid #e5b8be' }}>
                <strong>Nem sikerült közzétenni.</strong> {submitError}
              </p>
            )}

            {/* Közzététel + Piszkozat mentése */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={Boolean(publishDisabledReason)}
                className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#7a1f2b] px-6 py-3.5 text-base font-bold text-white shadow-sm transition-all hover:bg-[#671a24] disabled:opacity-50 sm:flex-none sm:px-10"
              >
                {loading ? 'Közzététel…' : communityMeta ? `${communityMeta.label} közzététele` : 'Közzététel'}
                <ArrowRight className="h-5 w-5" />
              </button>
              {publishDisabledReason && (
                <p role="status" className="w-full text-sm font-medium text-[#7a1f2b]">{publishDisabledReason}</p>
              )}
              <button
                type="button"
                onClick={saveDraftNow}
                className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#d8c9ae] bg-white px-6 py-3.5 text-base font-semibold text-[#211d1a] transition-colors hover:border-[#7a1f2b]/40 sm:flex-none"
              >
                Piszkozat mentése
                <Bookmark className="h-4 w-4" />
              </button>
              <p className="flex items-center gap-1.5 text-xs text-[#6b5f52]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#7a1f2b]" />
                Közzététel előtt minden adatot ellenőrizhetsz.
              </p>
            </div>
          </section>
        </form>

        {/* Jobb keskeny oszlop: lépések + élő előnézet, PC-n ragadós */}
        <aside className="min-w-0 space-y-4 lg:sticky lg:top-24" aria-label="Hirdetés előnézete">
          <div className="hidden px-2 lg:block">{stepsIndicator}</div>

          <section className="overflow-hidden rounded-3xl border border-[#e3d5bd] bg-[#fffdf8]">
            <div className="flex items-center justify-between gap-2 px-4 py-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-[#211d1a]">
                <Eye className="h-4 w-4 text-[#7a1f2b]" />
                Élő előnézet
              </h2>
              <span className="flex items-center gap-1.5 rounded-full bg-[#eef6ee] px-2.5 py-1 text-xs font-medium text-[#245c2e]">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#3d8b4f]" />
                Így fog megjelenni
              </span>
            </div>
            <p className="sr-only">Így látja majd a vevő</p>
            <div className="relative">
              {imageUrls[0] ? (
                <img src={imageUrls[0]} alt="Borítókép előnézete" className="aspect-[4/3] w-full object-cover" />
              ) : (
                <div className="flex aspect-[4/3] items-center justify-center bg-[#fbf6ec] px-6 text-center text-sm text-[#6b5f52]">Az első képed lesz a borítókép</div>
              )}
              {fields.showCondition && conditionLabel && (
                <span className="absolute left-3 top-3 flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-[#211d1a] shadow-sm">
                  <Check className="h-3.5 w-3.5 text-[#7a1f2b]" />
                  {conditionLabel}
                </span>
              )}
              {imageUrls.length > 0 && (
                <span className="absolute bottom-3 left-3 rounded-md bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
                  1 / {imageUrls.length}
                </span>
              )}
            </div>
            <div className="space-y-2.5 p-4">
              <p className="text-lg font-bold leading-snug text-[#211d1a]">{title.trim() || 'A hirdetésed címe'}</p>
              <p className="text-2xl font-bold text-[#7a1f2b]">
                {listingType === 'free' ? 'Ingyen elvihető' : Number(price) > 0 ? formatHuf(Number(price)) : 'Ár még nincs megadva'}
                {negotiable && Number(price) > 0 ? <span className="ml-2 align-middle text-xs font-semibold">alkuképes</span> : null}
              </p>
              <p className="flex items-center gap-1.5 text-sm text-[#6b5f52]">
                <MapPin className="h-4 w-4 shrink-0" />
                {[locationCity.trim(), locationCounty].filter(Boolean).join(', ') || 'Település még nincs megadva'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {selectedCategory && (
                  <span className="rounded-lg border border-[#e3d5bd] bg-[#fbf6ec] px-2.5 py-1 text-xs font-medium text-[#5c554d]">
                    {hungarianCategoryLabel(selectedCategory.name)}
                  </span>
                )}
                {fields.showCondition && conditionLabel && (
                  <span className="rounded-lg border border-[#e3d5bd] bg-[#fbf6ec] px-2.5 py-1 text-xs font-medium text-[#5c554d]">{conditionLabel}</span>
                )}
                {fields.showDelivery && DELIVERY_OPTIONS.filter((opt) => selectedDelivery.includes(opt.id)).map((opt) => (
                  <span key={opt.id} className="flex items-center gap-1 rounded-lg border border-[#e3d5bd] bg-[#fbf6ec] px-2.5 py-1 text-xs font-medium text-[#5c554d]">
                    <Handshake className="h-3.5 w-3.5" />
                    {opt.name}
                  </span>
                ))}
              </div>
              <p className="line-clamp-4 text-sm leading-relaxed text-[#5c554d]">
                {description.trim() || 'Itt jelenik meg a leírásod. Ha szeretnéd, az AI segít szépen megfogalmazni.'}
              </p>
            </div>
          </section>

          {/* Bizalmi sorok: csak ami a kódban igazolt */}
          <section className="space-y-3 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4" aria-label="Tudnivalók">
            <p className="flex items-start gap-3 text-sm text-[#211d1a]">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#7a1f2b]" />
              A telefonszámod csak bejelentkezés után látható
            </p>
            <p className="flex items-start gap-3 text-sm text-[#211d1a]">
              <Users className="mt-0.5 h-5 w-5 shrink-0 text-[#7a1f2b]" />
              Közösségi, magyar eladók és vevők
            </p>
          </section>

          <p className="px-2 text-center text-sm italic leading-relaxed text-[#6b5f52]" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>
            Magyar emberekért csináljuk az egészet
            <span className="block">— nyugodtan, reklámok nélkül.</span>
          </p>
        </aside>
      </div>

      <SafeMeetingCard settlement={locationCity.trim() || null} />
    </div>
  );
}
