import { useEffect, useState, useRef, useCallback } from 'react';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Job, JobSeekerAd, JobApplication, JobReview } from '../lib/types';
import { jobSuccessLabel, jobRatingLabel, canReviewJob, JOB_APPLICATION_STATUS_LABEL, JOB_SHIFT_OPTIONS, jobShiftLabel, normalizeJobShift, suspiciousJobReasons, jobExpiryLabel, jobExpiryFromNow, canEmployerTransition } from '../lib/jobApplications';
import { SETTLEMENTS, findSettlement, distanceKm } from '../lib/settlements';
import { formatRelativeTime, HUNGARIAN_COUNTIES, JOB_CATEGORIES, JOB_CATEGORY_GROUPS, jobCategoryGroupOf, jobCategoriesOfGroup } from '../lib/utils';
import {
  Briefcase, MapPin, PlusCircle, Building2, Clock,
  Wifi, ChevronRight, SlidersHorizontal, X, Banknote, Pencil,
  Trash2, Camera, Save, Phone, Mail, ArrowLeft, CheckCircle, AlertCircle,
  UserSearch, Send, User, GraduationCap, MessageCircle, Lock, Sparkles, TrendingUp, Flag, Star, Users, BadgeCheck, ShieldAlert, RefreshCw
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import { findOrCreateConversation, openConversationWithMessage, isRpcFallbackError } from '../lib/conversations';
import { CV_ACCEPT, formatFileSize, removeCv, uploadCv, validateCvFile } from '../lib/messageAttachments';
import { PIACPRO_FEELING_LINE } from '../lib/motto';
import Breadcrumb from '../components/navigation/Breadcrumb';
import FlowInfoBar from '../components/navigation/FlowInfoBar';
import ReportModal from '../components/ReportModal';
import PiacLogo from '../components/PiacLogo';
import ListSearchField from '../components/ui/ListSearchField';
import { IMAGE_ACCEPT, validateImageFile } from '../lib/uploadValidation';
import { prepareImageForUpload } from '../lib/imageUpload';
import { appendUniqueById, hasMorePages, ilikeOrFilter, pageRange, remainingCount } from '../lib/pagination';
import { JOB_POSTER_COLUMNS, SEEKER_USER_COLUMNS, jobColumns, seekerColumns } from '../lib/publicColumns';
import { runResilient, badColumnFromError, CORE_JOB_COLUMNS, CORE_PROFILE_COLUMNS, MINIMAL_JOB_COLUMNS, CORE_SEEKER_COLUMNS, MINIMAL_SEEKER_COLUMNS } from '../lib/resilientQuery';
import ShareButton from '../components/ShareButton';
import { initialUrlParams, useUrlFilterSync } from '../lib/urlFilters';
import { SEEKER_SKILL_OPTIONS, parseTagList, seekerAvailabilityLabel, seekerExpiryReminderDue, seekerFirstName, seekerSettlement, seekerSkillBadges } from '../lib/jobSeeker';
import ModalPortal from '../components/ModalPortal';
import ContentMap, { MapAccessButton } from '../components/ContentMap';
import PageArtwork from '../components/PageArtwork';
import { DEFAULT_ARTWORK, isLegacyZoneImage } from '../lib/defaultArtwork';
import { applyPublicJobCriteria, countPublicJobs, countPublicJobSeekers, isPublicJobRow } from '../lib/publicCounts';

const DEFAULT_JOB_CATEGORY = 'Egyéb';

// Szerveroldali lapozás mindkét listán (állásajánlatok + álláskeresők):
// oldalanként PAGE_SIZE sor + exact count, keresés/kategória/típus/
// távmunka szűrő szerveren. A személyre szabott rendezés csak a már
// betöltött oldal(ak)on belül rendez át kliensen (szűrő nélkül) — ez
// tudatos korlát, a teljes halmazt nem töltjük le miatta. A saját
// hirdetések és a kategória-egyezéses ajánlások külön, korlátozott
// lekérdezésből jönnek.
const PAGE_SIZE = 30;
const OWN_ADS_CAP = 100;
const MATCHED_CAP = 12;

type JobWriteError = { message?: string; code?: string } | null;
type JobInsertResult = { data: Record<string, unknown> | null; error: JobWriteError };
type JobUpdateResult = { data: Record<string, unknown>[] | null; error: JobWriteError };

/**
 * Állás/álláskereső írás sémafallbackkal, mezővesztés nélkül.
 * Korábban egyetlen hiányzó oszlopnál az egész extra csomag (műszak,
 * készségek, elérhetőség…) és a moderation_status is eldobódott, így a
 * függőnek szánt hirdetés moderáció nélkül, mezők nélkül mentődött.
 * Most csak a hibaüzenetben nevesített, valóban hiányzó oszlop esik ki,
 * a többi mező és a moderation_status megmarad; nem oszlophibánál
 * (check, RLS, hálózat) nincs csendes újrapróbálás, a hiba felszínre kerül.
 */
async function insertJobRow(table: 'jobs' | 'job_seeker_ads', payload: Record<string, unknown>): Promise<JobInsertResult> {
  const row = { ...payload };
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { data, error } = await supabase.from(table).insert(row).select('id').single();
    if (!error) return { data: { ...row, ...(data as Record<string, unknown>) }, error: null };
    const bad = badColumnFromError(error);
    if (!bad || !(bad in row)) return { data: null, error };
    delete row[bad];
  }
  return { data: null, error: { message: 'schema' } };
}

async function updateJobRow(
  table: 'jobs' | 'job_seeker_ads',
  payload: Record<string, unknown>,
  filters: Array<[string, string]>,
): Promise<JobUpdateResult> {
  const row = { ...payload };
  for (let attempt = 0; attempt < 12; attempt += 1) {
    let query = supabase.from(table).update(row);
    for (const [column, value] of filters) query = query.eq(column, value);
    const { data, error } = await query.select('id');
    if (!error) return { data: (data ?? []) as Record<string, unknown>[], error: null };
    const bad = badColumnFromError(error);
    if (!bad || !(bad in row)) return { data: null, error };
    delete row[bad];
  }
  return { data: null, error: { message: 'schema' } };
}

// ── Constants ────────────────────────────────────────────────────────────────

const JOB_TYPES: Record<string, { label: string; color: string }> = {
  teljes:     { label: 'Teljes munkaidő',      color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
  reszmunka:  { label: 'Részmunkaidő',         color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
  szabaduszo: { label: 'Szabadúszó',        color: 'text-[#8a5a00] bg-amber-500/10 border-amber-500/20' },
  gyakorlat:  { label: 'Szakmai gyakorlat', color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
  diak:       { label: 'Diákmunka',         color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
  nyugdijas:  { label: 'Nyugdíjas munka',   color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
};
const JOB_TYPE_LIST = [
  { value: 'teljes', label: 'Teljes munkaidő' },
  { value: 'reszmunka', label: 'Részmunkaidő' },
  { value: 'szabaduszo', label: 'Szabadúszó' },
  { value: 'gyakorlat', label: 'Szakmai gyakorlat' },
  { value: 'diak', label: 'Diákmunka' },
  { value: 'nyugdijas', label: 'Nyugdíjas munka' },
];

const EXPERIENCE_LIST = [
  { value: '', label: 'Nem megadott' },
  { value: 'no-exp', label: 'Tapasztalat nélkül' },
  { value: '1-2', label: '1–2 év' },
  { value: '3-5', label: '3–5 év' },
  { value: '5+', label: '5+ év' },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

function formatSalary(min: number | null, max: number | null, currency: string) {
  const lo = min && min > 0 ? min : null;
  const hi = max && max > 0 ? max : null;
  if (!lo && !hi) return null;
  const fmt = (n: number) => new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 0 }).format(n) + ' ' + currency;
  if (lo && hi) return `${fmt(lo)} – ${fmt(hi)}`;
  if (lo) return `${fmt(lo)}+`;
  return `legfeljebb ${fmt(hi!)}`;
}

function jobDistanceKm(location: string, centerName: string): number | null {
  if (!location || !centerName) return null;
  const center = findSettlement(centerName);
  const city = location.split(',')[0]?.trim() || '';
  const target = findSettlement(city);
  if (!center || !target) return null;
  const km = distanceKm(center, target);
  return Number.isFinite(km) ? Math.round(km) : null;
}

function VerifiedMark({ verified }: { verified?: boolean | null }) {
  if (!verified) return null;
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-semibold text-[#5f1620] bg-[#f3e7cf] border-[#e3d5bd]">
      <BadgeCheck className="w-3 h-3" />Ellenőrzött munkaadó
    </span>
  );
}

function JobMetaBadges({ shift, workHours, student, retired }: {
  shift?: string | null; workHours?: string | null;
  student?: boolean | null; retired?: boolean | null;
}) {
  const shiftLabel = jobShiftLabel(shift);
  if (!shiftLabel && !workHours && !student && !retired) return null;
  return (
    <>
      {shiftLabel && <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium text-[#6b5f52] piac-pill"><Clock className="w-3 h-3" />{shiftLabel}</span>}
      {workHours && <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium text-[#6b5f52] piac-pill">{workHours}</span>}
      {student && <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium text-[#6b5f52] piac-pill">Diáknak is jó</span>}
      {retired && <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium text-[#6b5f52] piac-pill">Nyugdíjasnak is jó</span>}
    </>
  );
}

function SuspiciousJobWarning({ text }: { text: string }) {
  const reasons = suspiciousJobReasons(text);
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 space-y-1">
      <p className="font-semibold flex items-center gap-2"><ShieldAlert className="w-4 h-4" />Biztonság</p>
      <p>Valódi munkaadó nem kér előrefizetést, regisztrációs díjat vagy kauciót a munkáért. Ilyet kérnek, ne utalj, jelentsd a hirdetést.</p>
      {reasons.length > 0 && <p className="font-medium">Figyelem: ez a hirdetés {reasons.join(', ')}. Légy óvatos, és jelentsd, ha gyanús.</p>}
    </div>
  );
}

function CompanyLogo({ src, name, size = 'md' }: { src?: string | null; name: string; size?: 'sm' | 'md' | 'lg' }) {
  const [err, setErr] = useState(false);
  const dims = { sm: 'w-9 h-9', md: 'w-11 h-11', lg: 'w-16 h-16' };
  const iconDims = { sm: 'w-4 h-4', md: 'w-5 h-5', lg: 'w-8 h-8' };
  const textDims = { sm: 'text-xs', md: 'text-sm', lg: 'text-lg' };
  if (src && !err) {
    return <img src={src} alt={name} onError={() => setErr(true)}
      className={`${dims[size]} object-cover rounded-xl flex-shrink-0`} />;
  }
  const initials = name.trim().split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 2);
  if (initials) {
    return (
      <div className={`${dims[size]} piac-bubble rounded-xl flex items-center justify-center flex-shrink-0 font-bold text-[#7a1f2b] ${textDims[size]}`}>
        {initials}
      </div>
    );
  }
  return (
    <div className={`${dims[size]} piac-bubble rounded-xl flex items-center justify-center flex-shrink-0`}>
      <Building2 className={`${iconDims[size]} text-[#7a1f2b]`} />
    </div>
  );
}

const JOB_DEFAULT_IMAGE = DEFAULT_ARTWORK.jobs;
const JOB_DEFAULT_IMAGE_WIDE = DEFAULT_ARTWORK.jobsWide;

function initialsOf(name: string): string {
  return name.trim().split(/\s+/).map((word) => word[0]).join('').toUpperCase().slice(0, 2) || 'P';
}

/** Borító/munkahelyi fotó; kép nélkül kategóriához illő PiacPro alapkép
 *  kezdőbetűs jelvénnyel, sosem üres felület. */
function JobCoverBanner({ coverUrl, logoUrl, company, category, title, tall = false }: {
  coverUrl?: string | null; logoUrl?: string | null; company: string;
  category: string; title: string; tall?: boolean;
}) {
  const [err, setErr] = useState(false);
  const realCover = coverUrl && !isLegacyZoneImage(coverUrl) ? coverUrl : null;
  return (
    <div className={`relative overflow-hidden rounded-2xl ${tall ? 'h-44 sm:h-56' : 'h-28'}`}>
      {realCover && !err
        ? <img src={realCover} alt={`${title} – munkahelyi fotó`}
            onError={() => setErr(true)} className="h-full w-full object-cover" />
        : <PageArtwork variant="jobs" label={category} initials={initialsOf(company)} compact={!tall} />}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(33,29,26,0.28), rgba(33,29,26,0.02))' }} />
      <div className="absolute bottom-3 left-3 flex items-center gap-2">
        {logoUrl
          ? <img src={logoUrl} alt={company} className="h-10 w-10 rounded-xl border-2 border-white object-cover shadow" />
          : <span className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-white bg-[#fffdf8] text-sm font-bold text-[#7a1f2b] shadow">{initialsOf(company)}</span>}
        <span className="rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white">{category}</span>
      </div>
    </div>
  );
}

function SeekerCoverBanner({ coverUrl, photoUrl, name, category, title, tall = false }: {
  coverUrl?: string | null; photoUrl?: string | null; name: string;
  category: string; title: string; tall?: boolean;
}) {
  const [err, setErr] = useState(false);
  const realCover = coverUrl && !isLegacyZoneImage(coverUrl) ? coverUrl : null;
  return (
    <div className={`relative overflow-hidden rounded-2xl ${tall ? 'h-44 sm:h-56' : 'h-24'}`}>
      {realCover && !err
        ? <img src={realCover} alt={`${title} – borítókép`}
            onError={() => setErr(true)} className="h-full w-full object-cover" />
        : <PageArtwork variant="jobs" label={category} initials={initialsOf(name)} compact={!tall} />}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(33,29,26,0.28), rgba(33,29,26,0.02))' }} />
      <div className="absolute bottom-3 left-3 flex items-center gap-2">
        {photoUrl
          ? <img src={photoUrl} alt={name} className="h-10 w-10 rounded-full border-2 border-white object-cover shadow" />
          : <span className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-white bg-[#fffdf8] text-sm font-bold text-[#7a1f2b] shadow">{initialsOf(name)}</span>}
        <span className="rounded-full bg-black/45 px-2.5 py-1 text-[11px] font-semibold text-white">{category}</span>
      </div>
    </div>
  );
}

function SeekerAvatar({ photoUrl, name, size = 'md' }: {
  photoUrl?: string | null; name: string; size?: 'md' | 'lg';
}) {
  const [err, setErr] = useState(false);
  const dims = size === 'lg' ? 'h-16 w-16 text-lg' : 'h-11 w-11 text-sm';
  if (photoUrl && !err) {
    return <img src={photoUrl} alt={name} onError={() => setErr(true)}
      className={`${dims} flex-shrink-0 rounded-2xl object-cover`} />;
  }
  return (
    <div className={`${dims} piac-bubble flex flex-shrink-0 items-center justify-center rounded-2xl font-bold text-[#7a1f2b]`}>
      {initialsOf(name)}
    </div>
  );
}

/** Opcionális képfeltöltő mező előnézettel (borító/profilkép). */
function OptionalImageField({ label, help, preview, fallbackLabel, wide = false, category, initials, onFile }: {
  label: string; help: string; preview: string | null; fallbackLabel: string;
  maxMb: number; wide?: boolean; category?: string; initials?: string;
  onFile: (file: File | null, error: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const validationError = validateImageFile(file);
    if (validationError) {
      setError(validationError);
      onFile(null, validationError);
      event.target.value = '';
      return;
    }
    setError('');
    onFile(file, '');
  }
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-[#6b5f52]">{label} <span className="font-normal text-[#5c5145]">(opcionális)</span></p>
      <button type="button" onClick={() => inputRef.current?.click()}
        className={`relative flex w-full flex-col overflow-hidden rounded-2xl border border-dashed border-[#c9b48c] bg-[#f7f1e7] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] ${wide ? 'h-44' : 'h-36'}`}>
        <span className="relative block min-h-0 flex-1 overflow-hidden">
          {preview && !isLegacyZoneImage(preview)
            ? <img src={preview} alt="" className="h-full w-full object-cover" />
            : <img src={wide ? JOB_DEFAULT_IMAGE_WIDE : JOB_DEFAULT_IMAGE} alt="" aria-hidden="true" className="piac-job-default-image absolute inset-0 h-full w-full object-cover object-center" />}
        </span>
        {!preview && category && (
          <span className="absolute left-3 top-3 rounded-full bg-[#fffdf8]/95 px-2.5 py-1 text-[11px] font-bold text-[#7a1f2b] shadow-sm">{category}</span>
        )}
        {!preview && initials && (
          <span className="absolute right-3 top-3 flex h-9 min-w-9 items-center justify-center rounded-xl border-2 border-white bg-[#7a1f2b] px-1 text-xs font-bold text-white shadow">{initials}</span>
        )}
        <span className="flex shrink-0 items-center gap-2 bg-[#7a1f2b] px-3 py-2.5 text-xs font-semibold text-white">
          <Camera className="h-4 w-4" aria-hidden="true" />
          {preview ? 'Kép cseréje' : fallbackLabel}
        </span>
      </button>
      <p className="text-xs text-[#5c5145]">{help} JPG, PNG, WebP — feltöltés előtt automatikusan tömörítjük.</p>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} className="hidden"
        aria-label={label} onChange={handleChange} />
    </div>
  );
}

// ── Delete confirm modal ─────────────────────────────────────────────────────

function DeleteModal({ title, onConfirm, onCancel }: { title: string; onConfirm: () => void; onCancel: () => void }) {
  useEscapeClose(onCancel);
  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Hirdetés törlésének megerősítése" className="piac-card rounded-3xl p-6 w-full max-w-sm space-y-4">
        <div className="w-12 h-12 bg-red-500/15 rounded-2xl flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6 text-[#b42318]" />
        </div>
        <div className="text-center">
          <h3 className="font-bold text-[#211d1a] mb-1">Hirdetés törlése</h3>
          <p className="text-[#6b5f52] text-sm break-words">Biztosan törlöd a <span className="text-[#211d1a] font-medium break-words">"{title}"</span> hirdetést?</p>
        </div>
        <div className="flex gap-2">
          <button onClick={onConfirm}
            className="flex-1 py-3 bg-red-500/20 border border-red-500/30 text-[#b42318] rounded-xl font-medium text-sm hover:bg-red-500/30 transition-colors">
            Törlés
          </button>
          <button onClick={onCancel}
            className="flex-1 py-3 piac-pill text-[#6b5f52] rounded-xl font-medium text-sm hover:text-[#211d1a] transition-colors">
            Mégse
          </button>
        </div>
      </div>
    </div></ModalPortal>
  );
}

// ── Contact modal (employer → seeker) ────────────────────────────────────────

function ContactSeekerModal({ seekerAd, onClose }: { seekerAd: JobSeekerAd; onClose: () => void }) {
  useEscapeClose(onClose);
  const { user } = useAuth();
  const { showToast } = useNotification();
  const { navigate } = useRouter();
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  async function handleSend() {
    if (!user || !message.trim() || sending || user.id === seekerAd.user_id) return;
    setSending(true);

    const fullMsg = `Üzenet állást kereső hirdetésedre ("${seekerAd.title}"):\n\n${message.trim()}`;

    let conversationId: string | null = null;
    let error: string | null = null;
    try {
      ({ conversationId, error } = await openConversationWithMessage({
        buyerId: user.id,
        sellerId: seekerAd.user_id,
        context: { kind: 'seeker', seekerAdId: seekerAd.id },
        message: fullMsg,
      }));
    } catch {
      error = 'Az üzenet küldése sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.';
    } finally {
      setSending(false);
    }
    if (error || !conversationId) {
      showToast('error', 'Hiba', error ?? 'Az üzenet küldése sikertelen.');
      return;
    }
    showToast('success', 'Üzenet elküldve', 'Az üzenetet elküldtük.');
    onClose();
    navigate(`/chat/${conversationId}`);
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="piac-card rounded-3xl p-6 w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[#211d1a] flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-[#7a1f2b]" />Üzenet az álláskeresőnek
          </h3>
          <button aria-label="Bezárás" onClick={onClose} className="flex h-11 w-11 piac-pill rounded-xl items-center justify-center text-[#6b5f52] hover:text-[#211d1a] transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="piac-bubble rounded-2xl p-4">
          <p className="text-sm font-medium text-[#211d1a] break-words">{seekerAd.title}</p>
          <p className="text-xs text-[#6b5f52] mt-0.5">
            {seekerFirstName(seekerAd.user?.full_name)}{seekerSettlement(seekerAd.location) ? ` · ${seekerSettlement(seekerAd.location)}` : ''}
          </p>
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Üzenet az álláskeresőnek *</label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={5}
            maxLength={1800}
            placeholder="pl. Érdekes a profilod, szeretnénk felvenni Önnel a kapcsolatot egy pozíciónkkal kapcsolatban…"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm leading-relaxed"
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleSend}
            disabled={!message.trim() || sending || !user}
            className="flex-1 py-3 piac-pill-active text-white rounded-xl font-medium text-sm hover:scale-[1.01] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
            <Send className="w-4 h-4" />{sending ? 'Küldés…' : 'Üzenet küldése'}
          </button>
          <button onClick={onClose}
            className="px-5 py-3 piac-pill text-[#6b5f52] rounded-xl font-medium text-sm hover:text-[#211d1a] transition-colors">
            Mégse
          </button>
        </div>
        {!user && <p className="text-xs text-[#6b5f52] text-center">Be kell jelentkezni az üzenet küldéséhez.</p>}
      </div>
    </div></ModalPortal>
  );
}

function ApplyJobModal({ job, onClose }: { job: Job; onClose: () => void }) {
  useEscapeClose(onClose);
  const { user } = useAuth();
  const { showToast } = useNotification();
  const { navigate } = useRouter();
  const [message, setMessage] = useState(
    `Szia! Érdekel a(z) "${job.title}" állásajánlatod (${job.company}). Szeretnék jelentkezni.`
  );
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [cvFile, setCvFile] = useState<File | null>(null);
  // Ha a jelentkezés rögzült, de az üzenet nem ment el, újrapróbáláskor
  // csak az üzenetet küldjük — a jelentkezés állapota nem íródik felül.
  const applicationRecordedRef = useRef(false);

  async function handleApply() {
    if (!user || !message.trim() || sendingRef.current || user.id === job.poster_id) return;
    sendingRef.current = true;
    setSending(true);
    const fullMsg = `Jelentkezés az állásra: "${job.title}" (${job.company})\n\n${message.trim()}`;
    try {
      if (!applicationRecordedRef.current) {
        // Döntésmegőrző jelentkezés: meglévő döntés (megnézte/válaszolt/
        // elfogadta/elutasította) újraküldéssel nem törlődik.
        const { data, error } = await supabase.rpc('apply_to_job', {
          p_job_id: job.id, p_message: message.trim(),
        });
        const result = data as { success?: boolean; already_applied?: boolean; status?: string } | null;
        if (!error && result?.success) {
          if (result.already_applied) {
            const label = JOB_APPLICATION_STATUS_LABEL[result.status as keyof typeof JOB_APPLICATION_STATUS_LABEL]
              ?? 'Jelentkezés már rögzítve';
            showToast('success', 'Már jelentkeztél erre az állásra',
              `${label}. Új üzenetet nem küldtünk, a korábbi jelentkezésed állapota megmaradt.`);
            onClose();
            return;
          }
          applicationRecordedRef.current = true;
        } else if (error && isRpcFallbackError(error)) {
          // Tartalék út az SQL lefutásáig: meglévő állapotot előbb megnézzük,
          // upsert csak új vagy visszavont jelentkezésnél fut.
          const { data: existing } = await supabase.from('job_applications')
            .select('id,status').eq('job_id', job.id).eq('applicant_id', user.id).maybeSingle();
          if (existing && existing.status !== 'withdrawn') {
            showToast('success', 'Már jelentkeztél erre az állásra',
              'A korábbi jelentkezésed állapota megmaradt, új üzenetet nem küldtünk.');
            onClose();
            return;
          }
          const { error: applicationError } = await supabase.from('job_applications').upsert(
            { job_id: job.id, applicant_id: user.id, employer_id: job.poster_id, message: message.trim(), status: 'applied' },
            { onConflict: 'job_id,applicant_id' },
          );
          if (applicationError) {
            showToast('error', 'A jelentkezés nem mentődött el', 'Az üzenetet nem küldtük el. Ellenőrizd a kapcsolatot, majd próbáld újra.');
            return;
          }
          applicationRecordedRef.current = true;
        } else {
          showToast('error', 'A jelentkezés nem mentődött el',
            error && /[áéíóöőüű]/i.test(error.message ?? '') ? error.message
              : 'Az üzenetet nem küldtük el. Ellenőrizd a kapcsolatot, majd próbáld újra.');
          return;
        }
      }

      let conversationId: string | null = null;
      let error: string | null = null;
      let uploadedCvPath: string | null = null;
      try {
        if (cvFile) {
          const created = await findOrCreateConversation({
            buyerId: user.id, sellerId: job.poster_id, context: { kind: 'job', jobId: job.id },
          });
          conversationId = created.id;
          if (!conversationId) error = created.error ?? 'Beszélgetés létrehozása sikertelen.';
          else {
            const uploadedCv = await uploadCv(conversationId, user.id, cvFile);
            uploadedCvPath = uploadedCv.path;
            const { error: msgError } = await supabase.from('messages').insert({
              conversation_id: conversationId, sender_id: user.id, content: fullMsg,
              attachment_path: uploadedCv.path, attachment_name: uploadedCv.name, attachment_size: uploadedCv.size,
            });
            if (msgError) throw new Error('Az önéletrajz nem mentődött el. Csak álláschatben csatolható.');
            await supabase.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', conversationId);
          }
        } else {
          ({ conversationId, error } = await openConversationWithMessage({
            buyerId: user.id,
            sellerId: job.poster_id,
            context: { kind: 'job', jobId: job.id },
            message: fullMsg,
          }));
        }
      } catch (err) {
        if (uploadedCvPath) await removeCv(uploadedCvPath);
        error = err instanceof Error ? err.message : 'A jelentkezés elküldése sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.';
      }
      if (error || !conversationId) {
        showToast('error', 'A jelentkezés rögzült, az üzenet nem ment el',
          `${error ?? 'Próbáld újra.'} Újrapróbáláskor csak az üzenetet küldjük el.`);
        return;
      }
      showToast('success', 'Jelentkezés elküldve', 'A válasz a beszélgetésben jelenik meg.');
      onClose();
      navigate(`/chat/${conversationId}`);
    } finally {
      setSending(false);
      sendingRef.current = false;
    }
  }
  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="piac-card rounded-3xl p-6 w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[#211d1a] flex items-center gap-2">
            <Briefcase className="w-5 h-5 text-[#7a1f2b]" />Jelentkezés
          </h3>
          <button aria-label="Bezárás" onClick={onClose} className="flex h-11 w-11 piac-pill rounded-xl items-center justify-center text-[#6b5f52] hover:text-[#211d1a] transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="piac-bubble rounded-2xl p-4">
          <p className="text-sm font-medium text-[#211d1a] break-words">{job.title}</p>
          <p className="text-xs text-[#6b5f52] mt-0.5">{job.company}</p>
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Bemutatkozás / üzenet *</label>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={5}
            maxLength={1800}
            placeholder="Írd le röviden, miért érdekel ez az állás, és mi a tapasztalatod…"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm leading-relaxed"
          />
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Önéletrajz csatolása (opcionális, PDF/DOC/DOCX, max. 5 MB)</label>
          <input type="file" accept={CV_ACCEPT} aria-label="Önéletrajz kiválasztása jelentkezéshez"
            onChange={(e) => { const file=e.target.files?.[0] ?? null; const err=file ? validateCvFile(file) : null; if (err) { showToast('error','Önéletrajz nem csatolható',err); e.target.value=''; setCvFile(null); } else setCvFile(file); }}
            className="w-full px-4 py-3 piac-input rounded-xl text-sm text-[#211d1a] file:mr-3 file:rounded-full file:border-0 file:bg-[#7a1f2b] file:px-3 file:py-1.5 file:font-bold file:text-white" />
          {cvFile && <p className="mt-1.5 text-xs text-[#6b5f52]">{cvFile.name} ({formatFileSize(cvFile.size)}) — az álláschatben küldjük el.</p>}
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleApply}
            disabled={!message.trim() || sending || !user}
            className="flex-1 py-3 piac-pill-active text-white rounded-xl font-medium text-sm hover:scale-[1.01] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" />{sending ? 'Küldés…' : 'Jelentkezem'}
          </button>
          <button onClick={onClose}
            className="px-5 py-3 piac-pill text-[#6b5f52] rounded-xl font-medium text-sm hover:text-[#211d1a] transition-colors">
            Mégse
          </button>
        </div>
      </div>
    </div></ModalPortal>
  );
}

function JobStatsBadges({ job }: { job: Job }) {
  const success = jobSuccessLabel(job);
  const rating = jobRatingLabel(job);
  if (!success && !rating && !(job.applications_count)) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {success && (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold text-[#5f1620] bg-[#f3e7cf] border-[#e3d5bd]">
          <CheckCircle className="w-3.5 h-3.5" />{success}
        </span>
      )}
      {rating && (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold text-amber-700 bg-amber-50 border-amber-200">
          <Star className="w-3.5 h-3.5" />{rating}
        </span>
      )}
      {!!job.applications_count && (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium text-[#6b5f52] piac-pill">
          <Users className="w-3.5 h-3.5" />{job.applications_count} jelentkező
        </span>
      )}
    </div>
  );
}

function JobApplicationsPanel({ job, onStatsChange }: { job: Job; onStatsChange?: (count: number) => void }) {
  const { user } = useAuth();
  const { showToast } = useNotification();
  const [applications, setApplications] = useState<JobApplication[]>([]);
  const [applicantCount, setApplicantCount] = useState(job.applications_count ?? 0);
  const [applicationsError, setApplicationsError] = useState(false);
  const [reviews, setReviews] = useState<JobReview[]>([]);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const isOwn = !!user && user.id === job.poster_id;
  const myApplication = user ? applications.find((a) => a.applicant_id === user.id) : undefined;
  const myReview = user ? reviews.find((r) => r.reviewer_id === user.id) : undefined;

  const load = useCallback(async () => {
    const [appsRes, reviewsRes, countRes] = await Promise.allSettled([
      user
        ? (async () => {
            // A profiles join/verified oszlop hibája korábban az egész
            // listát elnyelte, miközben a count 1-et mutatott.
            const joined = await supabase.from('job_applications')
              .select('id,job_id,applicant_id,employer_id,message,status,created_at,updated_at, applicant:profiles(id,username,full_name,avatar_url)')
              .eq('job_id', job.id).neq('status', 'withdrawn').order('created_at', { ascending: false }).limit(50);
            if (!joined.error) return joined;
            return supabase.from('job_applications')
              .select('id,job_id,applicant_id,employer_id,message,status,created_at,updated_at')
              .eq('job_id', job.id).neq('status', 'withdrawn').order('created_at', { ascending: false }).limit(50);
          })()
        : Promise.resolve({ data: [], error: null }),
      supabase.from('job_reviews')
        .select('id,job_id,reviewer_id,employer_id,rating,comment,created_at, reviewer:profiles(id,username,full_name,avatar_url)')
        .eq('job_id', job.id).order('created_at', { ascending: false }).limit(50),
      user ? supabase.from('job_applications').select('id', { count: 'exact', head: true }).eq('job_id', job.id).neq('status', 'withdrawn') : Promise.resolve({ count: job.applications_count ?? 0, error: null }),
    ]);
    if (appsRes.status === 'fulfilled' && !appsRes.value.error) {
      setApplicationsError(false);
      setApplications((appsRes.value.data || []) as unknown as JobApplication[]);
    } else if (user) setApplicationsError(true);
    if (countRes.status === 'fulfilled' && !countRes.value.error && typeof countRes.value.count === 'number') { setApplicantCount(countRes.value.count); onStatsChange?.(countRes.value.count); }
    if (reviewsRes.status === 'fulfilled' && !reviewsRes.value.error) {
      const rows = (reviewsRes.value.data || []) as unknown as JobReview[];
      setReviews(rows);
      const mine = user ? rows.find((r) => r.reviewer_id === user.id) : undefined;
      if (mine) { setRating(mine.rating); setComment(mine.comment); }
    }
  }, [job.id, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { void load(); }, [load]);

  // Munkaadó megnyitotta a jelentkezőket: 'applied' -> 'viewed', így a
  // jelentkező látja, hogy megnézték. SQL előtt csendben kimarad.
  useEffect(() => {
    if (!isOwn || !user) return;
    const unseen = applications.filter((a) => a.status === 'applied');
    if (unseen.length === 0) return;
    void supabase.from('job_applications')
      .update({ status: 'viewed' })
      .in('id', unseen.map((a) => a.id)).eq('employer_id', user.id)
      .then(({ error }) => { if (!error) void load(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwn, applications.length]);

  async function decide(app: JobApplication, status: 'accepted' | 'rejected' | 'replied') {
    if (busy || !canEmployerTransition(app.status, status)) return;
    setBusy(true);
    const { data: updated, error } = await supabase.from('job_applications')
      .update({ status }).eq('id', app.id).eq('employer_id', user!.id)
      .eq('status', app.status).select('id,status');
    if (!error && (!updated?.length || updated[0].status !== status)) {
      setBusy(false);
      showToast('error', 'Az állapot közben megváltozott', 'Frissítettük a listát, nézd meg az aktuális állapotot.');
      await load();
      return;
    }
    setBusy(false);
    if (error) { showToast('error', 'Hiba', 'A döntés mentése sikertelen.'); return; }
    showToast('success', status === 'accepted' ? 'Elfogadva' : status === 'replied' ? 'Válasz jelezve' : 'Elutasítva',
      status === 'accepted'
        ? 'A jelentkező bekerült. A hirdetés aktív marad, további embereket is felvehetsz — csak akkor zárd le kézzel, ha betelt.'
        : status === 'replied'
          ? 'A jelentkező látja, hogy válaszoltál neki. Írj neki a beszélgetésben is.'
          : 'A jelentkezőt elutasítottad. A hirdetés aktív marad.');
    await load();
  }

  async function submitReview() {
    if (!user || !rating || busy) return;
    setBusy(true);
    const { error } = await supabase.from('job_reviews').upsert(
      { job_id: job.id, reviewer_id: user.id, employer_id: job.poster_id, rating, comment: comment.trim() },
      { onConflict: 'job_id,reviewer_id' },
    );
    setBusy(false);
    if (error) { showToast('error', 'Hiba', 'Az értékelés mentése sikertelen. Csak jelentkezés után értékelhetsz.'); return; }
    showToast('success', 'Köszönjük', 'Értékelésed megjelent az állásnál.');
    await load();
  }

  return (
    <div className="border-t border-white/5 pt-5 space-y-4">
      <JobStatsBadges job={{ ...job, applications_count: applicantCount }} />
      {isOwn && (
        <div className="space-y-3">
          <h2 className="font-semibold text-[#211d1a] text-sm flex items-center gap-2">
            <Users className="w-4 h-4 text-[#7a1f2b]" />Jelentkezők ({applicantCount})
          </h2>
          <p className="text-xs text-[#6b5f52]">Elfogadáskor a hirdetés nem tűnik el: több embert is felvehetsz. Csak akkor zárd le a „Lezárom” gombbal, ha betelt a pozíció.</p>
          {applicationsError ? <p role="alert" className="text-sm text-[#7a1f2b]">A jelentkezők listája nem tölthető be, a számláló ettől még lehet helyes. Frissítsd az oldalt.</p> : applications.length === 0 && <p className="text-sm text-[#6b5f52]">Még nincs jelentkező.</p>}
          {(applications.length >= 50 || applicantCount > applications.length) && applications.length > 0 && (
            <p className="text-xs text-[#6b5f52]">Csak a legutóbbi {applications.length} jelentkező látszik (összesen {applicantCount}).</p>
          )}
          {applications.map((app) => (
            <div key={app.id} className="piac-bubble rounded-2xl p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#211d1a]">{app.applicant?.full_name || app.applicant?.username || 'Jelentkező'}</p>
                <span className="text-xs font-semibold text-[#7a1f2b]">{JOB_APPLICATION_STATUS_LABEL[app.status]}</span>
              </div>
              {app.message && <p className="text-sm text-[#6b5f52] whitespace-pre-wrap break-words">{app.message}</p>}
              {app.status !== 'withdrawn' && (
                <div className="flex gap-2">
                  <button type="button" disabled={busy || !canEmployerTransition(app.status, 'accepted')} onClick={() => decide(app, 'accepted')}
                    className="min-h-[44px] px-4 rounded-xl bg-[#7a1f2b] hover:bg-[#5f1620] text-white text-sm font-semibold disabled:opacity-50">
                    {app.status === 'accepted' ? 'Elfogadva' : 'Elfogadom'}
                  </button>
                  <button type="button" disabled={busy || !canEmployerTransition(app.status, 'rejected')} onClick={() => decide(app, 'rejected')}
                    className="min-h-[44px] px-4 rounded-xl piac-pill text-sm font-semibold text-[#6b5f52] disabled:opacity-50">
                    Elutasítom
                  </button>
                  {app.status !== 'accepted' && app.status !== 'rejected' && (
                    <button type="button" disabled={busy || !canEmployerTransition(app.status, 'replied')} onClick={() => decide(app, 'replied')}
                      className="min-h-[44px] px-4 rounded-xl piac-pill text-sm font-semibold text-[#6b5f52] disabled:opacity-50">
                      {app.status === 'replied' ? 'Válaszoltam' : 'Válaszoltam neki'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {!isOwn && myApplication && (
        <p className="text-sm font-semibold text-[#7a1f2b]">{JOB_APPLICATION_STATUS_LABEL[myApplication.status]}</p>
      )}
      <div className="space-y-3">
        <h2 className="font-semibold text-[#211d1a] text-sm flex items-center gap-2">
          <Star className="w-4 h-4 text-amber-500" />Értékelések
        </h2>
        {reviews.length === 0 && <p className="text-sm text-[#6b5f52]">Még nincs értékelés ennél az állásnál.</p>}
        {reviews.length >= 50 && <p className="text-xs text-[#6b5f52]">Csak a legutóbbi 50 értékelés látszik.</p>}
        {reviews.map((r) => (
          <div key={r.id} className="piac-bubble rounded-2xl p-4 space-y-1">
            <p className="text-sm font-semibold text-[#211d1a]">
              {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}
              <span className="ml-2 text-[#6b5f52] font-normal">{r.reviewer?.full_name || r.reviewer?.username || 'Jelentkező'}</span>
            </p>
            {r.comment && <p className="text-sm text-[#6b5f52] whitespace-pre-wrap break-words">{r.comment}</p>}
          </div>
        ))}
        {user && canReviewJob(myApplication?.status, isOwn) && (
          <div className="piac-bubble rounded-2xl p-4 space-y-3">
            <p className="text-sm font-semibold text-[#211d1a]">{myReview ? 'Értékelésed módosítása' : 'Értékeld ezt az állást / munkaadót'}{myApplication?.status !== 'accepted' ? ' (az átlagba elfogadás után számít bele)' : ''}</p>
            <div className="flex gap-1" role="radiogroup" aria-label="Csillagok">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" aria-label={`${n} csillag`} aria-pressed={rating === n}
                  onClick={() => setRating(n)} className="min-h-[44px] min-w-[44px] text-2xl leading-none">
                  <span className={n <= rating ? 'text-amber-500' : 'text-[#5c5145]'}>★</span>
                </button>
              ))}
            </div>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={1000}
              placeholder="Írd le röviden a tapasztalatod (nem kötelező)…"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm" />
            <button type="button" disabled={!rating || busy} onClick={submitReview}
              className="min-h-[44px] px-5 rounded-xl piac-pill-active text-white text-sm font-semibold disabled:opacity-50">
              {busy ? 'Mentés…' : 'Értékelés küldése'}
            </button>
          </div>
        )}
        {user && !isOwn && !myApplication && (
          <p className="text-xs text-[#6b5f52]">Értékelni csak jelentkezés után lehet. Az átlagba csak elfogadott jelentkező értékelése számít, így bosszúértékelés nem torzít.</p>
        )}
      </div>
    </div>
  );
}

function ShiftWorkHoursFields({ shift, workHours, student, retired, onChange }: {
  shift: string; workHours: string; student: boolean; retired: boolean;
  onChange: (patch: { shift?: string; workHours?: string; suitableForStudent?: boolean; suitableForRetired?: boolean }) => void;
}) {
  return (
    <div className="piac-card rounded-3xl p-6 space-y-4">
      <h2 className="font-semibold text-[#211d1a] text-sm flex items-center gap-2">
        <Clock className="w-4 h-4 text-[#7a1f2b]" />Műszak és munkaidő
      </h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Műszak</label>
          <select value={shift} onChange={(e) => onChange({ shift: e.target.value })}
            className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
            {JOB_SHIFT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Munkaidő (pl. H–P 8–16, heti 40 óra)</label>
          <input type="text" value={workHours} maxLength={80}
            onChange={(e) => onChange({ workHours: e.target.value })}
            placeholder="pl. H–P 6–14, heti 40 óra"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={student} onClick={() => onChange({ suitableForStudent: !student })}
          className={`min-h-[44px] px-4 rounded-xl text-sm font-medium ${student ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52]'}`}>
          Diáknak is jó
        </button>
        <button type="button" aria-pressed={retired} onClick={() => onChange({ suitableForRetired: !retired })}
          className={`min-h-[44px] px-4 rounded-xl text-sm font-medium ${retired ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52]'}`}>
          Nyugdíjasnak is jó
        </button>
      </div>
      <p className="text-xs text-[#6b5f52]">Ezekkel a mezőkkel könnyebben rád találnak, akik műszak vagy munkaidő alapján szűrnek.</p>
    </div>
  );
}

// ── Job offer form ────────────────────────────────────────────────────────────

interface JobFormState {
  title: string; company: string; description: string; category: string;
  type: string; location: string; remote: boolean; salaryMin: string;
  salaryMax: string; contactEmail: string; contactPhone: string; logoPreview: string | null;
  coverPreview: string | null;
  shift: string; workHours: string; suitableForStudent: boolean; suitableForRetired: boolean;
}

function parseLocationParts(raw: string): [string, string] {
  const idx = raw.lastIndexOf(', ');
  const suffix = idx > -1 ? raw.slice(idx + 2) : raw;
  if ((HUNGARIAN_COUNTIES as readonly string[]).includes(suffix)) {
    return [idx > -1 ? raw.slice(0, idx) : '', suffix];
  }
  return [raw, ''];
}

function buildLocation(city: string, county: string): string {
  return [city.trim(), county].filter(Boolean).join(', ');
}

function salaryRangeOk(min: string, max: string): boolean {
  const lo = min ? Number(min) : null;
  const hi = max ? Number(max) : null;
  return (lo == null || (Number.isInteger(lo) && lo > 0))
    && (hi == null || (Number.isInteger(hi) && hi > 0))
    && (lo == null || hi == null || lo <= hi);
}

function JobOfferForm({ initial, onSave, onCancel }: {
  initial: JobFormState;
  onSave: (data: JobFormState, logoFile: File | null, coverFile: File | null) => Promise<void>;
  onCancel: () => void;
}) {
  const [d, setD] = useState<JobFormState>(initial);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const logoRef = useRef<HTMLInputElement>(null);
  const [locCounty, setLocCounty] = useState(() => parseLocationParts(initial.location)[1]);
  const [locCity, setLocCity] = useState(() => parseLocationParts(initial.location)[0]);
  const salaryOk = salaryRangeOk(d.salaryMin, d.salaryMax);
  const canSave = d.title.trim().length >= 3 && d.company.trim().length >= 2 && d.description.trim().length >= 20 && salaryOk;

  const [logoError, setLogoError] = useState('');
  function handleLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const logoValidationError = validateImageFile(file);
    if (logoValidationError) {
      setLogoError(logoValidationError);
      e.target.value = '';
      return;
    }
    setLogoError('');
    setLogoFile(file);
    setD((prev) => {
      if (prev.logoPreview?.startsWith('blob:')) URL.revokeObjectURL(prev.logoPreview);
      return { ...prev, logoPreview: URL.createObjectURL(file) };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave || saving) return;
    setSaving(true);
    await onSave({ ...d, location: buildLocation(locCity, locCounty) }, logoFile, coverFile);
    setSaving(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm">Alapadatok</h2>
        <div className="flex items-center gap-4">
          <div className="relative group cursor-pointer" onClick={() => logoRef.current?.click()}>
            <CompanyLogo src={d.logoPreview} name={d.company || 'C'} size="lg" />
            <div className="absolute inset-0 bg-black/50 rounded-xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Camera className="w-5 h-5 text-white" />
            </div>
          </div>
          <div>
            <button type="button" onClick={() => logoRef.current?.click()}
              className="text-sm text-[#7a1f2b] hover:text-[#7a1f2b] transition-colors font-medium flex items-center gap-1.5">
              <Camera className="w-4 h-4" />Logó feltöltése
            </button>
            <p className="text-xs text-[#5c5145] mt-0.5">JPG, PNG, WebP — feltöltés előtt automatikusan tömörítjük</p>{logoError && <p role="alert" className="text-xs text-red-700 mt-1">{logoError}</p>}
          </div>
          <input ref={logoRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={handleLogoChange} />
        </div>
        <OptionalImageField
          label="Borító / munkahelyi fotó"
          help="A munkahely vagy a csapat fotója bizalmat épít. Ha nincs kép, kategóriához illő PiacPro alapkép jelenik meg."
          preview={d.coverPreview}
          fallbackLabel="Borítókép feltöltése"
          maxMb={5}
          wide
          category={d.category}
          initials={initialsOf(d.company || d.title || 'PiacPro')}
          onFile={(file) => {
            if (!file) return;
            setCoverFile(file);
            setD((prev) => {
              if (prev.coverPreview?.startsWith('blob:')) URL.revokeObjectURL(prev.coverPreview);
              return { ...prev, coverPreview: URL.createObjectURL(file) };
            });
          }}
        />
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Pozíció megnevezése *</label>
          <input type="text" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })}
            placeholder="pl. Senior React fejlesztő" maxLength={120}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Cég neve *</label>
          <input type="text" value={d.company} onChange={(e) => setD({ ...d, company: e.target.value })}
            placeholder="pl. Acme Kft." maxLength={100}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Kategória</label>
            <select value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}
              className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
              {JOB_CATEGORY_GROUPS.map((g) => (<optgroup key={g.label} label={g.label}>{g.categories.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Típus</label>
            <select value={d.type} onChange={(e) => setD({ ...d, type: e.target.value })}
              className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
              {JOB_TYPE_LIST.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
        </div>
      </div>
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm">Helyszín</h2>
        <select value={locCounty} onChange={(e) => setLocCounty(e.target.value)}
          className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
          <option value="">Válassz megyét</option>
          {HUNGARIAN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <div className="relative">
          <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
          <input type="text" value={locCity} onChange={(e) => setLocCity(e.target.value)}
            placeholder="Város / falu / kerület (opcionális)" maxLength={80}
            className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <div className="flex items-center gap-3">
          <button type="button" role="switch" aria-checked={d.remote} aria-label="Távmunka" onClick={() => setD({ ...d, remote: !d.remote })}
            className="relative flex h-11 w-11 flex-shrink-0 items-center justify-center">
            <span className={`relative block h-5 w-10 rounded-full transition-all ${d.remote ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}>
              <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${d.remote ? 'left-5' : 'left-0.5'}`} />
            </span>
          </button>
          <span className="text-sm text-[#211d1a] flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-[#7a1f2b]" />Távmunka / otthoni munkavégzés
          </span>
        </div>
      </div>
      <div className="piac-card rounded-3xl p-6 space-y-3">
        <h2 className="font-semibold text-[#211d1a] text-sm">Leírás *</h2>
        <textarea value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })}
          rows={7} placeholder="Feladatok, elvárások, amit kínálunk…"
          className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm leading-relaxed" />
        <p className="text-xs text-[#5c5145] text-right">{d.description.length} karakter</p>
      </div>
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm flex items-center gap-2">
          <Banknote className="w-4 h-4 text-[#7a1f2b]" />Fizetés (opcionális)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Havi fizetés minimuma (Ft)</label>
            <input type="number" min="0" step="1" inputMode="numeric" aria-label="Minimum fizetés forintban" value={d.salaryMin} onChange={(e) => setD({ ...d, salaryMin: e.target.value })}
              placeholder="500 000"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Havi fizetés maximuma (Ft)</label>
            <input type="number" min="0" step="1" inputMode="numeric" aria-label="Maximum fizetés forintban" value={d.salaryMax} onChange={(e) => setD({ ...d, salaryMax: e.target.value })}
              placeholder="800 000"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
        </div>
      </div>
      <p className="text-xs text-[#6b5f52] -mt-2">Nem kötelező megadni, de ajánlott: a bérsáv kitöltése bizalmat épít, és több jelentkezőt hozhat, mert az emberek szívesebben jelentkeznek átlátható állásra.</p>
      <ShiftWorkHoursFields shift={d.shift} workHours={d.workHours} student={d.suitableForStudent} retired={d.suitableForRetired}
        onChange={(patch) => setD({ ...d, ...patch })} />
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm">Kapcsolat <span className="text-[#5c5145] font-normal">(opcionális)</span></h2>
        <div className="relative">
          <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
          <input type="email" value={d.contactEmail} onChange={(e) => setD({ ...d, contactEmail: e.target.value })}
            placeholder="allasok@ceg.hu"
            className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <div className="relative">
          <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
          <input type="tel" value={d.contactPhone} onChange={(e) => setD({ ...d, contactPhone: e.target.value })}
            placeholder="+36 30 123 4567"
            className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
      </div>
      {!canSave && (
        <p role="status" className="text-sm text-[#b42318]">
          {!salaryOk ? 'A bérsáv egész forintösszeg legyen, és az alsó határ ne legyen nagyobb a felsőnél.'
            : 'A mentéshez add meg a pozíciót (legalább 3 karakter), a cég nevét (legalább 2 karakter) és a leírást (legalább 20 karakter).'}
        </p>
      )}
      <div className="flex gap-3">
        <button type="submit" disabled={!canSave || saving}
          className="flex-1 py-4 piac-pill-active text-white font-semibold rounded-2xl transition-all hover:scale-[1.01] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
          <Save className="w-5 h-5" />{saving ? 'Mentés…' : 'Mentés'}
        </button>
        <button type="button" onClick={onCancel}
          className="px-6 py-4 piac-pill text-[#6b5f52] font-medium rounded-2xl hover:text-[#211d1a] transition-colors">
          Mégse
        </button>
      </div>
    </form>
  );
}

// ── Job seeker ad form ────────────────────────────────────────────────────────

interface SeekerFormState {
  title: string; description: string; category: string; type: string;
  location: string; remote: boolean; salaryMin: string; salaryMax: string;
  experience: string;
  shift: string; workHours: string; suitableForStudent: boolean; suitableForRetired: boolean;
  skills: string[]; customSkills: string; languages: string; certificates: string;
  hasDrivingLicence: boolean; hasOwnCar: boolean;
  availableImmediately: boolean; availableFrom: string;
  travelRadiusKm: string; preferredSettlements: string;
  photoPreview: string | null; coverPreview: string | null;
}

interface SeekerImageFiles { photoFile: File | null; coverFile: File | null }

function JobSeekerForm({ initial, onSave, onCancel }: {
  initial: SeekerFormState;
  onSave: (data: SeekerFormState, files: SeekerImageFiles) => Promise<void>;
  onCancel: () => void;
}) {
  const [d, setD] = useState<SeekerFormState>(initial);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [locCounty, setLocCounty] = useState(() => parseLocationParts(initial.location)[1]);
  const [locCity, setLocCity] = useState(() => parseLocationParts(initial.location)[0]);
  const salaryOk = salaryRangeOk(d.salaryMin, d.salaryMax);
  const canSave = d.title.trim().length >= 3 && d.description.trim().length >= 20 && salaryOk;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave || saving) return;
    setSaving(true);
    await onSave({ ...d, location: buildLocation(locCity, locCounty) }, { photoFile, coverFile });
    setSaving(false);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm">Keresett pozíció</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <OptionalImageField
            label="Profilkép"
            help="Arckép vagy szakmai fotó. Ha nincs, kezdőbetűs jelvény jelenik meg."
            preview={d.photoPreview}
            fallbackLabel="Profilkép feltöltése"
            maxMb={5}
            category={d.category}
            initials={initialsOf(d.title || 'PiacPro')}
            onFile={(file) => {
              if (!file) return;
              setPhotoFile(file);
              setD((prev) => {
                if (prev.photoPreview?.startsWith('blob:')) URL.revokeObjectURL(prev.photoPreview);
                return { ...prev, photoPreview: URL.createObjectURL(file) };
              });
            }}
          />
          <OptionalImageField
            label="Borítókép"
            help="Munkád vagy szerszámaid fotója. Ha nincs, PiacPro alapkép jelenik meg."
            preview={d.coverPreview}
            fallbackLabel="Borítókép feltöltése"
            maxMb={5}
            wide
            category={d.category}
            initials={initialsOf(d.title || 'PiacPro')}
            onFile={(file) => {
              if (!file) return;
              setCoverFile(file);
              setD((prev) => {
                if (prev.coverPreview?.startsWith('blob:')) URL.revokeObjectURL(prev.coverPreview);
                return { ...prev, coverPreview: URL.createObjectURL(file) };
              });
            }}
          />
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Pozíció / munkakör megnevezése *</label>
          <input type="text" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })}
            placeholder="pl. Asztalos segédmunkás, Könyvelő, React fejlesztő" maxLength={120}
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Kategória</label>
            <select value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}
              className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
              {JOB_CATEGORY_GROUPS.map((g) => (<optgroup key={g.label} label={g.label}>{g.categories.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Foglalkoztatás típusa</label>
            <select value={d.type} onChange={(e) => setD({ ...d, type: e.target.value })}
              className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
              {JOB_TYPE_LIST.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs text-[#6b5f52] mb-1.5">Tapasztalat</label>
          <select value={d.experience} onChange={(e) => setD({ ...d, experience: e.target.value })}
            className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
            {EXPERIENCE_LIST.map((exp) => <option key={exp.value} value={exp.value}>{exp.label}</option>)}
          </select>
        </div>
      </div>
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm">Helyszín preferencia</h2>
        <select value={locCounty} onChange={(e) => setLocCounty(e.target.value)}
          className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
          <option value="">Válassz megyét (opcionális)</option>
          {HUNGARIAN_COUNTIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <div className="relative">
          <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#6b5f52]" />
          <input type="text" value={locCity} onChange={(e) => setLocCity(e.target.value)}
            placeholder="Város / falu / kerület (opcionális)" maxLength={80}
            className="w-full pl-10 pr-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <div className="flex items-center gap-3">
          <button type="button" role="switch" aria-checked={d.remote} aria-label="Távmunka" onClick={() => setD({ ...d, remote: !d.remote })}
            className="relative flex h-11 w-11 flex-shrink-0 items-center justify-center">
            <span className={`relative block h-5 w-10 rounded-full transition-all ${d.remote ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}>
              <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${d.remote ? 'left-5' : 'left-0.5'}`} />
            </span>
          </button>
          <span className="text-sm text-[#211d1a] flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-[#7a1f2b]" />Távmunkát is vállalok
          </span>
        </div>
      </div>
      <div className="piac-card rounded-3xl p-6 space-y-3">
        <h2 className="font-semibold text-[#211d1a] text-sm">Bemutatkozás *</h2>
        <textarea value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })}
          rows={7} placeholder="Mutatkozz be! Mik a tapasztalataid, mit keresel, mikor tudsz kezdeni…"
          className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none resize-none text-sm leading-relaxed" />
        <p className="text-xs text-[#5c5145] text-right">{d.description.length} karakter</p>
      </div>
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm flex items-center gap-2">
          <Banknote className="w-4 h-4 text-[#7a1f2b]" />Elvárt fizetés (opcionális)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Havi fizetés minimuma (Ft)</label>
            <input type="number" min="0" step="1" inputMode="numeric" aria-label="Minimum fizetés forintban" value={d.salaryMin} onChange={(e) => setD({ ...d, salaryMin: e.target.value })}
              placeholder="350 000"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Havi fizetés maximuma (Ft)</label>
            <input type="number" min="0" step="1" inputMode="numeric" aria-label="Maximum fizetés forintban" value={d.salaryMax} onChange={(e) => setD({ ...d, salaryMax: e.target.value })}
              placeholder="600 000"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
        </div>
      </div>
      <p className="text-xs text-[#6b5f52] -mt-2">Nem kötelező megadni, de ajánlott: a bérigény kitöltése bizalmat épít, és a munkaadó gyorsabban el tudja dönteni, illesz-e hozzá.</p>
      <ShiftWorkHoursFields shift={d.shift} workHours={d.workHours} student={d.suitableForStudent} retired={d.suitableForRetired}
        onChange={(patch) => setD({ ...d, ...patch })} />
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm">Készségek és bizonyítványok</h2>
        <div className="flex flex-wrap gap-2">
          {SEEKER_SKILL_OPTIONS.map((skill) => {
            const selected = d.skills.includes(skill);
            return (
              <button key={skill} type="button" aria-pressed={selected}
                onClick={() => setD({ ...d, skills: selected ? d.skills.filter((item) => item !== skill) : [...d.skills, skill] })}
                className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-semibold ${selected ? 'bg-[#7a1f2b] text-white' : 'piac-pill text-[#6b5f52]'}`}>
                {skill}
              </button>
            );
          })}
        </div>
        <input type="text" value={d.customSkills} onChange={(e) => setD({ ...d, customSkills: e.target.value })}
          placeholder="További készségek vesszővel, pl. targoncavezető, raktáros" maxLength={240}
          className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input type="text" value={d.languages} onChange={(e) => setD({ ...d, languages: e.target.value })}
            placeholder="Nyelvek vesszővel, pl. angol, német" maxLength={160} aria-label="Nyelvek"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          <input type="text" value={d.certificates} onChange={(e) => setD({ ...d, certificates: e.target.value })}
            placeholder="Bizonyítványok vesszővel" maxLength={240} aria-label="Bizonyítványok"
            className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
        </div>
        <div className="flex flex-wrap gap-4 text-sm text-[#211d1a]">
          <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={d.hasDrivingLicence} onChange={(e) => setD({ ...d, hasDrivingLicence: e.target.checked })} />Jogosítványom van</label>
          <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" checked={d.hasOwnCar} onChange={(e) => setD({ ...d, hasOwnCar: e.target.checked })} />Saját autóm van</label>
        </div>
      </div>
      <div className="piac-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold text-[#211d1a] text-sm">Kezdés és utazás</h2>
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-[#211d1a]">
          <input type="checkbox" checked={d.availableImmediately}
            onChange={(e) => setD({ ...d, availableImmediately: e.target.checked, availableFrom: e.target.checked ? '' : d.availableFrom })} />
          Azonnal tudok kezdeni
        </label>
        {!d.availableImmediately && (
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Mikor tudsz kezdeni?</label>
            <input type="date" value={d.availableFrom} onChange={(e) => setD({ ...d, availableFrom: e.target.value })}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm" />
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Utazási távolság (km)</label>
            <input type="number" min="0" max="200" step="5" inputMode="numeric" value={d.travelRadiusKm}
              onChange={(e) => setD({ ...d, travelRadiusKm: e.target.value })} placeholder="pl. 30"
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
          <div>
            <label className="block text-xs text-[#6b5f52] mb-1.5">Települések, ahová utaznál</label>
            <input type="text" value={d.preferredSettlements} onChange={(e) => setD({ ...d, preferredSettlements: e.target.value })}
              placeholder="Esztergom, Dorog, Kesztölc" maxLength={240}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
          </div>
        </div>
        <p className="text-xs text-[#6b5f52]">Nyilvánosan csak a keresztneved és a településed látszik. Telefon és e-mail nem jelenik meg, kapcsolat csak PiacPro üzenetben.</p>
      </div>
      {!canSave && (
        <p role="status" className="text-sm text-[#b42318]">
          {!salaryOk ? 'A bérigény egész forintösszeg legyen, és az alsó határ ne legyen nagyobb a felsőnél.'
            : 'A mentéshez add meg a keresett pozíciót (legalább 3 karakter) és a bemutatkozást (legalább 20 karakter).'}
        </p>
      )}
      <div className="flex gap-3">
        <button type="submit" disabled={!canSave || saving}
          className="flex-1 py-4 piac-pill-active text-white font-semibold rounded-2xl transition-all hover:scale-[1.01] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2">
          <Save className="w-5 h-5" />{saving ? 'Mentés…' : 'Mentés'}
        </button>
        <button type="button" onClick={onCancel}
          className="px-6 py-4 piac-pill text-[#6b5f52] font-medium rounded-2xl hover:text-[#211d1a] transition-colors">
          Mégse
        </button>
      </div>
    </form>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

type MainTab = 'offers' | 'seekers';
type View = 'list' | 'detail' | 'create' | 'edit' | 'seeker-create' | 'seeker-detail' | 'seeker-edit';

// Kétszintű kategóriaszűrő: elöl a 12 főcsoport, kiválasztás után
// csak az adott főcsoport alkategóriái. Nem a 121 elemes lapos sor.
function JobCategoryChips({ group, category, onGroup, onCategory, wrap = false }: {
  group: string; category: string;
  onGroup: (g: string) => void; onCategory: (c: string) => void; wrap?: boolean;
}) {
  const subs = jobCategoriesOfGroup(group);
  const chip = (active: boolean) => `inline-flex min-h-[44px] items-center flex-shrink-0 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${active ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`;
  return (
    <div className="space-y-2">
      <div className={`flex gap-2 pb-1 ${wrap ? 'flex-wrap' : 'overflow-x-auto pr-2 no-scrollbar'}`} role="group" aria-label="Állás főcsoportok">
        <button type="button" aria-pressed={!group} onClick={() => onGroup('')} className={chip(!group)}>Összes</button>
        {JOB_CATEGORY_GROUPS.map((g) => (
          <button key={g.label} type="button" aria-pressed={group === g.label} onClick={() => onGroup(group === g.label ? '' : g.label)} className={chip(group === g.label)}>{g.label}</button>
        ))}
      </div>
      {group && subs.length > 1 && (
        <div className={`flex gap-2 pb-1 ${wrap ? 'flex-wrap' : 'overflow-x-auto pr-2 no-scrollbar'}`} role="group" aria-label={`${group} alkategóriák`}>
          <button type="button" aria-pressed={category === 'Összes'} onClick={() => onCategory('Összes')} className={chip(category === 'Összes')}>Mind: {group}</button>
          {subs.map((cat) => (
            <button key={cat} type="button" aria-pressed={category === cat} onClick={() => onCategory(cat)} className={chip(category === cat)}>{cat}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function JobsPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const { showToast } = useNotification();
  const { navigate, goBack, params, path } = useRouter();

  const [initialParams] = useState(initialUrlParams);
  const initialCategory = (value: string | null) => value && (JOB_CATEGORIES as readonly string[]).includes(value) ? value : 'Összes';
  const initialType = (value: string | null) => value && JOB_TYPE_LIST.some((t) => t.value === value) ? value : '';
  const initialShift = (value: string | null) => normalizeJobShift(value);
  const initialAudience = (value: string | null) => value === 'student' || value === 'retired' ? value : '';

  // Tab
  const [view, setViewState] = useState<View>('list');
  const setView = (v: View) => { setViewState(v); requestAnimationFrame(()=>window.scrollTo({top:0,behavior:'instant' as ScrollBehavior})); };
  const [mainTab, setMainTab] = useState<MainTab>(() => initialParams.get('tab') === 'seekers' ? 'seekers' : 'offers');
  const [reportUserId, setReportUserId] = useState<string | null>(null);

  // Job offers state
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobsError, setJobsError] = useState(false);
  const [seekersError, setSeekersError] = useState(false);
  const [search, setSearch] = useState(() => initialParams.get('q') || '');
  const [category, setCategory] = useState(() => initialCategory(initialParams.get('category')));
  const [categoryGroup, setCategoryGroup] = useState(() => jobCategoryGroupOf(initialCategory(initialParams.get('category'))) || (JOB_CATEGORY_GROUPS.some((g) => g.label === initialParams.get('group')) ? initialParams.get('group')! : ''));
  const [typeFilter, setTypeFilter] = useState(() => initialType(initialParams.get('type')));
  const [remoteOnly, setRemoteOnly] = useState(() => initialParams.get('remote') === '1');
  const [salaryMinFilter, setSalaryMinFilter] = useState(() => initialParams.get('salary') || '');
  const [shiftFilter, setShiftFilter] = useState(() => initialShift(initialParams.get('shift')));
  const [audienceFilter, setAudienceFilter] = useState(() => initialAudience(initialParams.get('audience')));
  const [distanceCenter, setDistanceCenter] = useState(() => initialParams.get('near') || '');
  const [distanceKmFilter, setDistanceKmFilter] = useState(() => initialParams.get('distance') || '');
  const [seekerTypeFilter, setSeekerTypeFilter] = useState(() => initialType(initialParams.get('seekerType')));
  const [seekerSalaryMinFilter, setSeekerSalaryMinFilter] = useState(() => initialParams.get('seekerSalary') || '');
  const [seekerShiftFilter, setSeekerShiftFilter] = useState(() => initialShift(initialParams.get('seekerShift')));
  const [seekerAudienceFilter, setSeekerAudienceFilter] = useState(() => initialAudience(initialParams.get('seekerAudience')));
  const [seekerSkillFilter, setSeekerSkillFilter] = useState(() => initialParams.get('seekerSkill') || '');
  const [seekerSettlementFilter, setSeekerSettlementFilter] = useState(() => initialParams.get('seekerSettlement') || '');
  const [seekerImmediateOnly, setSeekerImmediateOnly] = useState(() => initialParams.get('seekerImmediate') === '1');
  const [savingSeekerSearch, setSavingSeekerSearch] = useState(false);
  const [showFilters, setShowFilters] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [editingJob, setEditingJob] = useState<Job | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  // Nem létező állás/álláskereső részletező: a listára irányításig is
  // noindex + értelmes cím, ne a lista indexelhető metája öröklődjön.
  const [detailMissing, setDetailMissing] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  // Job seekers state
  const [seekerAds, setSeekerAds] = useState<JobSeekerAd[]>([]);
  const [seekersLoading, setSeekersLoading] = useState(true);
  const [seekerSearch, setSeekerSearch] = useState(() => initialParams.get('seekerQ') || initialParams.get('q') || '');
  const [seekerCategory, setSeekerCategory] = useState(() => initialCategory(initialParams.get('seekerCategory')));
  const [seekerCategoryGroup, setSeekerCategoryGroup] = useState(() => jobCategoryGroupOf(initialCategory(initialParams.get('seekerCategory'))) || (JOB_CATEGORY_GROUPS.some((g) => g.label === initialParams.get('seekerGroup')) ? initialParams.get('seekerGroup')! : ''));
  const [seekerRemoteOnly, setSeekerRemoteOnly] = useState(() => initialParams.get('seekerRemote') === '1');
  const [selectedSeekerAd, setSelectedSeekerAd] = useState<JobSeekerAd | null>(null);
  const [editingSeekerAd, setEditingSeekerAd] = useState<JobSeekerAd | null>(null);
  const [deletingSeekerAdId, setDeletingSeekerAdId] = useState<string | null>(null);
  const [contactSeekerAd, setContactSeekerAd] = useState<JobSeekerAd | null>(null);
  const [applyingJob, setApplyingJob] = useState<Job | null>(null);
  const [jobsTotal, setJobsTotal] = useState(0);
  const [seekersTotal, setSeekersTotal] = useState(0);
  const [jobsAllTotal, setJobsAllTotal] = useState<number | null>(null);
  const [seekersAllTotal, setSeekersAllTotal] = useState<number | null>(null);
  const [countsError, setCountsError] = useState(false);
  const [fetchedJobs, setFetchedJobs] = useState(0);
  const [fetchedSeekers, setFetchedSeekers] = useState(0);
  const [loadingMoreJobs, setLoadingMoreJobs] = useState(false);
  const [loadingMoreSeekers, setLoadingMoreSeekers] = useState(false);
  const [loadMoreJobsError, setLoadMoreJobsError] = useState(false);
  const [loadMoreSeekersError, setLoadMoreSeekersError] = useState(false);
  const [ownJobs, setOwnJobs] = useState<Job[]>([]);
  const [ownSeekers, setOwnSeekers] = useState<JobSeekerAd[]>([]);
  const [matchedSeekers, setMatchedSeekers] = useState<JobSeekerAd[]>([]);
  const [matchedSeekersCount, setMatchedSeekersCount] = useState(0);
  const [matchedJobs, setMatchedJobs] = useState<Job[]>([]);
  const [matchedJobsCount, setMatchedJobsCount] = useState(0);
  const jobsSeq = useRef(0);
  const seekersSeq = useRef(0);

  // Részletezőben tartalomspecifikus előnézet: borító, ha nincs logó/
  // profilkép, ha az sincs, kategóriakép. SPA-korlát: a Facebook
  // előnézetet a szerveroldali index.html adja, ez a böngészőben futó
  // crawlereknél és a megosztott szövegben érvényesül.
  useSEO(
    detailMissing
      ? { title: 'A hirdetés nem található', description: undefined, path, noindex: true }
      : view === 'detail' && selectedJob
      ? {
          title: `${selectedJob.title} – ${selectedJob.company}`,
          description: `${selectedJob.title} állás ${selectedJob.company} cégnél${selectedJob.location ? `, ${selectedJob.location}` : ''}. Jelentkezz a PiacPrón, reklám nélkül.`,
          image: [selectedJob.cover_url, selectedJob.logo_url].find((url) => url && !isLegacyZoneImage(url)) || JOB_DEFAULT_IMAGE,
          path: `/jobs/${selectedJob.id}`,
          type: 'article',
        }
      : view === 'seeker-detail' && selectedSeekerAd
        ? {
            title: `${selectedSeekerAd.title} – álláskereső`,
            description: `${selectedSeekerAd.title} munkát keres${selectedSeekerAd.location ? `, ${selectedSeekerAd.location}` : ''}. Írj neki a PiacPrón, reklám nélkül.`,
            image: [selectedSeekerAd.cover_url, selectedSeekerAd.photo_url].find((url) => url && !isLegacyZoneImage(url)) || JOB_DEFAULT_IMAGE,
            path: `/jobs/seeker/${selectedSeekerAd.id}`,
            type: 'article',
          }
        : SEO_PAGES.jobs,
  );
  useEffect(() => { if (path === '/jobs') setDetailMissing(false); }, [path]);

  // Szűrés állapota megosztható linkben (csak lista nézetben, hogy a
  // részletező és feladási címeket ne írja felül).
  useUrlFilterSync('/jobs', {
    tab: mainTab === 'seekers' ? 'seekers' : undefined,
    q: search.trim() || undefined,
    category: category !== 'Összes' ? category : undefined,
    group: category === 'Összes' && categoryGroup ? categoryGroup : undefined,
    type: typeFilter || undefined,
    remote: remoteOnly || undefined,
    salary: salaryMinFilter || undefined,
    shift: shiftFilter || undefined,
    audience: audienceFilter || undefined,
    near: distanceCenter || undefined,
    distance: distanceCenter && distanceKmFilter ? distanceKmFilter : undefined,
    seekerQ: seekerSearch.trim() && seekerSearch.trim() !== search.trim() ? seekerSearch.trim() : undefined,
    seekerCategory: seekerCategory !== 'Összes' ? seekerCategory : undefined,
    seekerGroup: seekerCategory === 'Összes' && seekerCategoryGroup ? seekerCategoryGroup : undefined,
    seekerType: seekerTypeFilter || undefined,
    seekerRemote: seekerRemoteOnly || undefined,
    seekerSalary: seekerSalaryMinFilter || undefined,
    seekerShift: seekerShiftFilter || undefined,
    seekerAudience: seekerAudienceFilter || undefined,
    seekerSkill: seekerSkillFilter || undefined,
    seekerSettlement: seekerSettlementFilter || undefined,
    seekerImmediate: seekerImmediateOnly || undefined,
    view: ['create', 'edit', 'seeker-create', 'seeker-edit'].includes(view) ? view : undefined,
    edit: view === 'edit' ? editingJob?.id : view === 'seeker-edit' ? editingSeekerAd?.id : undefined,
  }, path === '/jobs' && view !== 'detail' && view !== 'seeker-detail');

  // Recommendation engine state
  const [userInteractions, setUserInteractions] = useState<{
    categories: Record<string, number>;
    locations: Record<string, number>;
    keywords: string[];
  }>({ categories: {}, locations: {}, keywords: [] });

  // Szűrőváltáskor az első oldalról indulunk (keresés debounce-szal).
  useEffect(() => {
    setJobsLoading(true);
    const t = setTimeout(() => fetchJobsPage(0), search ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category, categoryGroup, typeFilter, remoteOnly, salaryMinFilter, shiftFilter, audienceFilter, user?.id]);
  useEffect(() => {
    setSeekersLoading(true);
    const t = setTimeout(() => fetchSeekersPage(0), seekerSearch ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekerSearch, seekerCategory, seekerCategoryGroup, seekerRemoteOnly, seekerTypeFilter, seekerSalaryMinFilter, seekerShiftFilter, seekerAudienceFilter, seekerSkillFilter, seekerSettlementFilter, seekerImmediateOnly, user?.id]);
  useEffect(() => { fetchCounts(); }, []);
  useEffect(() => { fetchOwnAds(); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Kategória-egyezéses ajánlások a részletező nézethez (korlátozott).
  useEffect(() => {
    if (view === 'detail' && selectedJob) fetchMatchedSeekers(selectedJob.category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, selectedJob?.id, selectedJob?.category]);
  useEffect(() => {
    if (view === 'seeker-detail' && selectedSeekerAd) fetchMatchedJobs(selectedSeekerAd.category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, selectedSeekerAd?.id, selectedSeekerAd?.category]);
  useEffect(() => { if (!user && view !== 'list' && view !== 'detail' && view !== 'seeker-detail') { setView('list'); setEditingJob(null); setEditingSeekerAd(null); } }, [user, view]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    // Globális keresőből érkező kulcsszó: állások és álláskeresők is szűrődnek.
    const q = sp.get('q');
    if (q) { setSearch(q); if (!sp.get('seekerQ')) setSeekerSearch(q); }
    if ((sp.get('create') === '1' || sp.get('create') === 'seeker') && !authLoading && !user) {
      navigate(`/login?next=${encodeURIComponent(`/jobs?create=${sp.get('create')}`)}`);
    } else if (sp.get('create') === '1' && user) {
      setMainTab('offers');
      setView('create');
    } else if (sp.get('create') === 'seeker' && user) {
      setMainTab('seekers');
      setView('seeker-create');
    }
  }, [user, authLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (path.startsWith('/jobs/seeker/')) return;
    const jobId = params.id;
    if (!jobId || jobsLoading) return;

    const fromList = jobs.find((j) => j.id === jobId);
    if (fromList) {
      setSelectedJob(fromList);
      setView('detail');
      setMainTab('offers');
      return;
    }

    let cancelled = false;
    (async () => {
      const { data, error } = await runResilient((select, core, minimal) => {
        let query = supabase.from('jobs').select(select).eq('id', jobId);
        if (!minimal) query = query.eq('status', 'active');
        if (!core && !minimal) {
          query = query.eq('moderation_status', 'active')
            .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
        }
        return query.maybeSingle();
      }, `${jobColumns(Boolean(user), true)}, poster:profiles(${JOB_POSTER_COLUMNS})`,
      `${CORE_JOB_COLUMNS}, poster:profiles(${CORE_PROFILE_COLUMNS})`, MINIMAL_JOB_COLUMNS);
      let jobData: unknown = data;
      if (!jobData && !error && user) {
        // Függő állás előnézete feladónak/adminnak: RLS dönt, idegennek üres.
        const fb = await supabase.from('jobs').select(MINIMAL_JOB_COLUMNS).eq('id', jobId).maybeSingle();
        if (!cancelled && fb.data) jobData = fb.data;
      }
      if (cancelled) return;
      if (jobData) {
        setDetailMissing(false);
        setSelectedJob(jobData as Job);
        setView('detail');
        setMainTab('offers');
      } else if (error) {
        setDetailMissing(true);
        showToast('error', 'Betöltési hiba', 'Az álláshirdetés most nem tölthető be. Próbáld újra később.');
        navigate('/jobs');
      } else {
        setDetailMissing(true);
        showToast('error', 'Nem található', 'Az álláshirdetés nem elérhető.');
        navigate('/jobs');
      }
    })();

    return () => { cancelled = true; };
  }, [params.id, path, jobs, jobsLoading, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const seekerId = params.seekerId;
    if (!path.startsWith('/jobs/seeker/') || !seekerId || seekersLoading) return;

    const fromList = seekerAds.find((s) => s.id === seekerId);
    if (fromList) {
      setSelectedSeekerAd(fromList);
      setView('seeker-detail');
      setMainTab('seekers');
      return;
    }

    let cancelled = false;
    (async () => {
      const { data, error } = await runResilient((select, core, minimal) => {
        let query = supabase.from('job_seeker_ads').select(select).eq('id', seekerId);
        if (!minimal) query = query.in('status', ['active', 'found_job']);
        if (!core && !minimal) {
          query = query.eq('moderation_status', 'active')
            .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`);
        }
        return query.maybeSingle();
      }, `${seekerColumns(Boolean(user), true)}, user:profiles(${SEEKER_USER_COLUMNS})`,
      `${CORE_SEEKER_COLUMNS}, user:profiles(${CORE_PROFILE_COLUMNS})`, MINIMAL_SEEKER_COLUMNS);
      let seekerData: unknown = data;
      if (!seekerData && !error && user) {
        const fb = await supabase.from('job_seeker_ads').select(MINIMAL_SEEKER_COLUMNS).eq('id', seekerId).maybeSingle();
        if (!cancelled && fb.data) seekerData = fb.data;
      }
      if (cancelled) return;
      if (seekerData) {
        setDetailMissing(false);
        setSelectedSeekerAd(seekerData as JobSeekerAd);
        setView('seeker-detail');
        setMainTab('seekers');
      } else if (error) {
        setDetailMissing(true);
        showToast('error', 'Betöltési hiba', 'Az álláskereső hirdetés most nem tölthető be. Próbáld újra később.');
        navigate('/jobs');
      } else {
        setDetailMissing(true);
        showToast('error', 'Nem található', 'Az álláskereső hirdetés nem elérhető.');
        navigate('/jobs');
      }
    })();

    return () => { cancelled = true; };
  }, [params.seekerId, path, seekerAds, seekersLoading, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Feladás/szerkesztés visszaállítása az URL-ből (frissítés, megosztott link).
  const restoredViewRef = useRef('');
  useEffect(() => {
    if (path !== '/jobs' || authLoading) return;
    const sp = new URLSearchParams(window.location.search);
    const urlView = sp.get('view');
    if (!urlView || restoredViewRef.current === `${urlView}:${sp.get('edit') || ''}`) return;
    if (!['create', 'edit', 'seeker-create', 'seeker-edit'].includes(urlView)) return;
    if (!user) {
      restoredViewRef.current = `${urlView}:${sp.get('edit') || ''}`;
      navigate(`/login?next=${encodeURIComponent(`/jobs?view=${urlView}${sp.get('edit') ? `&edit=${sp.get('edit')}` : ''}`)}`);
      return;
    }
    if (urlView === 'create') { restoredViewRef.current = 'create:'; setMainTab('offers'); setView('create'); }
    else if (urlView === 'seeker-create') { restoredViewRef.current = 'seeker-create:'; setMainTab('seekers'); setView('seeker-create'); }
    else if (urlView === 'edit') {
      const job = [...ownJobs, ...jobs].find((j) => j.id === sp.get('edit'));
      if (job) { restoredViewRef.current = `edit:${job.id}`; setEditingJob(job); setMainTab('offers'); setView('edit'); }
    } else if (urlView === 'seeker-edit') {
      const ad = [...ownSeekers, ...seekerAds].find((s) => s.id === sp.get('edit'));
      if (ad) { restoredViewRef.current = `seeker-edit:${ad.id}`; setEditingSeekerAd(ad); setMainTab('seekers'); setView('seeker-edit'); }
    }
  }, [path, user, authLoading, ownJobs, jobs, ownSeekers, seekerAds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Böngésző-visszával lista-URL-re érve a részletező nézet zárul.
  useEffect(() => {
    if (path === '/jobs' && (view === 'detail' || view === 'seeker-detail')) {
      setView('list');
      setSelectedJob(null);
      setSelectedSeekerAd(null);
    }
  }, [path, view]);

  const loadUserInteractionsRef = useRef<() => Promise<void>>(async () => undefined);
  const trackInteractionRef = useRef<(type: 'view_job' | 'view_seeker' | 'search' | 'filter_category' | 'filter_location', opts: { category?: string; location?: string; keywords?: string; jobId?: string; seekerAdId?: string }) => Promise<void>>(async () => undefined);
  useEffect(() => { if (user) void loadUserInteractionsRef.current(); }, [user]);

  // Track search queries with debounce
  useEffect(() => {
    if (!user || !search.trim() || search.trim().length < 3) return;
    const timer = setTimeout(() => {
      void trackInteractionRef.current('search', { keywords: search.trim().toLowerCase() });
    }, 1500);
    return () => clearTimeout(timer);
  }, [search, user]);

  useEffect(() => {
    if (!user || !seekerSearch.trim() || seekerSearch.trim().length < 3) return;
    const timer = setTimeout(() => {
      void trackInteractionRef.current('search', { keywords: seekerSearch.trim().toLowerCase() });
    }, 1500);
    return () => clearTimeout(timer);
  }, [seekerSearch, user]);

  // Track category filter clicks
  useEffect(() => {
    if (!user || category === 'Összes') return;
    void trackInteractionRef.current('filter_category', { category });
  }, [category, user]);

  useEffect(() => {
    if (!user || seekerCategory === 'Összes') return;
    void trackInteractionRef.current('filter_category', { category: seekerCategory });
  }, [seekerCategory, user]);

  // ── Data fetching ──────────────────────────────────────────────────────────

  function isHighTrustUser() {
    const own = user && profile?.id === user.id ? profile : null;
    return (own?.trust_level ?? 1) >= 3 || !!own?.is_admin || !!own?.is_super_admin;
  }

  // moderation_status oszlop hiányában (régi séma) nélküle próbáljuk újra.
  type ModerationResult = { data: unknown; error: { message?: string; code?: string } | null; count?: number | null };
  async function runWithModeration(build: (withModeration: boolean) => PromiseLike<ModerationResult>): Promise<ModerationResult> {
    let result = await build(true);
    // Séma-hiba (hiányzó új oszlop az SQL-sor előtt) esetén alap-oszloplistával
    // újrapróbálkozunk; az álláskereső új mezői (skill_tags stb.) is ide tartoznak,
    // nélkülük a teljes lista betöltési hibát mutatott.
    if (result?.error && (result.error.code === '42703' || result.error.code === 'PGRST204'
      || /moderation_status|poster_trust_level|applications_count|successful_applicants_count|job_rating|shift|work_hours|suitable_for|cover_url|photo_url|skill_tags|languages|certificates|has_driving_licence|has_own_car|available_immediately|available_from|travel_radius_km|preferred_settlements|found_job_at/i.test(result.error.message || ''))) {
      result = await build(false);
    }
    return result;
  }

  // Nyilvános lista minden fokozaton (full/core/minimal) ugyanazt a
  // kanonikus kritériumot használja, mint a fejléc/admin számláló.
  // A withModeration paraméter történeti: nyilvános listán sosem tágítunk,
  // különben RLS tulajdonos/admin kivétellel függő sor is megjelenne.
  function jobsBaseQuery(_withModeration: boolean, select: string, countExact = false, head = false) {
    return applyPublicJobCriteria(supabase.from('jobs')
      .select(select, countExact ? { count: 'exact', head } : undefined));
  }

  function seekersBaseQuery(_withModeration: boolean, select: string, countExact = false, head = false) {
    return applyPublicJobCriteria(supabase.from('job_seeker_ads')
      .select(select, countExact ? { count: 'exact', head } : undefined));
  }

  /** offset=0: első oldal (szűrőváltás); offset>0: következő oldal hozzáfűzése. */
  async function fetchJobsPage(offset = 0) {
    const seq = ++jobsSeq.current;
    const append = offset > 0;
    if (append) { setLoadingMoreJobs(true); setLoadMoreJobsError(false); }
    else setJobsLoading(true);
    const { from, to } = pageRange(offset, PAGE_SIZE);
    let data, error, count;
    try {
      ({ data, error, count } = await runResilient((select, core, _minimal) => {
        let query = jobsBaseQuery(true, select, true);
        {

          const searchFilter = ilikeOrFilter(['title', 'company', 'description', 'location', 'category'], search);
          if (searchFilter) query = query.or(searchFilter);
          if (category !== 'Összes') query = query.eq('category', category);
          else if (categoryGroup) query = query.in('category', [...jobCategoriesOfGroup(categoryGroup)]);
          if (typeFilter) query = query.eq('type', typeFilter);
          if (remoteOnly) query = query.eq('remote', true);
          const salaryFloor = salaryMinFilter ? Number(salaryMinFilter) : NaN;
          if (Number.isFinite(salaryFloor) && salaryFloor > 0) {
            query = query.or(`salary_max.gte.${salaryFloor},salary_min.gte.${salaryFloor}`);
          }
          if (!core) {
            if (shiftFilter) query = query.eq('shift', shiftFilter);
            if (audienceFilter === 'student') query = query.eq('suitable_for_student', true);
            if (audienceFilter === 'retired') query = query.eq('suitable_for_retired', true);
          }
        }
        return query.order('created_at', { ascending: false }).order('id', { ascending: true }).range(from, to);
      }, `${jobColumns(Boolean(user), true)}, poster:profiles(${JOB_POSTER_COLUMNS})`, `${CORE_JOB_COLUMNS}, poster:profiles(${CORE_PROFILE_COLUMNS})`, MINIMAL_JOB_COLUMNS));
    } catch {
      if (seq !== jobsSeq.current) return;
      if (append) setLoadMoreJobsError(true);
      else { setJobsError(true); setJobs([]); setJobsTotal(0); setFetchedJobs(0); }
      setJobsLoading(false); setLoadingMoreJobs(false);
      return;
    }
    if (seq !== jobsSeq.current) return; // elavult válasz
    if (error) {
      if (append) setLoadMoreJobsError(true);
      else { setJobsError(true); setJobs([]); setJobsTotal(0); setFetchedJobs(0); }
      setJobsLoading(false); setLoadingMoreJobs(false);
      return;
    }
    const rows = ((data || []) as unknown as Job[]).filter((row) => isPublicJobRow(row));
    setJobsError(false);
    setJobsTotal(count ?? offset + rows.length);
    setFetchedJobs(offset + rows.length);
    setJobs((prev) => (append ? appendUniqueById(prev, rows) : rows));
    setJobsLoading(false); setLoadingMoreJobs(false);
  }

  async function fetchSeekersPage(offset = 0) {
    const seq = ++seekersSeq.current;
    const append = offset > 0;
    if (append) { setLoadingMoreSeekers(true); setLoadMoreSeekersError(false); }
    else setSeekersLoading(true);
    const { from, to } = pageRange(offset, PAGE_SIZE);
    let data, error, count;
    try {
      ({ data, error, count } = await runResilient((select, core, minimal) => {
        let query = seekersBaseQuery(true, select, true);
        const withModeration = !core && !minimal;
      const searchFilter = ilikeOrFilter(['title', 'description', 'location', 'category'], seekerSearch);
      if (searchFilter) query = query.or(searchFilter);
      if (seekerCategory !== 'Összes') query = query.eq('category', seekerCategory);
      else if (seekerCategoryGroup) query = query.in('category', [...jobCategoriesOfGroup(seekerCategoryGroup)]);
      if (seekerRemoteOnly) query = query.eq('remote', true);
      if (seekerTypeFilter) query = query.eq('type', seekerTypeFilter);
      const seekerSalaryFloor = seekerSalaryMinFilter ? Number(seekerSalaryMinFilter) : NaN;
      if (!minimal && Number.isFinite(seekerSalaryFloor) && seekerSalaryFloor > 0) {
        query = query.or(`expected_salary_max.gte.${seekerSalaryFloor},expected_salary_min.gte.${seekerSalaryFloor}`);
      }
      if (withModeration) {
        if (seekerShiftFilter) query = query.eq('shift', seekerShiftFilter);
        if (seekerAudienceFilter === 'student') query = query.eq('suitable_for_student', true);
        if (seekerAudienceFilter === 'retired') query = query.eq('suitable_for_retired', true);
        if (seekerSkillFilter.trim()) query = query.contains('skill_tags', [seekerSkillFilter.trim()]);
        if (seekerSettlementFilter.trim()) query = query.ilike('location', `%${seekerSettlementFilter.trim().replace(/[%_]/g, '')}%`);
        if (seekerImmediateOnly) query = query.eq('available_immediately', true);
      }
        return query.order('created_at', { ascending: false }).order('id', { ascending: true }).range(from, to);
      }, `${seekerColumns(Boolean(user), true)}, user:profiles(${SEEKER_USER_COLUMNS})`,
      `${CORE_SEEKER_COLUMNS}, user:profiles(${CORE_PROFILE_COLUMNS})`, MINIMAL_SEEKER_COLUMNS));
    } catch {
      if (seq !== seekersSeq.current) return;
      if (append) setLoadMoreSeekersError(true);
      else { setSeekersError(true); setSeekerAds([]); setSeekersTotal(0); setFetchedSeekers(0); }
      setSeekersLoading(false); setLoadingMoreSeekers(false);
      return;
    }
    if (seq !== seekersSeq.current) return;
    if (error) {
      if (append) setLoadMoreSeekersError(true);
      else { setSeekersError(true); setSeekerAds([]); setSeekersTotal(0); setFetchedSeekers(0); }
      setSeekersLoading(false); setLoadingMoreSeekers(false);
      return;
    }
    const rows = ((data || []) as unknown as JobSeekerAd[]).filter((row) => isPublicJobRow(row));
    setSeekersError(false);
    setSeekersTotal(count ?? offset + rows.length);
    setFetchedSeekers(offset + rows.length);
    setSeekerAds((prev) => (append ? appendUniqueById(prev, rows) : rows));
    setSeekersLoading(false); setLoadingMoreSeekers(false);
  }

  // Fejléc/fül számlálók: kanonikus nyilvános lista-kritérium mindenhol.
  async function fetchCounts() {
    try {
      const [jobs, seekers] = await Promise.all([countPublicJobs(), countPublicJobSeekers()]);
      if (jobs !== null) setJobsAllTotal(jobs);
      if (seekers !== null) setSeekersAllTotal(seekers);
      // Hiba esetén nem ragadhat '…' állapotban a számláló: '–' + újrapróbálás.
      setCountsError(jobs === null || seekers === null);
    } catch {
      setCountsError(true);
    }
  }

  async function fetchOwnAds() {
    if (!user) { setOwnJobs([]); setOwnSeekers([]); return; }
    const [jobsSettled, seekersSettled] = await Promise.allSettled([
      runWithModeration((withModeration) => supabase.from('jobs')
        .select(`${jobColumns(true, withModeration)}, poster:profiles(${JOB_POSTER_COLUMNS})`)
        .eq('poster_id', user.id).neq('status', 'deleted')
        .order('created_at', { ascending: false }).order('id', { ascending: true })
        .limit(OWN_ADS_CAP)),
      runWithModeration((withModeration) => supabase.from('job_seeker_ads')
        .select(`${seekerColumns(true, withModeration)}, user:profiles(${SEEKER_USER_COLUMNS})`)
        .eq('user_id', user.id).neq('status', 'deleted')
        .order('created_at', { ascending: false }).order('id', { ascending: true })
        .limit(OWN_ADS_CAP)),
    ]);
    const jobsRes = jobsSettled.status === 'fulfilled' ? jobsSettled.value : null;
    const seekersRes = seekersSettled.status === 'fulfilled' ? seekersSettled.value : null;
    if (jobsRes && !jobsRes.error) setOwnJobs((jobsRes.data || []) as Job[]);
    if (seekersRes && !seekersRes.error) setOwnSeekers((seekersRes.data || []) as JobSeekerAd[]);
  }

  async function fetchMatchedSeekers(jobCategory: string) {
    let data, error, count;
    try {
      ({ data, error, count } = await runWithModeration((withModeration) =>
      seekersBaseQuery(withModeration, `${seekerColumns(Boolean(user), withModeration)}, user:profiles(${SEEKER_USER_COLUMNS})`, true)
        .eq('category', jobCategory)
        .order('created_at', { ascending: false }).order('id', { ascending: true })
        .limit(MATCHED_CAP)));
    } catch { setMatchedSeekers([]); setMatchedSeekersCount(0); return; }
    if (error) { setMatchedSeekers([]); setMatchedSeekersCount(0); return; }
    setMatchedSeekers((data || []) as JobSeekerAd[]);
    setMatchedSeekersCount(count ?? ((data || []) as unknown[]).length);
  }

  async function fetchMatchedJobs(seekerCategoryValue: string) {
    let data, error, count;
    try {
      ({ data, error, count } = await runWithModeration((withModeration) =>
      jobsBaseQuery(withModeration, `${jobColumns(Boolean(user), withModeration)}, poster:profiles(${JOB_POSTER_COLUMNS})`, true)
        .eq('category', seekerCategoryValue)
        .order('created_at', { ascending: false }).order('id', { ascending: true })
        .limit(MATCHED_CAP)));
    } catch { setMatchedJobs([]); setMatchedJobsCount(0); return; }
    if (error) { setMatchedJobs([]); setMatchedJobsCount(0); return; }
    setMatchedJobs((data || []) as Job[]);
    setMatchedJobsCount(count ?? ((data || []) as unknown[]).length);
  }

  // CRUD utáni frissítés: első oldal + számlálók + saját hirdetések.
  async function fetchJobs() {
    await Promise.all([fetchJobsPage(0), fetchCounts(), fetchOwnAds()]);
  }

  async function fetchSeekerAds() {
    await Promise.all([fetchSeekersPage(0), fetchCounts(), fetchOwnAds()]);
  }

  // ── Recommendation engine ─────────────────────────────────────────────────

  async function loadUserInteractions() {
    if (!user) return;
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data } = await supabase
      .from('user_job_interactions')
      .select('interaction_type, category, location, keywords, interaction_count')
      .eq('user_id', user.id)
      .gte('last_interacted_at', since)
      .order('last_interacted_at', { ascending: false })
      .limit(500);
    if (!data) return;
    const categories: Record<string, number> = {};
    const locations: Record<string, number> = {};
    const keywordMap: Record<string, number> = {};
    for (const row of data) {
      if (row.category) categories[row.category] = (categories[row.category] || 0) + row.interaction_count;
      if (row.location) locations[row.location] = (locations[row.location] || 0) + row.interaction_count;
      if (row.keywords) {
        for (const kw of row.keywords.split(' ').filter(Boolean)) {
          keywordMap[kw] = (keywordMap[kw] || 0) + row.interaction_count;
        }
      }
    }
    const keywords = Object.entries(keywordMap).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k]) => k);
    setUserInteractions({ categories, locations, keywords });
  }

  const trackInteraction = useCallback(async (
    type: 'view_job' | 'view_seeker' | 'search' | 'filter_category' | 'filter_location',
    opts: { category?: string; location?: string; keywords?: string; jobId?: string; seekerAdId?: string }
  ) => {
    if (!user) return;
    const cat = opts.category || '';
    const loc = opts.location || '';
    const kw = opts.keywords || '';
    // upsert by matching on user+type+category+location+keywords
    const { data: existing } = await supabase
      .from('user_job_interactions')
      .select('id, interaction_count')
      .eq('user_id', user.id)
      .eq('interaction_type', type)
      .eq('category', cat)
      .eq('location', loc)
      .eq('keywords', kw)
      .maybeSingle();
    if (existing) {
      await supabase.from('user_job_interactions').update({
        interaction_count: existing.interaction_count + 1,
        last_interacted_at: new Date().toISOString(),
        ...(opts.jobId ? { job_id: opts.jobId } : {}),
        ...(opts.seekerAdId ? { seeker_ad_id: opts.seekerAdId } : {}),
      }).eq('id', existing.id);
    } else {
      await supabase.from('user_job_interactions').insert({
        user_id: user.id,
        interaction_type: type,
        category: cat,
        location: loc,
        keywords: kw,
        job_id: opts.jobId || null,
        seeker_ad_id: opts.seekerAdId || null,
        interaction_count: 1,
        last_interacted_at: new Date().toISOString(),
      });
    }
    // refresh interactions in background
    void loadUserInteractionsRef.current();
  }, [user]);

  loadUserInteractionsRef.current = loadUserInteractions;
  trackInteractionRef.current = trackInteraction;

  // Score a job for the current user based on interaction history
  function scoreJob(job: Job): number {
    let score = 0;
    const catWeight = userInteractions.categories[job.category] || 0;
    score += catWeight * 3;
    // location match: extract county from job location
    const jobCounty = job.location.split(', ').pop() || job.location;
    const locWeight = userInteractions.locations[jobCounty] || 0;
    score += locWeight * 2;
    // keyword match in title/company/description
    const text = `${job.title} ${job.company} ${job.description}`.toLowerCase();
    for (const kw of userInteractions.keywords) {
      if (text.includes(kw.toLowerCase())) score += 1;
    }
    // own seeker ad category match: strong boost
    if (mySeekingCategory && job.category === mySeekingCategory) score += 10;
    return score;
  }

  // Score a seeker ad for the current user
  function scoreSeekerAd(ad: JobSeekerAd): number {
    let score = 0;
    const catWeight = userInteractions.categories[ad.category] || 0;
    score += catWeight * 3;
    const adCounty = ad.location.split(', ').pop() || ad.location;
    const locWeight = userInteractions.locations[adCounty] || 0;
    score += locWeight * 2;
    const text = `${ad.title} ${ad.description}`.toLowerCase();
    for (const kw of userInteractions.keywords) {
      if (text.includes(kw.toLowerCase())) score += 1;
    }
    if (myPostingCategory && ad.category === myPostingCategory) score += 10;
    return score;
  }

  // ── Job offer CRUD ─────────────────────────────────────────────────────────

  async function uploadJobImage(file: File, adId: string, kind: 'logo' | 'cover' | 'photo' | 'seeker-cover'): Promise<string | null> {
    if (!user || validateImageFile(file)) return null;
    let prepared;
    try {
      prepared = await prepareImageForUpload(file, kind === 'logo' ? 'logo' : kind === 'photo' ? 'profile' : 'cover');
    } catch {
      return null;
    }
    const path = kind === 'logo'
      ? `${user.id}/${adId}.${prepared.ext}`
      : `${user.id}/${adId}-${kind}.${prepared.ext}`;
    const { error } = await supabase.storage.from('job-images').upload(path, prepared.blob, { upsert: true, contentType: prepared.contentType });
    if (error) return null;
    const { data } = supabase.storage.from('job-images').getPublicUrl(path);
    return data.publicUrl + `?t=${Date.now()}`;
  }

  async function uploadLogo(file: File, jobId: string): Promise<string | null> {
    return uploadJobImage(file, jobId, 'logo');
  }

  async function handleJobCreate(d: JobFormState, logoFile: File | null, coverFile: File | null) {
    if (!user) { navigate('/login?next=/jobs?create=1'); return; }
    if (d.title.trim().length < 3 || d.company.trim().length < 2 || d.description.trim().length < 20) { showToast('error', 'Hiányzó adat', 'A pozíció, a cég és legalább 20 karakteres leírás kötelező.'); return; }
    const salaryMin = d.salaryMin ? Number(d.salaryMin) : null;
    const salaryMax = d.salaryMax ? Number(d.salaryMax) : null;
    if ((salaryMin != null && (!Number.isInteger(salaryMin) || salaryMin <= 0)) || (salaryMax != null && (!Number.isInteger(salaryMax) || salaryMax <= 0)) || (salaryMin != null && salaryMax != null && salaryMin > salaryMax)) { showToast('error', 'Hibás bérsáv', 'A bér egész forintösszeg legyen, és az alsó határ ne legyen nagyobb a felsőnél.'); return; }
    setUploadingLogo(true);
    const isHighTrust = isHighTrustUser();
    const baseJob = {
      poster_id: user.id,
      title: d.title.trim(), company: d.company.trim(), description: d.description.trim(),
      category: d.category, type: d.type, location: d.location.trim(), remote: d.remote,
      salary_min: d.salaryMin ? parseInt(d.salaryMin, 10) : null,
      salary_max: d.salaryMax ? parseInt(d.salaryMax, 10) : null,
      contact_email: d.contactEmail.trim(), contact_phone: d.contactPhone.trim(),
      status: 'active', expires_at: jobExpiryFromNow(),
    };
    const jobExtra = {
      shift: normalizeJobShift(d.shift) || null, work_hours: d.workHours.trim() || null,
      suitable_for_student: d.suitableForStudent, suitable_for_retired: d.suitableForRetired,
    };
    const { data: newJobRow, error } = await insertJobRow('jobs', {
      ...baseJob, ...jobExtra,
      moderation_status: isHighTrust ? 'active' : 'pending',
      poster_trust_level: profile?.id === user.id ? profile.trust_level ?? 1 : 1,
    });
    const newJob = newJobRow as (Job & { logo_url?: string | null; cover_url?: string | null }) | null;
    if (error || !newJob) { setUploadingLogo(false); showToast('error', 'Álláshirdetés nem mentődött el', `${error?.message || 'Ismeretlen adatbázishiba'}${error?.code ? ` (${error.code})` : ''}`); return; }
    let logoUrl: string | null = newJob.logo_url ?? null;
    let coverUrl: string | null = newJob.cover_url ?? null;
    if (logoFile) {
      const url = await uploadLogo(logoFile, newJob.id);
      if (url) {
        logoUrl = url;
        await supabase.from('jobs').update({ logo_url: url }).eq('id', newJob.id).eq('poster_id', user.id);
      } else showToast('error', 'A logó nem töltődött fel', 'A hirdetés logó nélkül jelent meg; szerkesztéssel pótolhatod.');
    }
    if (coverFile) {
      const url = await uploadJobImage(coverFile, newJob.id, 'cover');
      if (url) {
        const { error: coverError } = await supabase.from('jobs')
          .update({ cover_url: url }).eq('id', newJob.id).eq('poster_id', user.id);
        if (coverError) {
          showToast('error', 'A borítókép még nem menthető', 'A hirdetés megjelent alapképpel; az adatbázis-frissítés után szerkesztéssel pótolhatod.');
        } else coverUrl = url;
      } else showToast('error', 'A borítókép nem töltődött fel', 'A hirdetés alapképpel jelent meg; szerkesztéssel pótolhatod.');
    }
    setUploadingLogo(false);
    if (isHighTrust) {
      showToast('success', 'Hirdetés feladva', 'Az állás sikeresen megjelent.');
    } else {
      showToast('success', 'Beküldve', 'Új vagy alacsony bizalmi szintű fióknál moderációra vár; egyébként azonnal megjelenik.');
    }
    await fetchJobs();
    if (isHighTrust) {
      setSelectedJob({ ...newJob, logo_url: logoUrl, cover_url: coverUrl } as Job);
      setMainTab('offers');
      setView('detail');
      navigate(`/jobs/${newJob.id}?share=1`);
    } else {
      setView('list');
    }
  }

  async function handleJobEdit(d: JobFormState, logoFile: File | null, coverFile: File | null) {
    if (!editingJob || !user || editingJob.poster_id !== user.id) return;
    setUploadingLogo(true);
    let logoUrl = editingJob.logo_url;
    if (logoFile) { const url = await uploadLogo(logoFile, editingJob.id); if (url) logoUrl = url; }
    let coverUrl = editingJob.cover_url ?? null;
    if (coverFile) {
      const url = await uploadJobImage(coverFile, editingJob.id, 'cover');
      if (url) coverUrl = url;
      else showToast('error', 'A borítókép nem töltődött fel', 'A hirdetés a korábbi képpel mentődik.');
    }
    const jobEditBase = {
      title: d.title.trim(), company: d.company.trim(), description: d.description.trim(),
      category: d.category, type: d.type, location: d.location.trim(), remote: d.remote,
      salary_min: d.salaryMin ? parseInt(d.salaryMin) : null,
      salary_max: d.salaryMax ? parseInt(d.salaryMax) : null,
      contact_email: d.contactEmail.trim(), contact_phone: d.contactPhone.trim(), logo_url: logoUrl,
    };
    const { data: updated, error } = await updateJobRow('jobs', {
      ...jobEditBase,
      cover_url: coverUrl,
      shift: normalizeJobShift(d.shift) || null, work_hours: d.workHours.trim() || null,
      suitable_for_student: d.suitableForStudent, suitable_for_retired: d.suitableForRetired,
    }, [['id', editingJob.id], ['poster_id', user.id]]);
    setUploadingLogo(false);
    if (error || !updated?.length) { showToast('error', 'Hiba', 'Mentés sikertelen: a hirdetés nem található vagy nem a tiéd.'); return; }
    showToast('success', 'Mentve', isHighTrustUser()
      ? 'Hirdetés frissítve.'
      : 'Hirdetés frissítve. Érdemi módosítás után moderációra kerülhet, addig nem nyilvános.');
    await fetchJobs();
    setView('list'); setEditingJob(null);
  }

  async function handleJobDelete(id: string) {
    if (!user) return; const { data: deleted, error } = await supabase.from('jobs').delete().eq('id', id).eq('poster_id', user.id).select('id');
    setDeletingJobId(null);
    if (error || !deleted?.length) { showToast('error', 'Hiba', 'A törlés sikertelen: a hirdetés nem található vagy nem a tiéd.'); return; }
    showToast('success', 'Törölve', 'Hirdetés eltávolítva.');
    await fetchJobs();
    if (selectedJob?.id === id) { setSelectedJob(null); setView('list'); navigate('/jobs'); }
  }

  async function handleJobClose(id: string) {
    if (!user) return; const { data: closed, error } = await supabase.from('jobs').update({ status: 'closed' }).eq('id', id).eq('poster_id', user.id).select('id');
    if (error || !closed?.length) { showToast('error', 'Hiba', 'A hirdetés lezárása sikertelen: nem található vagy nem a tiéd.'); return; }
    showToast('success', 'Lezárva', 'Az álláshirdetés lezárult — a pozíció betelt.');
    await fetchJobs();
    if (selectedJob?.id === id) { setSelectedJob(null); setView('list'); navigate('/jobs'); }
  }

  async function handleJobRefresh(id: string) {
    if (!user) return;
    const { data, error } = await supabase.from('jobs')
      .update({ status: 'active', expires_at: jobExpiryFromNow() })
      .eq('id', id).eq('poster_id', user.id).select('id,status,moderation_status');
    if (error || !data?.length) { showToast('error', 'Hiba', 'A frissítés sikertelen.'); return; }
    if (data[0].moderation_status === 'rejected' || data[0].moderation_status === 'hidden') {
      showToast('error', 'Nem élesíthető frissítéssel',
        'Ez a hirdetés moderáció miatt nem nyilvános. Szerkeszd a tartalmát, akkor újra elbírálásra kerül.');
    } else if (data[0].moderation_status === 'pending') {
      showToast('success', 'Frissítve', 'A hirdetés moderációra vár, jóváhagyás után jelenik meg.');
    } else {
      showToast('success', 'Frissítve', 'A hirdetés újabb 30 napig aktív.');
    }
    await fetchJobs();
  }

  async function handleSeekerRefresh(id: string) {
    if (!user) return;
    let { data, error } = await supabase.from('job_seeker_ads')
      .update({ status: 'active', expires_at: jobExpiryFromNow(), found_job_at: null })
      .eq('id', id).eq('user_id', user.id).select('id,status,moderation_status');
    if (error && /found_job_at|moderation_status|column|schema cache/i.test(error.message || '')) {
      ({ data, error } = await supabase.from('job_seeker_ads')
        .update({ status: 'active', expires_at: jobExpiryFromNow() })
        .eq('id', id).eq('user_id', user.id).select('id'));
    }
    if (error || !data?.length) { showToast('error', 'Hiba', 'A frissítés sikertelen.'); return; }
    const moderation = (data[0] as { moderation_status?: string }).moderation_status;
    if (moderation === 'rejected' || moderation === 'hidden') {
      showToast('error', 'Nem élesíthető frissítéssel',
        'Ez a hirdetés moderáció miatt nem nyilvános. Szerkeszd a tartalmát, akkor újra elbírálásra kerül.');
    } else if (moderation === 'pending') {
      showToast('success', 'Frissítve', 'A hirdetés moderációra vár, jóváhagyás után jelenik meg.');
    } else {
      showToast('success', 'Frissítve', 'A hirdetés újabb 30 napig aktív.');
    }
    await fetchSeekerAds();
  }

  async function handleSeekerFoundJob(id: string) {
    if (!user) return;
    const { data, error } = await supabase.from('job_seeker_ads')
      .update({ status: 'found_job', found_job_at: new Date().toISOString() })
      .eq('id', id).eq('user_id', user.id).select('id');
    if (error || !data?.length) {
      showToast('error', 'Még nem menthető', 'A sikerjelölés az adatbázis-frissítés után lesz elérhető.');
      return;
    }
    showToast('success', 'Gratulálunk!', 'Munkát találtál jelölés megjelent a hirdetéseden.');
    await fetchSeekerAds();
    setSelectedSeekerAd((prev) => prev?.id === id ? { ...prev, status: 'found_job', found_job_at: new Date().toISOString() } : prev);
  }

  async function handleSaveSeekerSearch() {
    if (!user) { navigate('/login?next=/jobs?tab=seekers'); return; }
    if (savingSeekerSearch) return;
    setSavingSeekerSearch(true);
    const nameParts = [seekerCategory !== 'Összes' ? seekerCategory : '', seekerSkillFilter.trim(), seekerSettlementFilter.trim(), seekerSearch.trim()].filter(Boolean);
    const { error } = await supabase.from('saved_searches').insert({
      user_id: user.id,
      name: `Álláskereső: ${nameParts.join(' · ') || 'minden álláskereső'}`.slice(0, 160),
      query: [seekerSearch.trim(), seekerSkillFilter.trim()].filter(Boolean).join(' ').slice(0, 200),
      category_slug: seekerCategory !== 'Összes' ? seekerCategory : null,
      location: seekerSettlementFilter.trim() || null,
      near_settlement: seekerSettlementFilter.trim() || null,
      radius_km: 30,
      listing_type: 'job_seeker',
      notify: true,
    });
    setSavingSeekerSearch(false);
    if (error) {
      showToast('error', 'Még nem menthető', 'Az álláskereső-figyelés az adatbázis-frissítés után lesz elérhető.');
      return;
    }
    showToast('success', 'Figyelés bekapcsolva', 'Új megfelelő álláskeresőt a felületen jelezzük. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.');
  }

  // ── Job seeker ad CRUD ─────────────────────────────────────────────────────

  async function handleSeekerCreate(d: SeekerFormState, files: SeekerImageFiles) {
    if (!user) { navigate('/login?next=/jobs?create=seeker'); return; }
    if (d.title.trim().length < 3 || d.description.trim().length < 20) { showToast('error', 'Hiányzó adat', 'A cím és legalább 20 karakteres leírás kötelező.'); return; }
    const salaryMin = d.salaryMin ? Number(d.salaryMin) : null;
    const salaryMax = d.salaryMax ? Number(d.salaryMax) : null;
    if ((salaryMin != null && (!Number.isInteger(salaryMin) || salaryMin <= 0)) || (salaryMax != null && (!Number.isInteger(salaryMax) || salaryMax <= 0)) || (salaryMin != null && salaryMax != null && salaryMin > salaryMax)) { showToast('error', 'Hibás bérigény', 'A bérigény egész forintösszeg legyen, és az alsó határ ne legyen nagyobb a felsőnél.'); return; }
    const isHighTrust = isHighTrustUser();
    const baseSeeker = {
      user_id: user.id,
      title: d.title.trim(), description: d.description.trim(),
      category: d.category, type: d.type, location: d.location.trim(), remote: d.remote,
      expected_salary_min: d.salaryMin ? parseInt(d.salaryMin, 10) : null,
      expected_salary_max: d.salaryMax ? parseInt(d.salaryMax, 10) : null,
      contact_email: '', contact_phone: '',
      experience: d.experience, status: 'active', expires_at: jobExpiryFromNow(),
    };
    const seekerExtra = {
      shift: normalizeJobShift(d.shift) || null, work_hours: d.workHours.trim() || null,
      suitable_for_student: d.suitableForStudent, suitable_for_retired: d.suitableForRetired,
      skill_tags: parseTagList([...d.skills, ...parseTagList(d.customSkills)].join(',')),
      languages: parseTagList(d.languages), certificates: parseTagList(d.certificates),
      has_driving_licence: d.hasDrivingLicence, has_own_car: d.hasOwnCar,
      available_immediately: d.availableImmediately,
      available_from: d.availableImmediately ? null : (d.availableFrom || null),
      travel_radius_km: d.travelRadiusKm ? Math.min(200, Math.max(0, parseInt(d.travelRadiusKm, 10) || 0)) : null,
      preferred_settlements: parseTagList(d.preferredSettlements),
    };
    const { data: newSeekerRow, error } = await insertJobRow('job_seeker_ads',
      { ...baseSeeker, ...seekerExtra, moderation_status: isHighTrust ? 'active' : 'pending' });
    const newSeeker = newSeekerRow as (JobSeekerAd & { photo_url?: string | null; cover_url?: string | null }) | null;
    if (error || !newSeeker) { showToast('error', 'Álláskereső hirdetés nem mentődött el', `${error?.message || 'Ismeretlen adatbázishiba'}${error?.code ? ` (${error.code})` : ''}`); return; }
    let photoUrl: string | null = newSeeker.photo_url ?? null;
    let coverUrl: string | null = newSeeker.cover_url ?? null;
    const imageUpdates: { photo_url?: string; cover_url?: string } = {};
    if (files.photoFile) {
      const url = await uploadJobImage(files.photoFile, newSeeker.id, 'photo');
      if (url) { photoUrl = url; imageUpdates.photo_url = url; }
      else showToast('error', 'A profilkép nem töltődött fel', 'A hirdetés kezdőbetűs jelvénnyel jelent meg; szerkesztéssel pótolhatod.');
    }
    if (files.coverFile) {
      const url = await uploadJobImage(files.coverFile, newSeeker.id, 'seeker-cover');
      if (url) { coverUrl = url; imageUpdates.cover_url = url; }
      else showToast('error', 'A borítókép nem töltődött fel', 'A hirdetés alapképpel jelent meg; szerkesztéssel pótolhatod.');
    }
    if (Object.keys(imageUpdates).length > 0) {
      const { error: imageError } = await supabase.from('job_seeker_ads')
        .update(imageUpdates).eq('id', newSeeker.id).eq('user_id', user.id);
      if (imageError) {
        photoUrl = newSeeker.photo_url ?? null;
        coverUrl = newSeeker.cover_url ?? null;
        showToast('error', 'A képek még nem menthetők', 'A hirdetés megjelent alapképpel; az adatbázis-frissítés után szerkesztéssel pótolhatod.');
      }
    }
    if (isHighTrust) {
      showToast('success', 'Hirdetés feladva', 'Álláskeresési hirdetésed megjelent.');
    } else {
      showToast('success', 'Beküldve', 'Új vagy alacsony bizalmi szintű fióknál moderációra vár; egyébként azonnal megjelenik.');
    }
    await fetchSeekerAds();
    if (isHighTrust) {
      setSelectedSeekerAd({ ...newSeeker, photo_url: photoUrl, cover_url: coverUrl } as JobSeekerAd);
      setMainTab('seekers');
      setView('seeker-detail');
      navigate(`/jobs/seeker/${newSeeker.id}?share=1`);
    } else {
      setView('list');
    }
  }

  async function handleSeekerEdit(d: SeekerFormState, files: SeekerImageFiles) {
    if (!editingSeekerAd || !user || editingSeekerAd.user_id !== user.id) return;
    setUploadingLogo(true);
    let photoUrl = editingSeekerAd.photo_url ?? null;
    let coverUrl = editingSeekerAd.cover_url ?? null;
    if (files.photoFile) {
      const url = await uploadJobImage(files.photoFile, editingSeekerAd.id, 'photo');
      if (url) photoUrl = url;
      else showToast('error', 'A profilkép nem töltődött fel', 'A hirdetés a korábbi képpel mentődik.');
    }
    if (files.coverFile) {
      const url = await uploadJobImage(files.coverFile, editingSeekerAd.id, 'seeker-cover');
      if (url) coverUrl = url;
      else showToast('error', 'A borítókép nem töltődött fel', 'A hirdetés a korábbi képpel mentődik.');
    }
    const seekerEditBase = {
      title: d.title.trim(), description: d.description.trim(),
      category: d.category, type: d.type, location: d.location.trim(), remote: d.remote,
      expected_salary_min: d.salaryMin ? parseInt(d.salaryMin) : null,
      expected_salary_max: d.salaryMax ? parseInt(d.salaryMax) : null,
      contact_email: '', contact_phone: '',
      experience: d.experience,
    };
    const { data: updatedSeeker, error } = await updateJobRow('job_seeker_ads', {
      ...seekerEditBase,
      photo_url: photoUrl,
      cover_url: coverUrl,
      shift: normalizeJobShift(d.shift) || null, work_hours: d.workHours.trim() || null,
      suitable_for_student: d.suitableForStudent, suitable_for_retired: d.suitableForRetired,
      skill_tags: parseTagList([...d.skills, ...parseTagList(d.customSkills)].join(',')),
      languages: parseTagList(d.languages), certificates: parseTagList(d.certificates),
      has_driving_licence: d.hasDrivingLicence, has_own_car: d.hasOwnCar,
      available_immediately: d.availableImmediately,
      available_from: d.availableImmediately ? null : (d.availableFrom || null),
      travel_radius_km: d.travelRadiusKm ? Math.min(200, Math.max(0, parseInt(d.travelRadiusKm, 10) || 0)) : null,
      preferred_settlements: parseTagList(d.preferredSettlements),
    }, [['id', editingSeekerAd.id], ['user_id', user.id]]);
    setUploadingLogo(false);
    if (error || !updatedSeeker?.length) { showToast('error', 'Hiba', 'Mentés sikertelen: a hirdetés nem található vagy nem a tiéd.'); return; }
    showToast('success', 'Mentve', isHighTrustUser()
      ? 'Hirdetés frissítve.'
      : 'Hirdetés frissítve. Érdemi módosítás után moderációra kerülhet, addig nem nyilvános.');
    await fetchSeekerAds();
    setView('list'); setEditingSeekerAd(null);
  }

  async function handleSeekerDelete(id: string) {
    if (!user) return; const { data: deletedSeeker, error } = await supabase.from('job_seeker_ads').delete().eq('id', id).eq('user_id', user.id).select('id');
    setDeletingSeekerAdId(null);
    if (error || !deletedSeeker?.length) { showToast('error', 'Hiba', 'A törlés sikertelen: a hirdetés nem található vagy nem a tiéd.'); return; }
    showToast('success', 'Törölve', 'Hirdetés eltávolítva.');
    await fetchSeekerAds();
    if (selectedSeekerAd?.id === id) { setSelectedSeekerAd(null); setView('list'); }
  }

  function openJob(job: Job) {
    setSelectedJob(job);
    setView('detail');
    navigate(`/jobs/${job.id}`);
    if (user) trackInteraction('view_job', { category: job.category, location: job.location, jobId: job.id });
  }

  // Kategóriagomb: a többi szűrőt törli, különben a régi szűrés
  // láthatatlanul tovább szűkítené az új kategóriát.
  function selectJobGroup(group: string) {
    setCategoryGroup(group);
    setCategory('Összes');
    setSearch(''); setTypeFilter(''); setRemoteOnly(false);
    setSalaryMinFilter(''); setShiftFilter(''); setAudienceFilter('');
    setDistanceCenter(''); setDistanceKmFilter('');
  }
  function selectSeekerGroup(group: string) {
    setSeekerCategoryGroup(group);
    setSeekerCategory('Összes');
    setSeekerSearch(''); setSeekerRemoteOnly(false); setSeekerTypeFilter('');
    setSeekerSalaryMinFilter(''); setSeekerShiftFilter(''); setSeekerAudienceFilter('');
    setSeekerSkillFilter(''); setSeekerSettlementFilter(''); setSeekerImmediateOnly(false);
  }
  function selectJobCategory(cat: string) {
    setCategory(cat);
    if (cat !== 'Összes') setCategoryGroup(jobCategoryGroupOf(cat));
    setSearch(''); setTypeFilter(''); setRemoteOnly(false);
    setSalaryMinFilter(''); setShiftFilter(''); setAudienceFilter('');
    setDistanceCenter(''); setDistanceKmFilter('');
  }
  function selectSeekerCategory(cat: string) {
    setSeekerCategory(cat);
    if (cat !== 'Összes') setSeekerCategoryGroup(jobCategoryGroupOf(cat));
    setSeekerSearch(''); setSeekerRemoteOnly(false); setSeekerTypeFilter('');
    setSeekerSalaryMinFilter(''); setSeekerShiftFilter(''); setSeekerAudienceFilter('');
    setSeekerSkillFilter(''); setSeekerSettlementFilter(''); setSeekerImmediateOnly(false);
  }

  function openSeekerAd(ad: JobSeekerAd) {
    setSelectedSeekerAd(ad);
    setView('seeker-detail');
    setMainTab('seekers');
    navigate(`/jobs/seeker/${ad.id}`);
    if (user) trackInteraction('view_seeker', { category: ad.category, location: ad.location, seekerAdId: ad.id });
  }

  // ── Filtered & scored data ────────────────────────────────────────────────

  // Category of the current user's own active job seeker ad (for prioritizing job offers)
  const mySeekingCategory = user
    ? ownSeekers.find((s) => s.user_id === user.id)?.category ?? null
    : null;

  // Category of the current user's own active job offer (for prioritizing seekers)
  const myPostingCategory = user
    ? ownJobs.find((j) => j.poster_id === user.id)?.category ?? null
    : null;

  const hasPersonalization = user && (
    Object.keys(userInteractions.categories).length > 0 ||
    mySeekingCategory !== null ||
    myPostingCategory !== null
  );

  // Szűrés szerveren történt; kliensen csak a személyre szabott
  // átrendezés marad, a betöltött oldal(ak)on belül, szűrő nélkül.
  const distanceLimit = distanceKmFilter ? Number(distanceKmFilter) : NaN;
  const jobsInDistance = (distanceCenter && Number.isFinite(distanceLimit) && distanceLimit > 0)
    ? jobs.filter((job) => {
        if (job.remote) return true;
        const km = jobDistanceKm(job.location, distanceCenter);
        return km !== null && km <= distanceLimit;
      })
    : jobs;
  const filteredJobs = (category === 'Összes' && !categoryGroup && !search && !typeFilter && !remoteOnly && !salaryMinFilter && !shiftFilter && !audienceFilter && !distanceKmFilter)
    ? [...jobsInDistance].sort((a, b) => scoreJob(b) - scoreJob(a))
    : jobsInDistance;

  const filteredSeekers = (seekerCategory === 'Összes' && !seekerCategoryGroup && !seekerSearch && !seekerRemoteOnly)
    ? [...seekerAds].sort((a, b) => scoreSeekerAd(b) - scoreSeekerAd(a))
    : seekerAds;

  const distanceActive = Boolean(distanceCenter && Number.isFinite(distanceLimit) && distanceLimit > 0);
  const hasMoreJobs = hasMorePages(fetchedJobs, jobsTotal);
  const hasMoreSeekers = hasMorePages(fetchedSeekers, seekersTotal);

  // ── Sub-view renders ───────────────────────────────────────────────────────

  if (view === 'create') {
    const emptyJob: JobFormState = {
      title: '', company: '', description: '', category: DEFAULT_JOB_CATEGORY,
      type: 'teljes', location: '', remote: false, salaryMin: '', salaryMax: '',
      contactEmail: '', contactPhone: '', logoPreview: null, coverPreview: null,
      shift: '', workHours: '', suitableForStudent: false, suitableForRetired: false,
    };
    return (
      <div className="max-w-2xl mx-auto">
        <button onClick={() => setView('list')} className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] mb-6 transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" />Vissza
        </button>
        <div className="piac-dark-hero mb-6"><h1 className="text-2xl font-bold flex items-center gap-2.5"><Briefcase className="w-6 h-6 text-[#7a1f2b]" />Álláshirdetés feladása</h1></div>
        <JobOfferForm initial={emptyJob} onSave={handleJobCreate} onCancel={() => setView('list')} />
        {uploadingLogo && (
          <ModalPortal><div className="piac-modal-overlay fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <div className="piac-card rounded-2xl px-6 py-4 text-[#7a1f2b] text-sm font-medium">Képfeltöltés...</div>
          </div></ModalPortal>
        )}
      </div>
    );
  }

  if (view === 'edit' && editingJob) {
    const initial: JobFormState = {
      title: editingJob.title, company: editingJob.company, description: editingJob.description,
      category: editingJob.category, type: editingJob.type, location: editingJob.location,
      remote: editingJob.remote,
      salaryMin: editingJob.salary_min?.toString() || '',
      salaryMax: editingJob.salary_max?.toString() || '',
      contactEmail: editingJob.contact_email, contactPhone: editingJob.contact_phone,
      logoPreview: editingJob.logo_url, coverPreview: editingJob.cover_url ?? null,
      shift: normalizeJobShift(editingJob.shift), workHours: editingJob.work_hours || '',
      suitableForStudent: !!editingJob.suitable_for_student, suitableForRetired: !!editingJob.suitable_for_retired,
    };
    return (
      <div className="max-w-2xl mx-auto">
        <button onClick={() => { setView('list'); setEditingJob(null); }} className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] mb-6 transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" />Vissza
        </button>
        <div className="piac-dark-hero mb-6"><h1 className="text-2xl font-bold flex items-center gap-2.5"><Pencil className="w-6 h-6 text-[#7a1f2b]" />Hirdetés szerkesztése</h1></div>
        <JobOfferForm initial={initial} onSave={handleJobEdit} onCancel={() => { setView('list'); setEditingJob(null); }} />
        {uploadingLogo && (
          <ModalPortal><div className="piac-modal-overlay fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <div className="piac-card rounded-2xl px-6 py-4 text-[#7a1f2b] text-sm font-medium">Képfeltöltés...</div>
          </div></ModalPortal>
        )}
      </div>
    );
  }

  if (view === 'seeker-create') {
    const emptySeekerAd: SeekerFormState = {
      title: '', description: '', category: 'Egyéb', type: 'teljes',
      location: '', remote: false, salaryMin: '', salaryMax: '',
      experience: '',
      shift: '', workHours: '', suitableForStudent: false, suitableForRetired: false,
      skills: [], customSkills: '', languages: '', certificates: '',
      hasDrivingLicence: false, hasOwnCar: false,
      availableImmediately: false, availableFrom: '', travelRadiusKm: '', preferredSettlements: '',
      photoPreview: null, coverPreview: null,
    };
    return (
      <div className="max-w-2xl mx-auto">
        <button onClick={() => setView('list')} className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] mb-6 transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" />Vissza
        </button>
        <div className="piac-dark-hero mb-6"><h1 className="text-2xl font-bold flex items-center gap-2.5"><UserSearch className="w-6 h-6 text-[#7a1f2b]" />Álláskeresési hirdetés feladása</h1></div>
        <div className="piac-card rounded-2xl p-4 mb-5 flex items-start gap-3 border border-[#7a1f2b]/20">
          <div className="w-8 h-8 bg-[#7a1f2b]/15 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
            <User className="w-4 h-4 text-[#7a1f2b]" />
          </div>
          <div>
            <p className="text-sm text-[#211d1a] font-medium">Állást keresel?</p>
            <p className="text-xs text-[#6b5f52] mt-0.5">Adj fel hirdetést, hogy a munkáltatók megtaláljanak és felvegyék veled a kapcsolatot.</p>
          </div>
        </div>
        <JobSeekerForm initial={emptySeekerAd} onSave={handleSeekerCreate} onCancel={() => setView('list')} />
      </div>
    );
  }

  if (view === 'seeker-edit' && editingSeekerAd) {
    const initial: SeekerFormState = {
      title: editingSeekerAd.title, description: editingSeekerAd.description,
      category: editingSeekerAd.category, type: editingSeekerAd.type,
      location: editingSeekerAd.location, remote: editingSeekerAd.remote,
      salaryMin: editingSeekerAd.expected_salary_min?.toString() || '',
      salaryMax: editingSeekerAd.expected_salary_max?.toString() || '',
      experience: editingSeekerAd.experience,
      shift: normalizeJobShift(editingSeekerAd.shift), workHours: editingSeekerAd.work_hours || '',
      suitableForStudent: !!editingSeekerAd.suitable_for_student, suitableForRetired: !!editingSeekerAd.suitable_for_retired,
      skills: (editingSeekerAd.skill_tags || []).filter((skill) => (SEEKER_SKILL_OPTIONS as readonly string[]).includes(skill)),
      customSkills: (editingSeekerAd.skill_tags || []).filter((skill) => !(SEEKER_SKILL_OPTIONS as readonly string[]).includes(skill)).join(', '),
      languages: (editingSeekerAd.languages || []).join(', '),
      certificates: (editingSeekerAd.certificates || []).join(', '),
      hasDrivingLicence: !!editingSeekerAd.has_driving_licence, hasOwnCar: !!editingSeekerAd.has_own_car,
      availableImmediately: !!editingSeekerAd.available_immediately,
      availableFrom: editingSeekerAd.available_from || '',
      travelRadiusKm: editingSeekerAd.travel_radius_km?.toString() || '',
      preferredSettlements: (editingSeekerAd.preferred_settlements || []).join(', '),
      photoPreview: editingSeekerAd.photo_url ?? null, coverPreview: editingSeekerAd.cover_url ?? null,
    };
    return (
      <div className="max-w-2xl mx-auto">
        <button onClick={() => { setView('list'); setEditingSeekerAd(null); }} className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] mb-6 transition-colors text-sm">
          <ArrowLeft className="w-4 h-4" />Vissza
        </button>
        <div className="piac-dark-hero mb-6"><h1 className="text-2xl font-bold flex items-center gap-2.5"><Pencil className="w-6 h-6 text-[#7a1f2b]" />Álláskeresési hirdetés szerkesztése</h1></div>
        <JobSeekerForm initial={initial} onSave={handleSeekerEdit} onCancel={() => { setView('list'); setEditingSeekerAd(null); }} />
      </div>
    );
  }

  if (view === 'detail' && selectedJob) {
    const typeInfo = JOB_TYPES[selectedJob.type] ?? JOB_TYPES.teljes;
    const salary = formatSalary(selectedJob.salary_min, selectedJob.salary_max, selectedJob.salary_currency);
    const isOwn = !!user && user.id === selectedJob.poster_id;
    const isPublicJob = selectedJob.status === 'active' && selectedJob.moderation_status === 'active';
    return (
      <div className="max-w-3xl mx-auto">
        {reportUserId && (
          <ReportModal userId={reportUserId} onClose={() => setReportUserId(null)} />
        )}
        <Breadcrumb items={[
          { label: 'Főoldal', path: '/' },
          { label: 'Állások', path: '/jobs' },
          { label: selectedJob.title },
        ]} />
        <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
          <button onClick={() => goBack('/jobs')} className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] transition-colors text-sm">
            <ArrowLeft className="w-4 h-4" />Vissza
          </button>
          {isOwn && (
            <div className="flex flex-wrap gap-2 max-w-full">
              <button onClick={() => handleJobRefresh(selectedJob.id)} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] transition-colors text-sm">
                <RefreshCw className="w-3.5 h-3.5" />Frissítem (+30 nap)
              </button>
              <button onClick={() => handleJobClose(selectedJob.id)} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#8a5a00] transition-colors text-sm">
                <CheckCircle className="w-3.5 h-3.5" />Lezárom
              </button>
              <button onClick={() => { setEditingJob(selectedJob); setView('edit'); }} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] transition-colors text-sm">
                <Pencil className="w-3.5 h-3.5" />Szerkesztés
              </button>
              <button onClick={() => setDeletingJobId(selectedJob.id)} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#b42318] transition-colors text-sm">
                <Trash2 className="w-3.5 h-3.5" />Törlés
              </button>
            </div>
          )}
          {!isOwn && user && (
            <button onClick={() => setReportUserId(selectedJob.poster_id)} className="flex min-h-[44px] items-center gap-2 piac-pill px-3 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] text-sm">
              <Flag className="w-3.5 h-3.5" />Jelentés
            </button>
          )}
        </div>
        {!isPublicJob && <div role="status" className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900">Ez az álláshirdetés még nem nyilvános (jóváhagyásra vár vagy elutasított). Csak a feladó és az admin látja, jelentkezni és megosztani nem lehet.</div>}
        <div className="piac-card rounded-3xl p-6 md:p-8 space-y-6">
          <JobCoverBanner coverUrl={selectedJob.cover_url} logoUrl={selectedJob.logo_url}
            company={selectedJob.company} category={selectedJob.category} title={selectedJob.title} tall />
          {isPublicJob && <div className="flex flex-wrap items-center gap-3">
            <ShareButton target={{
              path: `/jobs/${selectedJob.id}`,
              title: `${selectedJob.title} – ${selectedJob.company}`,
              text: `Állás: ${selectedJob.title} (${selectedJob.company})${selectedJob.location ? ` – ${selectedJob.location}` : ''}`,
            }} />
            {isOwn && new URLSearchParams(window.location.search).get('share') === '1' && (
              <p className="text-sm font-semibold text-[#7a1f2b]">Álláshirdetésed megjelent! Megosztod Facebook csoportba is?</p>
            )}
          </div>}
          <div className="flex items-start gap-4">
            <CompanyLogo src={selectedJob.logo_url} name={selectedJob.company} size="lg" />
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-bold text-[#211d1a] leading-tight break-words">{selectedJob.title}</h1>
              <p className="text-[#6b5f52] mt-1 flex flex-wrap items-center gap-2 break-words">{selectedJob.company}<VerifiedMark verified={selectedJob.poster?.verified} /></p>
              <div className="flex flex-wrap gap-2 mt-2">
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium ${typeInfo.color}`}>{typeInfo.label}</span>
                {selectedJob.remote && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20">
                    <Wifi className="w-3.5 h-3.5" />Távmunka
                  </span>
                )}
                <JobMetaBadges shift={selectedJob.shift} workHours={selectedJob.work_hours}
                  student={selectedJob.suitable_for_student} retired={selectedJob.suitable_for_retired} />
              </div>
            </div>
          </div>
          <SuspiciousJobWarning text={`${selectedJob.title} ${selectedJob.company} ${selectedJob.description}`} />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Helyszín</p>
              <p className="text-sm text-[#211d1a] flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-[#7a1f2b]" />{selectedJob.location || '—'}</p>
            </div>
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Kategória</p>
              <p className="text-sm text-[#211d1a]">{selectedJob.category}</p>
            </div>
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Fizetés</p>
              <p className="text-sm text-[#7a1f2b] font-semibold">{salary || 'Megegyezés szerint'}</p>
            </div>
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Lejárat</p>
              <p className="text-sm text-[#211d1a]">{jobExpiryLabel(selectedJob.expires_at)}</p>
            </div>
          </div>
          <div>
            <h2 className="font-semibold text-[#211d1a] mb-3 text-sm">Leírás</h2>
            <div className="text-[#6b5f52] text-sm leading-relaxed whitespace-pre-wrap break-words">{selectedJob.description}</div>
          </div>
          {!isOwn && isPublicJob && (
            <div className="border-t border-white/5 pt-5 space-y-4">
              <FlowInfoBar variant="job" />
              {user ? (
                <button
                  onClick={() => setApplyingJob(selectedJob)}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 piac-pill-active text-white px-5 py-3 rounded-xl font-medium text-sm hover:scale-[1.01] transition-all"
                >
                  <Send className="w-4 h-4" />Jelentkezem
                </button>
              ) : (
                <button
                  onClick={() => navigate('/login?next=/jobs')}
                  className="w-full sm:w-auto flex items-center justify-center gap-2 piac-pill text-[#6b5f52] px-5 py-3 rounded-xl font-medium text-sm hover:text-[#7a1f2b] transition-colors"
                >
                  <Lock className="w-4 h-4" />Bejelentkezés a jelentkezéshez
                </button>
              )}
            </div>
          )}
          <JobApplicationsPanel job={selectedJob} onStatsChange={(count) => { setSelectedJob((prev) => prev && prev.id === selectedJob.id ? { ...prev, applications_count: count } : prev); setJobs((prev) => prev.map((j) => j.id === selectedJob.id ? { ...j, applications_count: count } : j)); setOwnJobs((prev) => prev.map((j) => j.id === selectedJob.id ? { ...j, applications_count: count } : j)); }} />
          {(selectedJob.contact_email || selectedJob.contact_phone) && (
            <div className="border-t border-white/5 pt-5 space-y-3">
              <h2 className="font-semibold text-[#211d1a] text-sm">Kapcsolat</h2>
              {user ? (
                <div className="flex flex-wrap gap-3">
                  {selectedJob.contact_email && (
                    <a href={`mailto:${selectedJob.contact_email}`} className="flex min-h-[44px] min-w-0 items-center gap-2 piac-pill px-4 py-2.5 rounded-xl text-sm text-[#7a1f2b] hover:text-[#7a1f2b] transition-colors font-medium">
                      <Mail className="w-4 h-4 shrink-0" /><span className="break-all">{selectedJob.contact_email}</span>
                    </a>
                  )}
                  {selectedJob.contact_phone && (
                    <a href={`tel:${selectedJob.contact_phone}`} className="flex min-h-[44px] min-w-0 items-center gap-2 piac-pill px-4 py-2.5 rounded-xl text-sm text-[#7a1f2b] hover:text-[#7a1f2b] transition-colors font-medium">
                      <Phone className="w-4 h-4 shrink-0" /><span className="break-all">{selectedJob.contact_phone}</span>
                    </a>
                  )}
                </div>
              ) : (
                <button onClick={() => navigate('/login?next=/jobs')} className="flex min-h-[44px] items-center gap-2 text-sm text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                  <Lock className="w-4 h-4" /> Bejelentkezés az elérhetőség megtekintéséhez
                </button>
              )}
            </div>
          )}
          <div className="border-t border-white/5 pt-4 flex items-center justify-between text-xs text-[#5c5145]">
            <span className="flex items-center gap-1"><Clock className="w-3 h-3" />Feladva: {formatRelativeTime(selectedJob.created_at)}</span>
            <span>Lejár: {selectedJob.expires_at && !Number.isNaN(Date.parse(selectedJob.expires_at)) ? new Date(selectedJob.expires_at).toLocaleDateString('hu-HU') : 'nincs megadva'}</span>
          </div>
        </div>
        {deletingJobId && (
          <DeleteModal
            title={(selectedJob?.id === deletingJobId ? selectedJob.title : jobs.find((j) => j.id === deletingJobId)?.title || ownJobs.find((j) => j.id === deletingJobId)?.title) || 'ezt a hirdetést'}
            onConfirm={() => handleJobDelete(deletingJobId)}
            onCancel={() => setDeletingJobId(null)}
          />
        )}

        {/* Matching job seekers for this category */}
        {(() => {
          const matched = matchedSeekers;
          if (matched.length === 0) return null;
          return (
            <div className="mt-6 space-y-3">
              <div className="flex items-center gap-2">
                <UserSearch className="w-5 h-5 text-[#7a1f2b]" />
                <h2 className="font-bold text-[#211d1a]">
                  Munkát keresők ebben a kategóriában
                </h2>
                <span className="text-xs piac-pill px-2.5 py-0.5 rounded-full text-[#6b5f52] ml-auto">
                  {matchedSeekersCount} személy
                </span>
              </div>
              <p className="text-xs text-[#6b5f52]">
                Ezek a személyek <span className="text-[#211d1a] font-medium">{selectedJob.category}</span> kategóriában keresnek munkát — felveheted velük a kapcsolatot.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {matched.slice(0, 12).map((s) => {
                  const expLabel = EXPERIENCE_LIST.find((e) => e.value === s.experience)?.label;
                  const salary = formatSalary(s.expected_salary_min, s.expected_salary_max, s.salary_currency);
                  const typeInfo = JOB_TYPES[s.type] ?? JOB_TYPES.teljes;
                  return (
                    <div key={s.id} className="piac-bubble rounded-2xl p-4 space-y-2.5 border border-[#7a1f2b]/10 hover:border-[#7a1f2b]/25 transition-colors">
                      <div className="flex items-start gap-3">
                        <SeekerAvatar photoUrl={s.photo_url} name={seekerFirstName(s.user?.full_name)} />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[#211d1a] text-sm truncate">{s.title}</p>
                          <p className="text-xs text-[#6b5f52]">{seekerFirstName(s.user?.full_name)}{seekerSettlement(s.location) ? ` · ${seekerSettlement(s.location)}` : ''}</p>
                        </div>
                        <span className={`text-[10px] px-2 py-0.5 rounded-lg border font-medium ${typeInfo.color}`}>{typeInfo.label}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-[#6b5f52]">
                        {s.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3" />{s.location}
                          </span>
                        )}
                        {s.remote && (
                          <span className="flex items-center gap-1 text-[#7a1f2b]">
                            <Wifi className="w-3 h-3" />Távmunka
                          </span>
                        )}
                        {expLabel && expLabel !== 'Nem megadott' && (
                          <span className="flex items-center gap-1">
                            <GraduationCap className="w-3 h-3" />{expLabel}
                          </span>
                        )}
                        {salary && (
                          <span className="flex items-center gap-1 text-[#7a1f2b] font-medium">
                            <Banknote className="w-3 h-3" />{salary}
                          </span>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => openSeekerAd(s)}
                          className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 py-2 piac-pill text-[#6b5f52] hover:text-[#211d1a] rounded-xl text-xs transition-colors"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />Profil megtekintése
                        </button>
                        {user && user.id !== s.user_id && (
                          <button
                            onClick={() => setContactSeekerAd(s)}
                            className="flex min-h-[44px] items-center gap-1.5 px-3 py-2 piac-pill-active text-white rounded-xl text-xs font-medium transition-all hover:scale-[1.02]"
                          >
                            <Send className="w-3.5 h-3.5" />Kapcsolat
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {matchedSeekersCount > 12 && (
                <button type="button"
                  onClick={() => { selectSeekerCategory(selectedJob.category); setMainTab('seekers'); setView('list'); navigate('/jobs'); }}
                  className="w-full min-h-[44px] py-2.5 piac-pill rounded-xl text-sm font-medium text-[#7a1f2b]">
                  Összes álláskereső ebben a kategóriában ({matchedSeekersCount})
                </button>
              )}
            </div>
          );
        })()}

        {contactSeekerAd && (
          <ContactSeekerModal seekerAd={contactSeekerAd} onClose={() => setContactSeekerAd(null)} />
        )}
        {applyingJob && (
          <ApplyJobModal job={applyingJob} onClose={() => setApplyingJob(null)} />
        )}
      </div>
    );
  }

  if (view === 'seeker-detail' && selectedSeekerAd) {
    const typeInfo = JOB_TYPES[selectedSeekerAd.type] ?? JOB_TYPES.teljes;
    const salary = formatSalary(selectedSeekerAd.expected_salary_min, selectedSeekerAd.expected_salary_max, selectedSeekerAd.salary_currency);
    const isOwn = !!user && user.id === selectedSeekerAd.user_id;
    const expLabel = EXPERIENCE_LIST.find((e) => e.value === selectedSeekerAd.experience)?.label || 'Nem megadott';

    return (
      <div className="max-w-3xl mx-auto">
        {reportUserId && (
          <ReportModal userId={reportUserId} onClose={() => setReportUserId(null)} />
        )}
        {contactSeekerAd && (
          <ContactSeekerModal seekerAd={contactSeekerAd} onClose={() => setContactSeekerAd(null)} />
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
          <button onClick={() => goBack('/jobs?tab=seekers')} className="flex min-h-[44px] items-center gap-2 piac-pill px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] transition-colors text-sm">
            <ArrowLeft className="w-4 h-4" />Vissza
          </button>
          {isOwn && (
            <div className="flex flex-wrap gap-2">
              {selectedSeekerAd.status !== 'found_job' && (
                <button onClick={() => handleSeekerFoundJob(selectedSeekerAd.id)} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#7a1f2b] transition-colors text-sm font-semibold">
                  <CheckCircle className="w-3.5 h-3.5" />Munkát találtam
                </button>
              )}
              <button onClick={() => handleSeekerRefresh(selectedSeekerAd.id)} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] transition-colors text-sm">
                <RefreshCw className="w-3.5 h-3.5" />Frissítem (+30 nap)
              </button>
              <button onClick={() => { setEditingSeekerAd(selectedSeekerAd); setView('seeker-edit'); }} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] transition-colors text-sm">
                <Pencil className="w-3.5 h-3.5" />Szerkesztés
              </button>
              <button onClick={() => setDeletingSeekerAdId(selectedSeekerAd.id)} className="flex items-center gap-2 piac-pill min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-[#6b5f52] hover:text-[#b42318] transition-colors text-sm">
                <Trash2 className="w-3.5 h-3.5" />Törlés
              </button>
            </div>
          )}
          {!isOwn && user && (
            <button onClick={() => setReportUserId(selectedSeekerAd.user_id)} className="flex min-h-[44px] items-center gap-2 piac-pill px-3 py-2 rounded-xl text-[#6b5f52] hover:text-[#211d1a] text-sm">
              <Flag className="w-3.5 h-3.5" />Jelentés
            </button>
          )}
        </div>
        <div className="piac-card rounded-3xl p-6 md:p-8 space-y-6">
          <SeekerCoverBanner coverUrl={selectedSeekerAd.cover_url} photoUrl={selectedSeekerAd.photo_url}
            name={seekerFirstName(selectedSeekerAd.user?.full_name)}
            category={selectedSeekerAd.category} title={selectedSeekerAd.title} tall />
          <div className="flex flex-wrap items-center gap-3">
            <ShareButton target={{
              path: `/jobs/seeker/${selectedSeekerAd.id}`,
              title: `${selectedSeekerAd.title} – álláskereső`,
              text: `Álláskereső: ${selectedSeekerAd.title}${selectedSeekerAd.location ? ` – ${selectedSeekerAd.location}` : ''}`,
            }} />
            {isOwn && new URLSearchParams(window.location.search).get('share') === '1' && (
              <p className="text-sm font-semibold text-[#7a1f2b]">Álláskeresési hirdetésed megjelent! Megosztod Facebook csoportba is?</p>
            )}
          </div>
          <div className="flex items-start gap-4">
            <SeekerAvatar photoUrl={selectedSeekerAd.photo_url}
              name={seekerFirstName(selectedSeekerAd.user?.full_name)}
              size="lg" />
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-bold text-[#211d1a] leading-tight break-words">{selectedSeekerAd.title}</h1>
              <p className="text-[#6b5f52] mt-1 text-sm">
                {seekerFirstName(selectedSeekerAd.user?.full_name)}{seekerSettlement(selectedSeekerAd.location) ? ` · ${seekerSettlement(selectedSeekerAd.location)}` : ''}
              </p>
              <div className="flex flex-wrap gap-2 mt-2">
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium ${typeInfo.color}`}>{typeInfo.label}</span>
                {selectedSeekerAd.remote && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20">
                    <Wifi className="w-3.5 h-3.5" />Távmunkát vállal
                  </span>
                )}
                <JobMetaBadges shift={selectedSeekerAd.shift} workHours={selectedSeekerAd.work_hours}
                  student={selectedSeekerAd.suitable_for_student} retired={selectedSeekerAd.suitable_for_retired} />
                {selectedSeekerAd.status === 'found_job' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold text-[#5f1620] bg-[#f3e7cf] border-[#e3d5bd]">
                    <CheckCircle className="w-3.5 h-3.5" />Munkát talált
                  </span>
                )}
                {seekerAvailabilityLabel(selectedSeekerAd.available_immediately, selectedSeekerAd.available_from) && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-[#6b5f52] piac-pill">
                    {seekerAvailabilityLabel(selectedSeekerAd.available_immediately, selectedSeekerAd.available_from)}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Helyszín</p>
              <p className="text-sm text-[#211d1a] flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-[#7a1f2b]" />{seekerSettlement(selectedSeekerAd.location) || '—'}</p>
            </div>
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Tapasztalat</p>
              <p className="text-sm text-[#211d1a] flex items-center gap-1.5"><GraduationCap className="w-3.5 h-3.5 text-[#7a1f2b]" />{expLabel}</p>
            </div>
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Elvárt fizetés</p>
              <p className="text-sm text-[#7a1f2b] font-semibold">{salary || 'Megegyezés szerint'}</p>
            </div>
            <div className="piac-bubble rounded-xl p-3">
              <p className="text-xs text-[#6b5f52] mb-1">Lejárat</p>
              <p className="text-sm text-[#211d1a]">{jobExpiryLabel(selectedSeekerAd.expires_at)}</p>
            </div>
            {(selectedSeekerAd.travel_radius_km || selectedSeekerAd.preferred_settlements?.length) && (
              <div className="piac-bubble rounded-xl p-3">
                <p className="text-xs text-[#6b5f52] mb-1">Utazás</p>
                <p className="text-sm text-[#211d1a]">
                  {[selectedSeekerAd.travel_radius_km ? `${selectedSeekerAd.travel_radius_km} km-ig` : '', ...(selectedSeekerAd.preferred_settlements || [])].filter(Boolean).join(' · ')}
                </p>
              </div>
            )}
          </div>
          {seekerSkillBadges(selectedSeekerAd).length > 0 && (
            <div>
              <h2 className="font-semibold text-[#211d1a] mb-3 text-sm">Készségek</h2>
              <div className="flex flex-wrap gap-2">
                {seekerSkillBadges(selectedSeekerAd).map((skill) => (
                  <span key={skill} className="rounded-lg bg-[#7a1f2b]/10 px-2.5 py-1 text-xs font-semibold text-[#7a1f2b]">{skill}</span>
                ))}
              </div>
            </div>
          )}
          <div>
            <h2 className="font-semibold text-[#211d1a] mb-3 text-sm">Bemutatkozás</h2>
            <div className="text-[#6b5f52] text-sm leading-relaxed whitespace-pre-wrap break-words">{selectedSeekerAd.description}</div>
          </div>
          {!isOwn && (
            <div className="border-t border-white/5 pt-5">
              <h2 className="font-semibold text-[#211d1a] text-sm mb-3">Jelzés küldése</h2>
              <p className="text-xs text-[#6b5f52] mb-3">Ha megfelel a profilja, küldj üzenetet az álláskeresőnek a platformon keresztül.</p>
              {user ? (
                <button onClick={() => setContactSeekerAd(selectedSeekerAd)}
                  className="flex items-center gap-2 piac-pill-active text-white px-5 py-3 rounded-xl font-medium text-sm hover:scale-[1.02] transition-all">
                  <MessageCircle className="w-4 h-4" />Üzenet / Jelzés küldése
                </button>
              ) : (
                <button onClick={() => navigate('/login?next=/jobs')} className="flex items-center gap-2 piac-pill-active text-white px-5 py-3 rounded-xl font-medium text-sm">
                  <Lock className="w-4 h-4" />Bejelentkezés a jelzéshez
                </button>
              )}
            </div>
          )}
          <div className="border-t border-white/5 pt-4 flex items-center justify-between text-xs text-[#5c5145]">
            <span className="flex items-center gap-1"><Clock className="w-3 h-3" />Feladva: {formatRelativeTime(selectedSeekerAd.created_at)}</span>
            <span>Lejár: {selectedSeekerAd.expires_at && !Number.isNaN(Date.parse(selectedSeekerAd.expires_at)) ? new Date(selectedSeekerAd.expires_at).toLocaleDateString('hu-HU') : 'nincs megadva'}</span>
          </div>
        </div>

        {/* Matching job offers for this category */}
        {(() => {
          const matched = matchedJobs;
          if (matched.length === 0) return null;
          return (
            <div className="mt-6 space-y-3">
              <div className="flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-[#7a1f2b]" />
                <h2 className="font-bold text-[#211d1a]">
                  Állásajánlatok ebben a kategóriában
                </h2>
                <span className="text-xs piac-pill px-2.5 py-0.5 rounded-full text-[#6b5f52] ml-auto">
                  {matchedJobsCount} ajánlat
                </span>
              </div>
              <p className="text-xs text-[#6b5f52]">
                Ezek a cégek <span className="text-[#211d1a] font-medium">{selectedSeekerAd.category}</span> kategóriában hirdetnek munkát — jelentkezhetsz náluk.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {matched.slice(0, 12).map((j) => {
                  const salary = formatSalary(j.salary_min, j.salary_max, j.salary_currency);
                  const typeInfo = JOB_TYPES[j.type] ?? JOB_TYPES.teljes;
                  return (
                    <div key={j.id} className="piac-bubble rounded-2xl p-4 space-y-2.5 border border-[#7a1f2b]/10 hover:border-[#7a1f2b]/25 transition-colors">
                      <JobCoverBanner coverUrl={j.cover_url} logoUrl={j.logo_url} company={j.company} category={j.category} title={j.title} />
                      <div className="flex items-start gap-3">
                        <CompanyLogo src={j.logo_url} name={j.company} size="md" />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[#211d1a] text-sm truncate">{j.title}</p>
                          <p className="text-xs text-[#6b5f52]">{j.company}</p>
                        </div>
                        <span className={`text-[10px] px-2 py-0.5 rounded-lg border font-medium ${typeInfo.color}`}>{typeInfo.label}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-[#6b5f52]">
                        {j.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3" />{j.location}
                          </span>
                        )}
                        {j.remote && (
                          <span className="flex items-center gap-1 text-[#7a1f2b]">
                            <Wifi className="w-3 h-3" />Távmunka
                          </span>
                        )}
                        {salary && (
                          <span className="flex items-center gap-1 text-[#7a1f2b] font-medium">
                            <Banknote className="w-3 h-3" />{salary}
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => openJob(j)}
                        className="w-full min-h-[44px] flex items-center justify-center gap-1.5 py-2 piac-pill text-[#6b5f52] hover:text-[#211d1a] rounded-xl text-xs transition-colors"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />Hirdetés megtekintése
                      </button>
                    </div>
                  );
                })}
              </div>
              {matchedJobsCount > 12 && (
                <button type="button"
                  onClick={() => { selectJobCategory(selectedSeekerAd.category); setMainTab('offers'); setView('list'); navigate('/jobs'); }}
                  className="w-full min-h-[44px] py-2.5 piac-pill rounded-xl text-sm font-medium text-[#7a1f2b]">
                  Összes állásajánlat ebben a kategóriában ({matchedJobsCount})
                </button>
              )}
            </div>
          );
        })()}

        {deletingSeekerAdId && (
          <DeleteModal
            title={(selectedSeekerAd?.id === deletingSeekerAdId ? selectedSeekerAd.title : seekerAds.find((s) => s.id === deletingSeekerAdId)?.title || ownSeekers.find((s) => s.id === deletingSeekerAdId)?.title) || 'ezt a hirdetést'}
            onConfirm={() => handleSeekerDelete(deletingSeekerAdId)}
            onCancel={() => setDeletingSeekerAdId(null)}
          />
        )}
      </div>
    );
  }

  // ── Main list view ─────────────────────────────────────────────────────────

  return (
    <div className="w-full space-y-6">
      {/* Modals */}
      {deletingJobId && (
        <DeleteModal
          title={(selectedJob?.id === deletingJobId ? selectedJob.title : jobs.find((j) => j.id === deletingJobId)?.title || ownJobs.find((j) => j.id === deletingJobId)?.title) || 'ezt a hirdetést'}
          onConfirm={() => handleJobDelete(deletingJobId)}
          onCancel={() => setDeletingJobId(null)}
        />
      )}
      {deletingSeekerAdId && (
        <DeleteModal
          title={(selectedSeekerAd?.id === deletingSeekerAdId ? selectedSeekerAd.title : seekerAds.find((s) => s.id === deletingSeekerAdId)?.title || ownSeekers.find((s) => s.id === deletingSeekerAdId)?.title) || 'ezt a hirdetést'}
          onConfirm={() => handleSeekerDelete(deletingSeekerAdId)}
          onCancel={() => setDeletingSeekerAdId(null)}
        />
      )}
      {contactSeekerAd && (
        <ContactSeekerModal seekerAd={contactSeekerAd} onClose={() => setContactSeekerAd(null)} />
      )}

      {/* Hero tervkép szerint: meleg cím, kisebb éles kép jobbra */}
      <section className="grid items-center gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#7a1f2b]">Állások</p>
          <h1 className="mt-2 font-serif text-3xl font-semibold leading-tight text-[#211d1a] sm:text-4xl">Munka, ami közel van hozzád</h1>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-[#4a4239]">Valódi munkaadók és álláskeresők, reklám nélkül. Keresd meg a hozzád illő munkát a környékeden, vagy hirdess meg egy betöltendő helyet.</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button"
              onClick={() => { if (user) setView(mainTab === 'offers' ? 'create' : 'seeker-create'); else navigate('/login?next=/jobs'); }}
              className="piac-pill-active flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full px-5 py-3 text-sm font-bold text-white transition-all hover:scale-[1.02]">
              <PlusCircle className="h-4 w-4" />
              {mainTab === 'offers' ? 'Álláshirdetés feladása' : 'Munkát keresek – feladás'}
            </button>
            <MapAccessButton targetId="allasterkep" />
            <p className="text-sm text-[#6b5f52]">
              <strong className="text-[#211d1a]">{jobsAllTotal ?? (countsError ? '–' : '…')}</strong> állásajánlat · <strong className="text-[#211d1a]">{seekersAllTotal ?? (countsError ? '–' : '…')}</strong> álláskereső hirdetés
              {countsError && (
                <button type="button" onClick={() => void fetchCounts()}
                  className="ml-2 inline-flex min-h-[44px] items-center rounded-full border border-[#7a1f2b]/40 px-3 py-1 text-xs font-bold text-[#7a1f2b]">
                  Darabszám újrapróbálása
                </button>
              )}
            </p>
          </div>
        </div>
        <div className="relative mx-auto w-full max-w-[520px] lg:ml-auto lg:mr-0">
          <div className="aspect-[16/11] overflow-hidden rounded-[22px] shadow-[0_30px_70px_rgba(90,60,30,0.22)]">
            <img src="/zones/jobs-hero.svg" alt="Magyar munkahely, kollégák együtt dolgoznak" className="h-full w-full object-cover object-center" loading="eager" decoding="async" />
          </div>
        </div>
      </section>

      {/* ── MAIN TABS ── */}
      <div className="flex gap-1 rounded-full border border-[#e3d5bd] bg-[#fffdf8] p-1.5 shadow-[0_14px_36px_rgba(90,60,30,0.08)]" role="group" aria-label="Állások nézet váltó">
        <button type="button" aria-pressed={mainTab === 'offers'}
          onClick={() => setMainTab('offers')}
          className={`flex min-h-[44px] flex-1 items-center justify-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-bold transition-all ${
            mainTab === 'offers'
              ? 'bg-[#7a1f2b] text-white shadow-[0_8px_20px_rgba(122,31,43,0.25)]'
              : 'text-[#4a4239] hover:bg-[#f3e7cf] hover:text-[#211d1a]'
          }`}>
          <Briefcase className="w-4 h-4" />
          Munkát keresek
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${mainTab === 'offers' ? 'bg-white/20 text-white' : 'bg-[#f3e7cf] text-[#7a1f2b]'}`}>
            {jobsAllTotal ?? (countsError ? '–' : '…')}
          </span>
        </button>
        <button type="button" aria-pressed={mainTab === 'seekers'}
          onClick={() => setMainTab('seekers')}
          className={`flex min-h-[44px] flex-1 items-center justify-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-bold transition-all ${
            mainTab === 'seekers'
              ? 'bg-[#7a1f2b] text-white shadow-[0_8px_20px_rgba(122,31,43,0.25)]'
              : 'text-[#4a4239] hover:bg-[#f3e7cf] hover:text-[#211d1a]'
          }`}>
          <Building2 className="w-4 h-4" />
          Munkát hirdetek
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${mainTab === 'seekers' ? 'bg-white/20 text-white' : 'bg-[#f3e7cf] text-[#7a1f2b]'}`}>
            {seekersAllTotal ?? (countsError ? '–' : '…')}
          </span>
        </button>
      </div>


      {/* ── JOB OFFERS TAB ── */}
      {mainTab === 'offers' && (
        <>
          {/* My own listings strip */}
          {user && ownJobs.length > 0 && (
            <div className="piac-card rounded-2xl p-4 border border-[#7a1f2b]/10">
              <p className="text-xs font-semibold text-[#6b5f52] uppercase tracking-wide mb-3 flex items-center gap-1.5">
                <CheckCircle className="w-3.5 h-3.5 text-[#7a1f2b]" />Saját álláshirdetéseim
              </p>
              <div className="space-y-2">
                {ownJobs.map((job) => (
                  <div key={job.id} className="flex flex-wrap items-center gap-3 piac-pill px-3 py-2.5 rounded-xl">
                    <CompanyLogo src={job.logo_url} name={job.company} size="sm" />
                    <div className="flex-1 min-w-0">
                      <button onClick={() => openJob(job)}
                        className="text-sm font-medium text-[#211d1a] hover:text-[#7a1f2b] transition-colors truncate block text-left">
                        {job.title}
                      </button>
                      <p className="text-xs text-[#5c5145]">{job.company} · {job.status === 'closed' ? 'Lezárva' : jobExpiryLabel(job.expires_at)}</p>
                    </div>
                    <div className="flex basis-full flex-wrap gap-1 sm:basis-auto sm:flex-shrink-0">
                      <button aria-label="Frissítés 30 nappal" onClick={() => handleJobRefresh(job.id)} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button aria-label="Szerkesztés" onClick={() => { setEditingJob(job); setView('edit'); }} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button aria-label="Törlés" onClick={() => setDeletingJobId(job.id)} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#b42318] transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Search bar + action */}
          <div className="flex gap-2">
            <ListSearchField value={search} onChange={setSearch} variant="hero" className="flex-1"
              placeholder="Keresés: pozíció, cég…" ariaLabel="Keresés az állásajánlatok között" />
            <button onClick={() => setShowFilters(!showFilters)}
              className={`flex h-12 min-h-[44px] shrink-0 self-start items-center gap-2 px-4 py-3 rounded-2xl font-medium text-sm transition-all ${showFilters ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
              <SlidersHorizontal className="h-5 w-5 shrink-0" aria-hidden="true" /><span>Szűrők</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2" aria-label="Népszerű keresések">
            <span className="text-xs font-semibold text-[#6b5f52]">Népszerű:</span>
            {['Targoncavezető', 'Raktáros', 'Sofőr', 'Eladó', 'Takarító'].map((term) => (
              <button key={term} type="button" onClick={() => setSearch(term)}
                className="min-h-[44px] rounded-full border border-[#e3d5bd] bg-[#fffdf8] px-3.5 py-1.5 text-xs font-medium text-[#4a4239] transition-colors hover:border-[#7a1f2b]/40 hover:text-[#7a1f2b]">{term}</button>
            ))}
          </div>

          <div className={`grid items-start gap-6 ${showFilters ? 'lg:grid-cols-[300px_minmax(0,1fr)]' : ''}`}>
          {/* Filters panel */}
          {showFilters && (
            <aside className="piac-card rounded-2xl p-5 space-y-4 lg:sticky lg:top-24" aria-label="Állásszűrők">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[#211d1a]">Szűrők</p>
                <button onClick={() => { setCategory('Összes'); setCategoryGroup(''); setTypeFilter(''); setRemoteOnly(false); setSalaryMinFilter(''); setShiftFilter(''); setAudienceFilter(''); setDistanceCenter(''); setDistanceKmFilter(''); }}
                  className="min-h-[44px] text-xs text-[#6b5f52] hover:text-[#211d1a] flex items-center gap-1 transition-colors">
                  <X className="w-3 h-3" />Törlés
                </button>
              </div>
              <div>
                <p className="text-xs text-[#6b5f52] mb-2 font-medium">Kategória főcsoport, utána alkategória</p>
                <JobCategoryChips wrap group={categoryGroup} category={category} onGroup={selectJobGroup} onCategory={selectJobCategory} />
              </div>
              <div>
                <p className="text-xs text-[#6b5f52] mb-2 font-medium">Foglalkoztatás típusa</p>
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => setTypeFilter('')}
                    className={`inline-flex min-h-[44px] items-center px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${!typeFilter ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
                    Mind
                  </button>
                  {JOB_TYPE_LIST.map((t) => (
                    <button key={t.value} onClick={() => setTypeFilter(t.value)}
                      className={`inline-flex min-h-[44px] items-center px-3 py-1.5 rounded-xl text-xs font-medium transition-all ${typeFilter === t.value ? 'piac-pill-active text-white' : 'piac-pill text-[#6b5f52] hover:text-[#211d1a]'}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3">
                <div>
                  <label className="block text-xs text-[#6b5f52] mb-1.5">Minimum bér (Ft/hó)</label>
                  <input type="number" min="0" step="10000" inputMode="numeric" value={salaryMinFilter}
                    onChange={(e) => setSalaryMinFilter(e.target.value)} placeholder="pl. 400 000"
                    className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
                </div>
                <div>
                  <label className="block text-xs text-[#6b5f52] mb-1.5">Műszak</label>
                  <select value={shiftFilter} onChange={(e) => setShiftFilter(e.target.value)}
                    className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
                    <option value="">Minden műszak</option>
                    {JOB_SHIFT_OPTIONS.filter((o) => o.value).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#6b5f52] mb-1.5">Kinek jó</label>
                  <select value={audienceFilter} onChange={(e) => setAudienceFilter(e.target.value)}
                    className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
                    <option value="">Mindenkinek</option>
                    <option value="student">Diáknak is jó</option>
                    <option value="retired">Nyugdíjasnak is jó</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#6b5f52] mb-1.5">Távolság ettől a településtől</label>
                  <select value={distanceCenter} onChange={(e) => setDistanceCenter(e.target.value)}
                    className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
                    <option value="">Nincs távolságszűrő</option>
                    {SETTLEMENTS.map((st) => <option key={st.name} value={st.name}>{st.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#6b5f52] mb-1.5">Legfeljebb (km)</label>
                  <select value={distanceKmFilter} onChange={(e) => setDistanceKmFilter(e.target.value)} disabled={!distanceCenter}
                    className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer disabled:opacity-50">
                    <option value="">Bármilyen távolság</option>
                    {[5, 10, 20, 30, 50, 100].map((km) => <option key={km} value={km}>{km} km-en belül</option>)}
                  </select>
                </div>
              </div>
              <p className="text-xs text-[#6b5f52]">Részmunkaidő, diákmunka és nyugdíjas munka a foglalkoztatás típusánál szűrhető. Távolság ismert települések között számol, távmunka mindig látszik.</p>
              <button type="button" aria-pressed={remoteOnly} onClick={() => setRemoteOnly(!remoteOnly)}
                className="flex min-h-[44px] items-center gap-2.5 cursor-pointer select-none text-left">
                <span aria-hidden="true" className={`w-10 h-5 rounded-full transition-all relative flex-shrink-0 ${remoteOnly ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${remoteOnly ? 'left-5' : 'left-0.5'}`} />
                </span>
                <span className="text-sm text-[#211d1a] flex items-center gap-1.5"><Wifi className="w-3.5 h-3.5 text-[#7a1f2b]" />Csak távmunkában végezhető állások</span>
              </button>
            </aside>
          )}
          <div className="min-w-0 space-y-6">
          {/* Category quick chips */}
          {!showFilters && (
            <JobCategoryChips group={categoryGroup} category={category} onGroup={selectJobGroup} onCategory={selectJobCategory} />
          )}

          {/* Results header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <p className="text-sm text-[#6b5f52]">
                {distanceActive && !jobsLoading ? (
                  <>
                    <span className="text-[#211d1a] font-semibold">{filteredJobs.length}</span> állás {distanceLimit} km-en belül
                    {' '}a betöltött {jobs.length} közül (a többi szűrővel összesen {jobsTotal}; további betöltésével bővülhet, távmunka mindig látszik)
                  </>
                ) : (
                  <><span className="text-[#211d1a] font-semibold">{jobsLoading ? '…' : jobsTotal}</span> állásajánlat</>
                )}
              </p>
              {hasPersonalization && category === 'Összes' && !categoryGroup && !search && !typeFilter && !remoteOnly && (
                <span className="flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b]">
                  <Sparkles className="w-3 h-3" />Személyre szabva
                </span>
              )}
            </div>
            {(category !== 'Összes' || typeFilter || remoteOnly || search || salaryMinFilter || shiftFilter || audienceFilter || distanceKmFilter) && (
              <button onClick={() => { setCategory('Összes'); setCategoryGroup(''); setTypeFilter(''); setRemoteOnly(false); setSearch(''); setSalaryMinFilter(''); setShiftFilter(''); setAudienceFilter(''); setDistanceCenter(''); setDistanceKmFilter(''); }}
                className="min-h-[44px] text-xs text-[#6b5f52] hover:text-[#211d1a] flex items-center gap-1 transition-colors">
                <X className="w-3 h-3" />Szűrők törlése
              </button>
            )}
          </div>

          {/* Job list */}
          {jobsError && !jobsLoading ? (
            <div role="alert" className="text-center py-10 piac-card rounded-3xl px-4">
              <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
              <p className="font-medium">Az állások betöltése nem sikerült.</p>
              <p className="text-sm mt-1 text-[#6b5f52]">Ez betöltési hiba, nem azt jelenti, hogy nincs állás.</p>
              <button type="button" onClick={fetchJobs} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
            </div>
          ) : jobsLoading ? (
            <div role="status" aria-label="Állások betöltése" className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="piac-skeleton flex h-24 items-center justify-center rounded-2xl text-sm font-bold text-[#7a1f2b]">Állások betöltése…</div>)}</div>
          ) : filteredJobs.length === 0 ? (
            <div className="text-center py-10 piac-card rounded-3xl space-y-4">
              <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
              <div>
                <p className="text-[#6b5f52] font-medium">Nincs állás ezzel a szűréssel</p>
                <p className="text-[#5c5145] text-sm mt-1">{distanceActive && hasMoreJobs
                  ? `A betöltött ${jobs.length} állás közül egy sem esik ${distanceLimit} km-en belülre, de még ${remainingCount(fetchedJobs, jobsTotal)} betölthető — a távolságszűrő a betöltötteken belül működik.`
                  : 'Próbáld lazítani a szűrőket, vagy nézd meg az álláskeresőket – lehet, hogy pont ilyen embert keresel.'}</p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => { setSearch(''); setCategory('Összes'); setCategoryGroup(''); setTypeFilter(''); setRemoteOnly(false); setSalaryMinFilter(''); setShiftFilter(''); setAudienceFilter(''); setDistanceCenter(''); setDistanceKmFilter(''); }} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
                  Szűrők törlése – minden állás
                </button>
                <button type="button" onClick={() => setMainTab('seekers')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
                  Álláskeresők megnézése
                </button>
                <button onClick={() => user ? setView('create') : navigate('/login?next=/jobs')} className="piac-pill-active min-h-[44px] text-white px-5 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all">
                  Álláshirdetés feladása
                </button>
                <button onClick={() => user ? setView('seeker-create') : navigate('/login?next=/jobs')} className="piac-pill min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-medium transition-all">
                  Munkát keresek — hirdetés feladása
                </button>
              </div>
              {!user && <p className="text-xs text-[#5c5145]">A feladáshoz bejelentkezés szükséges.</p>}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {filteredJobs.map((job, idx) => {
                const typeInfo = JOB_TYPES[job.type] ?? JOB_TYPES.teljes;
                const salary = formatSalary(job.salary_min, job.salary_max, job.salary_currency);
                const isOwn = !!user && user.id === job.poster_id;
                const jobScore = scoreJob(job);
                const isRecommended = hasPersonalization && category === 'Összes' && !categoryGroup && !search && !typeFilter && !remoteOnly && idx < 3 && jobScore > 0;
                return (
                  <article
                    key={job.id}
                    onClick={() => openJob(job)}
                    className={`h-full w-full cursor-pointer text-left piac-card rounded-2xl p-5 group hover:bg-white/[0.03] border transition-all ${isRecommended ? 'border-[#7a1f2b]/20 hover:border-[#7a1f2b]/30' : 'border-transparent hover:border-[#7a1f2b]/15'}`}
                  >
                    <div className="flex items-start gap-4">
                      <CompanyLogo src={job.logo_url} name={job.company} size="md" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <a href={`/jobs/${job.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); e.stopPropagation(); openJob(job); }} className="text-left font-semibold text-[#211d1a] leading-snug break-words group-hover:text-[#7a1f2b] transition-colors">{job.title}</a>
                              {isRecommended && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-[#7a1f2b]/15 border border-[#7a1f2b]/25 text-[#7a1f2b] flex-shrink-0">
                                  <TrendingUp className="w-2.5 h-2.5" />AJÁNLOTT
                                </span>
                              )}
                            </div>
                            <p className="text-[#6b5f52] text-sm mt-0.5 flex flex-wrap items-center gap-2 break-words">{job.company}<VerifiedMark verified={job.poster?.verified} /></p>
                          </div>
                          {isOwn && (
                            <div className="flex gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                              <button type="button" aria-label="Álláshirdetés szerkesztése" onClick={() => { setEditingJob(job); setView('edit'); }} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Pencil className="w-3.5 h-3.5" /></button>
                              <button type="button" aria-label="Álláshirdetés törlése" onClick={() => setDeletingJobId(job.id)} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#b42318] transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-3">
                          <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-semibold ${typeInfo.color}`}>{typeInfo.label}</span>
                          {job.remote && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-semibold text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20"><Wifi className="w-3 h-3" />Távmunka</span>
                          )}
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium text-[#6b5f52] piac-pill">{job.category}</span>
                          {job.location && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#6b5f52]">
                              <MapPin className="w-3 h-3 text-[#5c5145]" />{job.location}
                              {distanceCenter && jobDistanceKm(job.location, distanceCenter) !== null
                                ? ` · kb. ${jobDistanceKm(job.location, distanceCenter)} km ${distanceCenter} településtől` : ''}
                            </span>
                          )}
                          <JobMetaBadges shift={job.shift} workHours={job.work_hours}
                            student={job.suitable_for_student} retired={job.suitable_for_retired} />
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#6b5f52]">{jobExpiryLabel(job.expires_at)}</span>
                        </div>
                        <div className="flex items-center justify-between mt-3">
                          {salary ? (
                            <span className="flex items-center gap-1.5 text-[#7a1f2b] font-semibold text-sm">
                              <Banknote className="w-3.5 h-3.5" />{salary}<span className="text-[#5c5145] font-normal text-xs">/hó</span>
                            </span>
                          ) : (
                            <span className="text-xs text-[#5c5145]">Fizetés: megegyezés szerint</span>
                          )}
                          <span className="text-xs text-[#5c5145] flex items-center gap-1">
                            <Clock className="w-3 h-3" />{formatRelativeTime(job.created_at)}
                          </span>
                        </div>
                        <div className="mt-2"><JobStatsBadges job={job} /></div>
                        <div className="mt-4 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <a href={`/jobs/${job.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); openJob(job); }} className="inline-flex min-h-[44px] items-center rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white transition-transform hover:scale-[1.02]">{isOwn ? 'Részletek' : 'Részletek és jelentkezés'}</a>
                          <ShareButton label="Állás megosztása" target={{
                            path: `/jobs/${job.id}`,
                            title: `${job.title} – ${job.company}`,
                            text: `Állás: ${job.title} (${job.company})${job.location ? ` – ${job.location}` : ''}`,
                          }} />
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {loadMoreJobsError && (
            <p role="alert" className="text-center text-sm text-[#7a1f2b]">A további állások betöltése nem sikerült — próbáld újra a gombbal.</p>
          )}
          {!jobsLoading && !jobsError && hasMoreJobs && (
            <div className="text-center">
              <button type="button" disabled={loadingMoreJobs} onClick={() => fetchJobsPage(fetchedJobs)} className="rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                {loadingMoreJobs ? 'Betöltés…' : distanceActive
                  ? `További állások betöltése (${remainingCount(fetchedJobs, jobsTotal)} maradt; a távolság a betöltötteken belül szűr)`
                  : `További állások (${remainingCount(fetchedJobs, jobsTotal)} maradt)`}
              </button>
            </div>
          )}
          </div>
          </div>
        </>
      )}

      {/* ── JOB SEEKERS TAB ── */}
      {mainTab === 'seekers' && (
        <>
          {/* My own seeker ads strip */}
          {user && ownSeekers.length > 0 && (
            <div className="piac-card rounded-2xl p-4 border border-[#7a1f2b]/10">
              <p className="text-xs font-semibold text-[#6b5f52] uppercase tracking-wide mb-3 flex items-center gap-1.5">
                <CheckCircle className="w-3.5 h-3.5 text-[#7a1f2b]" />Saját hirdetéseim
              </p>
              <div className="space-y-2">
                {ownSeekers.map((ad) => (
                  <div key={ad.id} className="flex flex-wrap items-center gap-3 piac-pill px-3 py-2.5 rounded-xl">
                    <div className="w-9 h-9 piac-bubble rounded-xl flex items-center justify-center flex-shrink-0">
                      <User className="w-4 h-4 text-[#7a1f2b]" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <button onClick={() => openSeekerAd(ad)}
                        className="text-sm font-medium text-[#211d1a] hover:text-[#7a1f2b] transition-colors truncate block text-left">
                        {ad.title}
                      </button>
                      <p className="text-xs text-[#5c5145]">
                        {ad.category} · {ad.status === 'found_job' ? 'Munkát talált' : jobExpiryLabel(ad.expires_at)}
                        {ad.status !== 'found_job' && seekerExpiryReminderDue(ad.expires_at) ? ' · Frissítsd, hamarosan lejár!' : ''}
                      </p>
                    </div>
                    <div className="flex basis-full flex-wrap gap-1 sm:basis-auto sm:flex-shrink-0">
                      {ad.status !== 'found_job' && (
                        <button aria-label="Munkát találtam" title="Munkát találtam" onClick={() => handleSeekerFoundJob(ad.id)} className="min-h-[44px] px-2 piac-pill rounded-lg text-[#7a1f2b] text-xs font-semibold">
                          Munkát találtam
                        </button>
                      )}
                      <button aria-label="Frissítés 30 nappal" onClick={() => handleSeekerRefresh(ad.id)} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button aria-label="Szerkesztés" onClick={() => { setEditingSeekerAd(ad); setView('seeker-edit'); }} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Pencil className="w-3.5 h-3.5" /></button>
                      <button aria-label="Törlés" onClick={() => setDeletingSeekerAdId(ad.id)} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#b42318] transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Employer info banner */}
          <div className="piac-card rounded-2xl p-4 border border-[#7a1f2b]/15 flex items-center gap-4">
            <div className="w-10 h-10 bg-[#7a1f2b]/15 rounded-xl flex items-center justify-center flex-shrink-0">
              <Building2 className="w-5 h-5 text-[#7a1f2b]" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-[#211d1a]">Munkaadó vagy?</p>
              <p className="text-xs text-[#6b5f52] mt-0.5">
                Böngészd az álláskeresők profilját, és küldj nekik közvetlen üzenetet a platformon.
              </p>
            </div>
          </div>

          {/* Search + action */}
          <div className="flex gap-2">
            <ListSearchField value={seekerSearch} onChange={setSeekerSearch} variant="hero" className="flex-1"
              placeholder="Keresés: pozíció, leírás…" ariaLabel="Keresés az álláskeresők között" />
            <button type="button" aria-pressed={seekerRemoteOnly} aria-label="Csak távmunkát vállaló álláskeresők" onClick={() => setSeekerRemoteOnly(!seekerRemoteOnly)}
              className="flex min-h-[44px] items-center gap-2 px-4 piac-pill rounded-2xl cursor-pointer select-none">
              <span aria-hidden="true" className={`w-9 h-5 rounded-full transition-all relative flex-shrink-0 ${seekerRemoteOnly ? 'bg-[#7a1f2b]' : 'bg-[#d8c8ab]'}`}>
                <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${seekerRemoteOnly ? 'left-4' : 'left-0.5'}`} />
              </span>
              <span className="text-xs text-[#6b5f52] whitespace-nowrap hidden sm:block">Távmunka</span>
            </button>
          </div>

          <div className="piac-card rounded-2xl p-5 space-y-3">
            <p className="text-sm font-semibold text-[#211d1a]">Szűrők álláskeresőkre</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select aria-label="Foglalkoztatás típusa" value={seekerTypeFilter} onChange={(e) => setSeekerTypeFilter(e.target.value)}
                className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
                <option value="">Minden típus</option>
                {JOB_TYPE_LIST.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <input type="number" min="0" step="10000" inputMode="numeric" aria-label="Minimum bérigény forintban"
                value={seekerSalaryMinFilter} onChange={(e) => setSeekerSalaryMinFilter(e.target.value)}
                placeholder="Min. bérigény (Ft)"
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
              <select aria-label="Műszak" value={seekerShiftFilter} onChange={(e) => setSeekerShiftFilter(e.target.value)}
                className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
                <option value="">Minden műszak</option>
                {JOB_SHIFT_OPTIONS.filter((o) => o.value).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <select aria-label="Kinek jó" value={seekerAudienceFilter} onChange={(e) => setSeekerAudienceFilter(e.target.value)}
                className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
                <option value="">Mindenkinek</option>
                <option value="student">Diáknak is jó</option>
                <option value="retired">Nyugdíjasnak is jó</option>
              </select>
              <select aria-label="Készség" value={seekerSkillFilter} onChange={(e) => setSeekerSkillFilter(e.target.value)}
                className="w-full px-3 py-3 piac-input rounded-xl text-[#211d1a] focus:outline-none text-sm appearance-none cursor-pointer">
                <option value="">Minden készség</option>
                {SEEKER_SKILL_OPTIONS.map((skill) => <option key={skill} value={skill}>{skill}</option>)}
              </select>
              <input type="text" value={seekerSettlementFilter} onChange={(e) => setSeekerSettlementFilter(e.target.value)}
                placeholder="Település" aria-label="Település"
                className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#8a7a68] focus:outline-none text-sm" />
              <label className="flex min-h-[44px] items-center gap-2 text-sm text-[#211d1a]">
                <input type="checkbox" checked={seekerImmediateOnly} onChange={(e) => setSeekerImmediateOnly(e.target.checked)} />
                Azonnal tud kezdeni
              </label>
              <button type="button" disabled={savingSeekerSearch} onClick={handleSaveSeekerSearch}
                className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-4 py-3 text-sm font-bold text-white disabled:opacity-60">
                {savingSeekerSearch ? 'Mentés…' : 'Figyelem az ilyen álláskeresőket'}
              </button>
            </div>
            <p className="text-xs text-[#6b5f52]">Munkaadóként elmentheted a szűrést; új megfelelő álláskeresőt a felületen jelzünk. E-mail/push jelzést csak akkor küldünk, ha az értesítési beállításokban bekapcsoltad.</p>
          </div>

          {/* Category chips */}
          <JobCategoryChips group={seekerCategoryGroup} category={seekerCategory} onGroup={selectSeekerGroup} onCategory={selectSeekerCategory} />

          {/* Results header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <p className="text-sm text-[#6b5f52]">
                <span className="text-[#211d1a] font-semibold">{seekersLoading ? '…' : seekersTotal}</span> álláskeresési hirdetés
              </p>
              {hasPersonalization && seekerCategory === 'Összes' && !seekerCategoryGroup && !seekerSearch && !seekerRemoteOnly && (
                <span className="flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b]">
                  <Sparkles className="w-3 h-3" />Személyre szabva
                </span>
              )}
            </div>
          </div>

          {/* Seeker ads grid */}
          {seekersError && !seekersLoading ? (
            <div role="alert" className="text-center py-10 piac-card rounded-3xl px-4">
              <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
              <p className="font-medium">Az álláskeresők betöltése nem sikerült.</p>
              <button type="button" onClick={fetchSeekerAds} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Újrapróbálom</button>
            </div>
          ) : seekersLoading ? (
            <div role="status" aria-label="Álláskeresők betöltése" className="grid grid-cols-1 sm:grid-cols-2 gap-3">{Array.from({ length: 2 }).map((_, i) => <div key={i} className="piac-skeleton flex h-32 items-center justify-center rounded-2xl text-sm font-bold text-[#7a1f2b]">Álláskeresők betöltése…</div>)}</div>
          ) : filteredSeekers.length === 0 ? (
            <div className="text-center py-10 piac-card rounded-3xl space-y-4">
              <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
              <div>
                <p className="text-[#6b5f52] font-medium">Nincs álláskereső ezzel a szűréssel</p>
                <p className="text-[#5c5145] text-sm mt-1">Próbáld lazítani a szűrőket, vagy nézd meg az állásajánlatokat.</p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => { setSeekerSearch(''); setSeekerCategory('Összes'); setSeekerCategoryGroup(''); setSeekerRemoteOnly(false); setSeekerTypeFilter(''); setSeekerSalaryMinFilter(''); setSeekerShiftFilter(''); setSeekerAudienceFilter(''); setSeekerSkillFilter(''); setSeekerSettlementFilter(''); setSeekerImmediateOnly(false); }} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
                  Szűrők törlése – minden álláskereső
                </button>
                <button type="button" onClick={() => setMainTab('offers')} className="min-h-[44px] rounded-xl border border-[#7a1f2b]/30 px-5 py-2.5 text-sm font-bold text-[#7a1f2b]">
                  Állásajánlatok megnézése
                </button>
                <button onClick={() => user ? setView('seeker-create') : navigate('/login?next=/jobs')} className="bg-[#7a1f2b]/15 min-h-[44px] border border-[#7a1f2b]/25 text-[#7a1f2b] px-5 py-2.5 rounded-xl text-sm font-medium hover:scale-[1.02] transition-all">
                  Álláskereső hirdetés feladása
                </button>
                <button onClick={() => user ? setView('create') : navigate('/login?next=/jobs')} className="piac-pill min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-medium transition-all">
                  Álláshirdetés feladása
                </button>
              </div>
              {!user && <p className="text-xs text-[#5c5145]">A feladáshoz bejelentkezés szükséges.</p>}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {filteredSeekers.map((ad, idx) => {
                const typeInfo = JOB_TYPES[ad.type] ?? JOB_TYPES.teljes;
                const salary = formatSalary(ad.expected_salary_min, ad.expected_salary_max, ad.salary_currency);
                const expLabel = EXPERIENCE_LIST.find((e) => e.value === ad.experience)?.label;
                const isOwn = !!user && user.id === ad.user_id;
                const adScore = scoreSeekerAd(ad);
                const isRecommended = hasPersonalization && seekerCategory === 'Összes' && !seekerCategoryGroup && !seekerSearch && !seekerRemoteOnly && idx < 2 && adScore > 0;
                return (
                  <div key={ad.id} className={`piac-card rounded-2xl p-5 flex flex-col gap-4 group hover:bg-white/[0.03] border transition-all ${isRecommended ? 'border-[#7a1f2b]/20 hover:border-[#7a1f2b]/30' : 'border-transparent hover:border-[#7a1f2b]/15'}`}>
                    <SeekerCoverBanner coverUrl={ad.cover_url} photoUrl={ad.photo_url}
                      name={seekerFirstName(ad.user?.full_name)}
                      category={ad.category} title={ad.title} />
                    {/* Header */}
                    <div className="flex items-start gap-3">
                      <SeekerAvatar photoUrl={ad.photo_url}
                        name={seekerFirstName(ad.user?.full_name)} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-semibold text-[#211d1a] leading-snug group-hover:text-[#7a1f2b] transition-colors line-clamp-2 break-words">{ad.title}</p>
                          {isRecommended && (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-[#7a1f2b]/15 border border-[#7a1f2b]/25 text-[#7a1f2b] flex-shrink-0">
                              <TrendingUp className="w-2.5 h-2.5" />AJÁNLOTT
                            </span>
                          )}
                        </div>
                        <p className="text-[#6b5f52] text-xs mt-0.5 truncate">
                          {seekerFirstName(ad.user?.full_name)}{seekerSettlement(ad.location) ? ` · ${seekerSettlement(ad.location)}` : ''}
                        </p>
                      </div>
                      {isOwn && (
                        <div className="flex gap-1 flex-shrink-0">
                          <button aria-label="Szerkesztés" onClick={() => { setEditingSeekerAd(ad); setView('seeker-edit'); }} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Pencil className="w-3.5 h-3.5" /></button>
                          <button aria-label="Törlés" onClick={() => setDeletingSeekerAdId(ad.id)} className="flex h-11 w-11 items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#b42318] transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      )}
                    </div>

                    {/* Badges */}
                    <div className="flex flex-wrap gap-1.5">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-semibold ${typeInfo.color}`}>{typeInfo.label}</span>
                      {ad.remote && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-semibold text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20"><Wifi className="w-3 h-3" />Távmunkát vállal</span>
                      )}
                      {expLabel && expLabel !== 'Nem megadott' && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium text-[#6b5f52] piac-pill">{expLabel}</span>
                      )}
                      <JobMetaBadges shift={ad.shift} workHours={ad.work_hours}
                        student={ad.suitable_for_student} retired={ad.suitable_for_retired} />
                      {seekerAvailabilityLabel(ad.available_immediately, ad.available_from) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium text-[#6b5f52] piac-pill">
                          {seekerAvailabilityLabel(ad.available_immediately, ad.available_from)}
                        </span>
                      )}
                      {seekerSkillBadges(ad).slice(0, 5).map((skill) => (
                        <span key={skill} className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#7a1f2b]/10 text-[10px] font-semibold text-[#7a1f2b]">{skill}</span>
                      ))}
                    </div>

                    {/* Description snippet */}
                    <p className="text-xs text-[#6b5f52] line-clamp-2 leading-relaxed break-words">{ad.description}</p>

                    {/* Footer */}
                    <div className="flex items-center justify-between text-xs text-[#5c5145]">
                      {seekerSettlement(ad.location) && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{seekerSettlement(ad.location)}</span>}
                      <span className="flex items-center gap-1 text-[#7a1f2b] font-semibold"><Banknote className="w-3 h-3" />{salary || 'Megegyezés szerint'}</span>
                      <span>{jobExpiryLabel(ad.expires_at)}</span>
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{formatRelativeTime(ad.created_at)}</span>
                    </div>

                    {/* Actions */}
                    <div className="flex gap-2 pt-1 border-t border-white/5">
                      <a href={`/jobs/seeker/${ad.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); openSeekerAd(ad); }}
                        className="flex-1 min-h-[44px] text-xs text-[#6b5f52] hover:text-[#7a1f2b] flex items-center justify-center gap-1.5 py-2 piac-pill rounded-xl transition-colors font-medium">
                        Profil megtekintése <ChevronRight className="w-3.5 h-3.5" />
                      </a>
                      {!isOwn && user && (
                        <button onClick={() => setContactSeekerAd(ad)}
                          className="flex min-h-[44px] items-center gap-1.5 px-3 py-2 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] rounded-xl text-xs font-medium hover:bg-[#7a1f2b]/20 transition-colors">
                          <MessageCircle className="w-3.5 h-3.5" />Üzenet
                        </button>
                      )}
                    </div>
                    <div>
                      <ShareButton label="Álláskereső megosztása" target={{
                        path: `/jobs/seeker/${ad.id}`,
                        title: `${ad.title} – álláskereső`,
                        text: `Álláskereső: ${ad.title}${ad.location ? ` – ${ad.location}` : ''}`,
                      }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {loadMoreSeekersError && (
            <p role="alert" className="text-center text-sm text-[#7a1f2b]">A további álláskeresők betöltése nem sikerült — próbáld újra a gombbal.</p>
          )}
          {!seekersLoading && !seekersError && hasMoreSeekers && (
            <div className="text-center">
              <button type="button" disabled={loadingMoreSeekers} onClick={() => fetchSeekersPage(fetchedSeekers)} className="rounded-full bg-[#7a1f2b] px-6 py-3 text-sm font-bold text-white disabled:opacity-60">
                {loadingMoreSeekers ? 'Betöltés…' : `További álláskeresők (${remainingCount(fetchedSeekers, seekersTotal)} maradt)`}
              </button>
            </div>
          )}
                </>
      )}
      {/* Térkép: állások és munkát keresők, településszinten. Lista után, csak kérésre nyílik. */}
      <ContentMap
        id="allasterkep"
        title="Állások és munkát keresők térképen"
        loading={jobsLoading && seekersLoading}
        error={Boolean(jobsError && seekersError)}
        emptyText="Még nincs helyadattal rendelkező állás vagy munkát kereső hirdetés a betöltött találatok között. Távmunka és helyadat nélküli hirdetés a listában látszik."
        note="A térkép a már betöltött találatokból dolgozik; további betöltéssel bővül."
        items={[
          ...filteredJobs.map((job) => ({
            id: job.id, kind: 'job' as const, title: job.title,
            subtitle: [job.company, job.remote ? 'Távmunka is' : ''].filter(Boolean).join(' · '),
            location: job.location, href: `/jobs/${job.id}`, imageUrl: job.logo_url || job.cover_url || null,
          })),
          ...filteredSeekers.map((ad) => ({
            id: ad.id, kind: 'seeker' as const, title: ad.title,
            subtitle: ad.category, location: ad.location, href: `/jobs/seeker/${ad.id}`, imageUrl: ad.photo_url || ad.cover_url || null,
          })),
        ]}
      />

      <p className="pt-2 text-center text-xs leading-relaxed text-[#6b5f52]">{PIACPRO_FEELING_LINE}</p>
    </div>
  );
}
