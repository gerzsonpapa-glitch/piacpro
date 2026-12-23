import PiacLogo from '../components/PiacLogo';
import { useConfirm } from '../components/ConfirmModal';
import { IMAGE_ACCEPT, validateImageFile } from '../lib/uploadValidation';
import { prepareImageForUpload, type ImageUploadProfile } from '../lib/imageUpload';
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { LocalBusiness, LocalBusinessApplication, BusinessType, BusinessService, BusinessReference } from '../lib/types';
import { BUSINESS_TYPE_LABELS, BUSINESS_TYPE_DESCRIPTIONS } from '../lib/types';
import { HUNGARIAN_COUNTIES } from '../lib/utils';
import { withTimeout, QUERY_TIMEOUT_MS } from '../lib/resilientQuery';
import {
  Sprout, Scissors, Store, Briefcase, Home, UserCheck,
  Camera, Save, X, MapPin, Phone, Mail, Globe, CheckCircle,
  Clock, AlertCircle, ArrowLeft, Zap, Tag, PlusCircle, Trash2
} from 'lucide-react';

// ── Type selector ─────────────────────────────────────────────────────────────

const TYPE_ICONS: Record<BusinessType, React.ComponentType<{ className?: string }>> = {
  producer: Sprout,
  craftsman: Scissors,
  shop: Store,
  service: Briefcase,
  family: Home,
  specialist: UserCheck,
};

const TYPE_DESCRIPTIONS = BUSINESS_TYPE_DESCRIPTIONS;

// Termelő külön jog és külön profil (termék/kosár/rendelés). Vállalkozás = szolgáltatás/referencia.
const ALL_TYPES: BusinessType[] = ['craftsman', 'shop', 'service', 'family', 'specialist'];
const DAYS = ['Hétfő','Kedd','Szerda','Csütörtök','Péntek','Szombat','Vasárnap'];

// ── Image uploader helper ─────────────────────────────────────────────────────

function ImageUploader({ label, value, onFile, onClear, accept = IMAGE_ACCEPT }: {
  label: string;
  value: string | null;
  onFile: (f: File) => void;
  onClear: () => void;
  accept?: string;
}) {
  const [preview, setPreview] = useState<string | null>(value);
  const [fileError, setFileError] = useState('');
  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    const error = validateImageFile(f);
    if (error) { setFileError(error); e.target.value = ''; return; }
    setFileError('');
    setPreview(URL.createObjectURL(f));
    onFile(f);
  }
  return (
    <div>
      <label className="block text-xs text-[#6b5f52] mb-1.5">{label}</label>
      <div className="relative">
        {preview ? (
          <div className="relative rounded-2xl overflow-hidden">
            <img src={preview} alt="" className="w-full h-32 object-cover" />
            <button type="button" aria-label="Kép törlése" onClick={() => { setPreview(null); onClear(); }}
              className="absolute top-1 right-1 flex h-11 w-11 items-start justify-end p-1 text-white hover:text-red-300 transition-colors">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/60"><X className="w-3.5 h-3.5" /></span>
            </button>
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center h-24 piac-bubble rounded-2xl border border-dashed border-[#d8c8ab] cursor-pointer hover:border-[#7a1f2b]/40 transition-colors">
            <Camera className="w-6 h-6 text-[#5c5145] mb-1" />
            <span className="text-xs text-[#5c5145]">Kattints a feltöltéshez</span>
            <input type="file" accept={accept} onChange={handleChange} className="hidden" />
          </label>
        )}
      </div>
      {fileError && <p role="alert" className="mt-1.5 text-xs text-red-700">{fileError}</p>}
    </div>
  );
}

// ── Tag input helper ──────────────────────────────────────────────────────────

function TagInput({ tags, onChange, placeholder, input, onInputChange }: {
  tags: string[]; onChange: (t: string[]) => void; placeholder: string;
  // A beírt, még hozzá nem adott érték a szülőnél él, hogy mentéskor
  // Enter nélkül is bekerüljön a kategóriák közé.
  input: string; onInputChange: (v: string) => void;
}) {
  const setInput = onInputChange;
  function add() {
    const v = input.trim();
    if (v && !tags.some((t) => t.toLowerCase() === v.toLowerCase())) onChange([...tags, v]);
    setInput('');
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
          <input type="text" value={input} onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            placeholder={placeholder} maxLength={40}
            className="w-full min-h-[44px] pl-9 pr-4 py-2.5 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <button type="button" aria-label="Kategória hozzáadása" onClick={add}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center px-3 py-2.5 piac-pill text-[#6b5f52] hover:text-[#211d1a] rounded-xl text-sm transition-colors">
          <PlusCircle className="w-4 h-4" />
        </button>
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span key={tag} className="flex max-w-full items-center gap-1 break-words text-xs pl-2.5 pr-1 py-1 rounded-xl piac-pill text-[#6b5f52]">
              {tag}
              <button type="button" aria-label={`${tag} törlése`} onClick={() => onChange(tags.filter((t) => t !== tag))}
                className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-[#5c5145] hover:text-red-400 transition-colors">
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

// Stabil helyi azonosító referenciánként: a feltöltendő fájl ehhez kötődik,
// nem a sorindexhez, így törlés/átrendezés után sem csúszik másik sorra.
type ReferenceForm = BusinessReference & { _id: string };
function newReferenceId() {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `ref-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface FormState {
  name: string; tagline: string; description: string;
  businessType: BusinessType; location: string; county: string;
  contactPhone: string; contactEmail: string; website: string;
  categories: string[]; isAvailableToday: boolean; serviceArea: string; availabilityNote: string;
  openingHours: Record<string,string>; services: BusinessService[]; references: ReferenceForm[];
}

const EMPTY_FORM: FormState = {
  name: '', tagline: '', description: '',
  businessType: 'service', location: '', county: '',
  contactPhone: '', contactEmail: '', website: '',
  categories: [], isAvailableToday: false, serviceArea: '', availabilityNote: '',
  openingHours: {}, services: [], references: [],
};

export default function BusinessSetupPage() {
  const { askConfirm, confirmModal } = useConfirm();
  const { user, profile, loading: authLoading } = useAuth();
  const { showToast } = useNotification();
  const { navigate } = useRouter();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [myBusiness, setMyBusiness] = useState<LocalBusiness | null>(null);
  const [application, setApplication] = useState<LocalBusinessApplication | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [logoCleared, setLogoCleared] = useState(false);
  const [coverCleared, setCoverCleared] = useState(false);
  const [activeTab, setActiveTab] = useState<'info' | 'apply'>('info');
  const [isApproved, setIsApproved] = useState(false);
  const [refFiles, setRefFiles] = useState<Record<string, File>>({});
  const [pendingCategory, setPendingCategory] = useState('');

  const userId = user?.id;
  const loadRef = useRef<(uid?: string) => Promise<void>>(async () => undefined);
  useEffect(() => { setMyBusiness(null); setApplication(null); setForm(EMPTY_FORM); setLogoFile(null); setCoverFile(null); setLogoCleared(false); setCoverCleared(false); setRefFiles({}); setPendingCategory(''); if (authLoading) return; if (userId) void loadRef.current(userId); else setLoading(false); }, [userId, authLoading]);

  async function load(uid = user?.id) {
    if (!uid) return;
    setLoading(true);
    try {
    // limit(1) maybeSingle helyett (több sor nem hiba), időkorláttal,
    // hogy elakadt lekérdezésnél ne ragadjon be a betöltő állapot.
    const loaded = await withTimeout(Promise.all([
      supabase.from('local_businesses').select('*').eq('owner_id', uid).order('created_at', { ascending: false }).limit(1),
      supabase.from('local_business_applications').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(1),
      supabase.from('profiles').select('is_business_approved').eq('id', uid).limit(1),
    ]), QUERY_TIMEOUT_MS, null);
    if (uid !== user?.id) return;
    if (!loaded) { setLoadError(true); setLoading(false); return; }
    const [{ data: bizRows, error: bizError }, { data: appRows, error: appError }, { data: profRows }] = loaded;
    const biz = bizRows?.[0] ?? null;
    const app = appRows?.[0] ?? null;
    const prof = profRows?.[0] ?? null;
    const profRow = prof as { is_business_approved?: boolean } | null;
    const ownProfile = profile && profile.id === uid ? profile : null;
    // A jóváhagyott kérelem önmagában is jogosultság, akkor is, ha a
    // profil is_business_approved jelzője még nem frissült.
    setIsApproved(Boolean(profRow?.is_business_approved || ownProfile?.is_business_approved
      || ownProfile?.role === 'owner' || ownProfile?.role === 'admin'
      || ownProfile?.is_admin || biz
      || (app as LocalBusinessApplication | null)?.status === 'approved'));
    if (uid !== user?.id) return;
    if (biz) {
      setMyBusiness(biz as LocalBusiness);
      const locParts = (biz.location || '').split(', ');
      const county = HUNGARIAN_COUNTIES.find((c) => locParts.includes(c)) || '';
      const city = locParts.filter((p: string) => p !== county).join(', ');
      setForm({
        name: biz.name || '',
        tagline: biz.tagline || '',
        description: biz.description || '',
        businessType: biz.business_type as BusinessType,
        location: city,
        county,
        contactPhone: biz.contact_phone || '',
        contactEmail: biz.contact_email || '',
        website: biz.website || '',
        categories: biz.categories || [],
        isAvailableToday: biz.is_available_today || false,
        serviceArea: biz.service_area || '',
        availabilityNote: biz.availability_note || '',
        openingHours: (biz.opening_hours as Record<string,string>) || {},
        services: Array.isArray(biz.services) ? biz.services : [],
        references: Array.isArray(biz.reference_gallery) ? biz.reference_gallery.map((r: BusinessReference) => ({ ...r, _id: newReferenceId() })) : [],
      });
    }
    setLoadError(Boolean(bizError || appError));
    setApplication(app as LocalBusinessApplication | null);
    } catch {
      if (uid === user?.id) setLoadError(true);
    }
    if (uid === user?.id) setLoading(false);
  }

  loadRef.current = load;

  async function uploadImage(file: File, path: string, profile: ImageUploadProfile): Promise<string | null> {
    if (!user || validateImageFile(file)) return null;
    let fullPath = '';
    let error: { message?: string } | null = null;
    try {
      const prepared = await prepareImageForUpload(file, profile);
      fullPath = `${user!.id}/${path}.${prepared.ext}`;
      ({ error } = await supabase.storage.from('business-images').upload(fullPath, prepared.blob, { upsert: true, contentType: prepared.contentType }));
    } catch {
      return null;
    }
    if (error) return null;
    const { data } = supabase.storage.from('business-images').getPublicUrl(fullPath);
    return data.publicUrl + `?t=${Date.now()}`;
  }

  function buildLocation() {
    const parts = [form.location.trim(), form.county].filter(Boolean);
    return parts.join(', ');
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!user || saving) return;
    if (loadError) { showToast('error', 'Hiba', 'Az adatok betöltése nem sikerült — frissítsd az oldalt mentés előtt.'); return; }
    if (myBusiness && myBusiness.owner_id !== user.id) { showToast('error', 'Hiba', 'Ez a vállalkozás nem a te fiókodhoz tartozik.'); return; }
    if (!myBusiness && !isApproved) { showToast('error', 'Jogosultság kell', 'Vállalkozói profilt csak jóváhagyott jogosultsággal hozhatsz létre. Kérd a jogosultságot alább.'); return; }
    if (form.name.trim().length < 2) { showToast('error', 'Hiba', 'A vállalkozás neve kötelező.'); return; }
    if (form.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) { showToast('error', 'Hiba', 'Adj meg érvényes e-mail-címet, vagy hagyd üresen.'); return; }
    setSaving(true);
    try {
    // A kategóriamezőbe beírt, Enterrel még nem rögzített érték is mentődik.
    const pending = pendingCategory.trim();
    const mergedCategories = pending && !form.categories.some((c) => c.toLowerCase() === pending.toLowerCase())
      ? [...form.categories, pending]
      : form.categories;
    const payload: Partial<LocalBusiness> = {
      name: form.name.trim(),
      tagline: form.tagline.trim(),
      description: form.description.trim(),
      business_type: form.businessType,
      location: buildLocation(),
      contact_phone: form.contactPhone.trim(),
      contact_email: form.contactEmail.trim(),
      website: form.website.trim() ? (/^https?:\/\//i.test(form.website.trim()) ? form.website.trim() : `https://${form.website.trim()}`) : '',
      categories: mergedCategories,
      is_available_today: form.isAvailableToday,
      service_area: form.serviceArea.trim() || null,
      availability_note: form.availabilityNote.trim() || null,
      opening_hours: form.openingHours,
      services: form.services.filter((s) => s.name.trim()).slice(0, 30),
      reference_gallery: form.references.filter((r) => r.title.trim()).slice(0, 24)
        .map(({ title, description, image_url, year }) => ({ title, description, image_url, year })),
    };

    // Generate slug from name if new
    if (!myBusiness) {
      const slug = form.name.trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .slice(0, 80) + '-' + Math.random().toString(36).slice(2, 6);
      (payload as LocalBusiness).slug = slug;
      (payload as LocalBusiness).owner_id = user.id;
    }

    let bizId = myBusiness?.id;

    if (myBusiness) {
      let { data: updatedBiz, error } = await supabase.from('local_businesses').update(payload).eq('id', myBusiness.id).eq('owner_id', user.id).select('id');
      if (error && /service_area|availability_note|column|schema cache/i.test(error.message ?? '')) {
        const fallback = { ...payload }; delete fallback.service_area; delete fallback.availability_note;
        ({ data: updatedBiz, error } = await supabase.from('local_businesses').update(fallback).eq('id', myBusiness.id).eq('owner_id', user.id).select('id'));
        if (!error) showToast('error', 'Kiszállási terület még nem menthető', 'A többi adat mentve, ez a mező adatbázis-frissítés után él.');
      }
      if (error || !updatedBiz?.length) { showToast('error', 'Hiba', 'A mentés nem történt meg: a vállalkozás nem található vagy nem a tiéd.'); setSaving(false); return; }
    } else {
      let { data: newBiz, error } = await supabase.from('local_businesses').insert(payload).select().single();
      if (error && /service_area|availability_note|column|schema cache/i.test(error.message ?? '')) {
        const fallback = { ...payload }; delete fallback.service_area; delete fallback.availability_note;
        ({ data: newBiz, error } = await supabase.from('local_businesses').insert(fallback).select().single());
      }
      if (error || !newBiz) { showToast('error', 'Hiba', 'Vállalkozás létrehozása sikertelen.'); setSaving(false); return; }
      bizId = newBiz.id;
      setMyBusiness(newBiz as LocalBusiness);
      // Mark user as business owner
      await supabase.from('profiles').update({ is_business_owner: true }).eq('id', user.id);
    }

    if (bizId) {
      const updates: Partial<LocalBusiness> = {};
      if (logoCleared && !logoFile) updates.logo_url = null;
      if (coverCleared && !coverFile) updates.cover_url = null;
      let imageFailed = false;
      if (logoFile) {
        const url = await uploadImage(logoFile, `${bizId}/logo`, 'logo');
        if (url) updates.logo_url = url; else imageFailed = true;
      }
      if (coverFile) {
        const url = await uploadImage(coverFile, `${bizId}/cover`, 'cover');
        if (url) updates.cover_url = url; else imageFailed = true;
      }
      const refEntries = Object.entries(refFiles);
      if (refEntries.length) {
        const refs = form.references.map((r) => ({ ...r }));
        const failedRefIds = new Set<string>();
        for (const [refId, file] of refEntries) {
          const refIndex = refs.findIndex((r) => r._id === refId);
          if (refIndex < 0 || !refs[refIndex].title.trim() || validateImageFile(file)) {
            if (refIndex >= 0) { imageFailed = true; failedRefIds.add(refId); }
            continue;
          }
          const url = await uploadImage(file, `${bizId}/reference-${refId}-${Date.now()}`, 'standard');
          if (url) refs[refIndex] = { ...refs[refIndex], image_url: url };
          else { imageFailed = true; failedRefIds.add(refId); }
        }
        updates.reference_gallery = refs.filter((r) => r.title.trim()).slice(0, 24)
          .map(({ title, description, image_url, year }) => ({ title, description, image_url, year }));
        void failedRefIds;
      }
      if (imageFailed) showToast('error', 'Nem minden kép töltődött fel', 'Az adatok mentve lettek, a képet próbáld újra feltölteni.');
      if (Object.keys(updates).length > 0) {
        const { data: imgRows, error: imgError } = await supabase.from('local_businesses').update(updates).eq('id', bizId).eq('owner_id', user.id).select('id');
        if (imgError || !imgRows?.length) {
          showToast('error', 'A kép mentése nem sikerült', 'Az adatok mentve lettek, a képet próbáld újra feltölteni.');
          await load();
          setSaving(false);
          return;
        }
      }
    }

    // Mentés után a referencia-fájlok ürülnek: nem töltődnek fel újra a
    // következő mentéskor (sikertelen képnél újra kell választani).
    setRefFiles({});
    showToast('success', myBusiness ? 'Mentve' : 'Létrehozva', myBusiness ? 'Vállalkozásod frissítve.' : 'Vállalkozásod sikeresen regisztrálva!');
    setPendingCategory('');
    await load();
    } catch {
      showToast('error', 'Hiba', 'A mentés most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
    setSaving(false);
  }

  async function handleDeleteBusiness() {
    if (!user || !myBusiness || myBusiness.owner_id !== user.id || saving) return;
    askConfirm({ title: 'Megerősítés', description: 'Biztosan törlöd a vállalkozásod profilját? A termékek és szolgáltatások is törlődnek. Ez visszavonhatatlan.', confirmLabel: 'Igen, folytatom', danger: true, onConfirm: () => performHandleDeleteBusiness() });
  }
  async function performHandleDeleteBusiness() {
    if (!user || !myBusiness || myBusiness.owner_id !== user.id || saving) return;
    setSaving(true);
    try {
      let deleted: { id: string }[] | null = null;
      let error: { message?: string } | null = null;
      try {
        ({ data: deleted, error } = await supabase.from('local_businesses').delete().eq('id', myBusiness.id).eq('owner_id', user.id).select('id'));
      } catch {
        error = { message: 'network' };
      }
      if (error || !deleted?.length) {
        showToast('error', 'Hiba', 'A törlés nem történt meg. Kérjük, próbáld újra.');
        return;
      }
      await supabase.from('profiles').update({ is_business_owner: false }).eq('id', user.id);
      showToast('success', 'Törölve', 'A vállalkozás profilja törölve.');
      navigate('/helyi-vallalkozasok');
    } catch {
      showToast('error', 'Hiba', 'A törlés nem történt meg. Kérjük, próbáld újra.');
    } finally {
      setSaving(false);
    }
  }

  async function handleApply(message: string, type: BusinessType) {
    if (!user || (myBusiness && myBusiness.owner_id !== user.id)) return;
    if (application?.status === 'pending' || application?.status === 'approved') { showToast('error', 'Hiba', 'Már van elbírálás alatt álló vagy jóváhagyott kérelmed.'); return; }
    if (message.trim().length < 10 || message.trim().length > 500) { showToast('error', 'Hiba', 'A bemutatkozás 10–500 karakter legyen.'); return; }
    let error: { message?: string } | null = null;
    try {
      ({ error } = await supabase.from('local_business_applications').insert({
        user_id: user.id,
        business_type: type,
        message: message.trim(),
        status: 'pending',
      }));
    } catch {
      error = { message: 'network' };
    }
    if (error) { showToast('error', 'Hiba', 'Kérelem küldése sikertelen.'); return; }
    showToast('success', 'Kérelem elküldve', 'A kérelem állapota ezen az oldalon követhető.');
    await load();
  }

  if (authLoading) return <div role="status" className="py-20 text-center text-[#6b5f52]">Betöltés…</div>;
  if (!user) {
    return (
      <div className="text-center py-20 px-4 space-y-4">
        <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
        <p className="font-medium">Bejelentkezés szükséges.</p>
        <button type="button" onClick={() => navigate('/login?next=' + encodeURIComponent(window.location.pathname))} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">
          Bejelentkezés
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div role="status" aria-label="Vállalkozás betöltése" className="max-w-2xl mx-auto space-y-4">
        {[1, 2, 3].map((i) => <div key={i} className="piac-card rounded-3xl h-28 animate-pulse" />)}
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {loadError && (
        <div role="alert" className="piac-card rounded-2xl p-4 text-sm mb-4">
          <p className="font-medium">A vállalkozásod adatainak betöltése nem sikerült.</p>
          <p className="text-[#6b5f52] mt-1">Ez betöltési hiba is lehet — mentés előtt frissítsd az oldalt, nehogy felülírd a meglévő adatokat.</p>
          <button type="button" onClick={() => load()} className="mt-2 min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
        </div>
      )}
      <button onClick={() => navigate('/helyi-vallalkozasok')}
        className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] transition-colors text-sm">
        <ArrowLeft className="w-4 h-4" />Vissza
      </button>

      <div className="piac-dark-hero">
        <h1 className="text-2xl font-bold flex items-center gap-3">
          <Store className="w-6 h-6 text-[#7a1f2b]" />
          {myBusiness ? 'Vállalkozásom' : 'Vállalkozás regisztrálása'}
        </h1>
        <p className="text-[#6b5f52] text-sm mt-1">
          {myBusiness ? 'Kezeld vállalkozásod profilját és termékeit.' : 'Hozz létre egy digitális profilt a helyi közösség számára.'}
        </p>
      </div>

      {/* Tab navigation (only if business exists) */}
      {myBusiness && (
        <div className="flex flex-wrap gap-2">
          {(['info', 'apply'] as const).map((tab) => (
            <button key={tab} type="button" aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium transition-all ${activeTab === tab ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
              {tab === 'info' ? 'Profiladatok' : 'Státusz / Ellenőrzés'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => navigate(`/helyi-vallalkozasok/${myBusiness.slug || myBusiness.id}`)}
            className="sm:ml-auto min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium piac-pill text-[#6b5f52] hover:text-[#211d1a] transition-all flex items-center gap-1.5"
          >
            Profil megtekintése →
          </button>
        </div>
      )}

      {/* ── Apply / Status tab ── */}
      {myBusiness && activeTab === 'apply' && (
        <div className="space-y-4">
          {application && application.status !== 'rejected' ? (
            <div className="piac-card rounded-3xl p-6 space-y-3">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                application.status === 'approved' ? 'bg-[#7a1f2b]/15' :
                (application.status as string) === 'rejected' ? 'bg-red-500/15' : 'bg-amber-500/15'
              }`}>
                {application.status === 'approved' ? <CheckCircle className="w-6 h-6 text-[#7a1f2b]" /> :
                 (application.status as string) === 'rejected' ? <AlertCircle className="w-6 h-6 text-red-400" /> :
                 <Clock className="w-6 h-6 text-amber-400" />}
              </div>
              <div className="text-center">
                <p className="font-semibold text-[#211d1a]">
                  {application.status === 'approved' ? 'Ellenőrzött vállalkozás' :
                   (application.status as string) === 'rejected' ? 'Kérelem elutasítva' : 'Kérelem elbírálás alatt'}
                </p>
                <p className="text-[#6b5f52] text-sm mt-1">
                  {application.status === 'approved' ? 'Vállalkozásod "Ellenőrzött" jelzést kapott.' :
                   (application.status as string) === 'rejected' ? 'A kérelem nem felelt meg a feltételeknek.' :
                   'A kérelem állapota ezen az oldalon követhető.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {application?.status === 'rejected' && (
                <p role="status" className="piac-card rounded-2xl p-4 text-sm text-[#b42318]">A korábbi ellenőrzési kérelmed elutasítva. Új bemutatkozással újra kérheted.</p>
              )}
              <VerificationRequest onSubmit={handleApply} businessType={myBusiness.business_type} />
            </div>
          )}
        </div>
      )}

      {!myBusiness && !isApproved && (
        <div className="space-y-4">
          <div className="piac-card rounded-3xl p-6 space-y-3">
            <h2 className="font-semibold text-[#211d1a] flex items-center gap-2"><Briefcase className="w-5 h-5 text-[#7a1f2b]" />Vállalkozói jogosultság kérése</h2>
            <p className="text-[#6b5f52] text-sm leading-relaxed">Vállalkozásként/szakemberként csak jóváhagyott jogosultsággal jelenhetsz meg. A jóváhagyás után készítheted el a részletes vállalkozói profilod: szolgáltatások árakkal, referencia galéria, nyitvatartás, weboldal és értékelések.</p>
            <p className="text-[#6b5f52] text-sm leading-relaxed">Termelő vagy? Az külön jog és külön profil termékekkel, kosárral és rendeléssel — azt a Termelők oldalon kérheted. Aki mindkettő, mindkét jogot külön megkaphatja.</p>
            {application?.status === 'pending' && <p role="status" className="rounded-2xl bg-amber-500/10 border border-amber-500/20 p-4 text-sm">Kérelmed elbírálás alatt van. Amint jóváhagyjuk, itt tudod létrehozni a profilod.</p>}
            {application?.status === 'rejected' && <p role="status" className="rounded-2xl bg-red-500/10 border border-red-500/20 p-4 text-sm text-[#b42318]">Korábbi kérelmed elutasítva. Új bemutatkozással újra kérheted.</p>}
          </div>
          {application?.status !== 'pending' && <VerificationRequest onSubmit={handleApply} businessType={form.businessType} />}
        </div>
      )}

      {/* ── Info / edit form ── */}
      {(myBusiness || isApproved) && (!myBusiness || activeTab === 'info') && (
        <form onSubmit={handleSave} className="space-y-5">
          {/* Business type — szerkesztéskor is módosítható, ha rossz típus került be */}
          {(
            <div className="piac-card rounded-3xl p-5 space-y-3">
              <h2 className="font-semibold text-[#211d1a] text-sm">Vállalkozás típusa *</h2>
              <p className="text-xs leading-relaxed text-[#6b5f52]">Nem tudod, melyik illik rád? Kerti munka, takarítás, javítás: <strong>Szolgáltató</strong> vagy <strong>Helyi szakember</strong>. <strong>Helyi bolt</strong> csak akkor, ha saját üzleted van, ahol vásárolni lehet.{myBusiness ? ' Ha korábban rossz típus került be, itt átállíthatod, mentéskor frissül.' : ''}</p>
              {form.businessType === 'producer' && <p className="text-xs leading-relaxed text-[#6b5f52]">Jelenlegi típusod: Kistermelő. Ha szolgáltatást is vállalsz, válassz mellé vállalkozó típust, vagy hagyd így.</p>}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {ALL_TYPES.map((t) => {
                  const Icon = TYPE_ICONS[t];
                  const selected = form.businessType === t;
                  return (
                    <button type="button" key={t} aria-pressed={selected} onClick={() => setForm({ ...form, businessType: t })}
                      className={`flex min-h-[44px] flex-col items-start gap-2 p-3 rounded-2xl border text-left transition-all ${selected ? 'border-[#7a1f2b]/60 bg-[#7a1f2b]/10 text-[#211d1a]' : 'border-transparent piac-bubble text-[#6b5f52] hover:text-[#211d1a]'}`}>
                      <Icon className={`w-5 h-5 ${selected ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`} />
                      <div>
                        <p className="text-xs font-semibold">{BUSINESS_TYPE_LABELS[t]}</p>
                        <p className={`text-[10px] leading-snug mt-0.5 ${selected ? 'text-[#4a4239]' : 'text-[#5c5145]'}`}>{TYPE_DESCRIPTIONS[t]}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Basic info */}
          <div className="piac-card rounded-3xl p-5 space-y-4">
            <h2 className="font-semibold text-[#211d1a] text-sm">Alapadatok</h2>
            <div>
              <label className="block text-xs text-[#6b5f52] mb-1.5">Vállalkozás neve *</label>
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={100}
                placeholder="pl. Kovács Kertészet"
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs text-[#6b5f52] mb-1.5">Rövid bemutatkozó mondat</label>
              <input type="text" value={form.tagline} onChange={(e) => setForm({ ...form, tagline: e.target.value })} maxLength={120}
                placeholder="pl. Friss zöldségek egyenesen a kertből"
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs text-[#6b5f52] mb-1.5">Bemutatkozó szöveg</label>
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={4} maxLength={1000}
                placeholder="Mesélj rólad és vállalkozásodról…"
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm resize-none" />
            </div>
            <div>
              <label className="block text-xs text-[#6b5f52] mb-1.5">Kategóriák / szakterületek</label>
              <TagInput
                tags={form.categories}
                onChange={(cats) => setForm({ ...form, categories: cats })}
                input={pendingCategory}
                onInputChange={setPendingCategory}
                placeholder="pl. Paradicsom, Ékszer, Webfejlesztés — Enter-rel add hozzá"
              />
            </div>
          </div>

          {/* Images */}
          <div className="piac-card rounded-3xl p-5 space-y-4">
            <h2 className="font-semibold text-[#211d1a] text-sm">Képek</h2>
            <div className="grid grid-cols-2 gap-4">
              <ImageUploader
                label="Logó / Profilkép"
                value={myBusiness?.logo_url || null}
                onFile={(file) => { setLogoFile(file); setLogoCleared(false); }}
                onClear={() => { setLogoFile(null); setLogoCleared(true); }}
              />
              <ImageUploader
                label="Borítókép"
                value={myBusiness?.cover_url || null}
                onFile={(file) => { setCoverFile(file); setCoverCleared(false); }}
                onClear={() => { setCoverFile(null); setCoverCleared(true); }}
              />
            </div>
          </div>

          {/* Location */}
          <div className="piac-card rounded-3xl p-5 space-y-4">
            <h2 className="font-semibold text-[#211d1a] text-sm">Helyszín</h2>
            <select value={form.county} onChange={(e) => setForm({ ...form, county: e.target.value })}
              className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none">
              <option value="">Válassz megyét (opcionális)</option>
              {HUNGARIAN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className="relative">
              <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input type="text" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} maxLength={100}
                placeholder="Város, utca (opcionális)"
                className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
            <div>
              <label className="block text-xs text-[#6b5f52] mb-1.5">Kiszállási terület</label>
              <input type="text" value={form.serviceArea} onChange={(e) => setForm({ ...form, serviceArea: e.target.value })} maxLength={300}
                placeholder="pl. Esztergom, Dorog, Kesztölc és 20 km körzet"
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
          </div>

          {/* Contact */}
          <div className="piac-card rounded-3xl p-5 space-y-4">
            <h2 className="font-semibold text-[#211d1a] text-sm">Elérhetőségek</h2>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input type="tel" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} maxLength={30}
                placeholder="+36 30 123 4567"
                className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
            <div className="relative">
              <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} maxLength={100}
                placeholder="email@pelda.hu"
                className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
            <div className="relative">
              <Globe className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
              <input type="text" inputMode="url" autoComplete="url" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} maxLength={200}
                placeholder="https://weboldalam.hu (opcionális)"
                className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
          </div>

          {/* Services with prices */}
          <div className="piac-card rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between"><h2 className="font-semibold text-[#211d1a] text-sm">Szolgáltatások és árak</h2>
            <button type="button" onClick={() => setForm({ ...form, services: [...form.services, { name:'', description:'', price:null, price_note:'' }] })} className="piac-pill min-h-[44px] px-3 py-1.5 rounded-xl text-xs text-[#211d1a]">+ Szolgáltatás</button></div>
            {form.services.length === 0 && <p className="text-xs text-[#5c5145]">Add meg, mit vállalsz és mennyiért — ez fogja meg a vevőt.</p>}
            {form.services.map((s, i) => (
              <div key={i} className="space-y-2 rounded-2xl piac-bubble p-3">
                <div className="flex gap-2">
                  <input value={s.name} maxLength={80} placeholder="Szolgáltatás neve" aria-label="Szolgáltatás neve" onChange={(e)=>{const v=[...form.services];v[i]={...s,name:e.target.value};setForm({...form,services:v});}} className="flex-1 min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
                  <button type="button" aria-label="Szolgáltatás törlése" onClick={()=>setForm({...form,services:form.services.filter((_,j)=>j!==i)})} className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-[#6b5f52] hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                </div>
                <input value={s.description} maxLength={200} placeholder="Rövid leírás" aria-label="Szolgáltatás leírása" onChange={(e)=>{const v=[...form.services];v[i]={...s,description:e.target.value};setForm({...form,services:v});}} className="w-full min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
                <div className="grid grid-cols-2 gap-2">
                  <input type="number" min="0" value={s.price ?? ''} placeholder="Ár (Ft)" aria-label="Ár forintban" onChange={(e)=>{const v=[...form.services];v[i]={...s,price:e.target.value?Number(e.target.value):null};setForm({...form,services:v});}} className="min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
                  <input value={s.price_note} maxLength={60} placeholder="pl. /alkalom, -tól" aria-label="Ár megjegyzés" onChange={(e)=>{const v=[...form.services];v[i]={...s,price_note:e.target.value};setForm({...form,services:v});}} className="min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
                </div>
              </div>
            ))}
          </div>

          {/* References */}
          <div className="piac-card rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between"><h2 className="font-semibold text-[#211d1a] text-sm">Referenciák — korábbi munkáid</h2>
            <button type="button" onClick={() => setForm({ ...form, references: [...form.references, { _id: newReferenceId(), title:'', description:'', image_url:'', year:'' }] })} className="piac-pill min-h-[44px] px-3 py-1.5 rounded-xl text-xs text-[#211d1a]">+ Referencia</button></div>
            {form.references.length === 0 && <p className="text-xs text-[#5c5145]">Képpel és leírással mutasd meg, mit csináltál már — ez épít bizalmat.</p>}
            {form.references.map((r, i) => (
              <div key={r._id} className="space-y-2 rounded-2xl piac-bubble p-3">
                <div className="flex gap-2">
                  <input value={r.title} maxLength={100} placeholder="Munka címe" aria-label="Referencia címe" onChange={(e)=>{const v=[...form.references];v[i]={...r,title:e.target.value};setForm({...form,references:v});}} className="flex-1 min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
                  <input value={r.year} maxLength={10} placeholder="Év" aria-label="Referencia éve" onChange={(e)=>{const v=[...form.references];v[i]={...r,year:e.target.value};setForm({...form,references:v});}} className="w-20 min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
                  <button type="button" aria-label="Referencia törlése" onClick={()=>{
                    setForm({...form,references:form.references.filter((ref)=>ref._id!==r._id)});
                    setRefFiles((prev)=>{ const next={...prev}; delete next[r._id]; return next; });
                  }} className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-[#6b5f52] hover:text-red-400"><Trash2 className="w-4 h-4" /></button>
                </div>
                <textarea value={r.description} rows={2} maxLength={400} placeholder="Mit csináltál, hol, kinek?" aria-label="Referencia leírása" onChange={(e)=>{const v=[...form.references];v[i]={...r,description:e.target.value};setForm({...form,references:v});}} className="w-full min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none" />
                {r.image_url && <img src={r.image_url} alt="" className="h-28 w-full rounded-xl object-cover" />}
                <label className="flex min-h-[44px] items-center gap-2 text-xs text-[#6b5f52] cursor-pointer"><Camera className="w-4 h-4 flex-shrink-0" /><span className="break-all">{refFiles[r._id] ? refFiles[r._id].name : 'Referencia kép feltöltése'}</span><input type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={(e)=>{
                  const f=e.target.files?.[0]; e.target.value='';
                  if(!f) return;
                  const fileError=validateImageFile(f);
                  if(fileError){ showToast('error','A kép nem tölthető fel',fileError); return; }
                  setRefFiles((prev)=>({...prev,[r._id]:f}));
                }} /></label>
              </div>
            ))}
          </div>

          {/* Opening hours */}
          <div className="piac-card rounded-3xl p-5 space-y-3">
            <h2 className="font-semibold text-[#211d1a] text-sm flex items-center gap-2"><Clock className="w-4 h-4 text-[#7a1f2b]" />Nyitvatartás</h2>
            {DAYS.map((day) => (
              <div key={day} className="flex items-center gap-3">
                <span className="w-24 text-sm text-[#6b5f52]">{day}</span>
                <input value={form.openingHours[day] || ''} maxLength={40} placeholder="pl. 8:00–17:00 vagy Zárva" aria-label={`${day} nyitvatartás`} onChange={(e)=>setForm({...form,openingHours:{...form.openingHours,[day]:e.target.value}})} className="flex-1 min-h-[44px] px-3 py-2.5 piac-input rounded-xl text-sm text-[#211d1a] placeholder-[#8a7a68] focus:outline-none" />
              </div>
            ))}
          </div>

          {/* Availability toggle */}
          <div className="piac-card rounded-3xl p-5">
            <label className="flex min-h-[44px] items-center gap-3 cursor-pointer select-none">
              <div role="switch" aria-checked={form.isAvailableToday} aria-label="Elérhetőnek jelölve" tabIndex={0} onClick={() => setForm({ ...form, isAvailableToday: !form.isAvailableToday })} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setForm({ ...form, isAvailableToday: !form.isAvailableToday }); } }}
                className={`w-11 h-6 rounded-full transition-all relative flex-shrink-0 ${form.isAvailableToday ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}>
                <span className={`absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all ${form.isAvailableToday ? 'left-6' : 'left-1'}`} />
              </div>
              <div>
                <p className="text-sm text-[#211d1a] flex items-center gap-1.5 font-medium">
                  <Zap className="w-4 h-4 text-[#7a1f2b]" />Elérhetőnek jelölve
                </p>
                <p className="text-xs text-[#5c5145] mt-0.5">Addig látszik, amíg ki nem kapcsolod — nem jár le magától. Kapcsold ki, ha már nem vagy elérhető.</p>
              </div>
            </label>
            <div className="mt-4">
              <label className="block text-xs text-[#6b5f52] mb-1.5">Elérhetőség megjegyzés</label>
              <input type="text" value={form.availabilityNote} onChange={(e) => setForm({ ...form, availabilityNote: e.target.value })} maxLength={300}
                placeholder="pl. Ma 17 óráig elérhető, sürgős munkát is vállalok"
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
            </div>
          </div>

          <div className="flex gap-3">
            <button type="submit" disabled={saving || loadError || form.name.trim().length < 2}
              className="flex-1 py-4 piac-pill-active text-white font-semibold rounded-2xl transition-all hover:scale-[1.01] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
              <Save className="w-5 h-5" />{saving ? 'Mentés…' : myBusiness ? 'Változások mentése' : 'Vállalkozás létrehozása'}
            </button>
            <button type="button" onClick={() => navigate('/helyi-vallalkozasok')}
              className="px-6 py-4 piac-pill text-[#6b5f52] font-medium rounded-2xl hover:text-[#211d1a] transition-colors">
              Mégse
            </button>
          </div>
          {myBusiness && (
            <button type="button" onClick={handleDeleteBusiness} disabled={saving}
              className="w-full min-h-[44px] py-3 rounded-2xl font-medium text-sm text-[#b42318] bg-red-500/10 hover:bg-red-500/15 border border-red-500/20 disabled:opacity-50 flex items-center justify-center gap-2">
              <Trash2 className="w-4 h-4" /> Vállalkozás profiljának törlése
            </button>
          )}
        </form>
      )}
      {confirmModal}
    </div>
  );
}

// ── Verification request sub-component ───────────────────────────────────────

function VerificationRequest({ onSubmit, businessType }: { onSubmit: (msg: string, type: BusinessType) => void; businessType: BusinessType }) {
  const [message, setMessage] = useState('');
  const [type, setType] = useState<BusinessType>(businessType === 'producer' ? 'service' : businessType);
  const [sending, setSending] = useState(false);

  async function handle(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 10 || sending) return;
    setSending(true);
    try {
      await onSubmit(message, type);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="piac-card rounded-3xl p-6 space-y-4">
      <h2 className="font-semibold text-[#211d1a] flex items-center gap-2">
        <CheckCircle className="w-5 h-5 text-[#7a1f2b]" />Vállalkozói jogosultság kérése
      </h2>
      <p className="text-[#6b5f52] text-sm leading-relaxed">
        A kérelmet a PiacPro tulajdonosa/adminja bírálja el. Jóváhagyás után hozhatod létre a vállalkozói profilod szolgáltatásokkal, referenciákkal és nyitvatartással.
      </p>
      <form onSubmit={handle} className="space-y-3">
        <div>
          <p className="block text-xs text-[#6b5f52] mb-1.5">Milyen vállalkozásként jelensz meg? *</p>
          <p className="text-xs leading-relaxed text-[#6b5f52] mb-2">Kerti munka, takarítás, javítás: Szolgáltató vagy Helyi szakember. Helyi bolt csak saját üzlet esetén.</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ALL_TYPES.map((t) => {
              const Icon = TYPE_ICONS[t];
              const selected = type === t;
              return (
                <button type="button" key={t} aria-pressed={selected} onClick={() => setType(t)}
                  className={`flex min-h-[44px] flex-col items-start gap-2 p-3 rounded-2xl border text-left transition-all ${selected ? 'border-[#7a1f2b]/60 bg-[#7a1f2b]/10 text-[#211d1a]' : 'border-transparent piac-bubble text-[#6b5f52] hover:text-[#211d1a]'}`}>
                  <Icon className={`w-5 h-5 ${selected ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`} />
                  <div>
                    <p className="text-xs font-semibold">{BUSINESS_TYPE_LABELS[t]}</p>
                    <p className="text-[10px] leading-snug mt-0.5 text-[#5c5145]">{TYPE_DESCRIPTIONS[t]}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Mutatkozz be röviden *</label>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} maxLength={500}
            placeholder="Mi a vállalkozásod/szakmád, hol dolgozol, mit vállalsz?…"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm resize-none" />
        </div>
        <button type="submit" disabled={message.trim().length < 10 || sending}
          className="w-full min-h-[44px] py-3 piac-pill-active text-white rounded-xl font-medium text-sm disabled:opacity-40 disabled:cursor-not-allowed">
          {sending ? 'Küldés…' : 'Kérelem beküldése'}
        </button>
      </form>
    </div>
  );
}
