import { useEffect, useRef, useState } from 'react';
import { useConfirm } from '../components/ConfirmModal';
import { PRODUCER_CATEGORIES } from '../lib/categoryTree';
import { supabase } from '../lib/supabase';
import { meaningfulTextError } from '../lib/meaningfulText';
import { useRouter } from '../lib/router';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import type { ProducerApplication } from '../lib/types';
import PiacLogo from '../components/PiacLogo';
import { roundCoordinate } from '../lib/coordinates';
import { describeProducerAdminError, producerDeleteSummary, producerImagePaths, type ProducerDeleteResult } from '../lib/producerAdmin';
import { Leaf, CheckCircle2, Clock, XCircle, ChevronLeft, Sprout, Save, ToggleLeft, ToggleRight, Trash2 } from 'lucide-react';


export default function ProducerSetupPage() {
  const { askConfirm, confirmModal } = useConfirm();
  const { navigate } = useRouter();
  const { user, profile, refreshProfile, loading: authLoading } = useAuth();
  const { showToast } = useNotification();

  const [application, setApplication] = useState<ProducerApplication | null>(null);
  const [hasProducer, setHasProducer] = useState(false);
  const [producerId, setProducerId] = useState<string | null>(null);
  const [loadingState, setLoadingState] = useState(true);
  const [checkError, setCheckError] = useState(false);

  // Application form
  const [appMessage, setAppMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Producer setup form
  const [form, setForm] = useState({
    name: '',
    bio: '',
    location: '',
    contact_phone: '',
    contact_email: '',
    categories: [] as string[],
    is_available_today: false,
  });
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Mentett koordináta + a hozzá tartozó helyszínszöveg: ha a szöveget
  // átírják, a régi koordináta érvénytelen (mentéskor újra geokódolunk).
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({ lat: null, lng: null });
  const [coordsForLocation, setCoordsForLocation] = useState('');

  const userId = user?.id;
  const checkStatusRef = useRef<(uid?: string) => Promise<void>>(async () => undefined);
  useEffect(() => {
    setApplication(null); setHasProducer(false); setProducerId(null);
    setCoords({ lat: null, lng: null }); setCoordsForLocation(''); setAppMessage('');
    setForm({ name: '', bio: '', location: '', contact_phone: '', contact_email: '', categories: [], is_available_today: false });
    if (userId) void checkStatusRef.current(userId); else setLoadingState(false);
  }, [userId]);

  async function checkStatus(uid = user?.id) {
    if (!uid) return;
    setLoadingState(true);
    try {
    // Check existing application
    // limit(1): több kérelem/profil esetén a maybeSingle hibázna és az
    // oldal tévesen „nincs kérelem/profil” állapotot mutatna.
    const { data: appRows, error: appError } = await supabase
      .from('producer_applications')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(1);
    if (uid !== user?.id) return;
    setApplication((appRows?.[0] as ProducerApplication | undefined) ?? null);

    // Check existing producer profile
    const { data: prodRows, error: prodError } = await supabase
      .from('producers')
      .select('id, name, bio, location, lat, lng, contact_phone, contact_email, categories, is_available_today')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(1);
    if (uid !== user?.id) return;
    const prod = prodRows?.[0] ?? null;
    if (prod) {
      setHasProducer(true);
      setProducerId(prod.id);
      setForm({
        name: prod.name ?? '',
        bio: prod.bio ?? '',
        location: prod.location ?? '',
        contact_phone: prod.contact_phone ?? '',
        contact_email: prod.contact_email ?? '',
        categories: prod.categories ?? [],
        is_available_today: prod.is_available_today ?? false,
      });
      setCoords({ lat: prod.lat ?? null, lng: prod.lng ?? null });
      setCoordsForLocation((prod.location ?? '').trim());
    }
    setCheckError(Boolean(appError || prodError));
    } catch {
      if (uid === user?.id) setCheckError(true);
    }
    if (uid === user?.id) setLoadingState(false);
  }

  checkStatusRef.current = checkStatus;

  async function submitApplication() {
    if (checkError) { showToast('error', 'Hiba', 'Az állapot betöltése nem sikerült — próbáld újra a betöltést küldés előtt.'); return; }
    if (!user) { showToast('error', 'Bejelentkezés szükséges'); return; }
    if (submitting || application?.status === 'pending' || application?.status === 'approved') { showToast('error', 'Már van elbírálás alatt álló vagy jóváhagyott kérelmed.'); return; }
    if (appMessage.trim().length < 10 || appMessage.trim().length > 1000) { showToast('error', 'A bemutatkozás 10–1000 karakter legyen.'); return; }
    setSubmitting(true);
    let error: { message?: string } | null = null;
    try {
      ({ error } = await supabase.from('producer_applications').insert({ user_id: user!.id, message: appMessage.trim() }));
    } catch {
      error = { message: 'network' };
    }
    setSubmitting(false);
    if (error) { showToast('error', 'Hiba', 'Kérjük, próbáld újra pár perc múlva.'); return; }
    showToast('success', 'Kérelem elküldve!', 'A kérelem állapota ezen az oldalon követhető.');
    checkStatus();
  }

  // Településszintű geokódolás mentéskor, kerekített koordinátával,
  // hogy a termelő a közeli keresésben is megjelenjen. Hiba/nincs találat
  // esetén koordináta nélkül mentünk (nem régi, hamis ponttal).
  async function geocodeLocation(location: string): Promise<{ lat: number | null; lng: number | null }> {
    const q = location.trim();
    if (!q) return { lat: null, lng: null };
    if (q === coordsForLocation && coords.lat != null && coords.lng != null) return coords;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q + ', Magyarország')}&countrycodes=hu`,
        { headers: { 'Accept-Language': 'hu' }, signal: controller.signal },
      );
      clearTimeout(timer);
      const data = await res.json();
      const hit = Array.isArray(data) ? data[0] : null;
      if (!hit) return { lat: null, lng: null };
      return { lat: roundCoordinate(parseFloat(hit.lat)), lng: roundCoordinate(parseFloat(hit.lon)) };
    } catch {
      return { lat: null, lng: null };
    }
  }

  async function saveProducerProfile() {
    if (checkError) { showToast('error', 'Hiba', 'Az állapot betöltése nem sikerült — próbáld újra a betöltést mentés előtt.'); return; }
    if (!user) { showToast('error', 'Bejelentkezés szükséges'); return; }
    const approved = (profile?.id === user.id && profile?.is_producer_approved) || application?.status === 'approved';
    if (!hasProducer && !approved) { showToast('error', 'Termelői profil csak jóváhagyott kérelem után hozható létre.'); return; }
    if (saving) return;
    const bioError = meaningfulTextError(form.bio); if (bioError) { showToast('error', bioError); return; }
    if (form.name.trim().length < 2) { showToast('error', 'Add meg a termelő nevét'); return; }
    if (form.contact_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contact_email.trim())) { showToast('error', 'Adj meg érvényes e-mail-címet, vagy hagyd üresen.'); return; }
    setSaving(true);
    try {
    const resolvedCoords = await geocodeLocation(form.location);
    if (hasProducer && producerId) {
      const { data: updated, error } = await supabase.from('producers').update({
        name: form.name.trim(),
        bio: form.bio.trim(),
        location: form.location.trim(),
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        contact_phone: form.contact_phone.trim() || null,
        contact_email: form.contact_email.trim() || null,
        categories: form.categories,
        is_available_today: form.is_available_today,
      }).eq('id', producerId).eq('user_id', user!.id).select('id');
      setSaving(false);
      if (error || !updated?.length) { showToast('error', 'Hiba', 'A mentés nem történt meg: a profil nem található vagy nem a tiéd.'); return; }
      showToast('success', 'Profil frissítve');
      navigate(`/producers/${producerId}`);
    } else {
      const { data, error } = await supabase.from('producers').insert({
        user_id: user!.id,
        name: form.name.trim(),
        bio: form.bio.trim(),
        location: form.location.trim(),
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        contact_phone: form.contact_phone.trim() || null,
        contact_email: form.contact_email.trim() || null,
        categories: form.categories,
        is_available_today: form.is_available_today,
      }).select('id').maybeSingle();
      setSaving(false);
      if (error || !data) { showToast('error', 'Hiba', 'A termelői profil nem jött létre. Kérjük, próbáld újra pár perc múlva.'); return; }
      showToast('success', 'Termelői profil létrehozva!');
      navigate(`/producers/${data.id}`);
    }
    } catch {
      setSaving(false);
      showToast('error', 'Hiba', 'A mentés most nem sikerült. Ellenőrizd a kapcsolatot, és próbáld újra.');
    }
  }

  async function deleteProducer() {
    if (!producerId || !user || deleting) return;
    askConfirm({ title: 'Termelői profil törlése', description: 'Biztosan törlöd a termelői profilodat, termékeidet és képeidet? Ez visszavonhatatlan. A rendelési előzmény anonimizálva megmarad.', confirmLabel: 'Igen, törlöm', danger: true, onConfirm: () => performDeleteProducer() });
  }
  async function performDeleteProducer() {
    if (!producerId || !user || deleting) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase.rpc('delete_own_producer', { p_producer_id: producerId });
      if (error) {
        showToast('error', 'Termelői profil törlése sikertelen', describeProducerAdminError(error, 'törlés'));
        return;
      }
      const result = (data || null) as ProducerDeleteResult | null;
      const imagePaths = producerImagePaths(result?.image_urls || []);
      const imageError = imagePaths.length > 0
        ? (await supabase.storage.from('producer-images').remove(imagePaths)).error
        : null;
      await refreshProfile();
      if (imageError) {
        showToast('error', 'Profil törölve, képtakarítás sikertelen',
          `${producerDeleteSummary(result)} ${imagePaths.length} képfájl maradt: ${imageError.message || 'ismeretlen tárolási hiba'}`);
      } else {
        showToast('success', 'Termelői profil törölve', producerDeleteSummary(result));
      }
      navigate('/producers');
    } catch {
      showToast('error', 'Termelői profil törlése sikertelen', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
    } finally {
      setDeleting(false);
    }
  }

  function toggleCategory(key: string) {
    setForm((f) => ({
      ...f,
      categories: f.categories.includes(key) ? f.categories.filter((c) => c !== key) : [...f.categories, key],
    }));
  }

  if (authLoading) return <div role="status" className="py-20 text-center text-[#6b5f52]">Betöltés…</div>;
  if (!user) {
    return (
      <div className="max-w-lg mx-auto piac-card rounded-3xl p-6 sm:p-10 text-center space-y-4">
        <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
        <p className="font-serif text-2xl text-[#211d1a]">Termelői jelentkezés</p><p className="text-[#6b5f52] text-sm">A jelentkezéshez jelentkezz be, vagy hozz létre fiókot — utána rövid bemutatkozással kérheted a termelői profilt.</p>
        <div className="flex flex-wrap justify-center gap-2"><button type="button" onClick={() => navigate('/login?next=/producers/apply')} className="min-h-[44px] px-5 py-2.5 bg-[#7a1f2b] text-white rounded-full text-sm font-semibold">Bejelentkezés</button><button onClick={() => navigate('/register')} className="min-h-[44px] px-5 py-2.5 piac-pill rounded-full text-sm font-semibold">Regisztráció</button></div>
      </div>
    );
  }

  if (loadingState) {
    return <div role="status" aria-label="Termelői állapot betöltése" className="max-w-lg mx-auto piac-card rounded-3xl h-64 animate-pulse" />;
  }

  const isApproved = (profile?.id === user.id && profile?.is_producer_approved) || application?.status === 'approved';

  return (
    <div className="max-w-lg mx-auto space-y-6">
      {checkError && (
        <div role="alert" className="piac-card rounded-2xl p-4 text-sm">
          <p className="font-medium">Az állapot betöltése nem sikerült.</p>
          <button type="button" onClick={() => checkStatus()} className="mt-2 min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
        </div>
      )}
      <button type="button" onClick={() => navigate('/producers')} className="flex min-h-[44px] items-center gap-1.5 px-2 -ml-2 text-[#6b5f52] hover:text-[#211d1a] text-sm transition-colors">
        <ChevronLeft className="w-4 h-4" /> Vissza a termelőkhöz
      </button>

      <div className="piac-dark-hero text-center space-y-1">
        <div className="flex items-center justify-center gap-2 mb-2">
          <Leaf className="w-7 h-7 text-[#7a1f2b]" />
          <h1 className="text-3xl font-bold" style={{fontFamily:"Georgia, 'Times New Roman', serif"}}>Termelői profil</h1>
        </div>
        <p className="text-[#6b5f52] text-sm">Regisztrálj kistermelőként és érd el a helyi vásárlókat</p>
      </div>

      <fieldset disabled={checkError} className="space-y-6 min-w-0 border-0 p-0 m-0">
      {/* Already has producer profile */}
      {hasProducer && (
        <div className="piac-card rounded-2xl p-4 border border-[#7a1f2b]/20 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-[#7a1f2b] flex-shrink-0" />
          <div>
            <p className="text-sm font-medium text-[#211d1a]">Aktív termelői profilod van</p>
            <p className="text-xs text-[#6b5f52]">Szerkesztheted az adatokat lentebb, vagy megnyithatod a profiloldalad.</p>
          </div>
          <button type="button" onClick={() => navigate(`/producers/${producerId}`)} className="ml-auto min-h-[44px] text-xs px-3 py-1.5 piac-bubble text-white hover:text-[#5f1620] rounded-xl transition-colors flex-shrink-0">
            Termelő megnyitása
          </button>
        </div>
      )}

      {/* Jóváhagyva, de profil még nincs: a jóváhagyás csak jogosultság,
          a következő lépés az alábbi űrlap kitöltése és mentése. */}
      {isApproved && !hasProducer && (
        <div role="status" className="piac-card rounded-2xl p-4 border border-[#7a1f2b]/20 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-[#7a1f2b] flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-[#211d1a]">Kérelmed jóváhagyva — már csak a profil létrehozása van hátra</p>
            <p className="text-xs text-[#6b5f52] mt-0.5">A jóváhagyás önmagában még nem hoz létre termelői profilt. Töltsd ki az alábbi űrlapot, és nyomd meg a „Profil létrehozása” gombot — a profilod csak mentés után jelenik meg a Termelők listájában, és utána tudsz terméket feltölteni.</p>
          </div>
        </div>
      )}

      {/* Application status — only if not yet approved and no producer profile */}
      {!isApproved && !hasProducer && (
        <div className="piac-card rounded-3xl p-6 space-y-5">
          <div>
            <h2 className="font-bold text-[#211d1a] mb-1">Termelői jog igénylése</h2>
            <p className="text-[#6b5f52] text-sm">Termelői profil létrehozásához adminisztrátori jóváhagyás szükséges. Küldj egy rövid bemutatkozást; a kérelem állapota ezen az oldalon követhető.</p>
          </div>

          {application ? (
            <div className={`rounded-2xl p-4 border flex items-start gap-3 ${
              application.status === 'pending' ? 'bg-amber-500/10 border-amber-500/20' :
              application.status === 'rejected' ? 'bg-red-500/10 border-red-500/20' :
              'bg-[#7a1f2b]/10 border-[#7a1f2b]/20'
            }`}>
              {application.status === 'pending' && <Clock className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />}
              {application.status === 'rejected' && <XCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />}
              {application.status === 'approved' && <CheckCircle2 className="w-5 h-5 text-[#7a1f2b] flex-shrink-0 mt-0.5" />}
              <div>
                <p className="text-sm font-medium text-[#211d1a]">
                  {application.status === 'pending' && 'Kérelem elbírálás alatt'}
                  {application.status === 'rejected' && 'Kérelem elutasítva'}
                  {application.status === 'approved' && 'Kérelem jóváhagyva!'}
                </p>
                <p className="text-xs text-[#6b5f52] mt-0.5">
                  {application.status === 'pending' && 'A kérelmed elbírálásra vár.'}
                  {application.status === 'rejected' && 'Sajnos a kérelmed nem lett jóváhagyva. Új kérelem jelenleg nem adható be az alkalmazásban; felülvizsgálatot a „Hiba vagy ötlet?” gombbal kérhetsz.'}
                  {application.status === 'approved' && 'Már létrehozhatod a termelői profilodat!'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <label htmlFor="producer-application" className="block text-sm font-medium">Rövid bemutatkozás</label>
              <textarea
                id="producer-application"
                value={appMessage}
                onChange={(e) => setAppMessage(e.target.value)}
                placeholder="Mutatkozz be röviden: milyen termékeket árulsz, hol gazdálkodsz, mióta termelő vagy…"
                rows={4} maxLength={1000}
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none resize-none"
              />
              <p className="text-xs text-[#5c5145]">{appMessage.trim().length}/1000 karakter{appMessage.trim().length < 10 ? ` — még legalább ${10 - appMessage.trim().length} karakter kell` : ''}</p>
              <button
                onClick={submitApplication}
                disabled={submitting}
                className="w-full min-h-[44px] py-3 piac-pill-active text-white rounded-xl font-medium text-sm hover:scale-[1.02] transition-all disabled:opacity-50"
              >
                {submitting ? 'Küldés…' : 'Kérelem elküldése'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Producer profile form — show if approved OR already has profile */}
      {(isApproved || hasProducer) && (
        <div className="piac-card rounded-3xl p-6 space-y-5">
          <h2 className="font-bold text-[#211d1a]">{hasProducer ? 'Profil szerkesztése' : 'Termelői profil létrehozása'}</h2>

          <div className="space-y-3">
            <label htmlFor="producer-name" className="block text-sm font-medium">Termelő neve</label>
            <input
              id="producer-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Termelő neve (pl. Kovács Méhészet)"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none"
            />
            <label htmlFor="producer-bio" className="block text-sm font-medium">Rövid bemutatkozás</label>
            <textarea
              id="producer-bio"
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              placeholder="Rövid bemutatkozás — gazdaságod, termelési módszerek, specialitások…"
              rows={3} maxLength={1000}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none resize-none"
            />
            <p className="text-xs text-[#5c5145]">{form.bio.length}/1000 karakter</p>
            <label htmlFor="producer-location" className="block text-sm font-medium">Helyszín</label>
            <input
              id="producer-location"
              value={form.location}
              onChange={(e) => setForm({ ...form, location: e.target.value })}
              placeholder="Helyszín (pl. Eger, Heves megye)"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none"
            />
            <p className="text-xs text-[#5c5145]">Mentéskor településszintű, kerekített koordinátát rögzítünk, hogy a közeli keresésben is megjelenj. Pontos címet nem tárolunk.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                id="producer-phone" type="tel" autoComplete="tel" aria-label="Telefon (nem kötelező)"
                value={form.contact_phone}
                onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                placeholder="Telefon (opcionális)"
                className="px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none"
              />
              <input
                id="producer-email" type="email" autoComplete="email" aria-label="E-mail (nem kötelező)"
                value={form.contact_email}
                onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
                placeholder="E-mail (opcionális)"
                className="px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] text-sm focus:outline-none"
              />
            </div>
          </div>

          {/* Categories */}
          <div>
            <p className="text-sm text-[#6b5f52] mb-2">Termékkategóriák</p>
            <div className="flex flex-wrap gap-2">
              {PRODUCER_CATEGORIES.map(({ key, label }) => { const Icon = Sprout; return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={form.categories.includes(key)} onClick={() => toggleCategory(key)}
                  className={`flex min-h-[44px] items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium transition-all ${
                    form.categories.includes(key) ? 'piac-pill-active text-white' : 'piac-bubble text-[#6b5f52] hover:text-[#211d1a]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              );})}
            </div>
          </div>

          {/* Available today toggle */}
          <button
            type="button" aria-label="Elérhetőnek jelölöm magam" aria-pressed={form.is_available_today}
            onClick={() => setForm({ ...form, is_available_today: !form.is_available_today })}
            className="flex min-h-[44px] w-full items-center gap-3 text-left"
          >
            <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-[#6b5f52]">
              {form.is_available_today
                ? <ToggleRight className="w-6 h-6 text-[#7a1f2b]" />
                : <ToggleLeft className="w-6 h-6" />
              }
            </span>
            <span>
              <span className="block text-sm text-[#211d1a] font-medium">Elérhetőnek jelölve</span>
              <span className="block text-xs text-[#5c5145]">Jelöld be, ha személyesen vagy átvételre elérhető vagy. Nem jár le magától — kapcsold ki, ha már nem igaz.</span>
            </span>
          </button>

          <button
            onClick={saveProducerProfile}
            disabled={saving}
            className="w-full min-h-[44px] py-3 piac-pill-active text-white rounded-xl font-medium text-sm hover:scale-[1.02] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Mentés…' : hasProducer ? 'Változtatások mentése' : 'Profil létrehozása'}
          </button>

          {hasProducer && (
            <button
              onClick={deleteProducer} disabled={deleting}
              className="w-full min-h-[44px] py-2.5 rounded-xl font-medium text-sm transition-all flex items-center justify-center gap-2 text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/15 border border-red-500/20 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              {deleting ? 'Törlés…' : 'Termelői profil törlése'}
            </button>
          )}
        </div>
      )}
      </fieldset>
      {confirmModal}
    </div>
  );
}
