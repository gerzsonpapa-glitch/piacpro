import { useEffect, useRef, useState } from 'react';
import { useEscapeClose } from '../hooks/useEscapeClose';
import OwnerAlertCard from '../components/OwnerAlertCard';
import { profileRole, ROLE_LABELS, isOwner, canAdmin, canModerate, type PiacRole } from '../lib/roles';
import { suspiciousJobReasons } from '../lib/jobApplications';
import { RANK_LEVELS, resolveRank } from '../lib/rank';
import RankBadge from '../components/RankBadge';
import { supabase } from '../lib/supabase';
import { EMPTY_LISTING_CONTACT, PUBLIC_AUCTION_COLUMNS, PUBLIC_LISTING_COLUMNS, fetchAdminListingContacts, mergeListingContact } from '../lib/listingColumns';
import { translateStatus } from '../lib/hu';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Profile, Listing, Report, Job, JobSeekerAd, Auction, ProducerApplication, BugReport, LocalBusiness, LocalBusinessApplication } from '../lib/types';
import { BUSINESS_TYPE_LABELS } from '../lib/types';
import { formatRelativeTime, formatPrice } from '../lib/utils';
import {
  Shield, Users, LayoutGrid, Flag,
  Ban, CheckCircle, Trash2, Eye, XCircle, Search,
  RefreshCw, BarChart3, ChevronDown, X,
  AlertTriangle, ShieldAlert, Plus, ShieldCheck, ShieldOff,
  Gavel, Briefcase, UserSearch, MapPin, Wifi, Building2, Leaf,
  MessageCircle, Bug, ChevronUp, Code2, ScrollText, Star
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import { isSiteDeveloper } from '../lib/developer';
import { runResilient, withTimeout, QUERY_TIMEOUT_MS, MINIMAL_JOB_COLUMNS, MINIMAL_SEEKER_COLUMNS } from '../lib/resilientQuery';
import { jobColumns, seekerColumns } from '../lib/publicColumns';
import DeveloperStudioTab from './DeveloperStudioTab';
import { assessListingRisk } from '../lib/listingRisk';
import { AUTH_FAILURE_ACTION_LABELS, AUTH_FAILURE_REASON_LABELS, type AuthFailureAction, type AuthFailureReason } from '../lib/authFailureLog';
import { groupSiteErrors, SITE_ERROR_REASON_LABELS, SITE_ERROR_SOURCE_LABELS, type SiteErrorReason, type SiteErrorSource } from '../lib/siteErrorLog';
import { AUDIT_ACTION_LABELS, deltaLabel, growthSeries, todayYesterdayBounds, toggleSelection } from '../lib/adminOverview';
import { describeProducerAdminError, producerDeleteSummary, producerImagePaths, type ProducerDeleteResult } from '../lib/producerAdmin';
import { isBugFeedback, isPendingAdminFeedback, OPEN_ADMIN_FEEDBACK_STATUSES } from '../lib/adminFeedback';
import { countPublicBusinesses, countPublicJobSeekers, countPublicJobs, countPublicProducers } from '../lib/publicCounts';
import ModalPortal from '../components/ModalPortal';
import { normalizeSiteVisitorStats, recordSiteVisit, SITE_VISITOR_PATH_LABELS, type SiteVisitorStats } from '../lib/siteVisitors';
import { isOpenReportStatus, OPEN_REPORT_STATUSES } from '../lib/adminBadge';
import { isAdminSeen, markAdminSeen, readAdminSeen, type AdminSeenType } from '../lib/adminSeen';

type Tab = 'stats' | 'auditlog' | 'authfailures' | 'siteerrors' | 'users' | 'listings' | 'auctions' | 'jobs' | 'seekers' | 'reports' | 'scam' | 'producers' | 'businesses' | 'moderation' | 'bugreports' | 'feedback' | 'developer';

const VALID_TABS: Tab[] = ['stats', 'auditlog', 'authfailures', 'siteerrors', 'users', 'listings', 'auctions', 'jobs', 'seekers', 'reports', 'scam', 'producers', 'businesses', 'moderation', 'bugreports', 'feedback', 'developer'];

const DEFAULT_SCAM_KEYWORDS = [
  'előre utalás', 'előre fizet', 'előre pénz', 'crypto only', 'bitcoin only',
  'csak átutalás', 'kriptovaluta', 'western union', 'moneygram',
  'bit.ly', 'tinyurl', 't.me/+', 'whatsapp.com/invite',
  'nem találkozom', 'postán küldöm', 'ajándék küldök',
  'nigéria', 'örökség', 'nyeremény', '100% biztos',
];


type AdminErrorLike = { code?: string; message?: string } | null | undefined;

/** Hiányzó RPC (a javító SQL még nincs élesítve) felismerése. */
function isMissingRpc(error: AdminErrorLike): boolean {
  const text = `${error?.code ?? ''} ${error?.message ?? ''}`;
  return /PGRST202|42883|could not find the function|function .* does not exist/i.test(text);
}

/**
 * Pontos, magyar admin hibaüzenet hibakóddal. Korábban a szerepkör- és
 * tiltáshiba általános üzenet mögé bújt, a legördülő meg csendben
 * visszaállt, így nem látszott, mi a valódi ok (hiányzó RPC, belső
 * mező oszlopjoga, trigger által visszaírt érték).
 */
function describeAdminError(error: AdminErrorLike, fallback: string): string {
  if (!error) return fallback;
  if (isMissingRpc(error)) {
    return 'A szükséges adatbázis-függvény (RPC) még nincs élesítve a Supabase-ben, ezért a módosítás nem történt meg. Futtatni kell a jóváhagyott javító SQL-t.';
  }
  const column = /permission denied for column\s+["']?([a-z_][a-z0-9_]*)/i.exec(error.message ?? '')?.[1];
  if (column) {
    return `Nincs jogosultság a belső „${column}” mező közvetlen írásához (${error.code ?? '42501'}). A módosítás nem történt meg; RPC-n keresztül kell elvégezni (javító SQL).`;
  }
  const detail = [error.code, error.message].filter(Boolean).join(': ').slice(0, 220);
  return detail ? `${fallback} (${detail})` : fallback;
}

// A profiles.role/is_banned belső oszlop: közvetlen select/join jogosultsági
// hibát ad. Tulajdonos/admin az admin_list_profiles RPC-ből kapja meg;
// moderátor csak nyilvános profilmezőket olvas, tiltási állapot nélkül.
const ADMIN_PUBLIC_PROFILE_COLUMNS =
  'id, username, full_name, created_at, verified, total_sales, total_reviews';
const ADMIN_PUBLIC_SELLER_JOIN =
  'seller:profiles(id, username, full_name, created_at, verified, total_sales, total_reviews)';

type AdminProfileInternal = Pick<Profile, 'id' | 'role' | 'is_banned'>;

async function loadAdminProfileInternals(
  profileIds: Iterable<string>,
): Promise<{ byId: Map<string, AdminProfileInternal>; error: boolean }> {
  const wanted = new Set([...profileIds].filter(Boolean));
  if (wanted.size === 0) return { byId: new Map(), error: false };
  const { data, error } = await supabase.rpc('admin_list_profiles');
  if (error || !Array.isArray(data)) return { byId: new Map(), error: true };
  const byId = new Map<string, AdminProfileInternal>();
  for (const row of data as Profile[]) {
    if (wanted.has(row.id)) {
      byId.set(row.id, { id: row.id, role: row.role ?? null, is_banned: Boolean(row.is_banned) });
    }
  }
  return { byId, error: false };
}

function mergeListingSellerInternals(
  listings: Listing[],
  internals: Map<string, AdminProfileInternal>,
): Listing[] {
  if (internals.size === 0) return listings;
  return listings.map((listing) => {
    const internal = internals.get(listing.seller_id);
    if (!internal || !listing.seller) return listing;
    return { ...listing, seller: { ...listing.seller, ...internal } };
  });
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="font-serif text-[11px] font-semibold uppercase tracking-widest text-[#6b5f52] mb-3 flex items-center gap-2">
      <span className="flex-1 h-px bg-[#f7f1e7]" />
      {children}
      <span className="flex-1 h-px bg-[#f7f1e7]" />
    </h3>
  );
}

function StatCard({ icon: Icon, label, value, color = 'text-[#7a1f2b]' }: {
  icon: React.ElementType; label: string; value: number | string; color?: string;
}) {
  return (
    <div className="piac-card rounded-2xl p-4 hover:bg-[#f7f1e7] transition-colors">
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs text-[#6b5f52] font-medium">{label}</p>
        <div className={`w-7 h-7 rounded-xl bg-[#f7f1e7] flex items-center justify-center`}>
          <Icon className={`w-3.5 h-3.5 ${color}`} />
        </div>
      </div>
      <p className={`text-2xl font-bold tracking-tight ${color}`}>{value}</p>
    </div>
  );
}

// ── Saját megerősítő modal ───────────────────────────────────────────────────
// Natív confirm() helyett: mobil böngészőben és automatizált tesztben is
// látható, kattintható gombokkal működik (szerepkör, tiltás/feloldás).
export interface AdminConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

function AdminConfirmModal({ request, busy, onCancel, onConfirm }: {
  request: AdminConfirmRequest;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEscapeClose(() => { if (!busy) onCancel(); });
  return (
    <ModalPortal><div
      className="piac-modal-overlay fixed inset-0 z-[80] flex items-end justify-center bg-[#211d1a]/60 p-4 backdrop-blur-sm sm:items-center"
      onClick={() => { if (!busy) onCancel(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={request.title}
        data-testid="admin-confirm-modal"
        className="w-full max-w-sm space-y-4 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-serif text-lg font-bold text-[#211d1a]">{request.title}</h3>
          <button type="button" aria-label="Bezárás" disabled={busy} onClick={onCancel} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] disabled:opacity-50">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm leading-relaxed text-[#6b5f52]">{request.description}</p>
        <div className="flex gap-2">
          <button
            type="button"
            data-testid="admin-confirm-yes"
            disabled={busy}
            onClick={onConfirm}
            className={`min-h-[44px] flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60 ${request.danger ? 'bg-[#7a1f2b]' : 'bg-[#211d1a]'}`}
          >
            {busy ? 'Folyamatban…' : request.confirmLabel}
          </button>
          <button
            type="button"
            data-testid="admin-confirm-cancel"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] rounded-xl border border-[#e3d5bd] bg-white px-4 py-2.5 text-sm font-semibold text-[#6b5f52] disabled:opacity-50"
          >
            Mégse
          </button>
        </div>
      </div>
    </div></ModalPortal>
  );
}

// ── Scam Tab: automatikus figyelő ─────────────────────────────────────────────
// Moderátor, admin és tulajdonos is látja. Jóváhagyás/elutasítás
// moderátortól, törlés/tiltás csak admintól/tulajdonostól (szerepkör szerint).
function ScamTab({ reports, isAdmin, actionLoading, onModerate, onDelete, onBan }: {
  reports: Report[];
  isAdmin: boolean;
  actionLoading: string | null;
  onModerate: (id: string, status: 'active' | 'rejected' | 'hidden') => void;
  onDelete: (id: string) => void;
  onBan: (id: string, ban: boolean) => void;
}) {
  const [keywords, setKeywords] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('scam_keywords') || 'null') || DEFAULT_SCAM_KEYWORDS; }
    catch { return DEFAULT_SCAM_KEYWORDS; }
  });
  const [newKw, setNewKw] = useState('');
  const [rows, setRows] = useState<Listing[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scannedCount, setScannedCount] = useState<number | null>(null);
  const [sellerInternalKnown, setSellerInternalKnown] = useState(!isAdmin);
  const scanSeqRef = useRef(0);
  const { navigate } = useRouter();
  const { showToast } = useNotification();

  function saveKeywords(kws: string[]) {
    setKeywords(kws);
    try { localStorage.setItem('scam_keywords', JSON.stringify(kws)); }
    catch { showToast('error', 'Kulcsszavak mentése sikertelen', 'A böngésző nem engedte a helyi mentést.'); }
  }
  function addKeyword() { const kw = newKw.trim().toLowerCase(); if (kw && !keywords.includes(kw)) saveKeywords([...keywords, kw]); setNewKw(''); }
  function removeKeyword(kw: string) { saveKeywords(keywords.filter((k) => k !== kw)); }

  async function scanListings() {
    const seq = ++scanSeqRef.current;
    setScanning(true);
    setScanError('');
    try {
      const rich = await withTimeout(
        supabase.from('listings')
          .select(`${PUBLIC_LISTING_COLUMNS}, ${ADMIN_PUBLIC_SELLER_JOIN}`)
          .neq('status', 'deleted').order('created_at', { ascending: false }).limit(500),
        QUERY_TIMEOUT_MS, { data: null, error: { message: 'timeout' } } as never,
      );
      if (seq !== scanSeqRef.current) return;
      let data = rich.data as unknown as Listing[] | null;
      if (rich.error) {
        const basic = await withTimeout(
          supabase.from('listings')
            .select(`${PUBLIC_LISTING_COLUMNS}, seller:profiles(id, username, full_name)`)
            .neq('status', 'deleted').order('created_at', { ascending: false }).limit(500),
          QUERY_TIMEOUT_MS, { data: null, error: { message: 'timeout' } } as never,
        );
        if (seq !== scanSeqRef.current) return;
        if (basic.error) {
          setRows([]); setScannedCount(null);
          setScanError('A hirdetések lekérdezése sikertelen vagy időtúllépés történt, ezért a vizsgálat nem futott le. Próbáld újra.');
          return;
        }
        data = basic.data as unknown as Listing[];
        setScanError('Az eladói adatok egy része nem olvasható; a vizsgálat a hirdetés szövege, ára és ismétlése alapján futott.');
      }
      let baseRows = data || [];
      const warnings: string[] = [];
      if (isAdmin) {
        const internals = await withTimeout(
          loadAdminProfileInternals(baseRows.map((l) => l.seller_id)),
          QUERY_TIMEOUT_MS, { byId: new Map<string, AdminProfileInternal>(), error: true },
        );
        if (seq !== scanSeqRef.current) return;
        baseRows = mergeListingSellerInternals(baseRows, internals.byId);
        setSellerInternalKnown(!internals.error);
        if (internals.error) warnings.push('Az eladók tiltási állapota nem olvasható az admin RPC-ből, ezért a tiltás gomb letiltva marad.');
      } else {
        setSellerInternalKnown(true);
      }
      const { contacts, error: contactError } = await withTimeout(
        fetchAdminListingContacts(supabase, baseRows.map((l) => l.id)),
        QUERY_TIMEOUT_MS, { contacts: [], error: { message: 'timeout' } },
      );
      if (seq !== scanSeqRef.current) return;
      const contactById = new Map(contacts.map((c) => [c.id, c]));
      setRows(baseRows.map((l) => mergeListingContact(l, contactById.get(l.id) ?? EMPTY_LISTING_CONTACT)));
      if (contactError) warnings.push('Az elérhetőségek lekérdezése sikertelen, ezért a vizsgálat csak a cím és leírás alapján futott.');
      if (warnings.length) setScanError(warnings.join(' '));
      setScannedCount(baseRows.length);
    } catch {
      if (seq !== scanSeqRef.current) return;
      setRows([]); setScannedCount(null);
      setScanError('A vizsgálat nem futott le (hálózati hiba). Próbáld újra.');
    } finally {
      if (seq === scanSeqRef.current) setScanning(false);
    }
  }

  // Automatikus vizsgálat megnyitáskor, nem csak kézi gombra.
  useEffect(() => { void scanListings(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingReportCount = new Map<string, number>();
  for (const r of reports) {
    if (r.status === 'pending' && r.reported_listing_id) {
      pendingReportCount.set(r.reported_listing_id, (pendingReportCount.get(r.reported_listing_id) ?? 0) + 1);
    }
  }
  const assessed = rows.map((l) => {
    const risk = assessListingRisk({
      title: l.title, description: l.description, price: l.price, listingType: l.listing_type,
      imageCount: l.images?.length ?? 0,
      accountCreatedAt: l.seller?.created_at, accountVerified: l.seller?.verified,
      accountTotalSales: l.seller?.total_sales, accountTotalReviews: l.seller?.total_reviews,
      recentListings: rows.filter((o) => o.seller_id === l.seller_id),
      excludeListingId: l.id,
      now: l.created_at ? new Date(l.created_at).getTime() : Date.now(),
    });
    const text = `${l.title} ${l.description} ${l.phone ?? ''} ${l.contact_email ?? ''}`.toLowerCase();
    const keywordHits = keywords.filter((kw) => text.includes(kw));
    const reportCount = pendingReportCount.get(l.id) ?? 0;
    const reasons = [...risk.reasons.map((r) => r.label)];
    if (keywordHits.length) reasons.push(`Kulcsszó: ${keywordHits.join(', ')}`);
    if (reportCount) reasons.push(`${reportCount} függő bejelentés`);
    if (l.moderation_status === 'pending') reasons.push('Moderálásra vár');
    const score = Math.min(100, risk.score + keywordHits.length * 5 + reportCount * 15);
    return { listing: l, risk, score, reasons, reportCount };
  }).filter((x) => x.score >= 30 || x.listing.moderation_status === 'pending' || x.reportCount > 0)
    .sort((a, b) => b.score - a.score);

  return (
    <div className="space-y-5">
      <div className="piac-card rounded-2xl p-5 border border-[#7a1f2b]/15 flex items-start gap-3">
        <div className="w-9 h-9 bg-[#7a1f2b]/10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
          <ShieldAlert className="w-5 h-5 text-[#7a1f2b]" />
        </div>
        <div>
          <h3 className="font-semibold text-[#211d1a] text-sm mb-1">Automatikus csalásfigyelő</h3>
          <p className="text-[#6b5f52] text-xs leading-relaxed">
            Gyanús szavak, külső link, telefonszám/e-mail a szövegben, túl alacsony ár, ismétlés,
            túl gyors feladás és új fiók korlát alapján pontoz. Magas kockázatnál a hirdetés
            ellenőrzésre vár és nem nyilvános. Automatikus törlés/tiltás nincs: ember dönt.
            {isAdmin ? ' Adminként törölhetsz és tilthatsz is.' : ' Moderátorként jóváhagyhatsz/elutasíthatsz; törléshez és tiltáshoz admin kell.'}
          </p>
        </div>
      </div>

      <div className="piac-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <SectionTitle>Extra vizsgálati kulcsszavak ({keywords.length})</SectionTitle>
          <button onClick={() => saveKeywords(DEFAULT_SCAM_KEYWORDS)} className="flex min-h-[44px] items-center gap-1 px-2 text-xs text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
            <RefreshCw className="w-3 h-3" />Alapértelmezett
          </button>
        </div>
        <div className="flex gap-2">
          <input type="text" value={newKw} onChange={(e) => setNewKw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addKeyword()}
            placeholder="Új kulcsszó…" className="min-h-[44px] min-w-0 flex-1 px-3 py-2.5 piac-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
          <button onClick={addKeyword} className="flex min-h-[44px] items-center gap-1.5 px-4 py-2.5 piac-pill-active text-[#7a1f2b] rounded-xl text-sm font-medium">
            <Plus className="w-4 h-4" />Hozzáad
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {keywords.map((kw) => (
            <div key={kw} className="inline-flex min-h-[44px] items-center gap-1.5 py-1 pl-2.5 pr-1 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-xl text-xs text-[#7a1f2b] font-medium">
              <AlertTriangle className="w-3 h-3" />{kw}
              <button aria-label="Kulcsszó eltávolítása" onClick={() => removeKeyword(kw)} className="flex min-h-[44px] min-w-[44px] items-center justify-center text-[#7a1f2b] hover:text-[#5f1620] transition-colors"><X className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
      </div>

      <button onClick={scanListings} disabled={scanning}
        className="w-full py-3.5 piac-pill-active text-[#7a1f2b] font-semibold rounded-2xl disabled:opacity-60 flex items-center justify-center gap-2 text-sm">
        <Search className="w-4 h-4" />{scanning ? 'Vizsgálat…' : 'Újravizsgálat'}
      </button>
      {scanError && <div role="alert" className="rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm font-semibold text-[#7a1f2b]">{scanError}</div>}
      {scannedCount !== null && (
        <p role="status" className="text-xs font-semibold text-[#6b5f52]">
          Vizsgálat kész: {scannedCount} hirdetés átnézve, {assessed.length} figyelendő.
        </p>
      )}
      {assessed.length > 0 ? (
        <div className="space-y-2">
          {assessed.map(({ listing: l, score, reasons }) => (
            <div key={l.id} className="piac-card rounded-2xl p-4 border border-[#7a1f2b]/10">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="flex-1 min-w-[220px]">
                  <p className="font-medium text-[#211d1a] text-sm">{l.title}</p>
                  <p className="text-xs text-[#6b5f52]">
                    {l.seller?.full_name || l.seller?.username || '—'} · {formatPrice(l.price)} · {formatRelativeTime(l.created_at)}
                    {' · '}{l.status}/{l.moderation_status ?? 'active'}
                    {l.seller?.is_banned ? ' · TILTOTT ELADÓ' : ''}
                  </p>
                  <p className="mt-1 line-clamp-2 text-xs text-[#6b5f52]">{l.description}</p>
                  <div className="flex flex-wrap gap-1 mt-2">
                    <span className="px-1.5 py-0.5 bg-[#7a1f2b] text-white rounded-md text-[10px] font-bold">Kockázat: {score}/100</span>
                    {reasons.map((reason) => (
                      <span key={reason} className="px-1.5 py-0.5 bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 rounded-md text-[10px] text-[#7a1f2b] font-medium">{reason}</span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => navigate(`/listing/${l.id}`)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#6b5f52]">Megnyitás</button>
                  <button onClick={() => navigate(`/profile/${l.seller_id}`)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#6b5f52]">Eladó</button>
                  {l.moderation_status !== 'active' && (
                    <button disabled={actionLoading === l.id} onClick={() => onModerate(l.id, 'active')} className="min-h-[44px] px-2.5 rounded-lg bg-[#7a1f2b] text-white text-xs font-bold disabled:opacity-50">Jóváhagy</button>
                  )}
                  {l.moderation_status !== 'rejected' && (
                    <button disabled={actionLoading === l.id} onClick={() => onModerate(l.id, 'rejected')} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Elutasít</button>
                  )}
                  {isAdmin && (
                    <>
                      <button disabled={actionLoading === l.id} onClick={() => onDelete(l.id)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Törlés</button>
                      <button disabled={actionLoading === l.seller_id || !sellerInternalKnown} onClick={() => onBan(l.seller_id, !l.seller?.is_banned)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">{sellerInternalKnown ? (l.seller?.is_banned ? 'Tiltás feloldása' : 'Eladó tiltása') : 'Tiltási állapot ismeretlen'}</button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : !scanning ? (
        <div className="piac-card rounded-2xl p-10 text-center">
          <CheckCircle className="w-10 h-10 text-[#6b5f52] mx-auto mb-3" />
          <p className="text-[#6b5f52] text-sm">{scannedCount === null ? 'Vizsgálat indul…' : 'Nincs figyelendő hirdetés.'}</p>
        </div>
      ) : null}
    </div>
  );
}

// ── Auction type with listing join ────────────────────────────────────────────
type ProfileMini = Pick<Profile, 'id' | 'username' | 'full_name'> & { contact_email?: string | null };
type AuctionAdmin = Auction & { listing?: { id: string; title: string; status?: string; moderation_status?: string; seller_id?: string; seller?: Pick<Profile, 'id' | 'username' | 'full_name'> }; winner_name?: string | null };
type JobAdmin = Job & { poster?: Pick<Profile, 'id' | 'username' | 'full_name'> };
type SeekerAdmin = JobSeekerAd & { user?: Pick<Profile, 'id' | 'username' | 'full_name'> };
type ProducerAdmin = {
  id: string; name: string; location: string | null; is_verified: boolean;
  is_active?: boolean | null; rights_revoked_at?: string | null;
  created_at: string; user_id: string;
  profile: Pick<Profile, 'id' | 'username' | 'full_name'> | null;
};
type FeedbackAdmin = {
  id: string; category: string | null; type: string | null; message: string;
  status: string; page_url: string | null; page_path: string | null; created_at: string;
  votes?: number | null; merged_into_id?: string | null; title?: string | null;
};

// ── Main ──────────────────────────────────────────────────────────────────────
export default function AdminPage() {
  useSEO(SEO_PAGES.admin);
  const { user, profile, loading: authLoading, profileError, refreshProfile } = useAuth();
  const { navigate, search: routerSearch } = useRouter();
  const { showToast } = useNotification();

  const isDeveloper = isSiteDeveloper(user);

  const initialTab = (() => {
    const params = new URLSearchParams(routerSearch);
    const t = params.get('tab') as Tab | null;
    if (t === 'developer' && !isDeveloper) return 'stats';
    return t && VALID_TABS.includes(t) ? t : 'stats';
  })();
  const [tab, setTab] = useState<Tab>(initialTab);

  useEffect(() => {
    const params = new URLSearchParams(routerSearch);
    const t = params.get('tab') as Tab | null;
    if (t === 'developer' && !isDeveloper) return;
    if (t && VALID_TABS.includes(t)) setTab(t);
    else if (!t) setTab('stats');
  }, [routerSearch, isDeveloper]);

  useEffect(() => { setAdminSeen(readAdminSeen(user?.id)); }, [user?.id]);
  function markSeen(type: AdminSeenType, id: string) {
    if (!user) return;
    setAdminSeen(new Set(markAdminSeen(user.id, type, id)));
    showToast('success', 'Láttam jelölve, a jelvény csökkent');
  }
  function seenButton(type: AdminSeenType, id: string) {
    const seen = isAdminSeen(adminSeen, type, id);
    return (
      <button type="button" disabled={seen} onClick={() => markSeen(type, id)}
        className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white disabled:bg-[#e3d5bd] disabled:text-[#6b5f52]">
        {seen ? 'Láttam ✓' : 'Láttam'}
      </button>
    );
  }

  function selectTab(next: Tab) {
    setTab(next);
    setSearch('');
    navigate(next === 'stats' ? '/admin' : `/admin?tab=${next}`);
  }

  const [stats, setStats] = useState({ users: 0, listings: 0, auctions: 0, jobs: 0, seekers: 0, reports: 0, businesses: 0, producers: 0 });
  const [users, setUsers] = useState<Profile[]>([]);
  // Igaz, ha a felhasználólista az admin RPC-ből jött (role/is_banned/
  // is_admin ismert). Nyilvános fallback-listában ezek a belső mezők
  // hiányoznak: ilyenkor a szerepkör/tiltás vezérlőket letiltjuk, mert
  // a hiányzó mező „Felhasználó / nem tiltott” látszatot keltene, és a
  // módosítás csendben visszaállni látszana.
  const [usersInternalKnown, setUsersInternalKnown] = useState(false);
  const [listings, setListings] = useState<Listing[]>([]);
  const [auctions, setAuctions] = useState<AuctionAdmin[]>([]);
  const [jobs, setJobs] = useState<JobAdmin[]>([]);
  const [seekers, setSeekers] = useState<SeekerAdmin[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [producerApps, setProducerApps] = useState<ProducerApplication[]>([]);
  const [producers, setProducers] = useState<ProducerAdmin[]>([]);
  const [businesses, setBusinesses] = useState<(LocalBusiness & { owner?: Pick<Profile, 'id' | 'username' | 'full_name'> | null })[]>([]);
  const [businessApps, setBusinessApps] = useState<(LocalBusinessApplication & { applicant?: Pick<Profile, 'id' | 'username' | 'full_name'> | null })[]>([]);
  const [pendingListings, setPendingListings] = useState<Listing[]>([]);
  const [pendingInternalKnown, setPendingInternalKnown] = useState(false);
  const [reportsInternalKnown, setReportsInternalKnown] = useState(false);
  const [pendingUrgency, setPendingUrgency] = useState<Listing[]>([]);
  const [pendingJobs, setPendingJobs] = useState<JobAdmin[]>([]);
  const [pendingSeekers, setPendingSeekers] = useState<SeekerAdmin[]>([]);
  const [bugReports, setBugReports] = useState<BugReport[]>([]);
  const [feedbackItems, setFeedbackItems] = useState<FeedbackAdmin[]>([]);
  const [feedbackError, setFeedbackError] = useState('');
  const [ideaMergeTargets, setIdeaMergeTargets] = useState<Record<string, string>>({});
  const [authFailures, setAuthFailures] = useState<{ id: string; created_at: string; action: AuthFailureAction; reason: AuthFailureReason; error_code: string | null; email_masked: string; email_full?: string | null; attempted_username?: string | null; attempted_full_name?: string | null; detail?: string | null; device?: string | null; repeat_count?: number }[]>([]);
  const [authLogMissing, setAuthLogMissing] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState<{ id: string; created_at: string; email_masked: string; email_full?: string | null; username?: string | null; full_name?: string | null; provider?: string | null; confirmation_sent_at?: string | null; last_sign_in_at?: string | null; profile_exists?: boolean }[]>([]);
  const [unconfirmedMissing, setUnconfirmedMissing] = useState(false);
  const [siteErrors, setSiteErrors] = useState<{ id: string; created_at: string; source: SiteErrorSource; reason: SiteErrorReason; error_code: string | null; message: string; path: string; is_authenticated: boolean; device: string | null; user_display?: string | null; operation?: string | null; detail?: string | null; status?: string | null; resolved_at?: string | null; resolved_by?: string | null; resolved_by_display?: string | null; resolution_note?: string | null }[]>([]);
  const [siteErrorFilter, setSiteErrorFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [siteLogMissing, setSiteLogMissing] = useState(false);
  const [daily, setDaily] = useState<Record<string, { today: number | null; yesterday: number | null }>>({});
  const [visitorStats, setVisitorStats] = useState<SiteVisitorStats | null>(null);
  const [visitorStatsMissing, setVisitorStatsMissing] = useState(false);
  const [visitorStatsError, setVisitorStatsError] = useState('');
  const [growthDates, setGrowthDates] = useState<{ users: string[]; listings: string[] }>({ users: [], listings: [] });
  const [growthMode, setGrowthMode] = useState<'daily' | 'weekly'>('daily');
  const [auditLog, setAuditLog] = useState<{ id: string; created_at: string; actor_id: string | null; actor_role: string | null; action: string; target_table: string; detail: string | null }[]>([]);
  const [auditLogMissing, setAuditLogMissing] = useState(false);
  const [selectedPending, setSelectedPending] = useState<Set<string>>(new Set());
  const [selectedReports, setSelectedReports] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState('');
  // Pontos (exact) számlálók státuszonként: a listák limitáltak
  // (100 bejelentés, 200-as listák), a jelvény nem a betöltött sorok száma.
  // Definíciók egyeznek a fejléc-jelvénnyel (Layout/adminBadge).
  const [exactCounts, setExactCounts] = useState<Record<string, number | null>>({});
  const loadAllSeqRef = useRef(0);
  const [loading, setLoading] = useState(true);
  // Melyik fiók+szerep adatai töltődtek be utoljára. Tokenfrissítéskor
  // vagy fókuszváltáskor új user/profile objektum érkezik ugyanazzal az
  // azonosítóval: arra nem szabad teljes újratöltést indítani, mert a
  // tartalom csontvázra váltana vissza — ez volt a villogás.
  const [loadedForKey, setLoadedForKey] = useState<string | null>(null);
  const [tabLoading, setTabLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [adminSeen, setAdminSeen] = useState<Set<string>>(() => new Set());
  const [pendingConfirm, setPendingConfirm] = useState<AdminConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  async function runPendingConfirm() {
    if (!pendingConfirm || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.onConfirm();
    } finally {
      setConfirmBusy(false);
      setPendingConfirm(null);
    }
  }

  const ownProfile = user && profile?.id === user.id ? profile : null;
  const ownRole = profileRole(ownProfile);
  const isSuperAdmin = isOwner(ownProfile);
  const isAdmin = canAdmin(ownProfile);
  const isModerator = canModerate(ownProfile);
  // Minden admin művelet saját őrt kap (nem csak a render): ha a jogosultság
  // menet közben megszűnik vagy a fiók vált, a handler nem fut le.
  const requireAdmin = () => {
    if (user && ownProfile && isAdmin) return true;
    showToast('error', 'Nincs admin jogosultságod ehhez a művelethez.');
    return false;
  };
  const requireModerator = () => {
    if (user && ownProfile && isModerator) return true;
    showToast('error', 'Nincs moderátor jogosultságod ehhez a művelethez.');
    return false;
  };

  // Stabil betöltési kulcs: csak fiók- vagy szerepváltáskor változik,
  // objektumidentitás-váltáskor (tokenfrissítés, fókusz) nem.
  const adminIdentityKey = user && ownProfile
    ? `${user.id}:${isAdmin ? 'admin' : isModerator ? 'moderator' : 'none'}`
    : null;

  useEffect(() => {
    if (authLoading || !adminIdentityKey || !isModerator) return;
    if (loadedForKey === adminIdentityKey) return;
    loadAll();
  }, [authLoading, adminIdentityKey, isModerator, loadedForKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (adminIdentityKey && isModerator && !isAdmin && !['reports', 'scam', 'moderation', 'bugreports', 'authfailures', 'siteerrors', 'auditlog'].includes(tab)) {
      setTab('reports');
    }
  }, [adminIdentityKey, isModerator, isAdmin, tab]);

  const loadedTabsRef = useRef<Set<Tab>>(new Set());
  function tabSections(forTab: Tab): [string, () => Promise<boolean>][] {
    switch (forTab) {
      case 'users': return [['felhasználók', loadUsers]];
      case 'listings': return [['hirdetések', loadListings]];
      case 'auctions': return [['aukciók', loadAuctions]];
      case 'jobs': return [['állások', loadJobs]];
      case 'seekers': return [['munkakeresők', loadSeekers]];
      case 'producers': return [['termelők', loadProducers]];
      case 'businesses': return [['vállalkozások', loadBusinesses]];
      case 'auditlog': return [['moderátor napló', loadAuditLog]];
      default: return [];
    }
  }
  useEffect(() => {
    if (!isModerator || authLoading || !adminIdentityKey) return;
    const sections = isAdmin ? tabSections(tab) : tabSections(tab).filter(([name]) => name === 'moderátor napló');
    if (!sections.length) return;
    // Minden fülbelépéskor frissítünk: korábban az egyszer betöltött
    // (akkor még üres) moderátor napló / felhasználólista döntés után is
    // üresnek látszott, mert a betöltött-jelölés sosem érvénytelenedett.
    loadedTabsRef.current.add(tab);
    setTabLoading(true);
    void Promise.all(sections.map(async ([, fn]) => { try { await fn(); } catch { /* hiba a listában látszik */ } }))
      .finally(() => setTabLoading(false));
  }, [tab, isAdmin, authLoading, adminIdentityKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadAll() {
    // Moderátor (nem admin) csak a moderációs részeket tölti; korábban
    // requireAdmin() miatt a panel örök töltésben maradt nála.
    if (!isModerator) { setLoading(false); return; }
    const seq = ++loadAllSeqRef.current;
    setLoading(true);
    setLoadError('');
    try {
      // Teljesítmény: nyitáskor csak az áttekintéshez és jelvényekhez kellő
      // részek töltődnek. A nehéz listák (felhasználók, hirdetések, aukciók,
      // állások, munkakeresők, termelők, vállalkozások, napló) fülre
      // kattintáskor töltődnek, egyszer (lásd tabLoaders lentebb).
      const sections: [string, () => Promise<boolean>][] = isAdmin ? [
        ['számlálók', loadExactCounts], ['statisztika', loadStats], ['felhasználók', loadUsers],
        ['bejelentések', loadReports], ['termelői kérelmek', loadProducerApps],
        ['vállalkozói kérelmek', loadBusinessApps],
        ['moderálás', loadPendingModeration], ['hibajelentések', loadBugReports], ['visszajelzések', loadFeedback], ['regisztrációs hibák', loadAuthFailures], ['oldalhibák', loadSiteErrors], ['napi összefoglaló', loadDailyOverview], ['látogatószám', loadVisitorStats],
        ...tabSections(tab),
      ] : [
        ['számlálók', loadExactCounts],
        ['bejelentések', loadReports], ['moderálás', loadPendingModeration], ['hibajelentések', loadBugReports],
        ['regisztrációs hibák', loadAuthFailures], ['oldalhibák', loadSiteErrors],
      ];
      // Szekciónkénti időkorlát: egy elakadt lekérdezés nem tartja
      // örökre betöltésben az egész panelt.
      const results = await Promise.all(sections.map(async ([name, fn]) => {
        try { return (await withTimeout(fn(), 20_000, true)) ? name : null; } catch { return name; }
      }));
      if (seq !== loadAllSeqRef.current) return;
      const failed = results.filter(Boolean) as string[];
      if (failed.length) setLoadError(`Egyes admin adatok nem tölthetők be: ${failed.join(', ')}. A többi adat látszik; ellenőrizd a Supabase jogosultságokat, majd próbáld újra.`);
    } catch {
      if (seq === loadAllSeqRef.current) setLoadError('Az admin adatok betöltése sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.');
    } finally {
      if (seq === loadAllSeqRef.current) setLoading(false);
      // Innentől a tartalom marad a képernyőn frissítéskor is, nem
      // vált csontvázra (villogás ellen). Kézi Frissítés továbbra is
      // újratölt, csak a megjelenítés nem ugrik.
      if (seq === loadAllSeqRef.current) setLoadedForKey(adminIdentityKey);
    }
  }

  async function loadExactCounts(): Promise<boolean> {
    const { todayStart } = todayYesterdayBounds();
    const head = (table: string) => supabase.from(table).select('id', { count: 'exact', head: true });
    const countOf = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
      try {
        const { count, error } = await withTimeout(query, QUERY_TIMEOUT_MS, { count: null, error: { message: 'timeout' } });
        return error ? null : count ?? 0;
      } catch { return null; }
    };
    const pendingFeedback = [...OPEN_ADMIN_FEEDBACK_STATUSES];
    const entries: [string, Promise<number | null>][] = [
      ['openReports', countOf(head('reports').in('status', [...OPEN_REPORT_STATUSES]))],
      ['pendingListings', countOf(head('listings').eq('moderation_status', 'pending').neq('status', 'deleted'))],
      ['pendingJobs', countOf(head('jobs').eq('moderation_status', 'pending'))],
      ['pendingSeekers', countOf(head('job_seeker_ads').eq('moderation_status', 'pending'))],
      ['pendingUrgency', countOf(head('listings').eq('listing_type', 'help').eq('help_urgency_status', 'pending').eq('status', 'active'))],
      ['pendingProducerApps', countOf(head('producer_applications').eq('status', 'pending'))],
      ['pendingBusinessApps', countOf(head('local_business_applications').eq('status', 'pending'))],
      ['pendingBugReports', countOf(head('bug_reports').in('status', pendingFeedback))],
      ['pendingFeedbackBugs', countOf(head('feedback').in('status', pendingFeedback).or('category.eq.bug,type.eq.bug'))],
      ['pendingFeedback', countOf(head('feedback').in('status', pendingFeedback)
        .or('category.is.null,category.neq.bug').or('type.is.null,type.neq.bug'))],
      ['bugReportsTotal', countOf(head('bug_reports'))],
      ['feedbackBugsTotal', countOf(head('feedback').or('category.eq.bug,type.eq.bug'))],
      ['authFailuresToday', countOf(head('auth_failure_log').gte('created_at', todayStart))],
      ['todayRegistrations', countOf(head('profiles').gte('created_at', todayStart))],
      ['siteErrorsToday', (async () => {
        const open = await countOf(head('site_error_log').eq('status', 'open').gte('created_at', todayStart));
        return open ?? countOf(head('site_error_log').gte('created_at', todayStart));
      })()],
      ['siteErrorsResolvedToday', countOf(head('site_error_log').eq('status', 'resolved').gte('created_at', todayStart))],
      ['bannedUsers', countOf(head('profiles').eq('is_banned', true))],
    ];
    const values = await Promise.all(entries.map(([, promise]) => promise));
    setExactCounts((prev) => {
      const next = { ...prev };
      entries.forEach(([key], i) => { if (values[i] !== null) next[key] = values[i]; });
      return next;
    });
    return false;
  }

  async function loadStats() {
    // Állásszámláló mindenhol a nyilvános lista halmaza; függő/lezárt
    // admin sor nem növeli az „Aktív álláshirdetések” értéket.
    const [auctionTotal, publicJobs, publicSeekers, publicBusinesses, publicProducers] = await Promise.all([
      supabase.from('auctions').select('id', { count: 'exact', head: true }).neq('status', 'cancelled'),
      countPublicJobs(), countPublicJobSeekers(), countPublicBusinesses(), countPublicProducers(),
    ]);
    const jobTotal = { count: publicJobs, error: publicJobs === null };
    const rpc = await supabase.rpc('admin_stats');
    if (!rpc.error && rpc.data) {
      const d = (Array.isArray(rpc.data) ? rpc.data[0] : rpc.data) as Record<string, number> | undefined;
      if (d) {
        setStats({ users: d.users ?? 0, listings: d.listings ?? 0, auctions: auctionTotal.error ? (d.auctions ?? 0) : (auctionTotal.count ?? 0), jobs: jobTotal.error ? (d.jobs ?? 0) : (jobTotal.count ?? 0), seekers: publicSeekers ?? d.seekers ?? 0, reports: d.reports ?? 0, businesses: publicBusinesses ?? d.businesses ?? 0, producers: publicProducers ?? d.producers ?? 0 });
        return Boolean(auctionTotal.error || jobTotal.error || publicSeekers === null || publicBusinesses === null || publicProducers === null);
      }
    }
    const [u, l, a, j, sk, r, s, pr] = await Promise.all([
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
      supabase.from('listings').select('id', { count: 'exact', head: true }).neq('status', 'deleted'),
      Promise.resolve(auctionTotal.error ? null : auctionTotal.count ?? 0),
      Promise.resolve(jobTotal.error ? null : jobTotal.count ?? 0),
      Promise.resolve({ count: publicSeekers, error: publicSeekers === null }),
      supabase.from('reports').select('id', { count: 'exact', head: true }).in('status', [...OPEN_REPORT_STATUSES]),
      countPublicBusinesses(),
      countPublicProducers(),
    ]);
    setStats((prev) => ({ users: u.error ? prev.users : u.count ?? 0, listings: l.error ? prev.listings : l.count ?? 0, auctions: a === null ? prev.auctions : a, jobs: j === null ? prev.jobs : j, seekers: sk.error ? prev.seekers : sk.count ?? 0, reports: r.error ? prev.reports : r.count ?? 0, businesses: s === null ? prev.businesses : s, producers: pr === null ? prev.producers : pr }));
    return Boolean(u.error || l.error || a === null || j === null || sk.error || r.error || s === null || pr === null);
  }

  async function loadUsers(): Promise<boolean> {
    let rpc = await supabase.rpc('admin_list_profiles');
    if (rpc.error) {
      // Első betöltéskor előfordult átmeneti RPC/schema-cache hiba
      // (admin_list_users néven jelent meg élesben): egyszer újrapróbáljuk.
      await new Promise((resolve) => setTimeout(resolve, 600));
      rpc = await supabase.rpc('admin_list_profiles');
    }
    if (!rpc.error && rpc.data) {
      setUsers(rpc.data as Profile[]);
      setUsersInternalKnown(true);
      return false;
    }
    // Fallback: csak nyilvános oszlopok. A role/is_banned/is_admin itt
    // NEM ismert — ezt jelezzük és a belső-mezős vezérlőket letiltjuk,
    // különben mindenki „Felhasználó”-nak látszana (csendes visszaállás).
    const { data } = await supabase.from('profiles')
      .select('id,username,full_name,avatar_url,location,settlement,phone,contact_email,verified,created_at,total_sales,total_reviews,is_business_owner,is_business_approved')
      .order('created_at', { ascending: false }).limit(200);
    setUsers((data || []) as Profile[]);
    setUsersInternalKnown(false);
    return true;
  }
  async function loadListings() {
    const { data, error } = await runResilient((select) => supabase.from('listings').select(select)
      .neq('status', 'deleted').order('created_at', { ascending: false }).limit(200),
      `${PUBLIC_LISTING_COLUMNS},featured_until, seller:profiles(id, username, full_name)`, PUBLIC_LISTING_COLUMNS, 'id,seller_id,title,price,status,created_at');
    const rows = (data || []) as unknown as Listing[];
    const sellerIds = [...new Set(rows.map((l) => l.seller_id).filter(Boolean))];
    if (sellerIds.length) {
      const { data: sellerRows } = await supabase.from('profiles')
        .select('id,username,full_name,contact_email').in('id', sellerIds);
      const byId = new Map(((sellerRows || []) as ProfileMini[]).map((r) => [r.id, r]));
      for (const row of rows) if (byId.has(row.seller_id)) row.seller = { ...(row.seller || {}), ...byId.get(row.seller_id) } as Listing['seller'];
    }
    setListings(rows);
    return Boolean(error);
  }
  async function loadAuctions() {
    const { data, error } = await runResilient((select) => supabase.from('auctions').select(select)
      .neq('status', 'cancelled').order('created_at', { ascending: false }).limit(200),
      `${PUBLIC_AUCTION_COLUMNS}, listing:listings(id, title, status, moderation_status, seller_id, seller:profiles(id, username, full_name))`, PUBLIC_AUCTION_COLUMNS, 'id,listing_id,current_price,status,ends_at,created_at');
    const rows = (data || []) as unknown as AuctionAdmin[];
    if (rows.length) {
      const listingIds = [...new Set(rows.map((r) => r.listing_id).filter(Boolean))];
      const { data: listingRows } = await supabase.from('listings')
        .select('id,title,status,moderation_status,seller_id').in('id', listingIds);
      const sellerIds = [...new Set(((listingRows || []) as Array<{ seller_id?: string }>).map((r) => r.seller_id).filter(Boolean))];
      const { data: sellerRows } = sellerIds.length ? await supabase.from('profiles')
        .select('id,username,full_name').in('id', sellerIds) : { data: [] as ProfileMini[] };
      const sellerById = new Map(((sellerRows || []) as ProfileMini[]).map((r) => [r.id, r]));
      const listingById = new Map(((listingRows || []) as Array<{ id: string; title: string; status?: string; moderation_status?: string; seller_id?: string }>).map((r) => [r.id, { ...r, seller: r.seller_id ? sellerById.get(r.seller_id) : undefined }]));
      for (const row of rows) if (listingById.has(row.listing_id)) row.listing = listingById.get(row.listing_id);
    }
    if (rows.length) {
      const winners = await supabase.rpc('admin_list_auction_winners', {
        p_auction_ids: rows.map((row) => row.id),
      });
      if (!winners.error && Array.isArray(winners.data)) {
        const byId = new Map((winners.data as Array<Record<string, unknown>>).map((row) => [row.auction_id as string, row]));
        for (const row of rows) {
          const winner = byId.get(row.id);
          if (winner) {
            row.winner_id = (winner.winner_id as string | null) ?? null;
            row.winner_name = (winner.winner_name as string | null) ?? null;
            row.fulfillment_status = winner.fulfillment_status as AuctionAdmin['fulfillment_status'];
            row.has_reserve = winner.has_reserve === true;
            row.reserve_met = winner.reserve_met !== false;
          }
        }
      }
    }
    setAuctions(rows);
    return Boolean(error);
  }
  async function loadJobs() {
    const { data, error } = await runResilient((select) => supabase.from('jobs').select(select)
      .neq('status', 'deleted').order('created_at', { ascending: false }).limit(200),
      `${jobColumns(true)}, poster:profiles(id, username, full_name)`, jobColumns(false), MINIMAL_JOB_COLUMNS);
    const rows = (data || []) as unknown as JobAdmin[];
    // Join-hiba/tartalék fokozaton is legyen hirdető: külön profil lekérdezés
    // poster_id alapján (mint hirdetéseknél/aukcióknál).
    const posterIds = [...new Set(rows.map((j) => j.poster_id).filter(Boolean))];
    if (posterIds.length) {
      const { data: posterRows } = await supabase.from('profiles')
        .select('id,username,full_name').in('id', posterIds);
      const byId = new Map(((posterRows || []) as ProfileMini[]).map((r) => [r.id, r]));
      for (const row of rows) { const mini = byId.get(row.poster_id); if (mini) row.poster = { ...(row.poster || {}), ...mini } as JobAdmin['poster']; }
    }
    setJobs(rows);
    return Boolean(error);
  }
  async function loadSeekers() {
    const { data, error } = await runResilient((select) => supabase.from('job_seeker_ads').select(select)
      .neq('status', 'deleted').order('created_at', { ascending: false }).limit(200),
      `${seekerColumns(true)}, user:profiles(id, username, full_name)`, seekerColumns(false), MINIMAL_SEEKER_COLUMNS);
    const rows = (data || []) as unknown as SeekerAdmin[];
    const userIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    if (userIds.length) {
      const { data: userRows } = await supabase.from('profiles')
        .select('id,username,full_name').in('id', userIds);
      const byId = new Map(((userRows || []) as ProfileMini[]).map((r) => [r.id, r]));
      for (const row of rows) { const mini = byId.get(row.user_id); if (mini) row.user = { ...(row.user || {}), ...mini } as SeekerAdmin['user']; }
    }
    setSeekers(rows);
    return Boolean(error);
  }
  async function loadReports() {
    const { data: rawReports, error: reportsError } = await runResilient((select) => supabase.from('reports').select(select).order('created_at', { ascending: false }).limit(100),
      'id,reporter_id,reported_user_id,reported_listing_id,reason,description,status,created_at,reviewed_at,reviewed_by',
      'id,reporter_id,reported_user_id,reported_listing_id,reason,status,created_at',
      'id,reporter_id,status,created_at');
    if (!rawReports || rawReports.length === 0) { setReports([]); return Boolean(reportsError); }

    const reporterIds = [...new Set((rawReports as unknown as { reporter_id: string }[]).map((r) => r.reporter_id).filter(Boolean))];
    const reportedIds = [...new Set((rawReports as unknown as { reported_user_id: string }[]).map((r) => r.reported_user_id).filter(Boolean))];
    const listingIds = [...new Set((rawReports as unknown as { reported_listing_id: string }[]).map((r) => r.reported_listing_id).filter(Boolean))];
    const allUserIds = [...new Set([...reporterIds, ...reportedIds])];

    const [{ data: profilesData, error: profilesError }, { data: listingsData, error: listingsError }, internals] = await Promise.all([
      allUserIds.length > 0 ? supabase.from('profiles').select(ADMIN_PUBLIC_PROFILE_COLUMNS).in('id', allUserIds) : Promise.resolve({ data: [], error: null }),
      listingIds.length > 0 ? supabase.from('listings').select('id, title, description, price, status, moderation_status, seller_id, created_at, listing_type, images').in('id', listingIds) : Promise.resolve({ data: [], error: null }),
      // Moderátor nem hívhatja az admin RPC-t: nyilvános mezőkkel dolgozik.
      isAdmin ? loadAdminProfileInternals(allUserIds) : Promise.resolve({ byId: new Map<string, AdminProfileInternal>(), error: false }),
    ]);

    const profileMap = Object.fromEntries((profilesData || []).map((p) => {
      const internal = internals.byId.get(p.id);
      return [p.id, internal ? { ...p, ...internal } : p];
    }));
    setReportsInternalKnown(!isAdmin || !internals.error);
    const listingMap = Object.fromEntries((listingsData || []).map((l) => [l.id, l]));

    setReports((rawReports as unknown as Report[]).map((r) => ({
      ...r,
      reporter: profileMap[r.reporter_id] ?? null,
      reported_user: r.reported_user_id ? profileMap[r.reported_user_id] ?? null : null,
      reported_listing: r.reported_listing_id ? listingMap[r.reported_listing_id] ?? null : null,
    })));
    return Boolean(profilesError || listingsError || internals.error);
  }

  async function loadProducerApps() {
    const { data: apps, error: appsError } = await runResilient((select) => supabase.from('producer_applications').select(select).order('created_at', { ascending: false }),
      'id,user_id,message,status,reviewed_by,reviewed_at,created_at',
      'id,user_id,status,created_at', 'id,user_id,status');
    if (!apps || apps.length === 0) { setProducerApps([]); return Boolean(appsError); }

    const userIds = [...new Set((apps as unknown as { user_id: string }[]).map((a) => a.user_id))];
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .in('id', userIds);

    const profileMap = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
    setProducerApps((apps as unknown as ProducerApplication[]).map((a) => ({ ...a, profile: profileMap[a.user_id] ?? null })) as ProducerApplication[]);
    return Boolean(profilesError);
  }

  async function loadProducers() {
    const { data, error } = await runResilient(
      (select) => supabase.from('producers').select(select).order('created_at', { ascending: false }),
      'id, name, location, is_verified, is_active, rights_revoked_at, created_at, user_id',
      'id, name, location, is_verified, created_at, user_id',
      'id, name, user_id',
    );
    const rows = (data || []) as unknown as ProducerAdmin[];
    if (rows.length === 0) { setProducers([]); return Boolean(error); }
    const userIds = [...new Set(rows.map((p) => p.user_id))];
    const { data: profiles, error: profilesError } = await supabase.from('profiles').select('id, username, full_name').in('id', userIds);
    const profileMap = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
    setStats((prev) => ({ ...prev, producers: Math.max(prev.producers, rows.filter((p) => p.is_active !== false).length) }));
    setProducers(rows.map((p) => ({ ...p, profile: profileMap[p.user_id] ?? null })));
    return Boolean(profilesError);
  }

  function deleteProducer(producerId: string, _userId: string) {
    if (!requireAdmin()) return;
    setPendingConfirm({
      title: 'Termelői profil törlése',
      description: 'Biztosan törlöd a termelői profilt, a termékeket és a képeket, valamint visszavonod a termelői jogot? A rendelési előzmény anonimizálva megmarad. Ez nem vonható vissza.',
      confirmLabel: 'Igen, törlöm',
      danger: true,
      onConfirm: () => performDeleteProducer(producerId, _userId),
    });
  }
  async function performDeleteProducer(producerId: string, _userId: string) {
    if (!requireAdmin()) return;
    setActionLoading(producerId);
    const { data, error } = await supabase.rpc('admin_delete_producer', { p_producer_id: producerId });
    if (error) {
      showToast('error', 'Termelő törlése sikertelen', describeProducerAdminError(error, 'törlés'));
      setActionLoading(null);
      return;
    }
    const result = (data || null) as ProducerDeleteResult | null;
    const imagePaths = producerImagePaths(result?.image_urls || []);
    let imageError: { message?: string } | null = null;
    if (imagePaths.length > 0) {
      const removed = await supabase.storage.from('producer-images').remove(imagePaths);
      imageError = removed.error;
    }
    const { data: remaining, error: checkError } = await supabase
      .from('producers')
      .select('id')
      .eq('id', producerId)
      .maybeSingle();
    setActionLoading(null);
    await Promise.all([loadProducers(), loadProducerApps()]);
    if (checkError || remaining) {
      showToast('error', 'Törlés nem igazolható', checkError
        ? describeProducerAdminError(checkError, 'törlés')
        : 'A termelői profil a művelet után is megtalálható. Frissítsd a listát.');
      return;
    }
    if (imageError) {
      showToast('error', 'Profil törölve, képtakarítás sikertelen',
        `${producerDeleteSummary(result)} ${imagePaths.length} képfájl maradt a producer-images tárolóban: ${imageError.message || 'ismeretlen tárolási hiba'}`);
      return;
    }
    showToast('success', 'Termelő törölve', producerDeleteSummary(result));
  }

  async function loadBusinesses() {
    const { data, error } = await runResilient((select) => supabase.from('local_businesses').select(select)
      .order('created_at', { ascending: false }).limit(200),
      'id, owner_id, name, slug, tagline, business_type, location, is_active, is_verified, created_at, owner:profiles(id, username, full_name)',
      'id, owner_id, name, business_type, location, is_active, is_verified, created_at',
      'id, name, is_active');
    // Statisztikát lista nem írja felül: kanonikus count az irányadó.
    setBusinesses(((data || []) as unknown as Record<string, unknown>[]).map((business) => ({
      ...business,
      owner: Array.isArray(business.owner) ? (business.owner[0] ?? null) : business.owner,
    })) as unknown as typeof businesses);
    return Boolean(error);
  }

  async function loadBusinessApps() {
    const { data: apps, error: appsError } = await runResilient((select) => supabase.from('local_business_applications').select(select).order('created_at', { ascending: false }).limit(200),
      'id,user_id,business_type,message,status,reviewed_by,reviewed_at,created_at',
      'id,user_id,status,created_at', 'id,user_id,status');
    if (!apps || apps.length === 0) { setBusinessApps([]); return Boolean(appsError); }
    const userIds = [...new Set((apps as unknown as { user_id: string }[]).map((a) => a.user_id))];
    const { data: profiles, error: profilesError } = await supabase
      .from('profiles')
      .select('id, username, full_name')
      .in('id', userIds);
    const profileMap = Object.fromEntries((profiles || []).map((profile) => [profile.id, profile]));
    setBusinessApps((apps as unknown as LocalBusinessApplication[]).map((app) => ({ ...app, applicant: profileMap[app.user_id] ?? null })) as typeof businessApps);
    return Boolean(profilesError);
  }

  async function setBusinessActive(business: (typeof businesses)[number], isActive: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(business.id);
    const { data: updated, error } = await supabase
      .from('local_businesses')
      .update({ is_active: isActive })
      .eq('id', business.id)
      .select('id');
    if (error || !updated?.length) {
      showToast('error', 'Hiba', 'A vállalkozás állapotának módosítása nem történt meg.');
    } else {
      setBusinesses((prev) => prev.map((item) => item.id === business.id ? { ...item, is_active: isActive } : item));
      showToast('success', isActive ? 'Vállalkozás újra aktív' : 'Vállalkozás elrejtve', isActive ? 'A profil újra megjelenik a helyi vállalkozások között.' : 'A profil nem jelenik meg a nyilvános listában.');
    }
    setActionLoading(null);
  }

  function deleteBusiness(business: (typeof businesses)[number]) {
    if (!requireAdmin()) return;
    setPendingConfirm({ title: 'Megerősítés', description: `Biztosan törlöd ezt a vállalkozásprofilt?

${business.name}

A hozzá tartozó termékek és szolgáltatások is törlődhetnek.`, confirmLabel: 'Igen, folytatom', danger: true, onConfirm: () => performDeleteBusiness(business) });
  }
  async function performDeleteBusiness(business: (typeof businesses)[number]) {
    if (!requireAdmin()) return;
    setActionLoading(business.id);
    const { data: deleted, error } = await supabase
      .from('local_businesses')
      .delete()
      .eq('id', business.id)
      .select('id');
    if (error || !deleted?.length) {
      showToast('error', 'Hiba', 'A vállalkozás törlése nem történt meg.');
      setActionLoading(null);
      return;
    }
    // A jelző csak a profil meglétét mutatja; törlés után ne maradjon hamis.
    const { error: profileError } = await supabase
      .from('profiles')
      .update({ is_business_owner: false })
      .eq('id', business.owner_id)
      .select('id');
    setBusinesses((prev) => prev.filter((item) => item.id !== business.id));
    if (profileError) {
      showToast('error', 'Vállalkozás törölve, jelző maradt', 'A tulajdonos vállalkozói jelzőjét nem sikerült levenni.');
    } else {
      showToast('success', 'Vállalkozás törölve');
    }
    setActionLoading(null);
  }

  async function reviewBusinessApp(app: (typeof businessApps)[number], approve: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(app.id);
    const { data: updatedApps, error: appError } = await supabase
      .from('local_business_applications')
      .update({
        status: approve ? 'approved' : 'rejected',
        reviewed_by: user!.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', app.id)
      .select('id');
    if (appError || !updatedApps?.length) {
      showToast('error', 'Hiba', 'A vállalkozói kérelem elbírálása nem történt meg.');
      setActionLoading(null);
      return;
    }
    // Vállalkozói jogosultság: jóváhagyás után hozhat létre profilt.
    const { error: profileError } = await supabase
      .from('profiles')
      .update({ is_business_approved: approve })
      .eq('id', app.user_id)
      .select('id');
    const { error: businessError } = await supabase
      .from('local_businesses')
      .update({ is_verified: approve, is_approved: approve })
      .eq('owner_id', app.user_id)
      .select('id');
    setActionLoading(null);
    await Promise.all([loadBusinessApps(), loadBusinesses()]);
    if (profileError) {
      showToast('error', 'Kérelem elbírálva, jog nem módosult', 'A vállalkozói jogosultságot nem sikerült beállítani — futtasd a vállalkozói SQL migrációt.');
      return;
    }
    if (businessError) {
      showToast('error', 'Jog beállítva, profiljelzés nem módosult', 'A vállalkozói jog rendben, a meglévő profil jelzése nem frissült.');
      return;
    }
    showToast('success', approve ? 'Vállalkozói jog jóváhagyva' : 'Kérelem elutasítva', approve ? 'Most már létrehozhatja a vállalkozói profilját.' : 'A vállalkozói jog levéve.');
  }

  async function loadBugReports() {
    const { data, error } = await runResilient((select) => supabase.from('bug_reports').select(select).order('created_at', { ascending: false }).limit(200),
      'id,reporter_id,type,title,description,steps_to_reproduce,status,priority,admin_note,created_at,updated_at, reporter:profiles(id, username, full_name, avatar_url)',
      'id,reporter_id,type,title,description,status,priority,created_at,updated_at',
      'id,title,status,created_at');
    setBugReports((data ?? []) as unknown as BugReport[]);
    return Boolean(error);
  }

  async function loadAuthFailures() {
    // Megerősítetlen regisztrációk külön RPC-ből; hiánya nem töri a hibalistát.
    const unconf = await supabase.rpc('get_unconfirmed_registrations', { p_limit: 200 });
    if (unconf.error) { setUnconfirmedMissing(true); setUnconfirmed([]); }
    else { setUnconfirmedMissing(false); setUnconfirmed((unconf.data ?? []) as typeof unconfirmed); }
    const rpc = await supabase.rpc('get_auth_failures', { p_limit: 200 });
    if (!rpc.error) {
      setAuthLogMissing(false);
      setAuthFailures((rpc.data ?? []) as typeof authFailures);
      return false;
    }
    // Részlet-SQL előtt régi, maszkolt lista működik.
    const { data, error } = await supabase.from('auth_failure_log')
      .select('id,created_at,action,reason,error_code,email_masked')
      .order('created_at', { ascending: false }).limit(200);
    if (error) { setAuthLogMissing(true); setAuthFailures([]); return false; }
    setAuthLogMissing(false);
    setAuthFailures((data ?? []) as typeof authFailures);
    return false;
  }

  async function loadSiteErrors() {
    const rpc = await supabase.rpc('get_site_errors', { p_limit: 200 });
    if (!rpc.error) {
      setSiteLogMissing(false);
      setSiteErrors(((rpc.data ?? []) as typeof siteErrors).map((row) => ({ ...row, status: row.status || 'open' })));
      return false;
    }
    const detailed = await supabase.from('site_error_log')
      .select('id,created_at,source,reason,error_code,message,path,is_authenticated,device,user_display,operation,detail,status,resolved_at,resolved_by,resolution_note')
      .order('created_at', { ascending: false }).limit(200);
    const fallback = detailed.error ? await supabase.from('site_error_log')
      .select('id,created_at,source,reason,error_code,message,path,is_authenticated,device')
      .order('created_at', { ascending: false }).limit(200) : detailed;
    if (fallback.error) { setSiteLogMissing(true); setSiteErrors([]); return false; }
    setSiteLogMissing(false);
    setSiteErrors(((fallback.data ?? []) as typeof siteErrors).map((row) => ({ ...row, status: row.status || 'open' })));
    return false;
  }

  function resolveSiteErrorGroup(group: { source: string; reason: string; errorCode: string | null; operation: string | null; count: number; label: string }) {
    if (!requireModerator()) return;
    const before = new Date().toISOString();
    setPendingConfirm({
      title: 'Oldalhiba-csoport megoldva',
      description: `${group.count} nyitott, azonos típusú oldalhibát jelölsz megoldottnak: ${group.label}. A sorok nem törlődnek, megoldott állapotban megmaradnak, és a művelet moderátor naplóba kerül. Csak a mostanáig keletkezett hibák záródnak le.`,
      confirmLabel: `Igen, ${group.count} hibát lezárok`,
      danger: false,
      onConfirm: async () => {
        const { data, error } = await supabase.rpc('resolve_site_error_group', {
          p_source: group.source,
          p_reason: group.reason,
          p_error_code: group.errorCode,
          p_operation: group.operation,
          p_before: before,
          p_note: 'Admin felületen csoportosan megoldva',
        });
        if (error) {
          showToast('error', 'Oldalhibák lezárása sikertelen', describeAdminError(error, 'A csoport nem záródott le. Ellenőrizd, hogy az oldalhiba-státusz migráció élesítve van-e.'));
          return;
        }
        showToast('success', `${Number(data ?? 0)} oldalhiba megoldva jelölve`);
        await Promise.all([loadSiteErrors(), loadExactCounts(), loadAuditLog()]);
      },
    });
  }

  function resolveSiteError(id: string, ids: string[] = [id]) {
    if (!requireModerator()) return;
    setPendingConfirm({
      title: 'Oldalhiba megoldva',
      description: ids.length > 1 ? `${ids.length} azonos oldalhibát jelölsz megoldottnak egyben. A sorok nem törlődnek, megoldott állapotban megmaradnak, és a művelet moderátor naplóba kerül.` : 'Ezt az oldalhibát megoldottnak jelölöd? A sor nem törlődik, megoldott állapotban megmarad, és a művelet moderátor naplóba kerül.',
      confirmLabel: 'Igen, megoldva',
      danger: false,
      onConfirm: async () => {
        setActionLoading(id);
        const { data, error } = await supabase.rpc('resolve_site_error_ids', {
          p_ids: ids,
          p_note: 'Admin felületen megoldva',
        });
        setActionLoading(null);
        if (error || Number(data ?? 0) < 1) {
          showToast('error', 'Oldalhiba lezárása sikertelen', describeAdminError(error, 'A hiba nem záródott le. Ellenőrizd, hogy az oldalhiba-státusz migráció élesítve van-e.'));
          return;
        }
        showToast('success', 'Oldalhiba megoldva jelölve');
        await Promise.all([loadSiteErrors(), loadExactCounts(), loadAuditLog()]);
      },
    });
  }

  async function loadFeedback() {
    const primary = await supabase.from('feedback').select('id,user_id,category,type,title,message,status,votes,page_url,page_path,rating,admin_notes,created_at,updated_at,merged_into_id').order('created_at', { ascending: false }).limit(200);
    let data: FeedbackAdmin[] | null = primary.data;
    let error = primary.error;
    if (error) {
      // Ötletfal SQL előtt: összevonás nélkül, de a lista működik.
      const fallback = await supabase.from('feedback').select('id,user_id,category,type,title,message,status,votes,page_url,page_path,rating,admin_notes,created_at,updated_at').order('created_at', { ascending: false }).limit(200);
      data = fallback.data?.map((row) => ({ ...row, merged_into_id: null })) ?? null;
      error = fallback.error;
    }
    if (error) { setFeedbackError('A visszajelzések nem tölthetők be — a feedback tábla vagy az admin jogosultság még nincs beállítva a Supabase-ben.'); setFeedbackItems([]); return true; }
    setFeedbackError(''); setFeedbackItems((data ?? []) as FeedbackAdmin[]);
    return false;
  }
  async function setFeedbackStatus(id: string, status: string) {
    if (!requireAdmin()) return;
    // Közvetlen update RLS/oszlopjog miatt csendben 0 sort érinthet.
    // Elsődleges út admin RPC, csak hiányzó RPC esetén régi közvetlen út.
    let error: AdminErrorLike = null;
    const rpc = await supabase.rpc('admin_set_feedback_status', { p_feedback_id: id, p_status: status });
    if (rpc.error && isMissingRpc(rpc.error)) {
      const direct = await supabase.from('feedback').update({ status }).eq('id', id).select('id');
      error = direct.error ?? (direct.data?.length ? null : { message: 'A frissítés egyetlen sort sem érintett.' });
    } else {
      error = rpc.error;
    }
    if (error) { showToast('error', 'Állapot módosítása sikertelen', describeAdminError(error, 'A visszajelzés állapota nem változott.')); return; }
    setFeedbackItems((prev) => prev.map((f) => f.id === id ? { ...f, status } : f));
    showToast('success', 'Visszajelzés állapota frissítve');
  }

  function mergeIdea(source: FeedbackAdmin) {
    if (!requireAdmin()) return;
    const targetId = ideaMergeTargets[source.id];
    const target = feedbackItems.find((f) => f.id === targetId);
    if (!target) { showToast('error', 'Válassz célötletet', 'Előbb válaszd ki, melyik ötletbe vonod össze.'); return; }
    setPendingConfirm({
      title: 'Ötletek összevonása',
      description: `Összevonod ezt az ötletet a kiválasztottba? A szavazatok megmaradnak, a duplikátum eltűnik az Ötletfalról.`,
      confirmLabel: 'Igen, összevonom', danger: false,
      onConfirm: async () => {
        const { error } = await supabase.rpc('admin_merge_ideas', { p_source_id: source.id, p_target_id: target.id });
        if (error) { showToast('error', 'Összevonás sikertelen', describeAdminError(error, 'Az ötletek nem vonódtak össze.')); return; }
        showToast('success', 'Ötletek összevonva, szavazatok megőrizve');
        await loadFeedback();
      },
    });
  }


  function deleteIdeaAdmin(f: FeedbackAdmin) {
    if (!requireAdmin()) return;
    setPendingConfirm({
      title: 'Ötlet törlése',
      description: `Biztosan törlöd ezt az ötletet? „${f.message.slice(0, 120)}” A törlés végleges, a szavazatok is törlődnek, a művelet auditnaplóba kerül.`,
      confirmLabel: 'Igen, törlöm', danger: true,
      onConfirm: async () => {
        setActionLoading(f.id);
        const { data, error } = await supabase.rpc('delete_idea', { p_feedback_id: f.id });
        setActionLoading(null);
        if (error || Number(data ?? 0) < 1) {
          showToast('error', 'Ötlet törlése sikertelen', describeAdminError(error, 'Az ötlet nem törlődött.'));
          return;
        }
        setFeedbackItems((prev) => prev.filter((item) => item.id !== f.id));
        showToast('success', 'Ötlet törölve');
      },
    });
  }

  async function updateBugReport(reportId: string, updates: Partial<BugReport>) {
    if (!requireModerator()) return;
    setActionLoading(reportId);
    const { data: updated, error } = await supabase.from('bug_reports').update(updates).eq('id', reportId).select('id');
    if (error || !updated?.length) { showToast('error', 'Hiba', 'A hibajelentés frissítése nem történt meg.'); setActionLoading(null); return; }
    setBugReports((prev) => prev.map((r) => r.id === reportId ? { ...r, ...updates } : r));
    setActionLoading(null);
  }

  function deleteBugReport(reportId: string) {
    if (!requireAdmin()) return;
    setPendingConfirm({ title: 'Megerősítés', description: 'Biztosan törlöd ezt a hibajelentést?', confirmLabel: 'Igen, folytatom', danger: true, onConfirm: () => performDeleteBugReport(reportId) });
  }
  async function performDeleteBugReport(reportId: string) {
    if (!requireAdmin()) return;
    setActionLoading(reportId);
    const { data: deleted, error } = await supabase.from('bug_reports').delete().eq('id', reportId).select('id');
    if (error || !deleted?.length) { showToast('error', 'Hiba', 'A bejegyzés törlése nem történt meg.'); setActionLoading(null); return; }
    setBugReports((prev) => prev.filter((r) => r.id !== reportId));
    showToast('success', 'Bejegyzés törölve');
    setActionLoading(null);
  }

  async function loadPendingModeration() {
    const listingRes = await runResilient((select) => supabase.from('listings').select(select).eq('moderation_status', 'pending').neq('status', 'deleted').order('created_at', { ascending: false }).limit(200),
      `${PUBLIC_LISTING_COLUMNS}, ${ADMIN_PUBLIC_SELLER_JOIN}`,
      `${PUBLIC_LISTING_COLUMNS}, seller:profiles(id, username, full_name)`, PUBLIC_LISTING_COLUMNS);
    let pendingRows = (listingRes.data || []) as unknown as Listing[];
    let pendingInternalError = false;
    if (isAdmin) {
      const internals = await loadAdminProfileInternals(pendingRows.map((l) => l.seller_id));
      pendingRows = mergeListingSellerInternals(pendingRows, internals.byId);
      pendingInternalError = internals.error;
      setPendingInternalKnown(!internals.error);
    } else {
      setPendingInternalKnown(true);
    }
    const auctionPendingRes = await supabase.from('listings')
      .select(`${PUBLIC_LISTING_COLUMNS}, seller:profiles(id, username, full_name)`)
      .eq('listing_type', 'auction').eq('moderation_status', 'pending').neq('status', 'deleted')
      .order('created_at', { ascending: false }).limit(200);
    if (!auctionPendingRes.error && auctionPendingRes.data?.length) {
      const known = new Set(pendingRows.map((l) => l.id));
      for (const row of auctionPendingRes.data as unknown as Listing[]) if (!known.has(row.id)) pendingRows.push(row);
    }
    setPendingListings(pendingRows);
    const urgencyRes = await supabase.from('listings')
      .select(`${PUBLIC_LISTING_COLUMNS},help_urgency_requested,help_urgency_status, seller:profiles(id, username, full_name)`)
      .eq('listing_type', 'help').eq('help_urgency_status', 'pending').eq('status', 'active')
      .order('created_at', { ascending: false }).limit(200);
    setPendingUrgency(urgencyRes.error ? [] : ((urgencyRes.data || []) as unknown as Listing[]));
    const [jobRes, seekerRes] = await Promise.all([
      runResilient((select) => supabase.from('jobs').select(select).eq('moderation_status', 'pending').order('created_at', { ascending: false }).limit(200),
        `${jobColumns(true)}, poster:profiles(id, username, full_name)`, jobColumns(false), MINIMAL_JOB_COLUMNS),
      runResilient((select) => supabase.from('job_seeker_ads').select(select).eq('moderation_status', 'pending').order('created_at', { ascending: false }).limit(200),
        `${seekerColumns(true)}, user:profiles(id, username, full_name)`, seekerColumns(false), 'id,user_id,title,status,created_at'),
    ]);
    setPendingJobs((jobRes.data || []) as unknown as JobAdmin[]);
    setPendingSeekers((seekerRes.data || []) as unknown as SeekerAdmin[]);
    return Boolean(listingRes.error || pendingInternalError || jobRes.error || seekerRes.error);
  }

  async function loadVisitorStats(): Promise<boolean> {
    // Előbb rögzítjük az adminmegnyitást, csak utána olvassuk a számot.
    // Enélkül versenyhelyzetben az admin 0-t látott, miközben a rögzítés
    // még folyamatban volt vagy régi session-jelölés miatt elmaradt.
    const recorded = await recordSiteVisit('/admin');
    const { data, error } = await supabase.rpc('get_site_visitor_stats');
    if (error) {
      setVisitorStats(null);
      if (isMissingRpc(error)) {
        setVisitorStatsMissing(true);
        setVisitorStatsError('');
      } else {
        setVisitorStatsMissing(false);
        setVisitorStatsError(`${error.code ? `${error.code}: ` : ''}${error.message || 'Ismeretlen hiba'}`);
      }
      return true;
    }
    const stats = normalizeSiteVisitorStats(data);
    setVisitorStats(stats);
    setVisitorStatsMissing(false);
    setVisitorStatsError(!recorded
      ? 'Az adminmegnyitás rögzítése nem sikerült. A pontos ok az Oldalhibák fülön, „Látogatószám rögzítése” műveletként látszik.'
      : stats && stats.today_visitors === 0
        ? 'A rögzítés lefutott, de a statisztika még 0 látogatót mutat. Frissíts rá; ha marad, az Oldalhibák fülön keresd a „Látogatószám rögzítése” hibát.'
        : '');
    return false;
  }

  async function loadDailyOverview(): Promise<boolean> {
    const { todayStart, yesterdayStart } = todayYesterdayBounds();
    const countBetween = async (table: string, from: string, to?: string) => {
      let q = supabase.from(table).select('id', { count: 'exact', head: true }).gte('created_at', from);
      if (to) q = q.lt('created_at', to);
      const { count, error } = await q;
      return error ? null : count ?? 0;
    };
    const pair = async (table: string) => ({
      today: await countBetween(table, todayStart),
      yesterday: await countBetween(table, yesterdayStart, todayStart),
    });
    const [usersC, listingsC, messagesC, errorsC, authC, reportsC, riskC, producerC, businessC] = await Promise.all([
      pair('profiles'), pair('listings'), pair('messages'), pair('site_error_log'),
      pair('auth_failure_log'), pair('reports'), pair('listing_risk_flags'),
      pair('producer_applications'), pair('local_business_applications'),
    ]);
    const sumPair = (a: { today: number | null; yesterday: number | null }, b: { today: number | null; yesterday: number | null }) => ({
      today: a.today === null && b.today === null ? null : (a.today ?? 0) + (b.today ?? 0),
      yesterday: a.yesterday === null && b.yesterday === null ? null : (a.yesterday ?? 0) + (b.yesterday ?? 0),
    });
    setDaily({
      users: usersC, listings: listingsC, messages: messagesC, errors: errorsC,
      auth: authC, reports: reportsC, risk: riskC, applications: sumPair(producerC, businessC),
    });
    const since = new Date(Date.now() - 56 * 24 * 3600 * 1000).toISOString();
    const [uDates, lDates] = await Promise.all([
      supabase.from('profiles').select('created_at').gte('created_at', since).limit(2000),
      supabase.from('listings').select('created_at').gte('created_at', since).limit(2000),
    ]);
    setGrowthDates({
      users: (uDates.data || []).map((r: { created_at: string }) => r.created_at),
      listings: (lDates.data || []).map((r: { created_at: string }) => r.created_at),
    });
    return false;
  }

  async function loadAuditLog(): Promise<boolean> {
    const { data, error } = await supabase.from('moderation_audit_log')
      .select('id, created_at, actor_id, actor_role, action, target_table, detail')
      .order('created_at', { ascending: false }).limit(200);
    if (error) { setAuditLogMissing(true); setAuditLog([]); return false; }
    setAuditLogMissing(false);
    setAuditLog((data || []) as typeof auditLog);
    return false;
  }

  // Biztonságos tömeges elbírálás: csak kijelölt, átnézett elemekre,
  // megerősítő ablakkal és darabszámmal. Tömeges törlés nincs.
  function bulkModeratePending(status: 'active' | 'rejected') {
    if (!requireModerator()) return;
    const ids = pendingListings.filter((l) => selectedPending.has(l.id)).map((l) => l.id);
    if (!ids.length) return;
    setPendingConfirm({
      title: status === 'active' ? 'Kijelöltek jóváhagyása' : 'Kijelöltek elutasítása',
      description: `${ids.length} kijelölt hirdetést ${status === 'active' ? 'jóváhagysz' : 'elutasítasz'} egyszerre. Csak a kijelölt, átnézett elemekre vonatkozik; törlés nem történik.`,
      confirmLabel: `Igen, ${ids.length} elemet elbírálok`,
      danger: status === 'rejected',
      onConfirm: async () => {
        let ok = 0;
        for (const id of ids) {
          const { data: updated, error } = await supabase.from('listings')
            .update({ moderation_status: status }).eq('id', id).select('id');
          if (!error && updated?.length) ok += 1;
        }
        setSelectedPending(new Set());
        showToast(ok === ids.length ? 'success' : 'error',
          `${ok}/${ids.length} hirdetés elbírálva`,
          ok === ids.length ? undefined : 'A többinél hiba történt, frissítsd a listát.');
        await Promise.all([loadPendingModeration(), ...(isAdmin ? [loadListings()] : []), loadAuditLog()]);
      },
    });
  }

  function bulkResolveReports(status: 'resolved' | 'dismissed') {
    if (!requireModerator()) return;
    const ids = pendingReports.filter((r) => selectedReports.has(r.id)).map((r) => r.id);
    if (!ids.length) return;
    setPendingConfirm({
      title: status === 'resolved' ? 'Kijelölt bejelentések lezárása' : 'Kijelölt bejelentések elutasítása',
      description: `${ids.length} kijelölt bejelentést ${status === 'resolved' ? 'lezársz' : 'elutasítasz'} egyszerre. Csak a kijelölt, átnézett elemekre vonatkozik.`,
      confirmLabel: `Igen, ${ids.length} bejelentést elbírálok`,
      danger: status === 'dismissed',
      onConfirm: async () => {
        let ok = 0;
        for (const id of ids) {
          const { data: updated, error } = await supabase.from('reports')
            .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: user!.id })
            .eq('id', id).select('id');
          if (!error && updated?.length) ok += 1;
        }
        setSelectedReports(new Set());
        showToast(ok === ids.length ? 'success' : 'error', `${ok}/${ids.length} bejelentés elbírálva`);
        await Promise.all([loadReports(), loadAuditLog()]);
      },
    });
  }

  async function moderateListing(id: string, status: 'active' | 'rejected' | 'hidden') {
    if (!requireModerator()) return;
    setActionLoading(id);
    const { data: updated, error } = await supabase.from('listings')
      .update({ moderation_status: status }).eq('id', id).select('id, moderation_status');
    setActionLoading(null);
    if (error || !updated?.length || updated[0].moderation_status !== status) {
      showToast('error', 'Elbírálás nem sikerült', describeAdminError(error, 'A hirdetés állapota nem módosult. Ellenőrizd a jogosultságot, és próbáld újra.'));
      return;
    }
    showToast('success', status === 'active' ? 'Hirdetés jóváhagyva' : status === 'rejected' ? 'Hirdetés elutasítva' : 'Hirdetés elrejtve');
    await Promise.all([loadPendingModeration(), ...(isAdmin ? [loadListings(), loadAuctions()] : [])]);
  }
  async function toggleListingFeatured(l: Listing) {
    if (!isAdmin) return;
    const active = l.is_featured && (!l.featured_until || Date.parse(l.featured_until) > Date.now());
    setActionLoading(l.id);
    const { data, error } = await supabase.rpc('admin_set_listing_featured', {
      p_listing_id: l.id, p_featured: !active, p_days: 7,
    });
    setActionLoading(null);
    const result = data as { success?: boolean; featured_until?: string | null } | null;
    if (error || !result?.success) {
      showToast('error', 'Kiemelés nem sikerült',
        'Kiemelést csak admin állíthat, és az adatbázis-frissítés után érhető el.');
      return;
    }
    setListings((prev) => prev.map((row) => row.id === l.id
      ? { ...row, is_featured: !active, featured_until: result.featured_until ?? null }
      : row));
    showToast('success', active ? 'Kiemelés levéve' : 'Hirdetés kiemelve 7 napra');
  }
  async function moderateHelpUrgency(id: string, approve: boolean) {
    if (!requireModerator()) return;
    setActionLoading(id);
    const { data, error } = await supabase.rpc('admin_set_help_urgency', {
      p_listing_id: id, p_approve: approve,
    });
    setActionLoading(null);
    if (error || !data) {
      showToast('error', 'Sürgősség elbírálása sikertelen', describeAdminError(error, 'Az állapot nem módosult.'));
      return;
    }
    showToast('success', approve ? 'Sürgős segítség jóváhagyva' : 'Sürgősségi kérelem elutasítva');
    await loadPendingModeration();
  }
  async function moderateJob(id: string, status: 'active' | 'rejected') {
    if (!requireModerator()) return;
    setActionLoading(id);
    const { error } = await supabase.rpc('admin_moderate_job', { job_id: id, new_status: status });
    if (error) {
      showToast('error', 'Hiba', 'Az állás elbírálása sikertelen.');
      setActionLoading(null);
      return;
    }
    const { data: row, error: checkError } = await supabase
      .from('jobs')
      .select('moderation_status')
      .eq('id', id)
      .maybeSingle();
    setActionLoading(null);
    await loadPendingModeration();
    if (checkError || row?.moderation_status !== status) {
      showToast('error', 'Elbírálás nem igazolható', 'A művelet után az állás állapota nem a várt érték. Frissítsd a listát.');
      return;
    }
    showToast('success', status === 'active' ? 'Állás jóváhagyva' : 'Állás elutasítva');
  }

  async function moderateSeekerAd(id: string, status: 'active' | 'rejected') {
    if (!requireModerator()) return;
    setActionLoading(id);
    const { error } = await supabase.rpc('admin_moderate_seeker_ad', { seeker_ad_id: id, new_status: status });
    if (error) {
      showToast('error', 'Hiba', 'Az álláskereső hirdetés elbírálása sikertelen.');
      setActionLoading(null);
      return;
    }
    const { data: row, error: checkError } = await supabase
      .from('job_seeker_ads')
      .select('moderation_status')
      .eq('id', id)
      .maybeSingle();
    setActionLoading(null);
    await loadPendingModeration();
    if (checkError || row?.moderation_status !== status) {
      showToast('error', 'Elbírálás nem igazolható', 'A művelet után a hirdetés állapota nem a várt érték. Frissítsd a listát.');
      return;
    }
    showToast('success', status === 'active' ? 'Álláskereső hirdetés jóváhagyva' : 'Álláskereső hirdetés elutasítva');
  }

  function revokeProducerRights(producerId: string, userId: string) {
    if (!requireAdmin()) return;
    setPendingConfirm({
      title: 'Termelői jog visszavonása',
      description: 'Visszavonod a termelői jogot? A profil és minden terméke azonnal eltűnik nyilvánosan, de az adatok megmaradnak, és új jóváhagyással visszaállítható.',
      confirmLabel: 'Igen, visszavonom',
      danger: true,
      onConfirm: () => performRevokeProducerRights(producerId, userId),
    });
  }
  async function performRevokeProducerRights(producerId: string, userId: string) {
    if (!requireAdmin()) return;
    setActionLoading(`revoke-${producerId}`);
    const { data, error } = await supabase.rpc('admin_set_producer_rights', {
      p_user_id: userId,
      p_approved: false,
      p_producer_id: producerId,
      p_application_id: null,
    });
    setActionLoading(null);
    await Promise.all([loadProducers(), loadProducerApps()]);
    if (error) {
      showToast('error', 'Jogvisszavonás sikertelen', describeProducerAdminError(error, 'jogvisszavonás'));
      return;
    }
    const products = (data as { products_affected?: number } | null)?.products_affected ?? 0;
    showToast('success', 'Termelői jog visszavonva',
      `A profil és ${products} terméke azonnal rejtett nyilvánosan. Az adatok megmaradtak, új jóváhagyással visszaállítható.`);
  }

  async function approveProducerApp(appId: string, userId: string, approve: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(appId);
    const { data, error } = await supabase.rpc('admin_set_producer_rights', {
      p_user_id: userId,
      p_approved: approve,
      p_producer_id: null,
      p_application_id: appId,
    });
    setActionLoading(null);
    await Promise.all([loadProducerApps(), loadProducers()]);
    if (error) {
      showToast('error', approve ? 'Jogadás sikertelen' : 'Kérelem elutasítása sikertelen',
        describeProducerAdminError(error, approve ? 'jogadás' : 'jogvisszavonás'));
      return;
    }
    const hasProfile = Boolean((data as { producer_id?: string | null } | null)?.producer_id);
    showToast(
      'success',
      approve ? 'Termelői jog megadva' : 'Kérelem elutasítva',
      approve
        ? (hasProfile
          ? 'A meglévő termelői profil és termékei újra láthatóak nyilvánosan.'
          : 'A felhasználó a /producers/apply oldalon hozhatja létre a termelői profilját; addig nem számít aktív termelőnek.')
        : 'Ha volt termelői profil, az és minden terméke azonnal rejtett nyilvánosan.',
    );
  }

  function banUser(userId: string, ban: boolean) {
    if (!requireAdmin()) return;
    if (userId === user!.id) { showToast('error', 'Saját fiókodat nem tilthatod le.'); return; }
    const target = users.find((u) => u.id === userId);
    const name = target?.full_name || target?.username || 'ezt a felhasználót';
    setPendingConfirm({
      title: ban ? 'Felhasználó letiltása' : 'Tiltás feloldása',
      description: ban
        ? `Biztosan letiltod ${name}? A letiltott felhasználó nem tud hirdetni és üzenni, amíg fel nem oldod.`
        : `Biztosan feloldod ${name} tiltását? Újra tud hirdetni és üzenni.`,
      confirmLabel: ban ? 'Igen, letiltom' : 'Igen, feloldom',
      danger: ban,
      onConfirm: () => performBanUser(userId, ban),
    });
  }

  async function performBanUser(userId: string, ban: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(userId);
    // Az is_banned belső mező: közvetlen tábla-update oszlopjog/RLS/
    // trigger miatt hibázhat vagy csendben visszaíródhat. Elsődleges út
    // az admin_set_banned RPC (SECURITY DEFINER, visszaadja az új
    // állapotot); csak hiányzó RPC esetén próbáljuk a régi közvetlen
    // utat, és mindkét esetben visszaolvasással igazolunk.
    let error: AdminErrorLike = null;
    // Élő RPC paraméter neve p_banned (korábban banned ment, ezért a
    // hívás paraméterhibával elhasalt és az ikon hatástalannak látszott).
    let rpc = await supabase.rpc('admin_set_banned', { target_user_id: userId, p_banned: ban });
    if (rpc.error && isMissingRpc(rpc.error)) {
      rpc = await supabase.rpc('admin_set_banned', { target_user_id: userId, banned: ban });
    }
    if (rpc.error && isMissingRpc(rpc.error)) {
      const direct = await supabase.from('profiles').update({ is_banned: ban }).eq('id', userId).select('id');
      error = direct.error ?? (direct.data?.length ? null : { message: 'A frissítés egyetlen sort sem érintett.' });
    } else {
      error = rpc.error;
    }
    if (error) {
      showToast('error', 'A tiltás módosítása nem történt meg', describeAdminError(error, 'A tiltás módosítása nem történt meg.'));
      setActionLoading(null);
      return;
    }
    // Igazolás visszaolvasással: siker csak egyező állapotnál.
    const { data, error: verifyError } = await supabase.rpc('admin_list_profiles');
    setActionLoading(null);
    if (verifyError || !data) {
      showToast('error', 'Tiltás nem igazolható', describeAdminError(verifyError, 'A művelet lefutott, de az új állapotot nem tudjuk visszaolvasni. Frissítsd az oldalt.'));
      await loadUsers();
      return;
    }
    const rows = data as Profile[];
    setUsers(rows);
    setUsersInternalKnown(true);
    const updated = rows.find((u) => u.id === userId);
    if (!updated || Boolean(updated.is_banned) !== ban) {
      showToast('error', 'A tiltás nem állt be', 'A visszaolvasott állapot nem egyezik a kért állapottal; a módosítást nem tekintjük késznek.');
      return;
    }
    showToast('success', ban ? 'Felhasználó letiltva' : 'Tiltás feloldva');
  }
  async function setVerified(userId: string, verified: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(userId);
    const { data: updated, error } = await supabase.from('profiles').update({ verified }).eq('id', userId).select('id');
    if (error || !updated?.length) showToast('error', 'Hiba', 'Az ellenőrzött jelvény módosítása nem történt meg.');
    await loadUsers();
    setActionLoading(null);
  }
  function setRole(userId: string, role: PiacRole) {
    if (!isSuperAdmin) { showToast('error', 'Csak a PiacPro Tulajdonos adhat vagy vonhat el szerepkört.'); return; }
    const target = users.find((u) => u.id === userId);
    if (target && profileRole(target) === role) return;
    const name = target?.full_name || target?.username || 'A felhasználó';
    setPendingConfirm({
      title: 'Szerepkör módosítása',
      description: `${name} új szerepköre: ${ROLE_LABELS[role]}. ${role === 'user' ? 'Minden admin/moderátor joga megszűnik.' : role === 'moderator' ? 'Moderálhat bejelentéseket, állásokat és visszajelzéseket, de szerepkört nem adhat.' : 'Admin jogot kap, de szerepkört csak a Tulajdonos adhat.'}`,
      confirmLabel: 'Igen, beállítom',
      danger: role === 'admin',
      onConfirm: () => performSetRole(userId, role),
    });
  }

  async function performSetRole(userId: string, role: PiacRole) {
    if (!isSuperAdmin) { showToast('error', 'Csak a PiacPro Tulajdonos adhat vagy vonhat el szerepkört.'); return; }
    setActionLoading(userId);
    const { error } = await supabase.rpc('set_user_role', { target_user_id: userId, new_role: role });
    if (error) {
      setActionLoading(null);
      showToast('error', 'A szerepkör módosítása nem történt meg', describeAdminError(error, 'A szerepkör módosítása sikertelen.'));
      return;
    }
    // Igazolás visszaolvasással: korábban a sikerüzenet a betöltés előtt
    // ment ki, és ha a lista belső mezők nélkül töltődött vissza, a
    // legördülő csendben „Felhasználó”-ra állt vissza.
    const { data, error: verifyError } = await supabase.rpc('admin_list_profiles');
    setActionLoading(null);
    if (verifyError || !data) {
      showToast('error', 'Szerepkör nem igazolható', describeAdminError(verifyError, 'A módosítás lefutott, de az új szerepkört nem tudjuk visszaolvasni. Frissítsd az oldalt.'));
      await loadUsers();
      return;
    }
    const rows = data as Profile[];
    setUsers(rows);
    setUsersInternalKnown(true);
    const updated = rows.find((u) => u.id === userId);
    if (!updated || profileRole(updated) !== role) {
      showToast('error', 'A szerepkör nem állt be', `A visszaolvasott szerepkör: ${updated ? ROLE_LABELS[profileRole(updated)] : 'nem található'}. A módosítást nem tekintjük késznek.`);
      return;
    }
    showToast('success', 'Szerepkör frissítve', ROLE_LABELS[role]);
  }
  async function toggleAiAccess(userId: string, grant: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(userId + '-ai');
    const { data: updated, error } = await supabase.from('profiles').update({ ai_access: grant }).eq('id', userId).select('id');
    if (error || !updated?.length) showToast('error', 'Hiba', 'Az AI-hirdetéssegítő hozzáférésének módosítása nem történt meg.');
    await loadUsers();
    setActionLoading(null);
  }
  function deleteListing(listingId: string) {
    if (!requireAdmin()) return;
    setPendingConfirm({ title: 'Megerősítés', description: 'Biztosan törlöd ezt a hirdetést?', confirmLabel: 'Igen, folytatom', danger: true, onConfirm: () => performDeleteListing(listingId) });
  }
  async function performDeleteListing(listingId: string) {
    if (!requireAdmin()) return;
    setActionLoading(listingId);
    const { data: deleted, error } = await supabase.from('listings').update({ status: 'deleted' }).eq('id', listingId).select('id');
    if (error || !deleted?.length) { showToast('error', 'Hiba', 'A törlés nem történt meg.'); }
    else { setListings((prev) => prev.filter((l) => l.id !== listingId)); setPendingListings((prev) => prev.filter((l) => l.id !== listingId)); showToast('success', 'Törölve', 'Hirdetés eltávolítva.'); }
    setActionLoading(null);
  }
  function deleteAuction(auctionId: string, listingId: string) {
    if (!requireAdmin()) return;
    setPendingConfirm({ title: 'Megerősítés', description: 'Biztosan lezárod és törlöd ezt az aukciót a hirdetésével együtt?', confirmLabel: 'Igen, folytatom', danger: true, onConfirm: () => performDeleteAuction(auctionId, listingId) });
  }
  async function performDeleteAuction(auctionId: string, listingId: string) {
    if (!requireAdmin()) return;
    setActionLoading(auctionId);
    const [r1, r2] = await Promise.all([
      supabase.from('auctions').update({ status: 'cancelled' }).eq('id', auctionId).select('id'),
      supabase.from('listings').update({ status: 'deleted' }).eq('id', listingId).select('id'),
    ]);
    if (r1.error || r2.error || !r1.data?.length || !r2.data?.length) {
      showToast('error', 'Hiba', 'Az aukció törlése nem történt meg teljesen. Frissítsd a listát, és ellenőrizd az állapotát.');
      await loadAuctions();
    } else {
      setAuctions((prev) => prev.filter((a) => a.id !== auctionId));
      showToast('success', 'Törölve', 'Aukció eltávolítva.');
    }
    setActionLoading(null);
  }
  function deleteJob(jobId: string) {
    if (!requireAdmin()) return;
    setPendingConfirm({ title: 'Megerősítés', description: 'Biztosan törlöd ezt az álláshirdetést?', confirmLabel: 'Igen, folytatom', danger: true, onConfirm: () => performDeleteJob(jobId) });
  }
  async function performDeleteJob(jobId: string) {
    if (!requireAdmin()) return;
    setActionLoading(jobId);
    const { data: deleted, error } = await supabase.from('jobs').delete().eq('id', jobId).select('id');
    if (error || !deleted?.length) { showToast('error', 'Hiba', 'A törlés nem történt meg.'); }
    else { setJobs((prev) => prev.filter((j) => j.id !== jobId)); showToast('success', 'Törölve', 'Álláshirdetés eltávolítva.'); }
    setActionLoading(null);
  }
  function deleteSeeker(seekerId: string) {
    if (!requireAdmin()) return;
    setPendingConfirm({ title: 'Megerősítés', description: 'Biztosan törlöd ezt az álláskereső hirdetést?', confirmLabel: 'Igen, folytatom', danger: true, onConfirm: () => performDeleteSeeker(seekerId) });
  }
  async function performDeleteSeeker(seekerId: string) {
    if (!requireAdmin()) return;
    setActionLoading(seekerId);
    const { data: deleted, error } = await supabase.from('job_seeker_ads').delete().eq('id', seekerId).select('id');
    if (error || !deleted?.length) { showToast('error', 'Hiba', 'A törlés nem történt meg.'); }
    else { setSeekers((prev) => prev.filter((s) => s.id !== seekerId)); showToast('success', 'Törölve', 'Hirdetés eltávolítva.'); }
    setActionLoading(null);
  }
  async function resolveReport(reportId: string, status: 'resolved' | 'dismissed') {
    if (!requireModerator()) return;
    setActionLoading(reportId);
    const { data: updated, error } = await supabase
      .from('reports')
      .update({ status, reviewed_at: new Date().toISOString(), reviewed_by: user!.id })
      .eq('id', reportId)
      .select('id');
    if (error || !updated?.length) showToast('error', 'Hiba', 'A bejelentés lezárása nem történt meg.');
    await loadReports();
    setActionLoading(null);
  }

  if (authLoading || (user && !ownProfile && !profileError)) {
    return <div className="piac-page-content mx-auto max-w-3xl px-4 py-16 text-center"><p className="font-serif text-2xl text-[#211d1a]">Admin vezérlő betöltése…</p><p className="mt-2 text-sm text-[#6b5f52]">A jogosultság ellenőrzése folyamatban van.</p></div>;
  }
  if (user && !ownProfile && profileError) {
    return <div className="piac-page-content mx-auto max-w-3xl px-4 py-16"><div role="alert" className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 text-center shadow-sm"><Shield className="mx-auto h-10 w-10 text-[#7a1f2b]" /><h1 className="mt-4 font-serif text-3xl text-[#211d1a]">Admin vezérlő</h1><p className="mx-auto mt-2 max-w-md text-sm text-[#6b5f52]">A profilod betöltése nem sikerült, ezért a jogosultságot sem tudjuk ellenőrizni. Ez nem azt jelenti, hogy nincs admin jogod.</p><button type="button" onClick={() => void refreshProfile()} className="mt-6 min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">Újrapróbálom</button></div></div>;
  }
  if (!user || !isModerator) {
    return <div className="piac-page-content mx-auto max-w-3xl px-4 py-16"><div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 text-center shadow-sm"><Shield className="mx-auto h-10 w-10 text-[#7a1f2b]" /><h1 className="mt-4 font-serif text-3xl text-[#211d1a]">Admin vezérlő</h1><p className="mx-auto mt-2 max-w-md text-sm text-[#6b5f52]">{user ? 'Ehhez az oldalhoz nincs hozzáférésed. Ha szerinted tévedés történt, jelezd a „Hiba vagy ötlet?” gombbal.' : 'Az admin felülethez be kell jelentkezned.'}</p><button type="button" onClick={() => navigate(user ? '/' : '/login')} className="mt-6 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">{user ? 'Vissza a főoldalra' : 'Bejelentkezés'}</button></div></div>;
  }

  const normalizeSearch = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const filteredUsers = users.filter((u) =>
    !search || [u.username, u.full_name, u.contact_email, u.phone, u.location, u.settlement, u.id]
      .some((field) => normalizeSearch(field).includes(normalizeSearch(search)))
  );
  const filteredListings = listings.filter((l) =>
    !search || l.title.toLowerCase().includes(search.toLowerCase())
  );
  const filteredAuctions = auctions.filter((a) =>
    !search || [a.listing?.title, a.listing?.seller?.username, a.listing?.seller?.full_name, a.id, a.listing_id]
      .some((field) => normalizeSearch(field).includes(normalizeSearch(search)))
  );
  const filteredJobs = jobs.filter((j) =>
    !search || [j.title, j.company, j.category, j.location, j.poster?.full_name, j.poster?.username]
      .some((field) => normalizeSearch(field).includes(normalizeSearch(search)))
  );
  const filteredSeekers = seekers.filter((s) =>
    !search || s.title.toLowerCase().includes(search.toLowerCase())
  );
  const pendingReports = reports.filter((r) => isOpenReportStatus(r.status));
  const closedReports = reports.filter((r) => !isOpenReportStatus(r.status));

  const pendingProducerApps = producerApps.filter((a) => a.status === 'pending');
  const pendingBusinessApps = businessApps.filter((a) => a.status === 'pending');
  // Jelvény/teendő számok: exact count, ha elérhető; különben a lista hossza.
  const pendingReportCount = exactCounts.openReports ?? pendingReports.length;
  const pendingListingCount = exactCounts.pendingListings ?? pendingListings.length;
  const pendingJobCount = exactCounts.pendingJobs ?? pendingJobs.length;
  const pendingSeekerCount = exactCounts.pendingSeekers ?? pendingSeekers.length;
  const pendingUrgencyCount = exactCounts.pendingUrgency ?? pendingUrgency.length;
  const pendingProducerAppCount = exactCounts.pendingProducerApps ?? pendingProducerApps.length;
  const pendingBusinessAppCount = exactCounts.pendingBusinessApps ?? pendingBusinessApps.length;
  // A jóváhagyott kérelem csak jogosultság: aktív termelőnek az számít,
  // akinek már létrejött a producers-profilja. A kettő eltérhet, ezért
  // az admin kérelmenként is látja, kinél hiányzik még a profil.
  const producerProfileUserIds = new Set(producers.map((p) => p.user_id));
  const approvedWithoutProfile = producerApps.filter(
    (a) => a.status === 'approved' && !producerProfileUserIds.has(a.user_id),
  );

  const seenAuthToday = authFailures.filter((f) => new Date(f.created_at).toDateString() === new Date().toDateString() && isAdminSeen(adminSeen, 'auth_failure', f.id)).length;
  const authFailuresToday = Math.max(0, (exactCounts.authFailuresToday ?? authFailures.filter((f) => new Date(f.created_at).toDateString() === new Date().toDateString()).length) - seenAuthToday);
  const authFailuresWeek = authFailures.filter((f) => Date.now() - new Date(f.created_at).getTime() < 7 * 24 * 3600 * 1000).length;
  const openSiteErrors = siteErrors.filter((f) => (f.status || 'open') === 'open');
  const resolvedSiteErrors = siteErrors.filter((f) => f.status === 'resolved');
  const visibleSiteErrors = siteErrorFilter === 'all' ? siteErrors : siteErrorFilter === 'resolved' ? resolvedSiteErrors : openSiteErrors;
  // Duplikációk egy sorban: a lista és a csoport-számláló ugyanabból a
  // csoportosításból jön, így a számok és a megjelenítés egyeznek.
  const visibleSiteErrorGroups = groupSiteErrors(visibleSiteErrors);
  const siteErrorsToday = exactCounts.siteErrorsToday ?? openSiteErrors.filter((f) => new Date(f.created_at).toDateString() === new Date().toDateString()).length;
  const siteErrorsResolvedToday = exactCounts.siteErrorsResolvedToday ?? resolvedSiteErrors.filter((f) => new Date(f.created_at).toDateString() === new Date().toDateString()).length;
  const siteErrorsWeek = openSiteErrors.filter((f) => Date.now() - new Date(f.created_at).getTime() < 7 * 24 * 3600 * 1000).length;
  const siteErrorGroups = [...openSiteErrors.reduce((map, f) => {
    const key = [f.source, f.reason, f.error_code || '', f.operation || ''].join('|');
    const current = map.get(key) || {
      key, source: f.source, reason: f.reason, errorCode: f.error_code, operation: f.operation || null,
      count: 0, label: `${f.operation || SITE_ERROR_SOURCE_LABELS[f.source] || f.source}${f.error_code ? ` · ${f.error_code}` : ''}`,
    };
    current.count += 1;
    map.set(key, current);
    return map;
  }, new Map<string, { key: string; source: string; reason: string; errorCode: string | null; operation: string | null; count: number; label: string }>()).values()]
    .sort((a, b) => b.count - a.count);

  // Egy hibahalmaz: bug_reports + feedback-bug (bármelyik mező bug).
  // Jelvény csak függő teendő, fejléc/lista ugyanabból a halmazból.
  const feedbackBugs = feedbackItems.filter((f) => isBugFeedback(f.category, f.type));
  const nonBugFeedback = feedbackItems.filter((f) => !isBugFeedback(f.category, f.type));
  const pendingBugCount = (exactCounts.pendingBugReports ?? bugReports.filter((r) => isPendingAdminFeedback(r.status)).length)
    + (exactCounts.pendingFeedbackBugs ?? feedbackBugs.filter((f) => isPendingAdminFeedback(f.status)).length);
  const totalBugCount = (exactCounts.bugReportsTotal ?? bugReports.length)
    + (exactCounts.feedbackBugsTotal ?? feedbackBugs.length);
  const pendingFeedbackCount = exactCounts.pendingFeedback
    ?? nonBugFeedback.filter((f) => isPendingAdminFeedback(f.status)).length;

  const tabs: { id: Tab; label: string; icon: React.ElementType; badge?: number; group: string; hint: string }[] = [
    { id: 'stats', label: 'Áttekintés', icon: BarChart3, group: '2 · Áttekintés', hint: 'Számok és napi kép' },
    { id: 'auditlog', label: 'Moderátor napló', icon: ScrollText, group: '2 · Áttekintés', hint: 'Ki mit döntött' },
    { id: 'users', label: 'Felhasználók', icon: Users, badge: (exactCounts.bannedUsers ?? users.filter((u) => u.is_banned).length) || undefined, group: '3 · Emberek és tartalom', hint: 'Jogok, tiltás, ellenőrzés' },
    { id: 'listings', label: 'Hirdetések', icon: LayoutGrid, group: '3 · Emberek és tartalom', hint: 'Összes hirdetés' },
    { id: 'auctions', label: 'Aukciók', icon: Gavel, group: '3 · Emberek és tartalom', hint: 'Licitek és lezárás' },
    { id: 'jobs', label: 'Állások', icon: Briefcase, group: '3 · Emberek és tartalom', hint: 'Munkaadói hirdetések' },
    { id: 'seekers', label: 'Munkakeresők', icon: UserSearch, group: '3 · Emberek és tartalom', hint: 'Állást keresők' },
    { id: 'producers', label: 'Termelők', icon: Leaf, badge: pendingProducerAppCount || undefined, group: '3 · Emberek és tartalom', hint: 'Kérelmek és boltok' },
    { id: 'businesses', label: 'Helyi vállalkozások', icon: Building2, badge: pendingBusinessAppCount || undefined, group: '3 · Emberek és tartalom', hint: 'Kérelmek és profilok' },
    { id: 'moderation', label: 'Moderáció', icon: ShieldCheck, badge: (pendingListingCount + pendingJobCount + pendingSeekerCount + pendingUrgencyCount) || undefined, group: '1 · Teendő', hint: 'Jóváhagyásra vár' },
    { id: 'reports', label: 'Bejelentések', icon: Flag, badge: pendingReportCount || undefined, group: '1 · Teendő', hint: 'Felhasználói jelzések' },
    { id: 'scam', label: 'Csalásfigyelő', icon: ShieldAlert, group: '1 · Teendő', hint: 'Megnyitáskor vizsgál' },
    { id: 'authfailures', label: 'Regisztrációs hibák', icon: AlertTriangle, badge: authFailuresToday || undefined, group: '1 · Teendő', hint: 'Ki nem tud belépni' },
    { id: 'siteerrors', label: 'Oldalhibák', icon: Bug, badge: siteErrorsToday || undefined, group: '1 · Teendő', hint: 'Technikai hibák' },
    { id: 'bugreports', label: 'Hibajelentések', icon: Bug, badge: pendingBugCount || undefined, group: '4 · Visszajelzés', hint: 'Amit jeleztek nekünk' },
    { id: 'feedback', label: 'Visszajelzések / Ötletfal', icon: MessageCircle, badge: pendingFeedbackCount || undefined, group: '4 · Visszajelzés', hint: 'Ötletek és vélemények' },
    ...(isDeveloper ? [{ id: 'developer' as const, label: 'Weboldal szerkesztő', icon: Code2, group: '5 · Rendszer', hint: 'Fejlesztői felület' }] : []),
  ];
  const visibleTabs = isAdmin ? tabs : tabs.filter((t) => ['moderation', 'reports', 'scam', 'bugreports', 'authfailures', 'siteerrors', 'auditlog'].includes(t.id));
  const activeTab = visibleTabs.find((t) => t.id === tab);
  const tabGroups = [...new Set(visibleTabs.map((t) => t.group))].sort();
  // Csontváz csak az első betöltéskor; frissítéskor a tartalom marad.
  const initialLoading = loading && loadedForKey !== adminIdentityKey;
  const totalPending = pendingReportCount + pendingListingCount + pendingJobCount + pendingSeekerCount + pendingUrgencyCount + pendingProducerAppCount + pendingBusinessAppCount + pendingBugCount + pendingFeedbackCount + authFailuresToday + siteErrorsToday;
  const seenRegistrationsToday = users.filter((u) => u.created_at && new Date(u.created_at).toDateString() === new Date().toDateString() && isAdminSeen(adminSeen, 'registration', u.id)).length;
  const todayRegistrations = Math.max(0, (exactCounts.todayRegistrations ?? daily.users?.today ?? 0) - seenRegistrationsToday);
  const adminBadgeTotal = totalPending + todayRegistrations;

  return (
    <div className="piac-page-content max-w-6xl mx-auto space-y-5 px-3 sm:px-4 py-4 sm:py-6">
      {pendingConfirm && (
        <AdminConfirmModal request={pendingConfirm} busy={confirmBusy} onCancel={() => setPendingConfirm(null)} onConfirm={() => void runPendingConfirm()} />
      )}

      <header className="piac-card flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#211d1a]">{isAdmin ? 'Admin vezérlő' : 'Moderátor vezérlő'}</h1>
          <p className="mt-1 text-sm text-[#6b5f52]">
            {isAdmin
              ? <>Moderáció, tartalom és rendszer egy helyen · {initialLoading ? '…' : stats.users.toLocaleString('hu-HU')} regisztrált felhasználó{!initialLoading && daily.users?.today != null ? ` · ma ${daily.users.today} új regisztráció` : ''}</>
              : 'Csak a moderáláshoz szükséges felületek látszanak'}
            {!initialLoading && adminBadgeTotal > 0 ? ` · jelvény összesen ${adminBadgeTotal}: ${todayRegistrations} mai regisztráció + ${totalPending} nyitott teendő` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          disabled={loading}
          className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#7a1f2b]/35 bg-[#f7f1e7] px-3 py-2 text-xs font-semibold text-[#7a1f2b] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Frissítés…' : 'Frissítés'}
        </button>
      </header>

      {/* ── Szerepkör: ki mit tud ── */}
      <section aria-label="Szerepkör és jogok" className="piac-card rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Shield className="h-5 w-5 text-[#7a1f2b]" />
          <h2 className="font-serif text-lg font-bold text-[#211d1a]">Te: {ROLE_LABELS[ownRole]}</h2>
          <span className="rounded-full bg-[#7a1f2b]/10 px-2.5 py-1 text-[11px] font-bold text-[#7a1f2b]">
            {isSuperAdmin ? 'Minden jog nálad van' : isAdmin ? 'Teljes kezelőfelület' : 'Csak moderálás'}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[#6b5f52]">
          {isSuperAdmin
            ? 'Csak te adhatsz vagy vehetsz el Admin és Moderátor jogot (Felhasználók fül). Téged nem lehet tiltani, és a szerepedet sem módosíthatja senki.'
            : isAdmin
              ? 'Mindent kezelsz: felhasználókat, tartalmat, termelői és vállalkozói kérelmeket, statisztikát. Szerepkört viszont csak a Tulajdonos adhat, a Tulajdonost nem tilthatod.'
              : 'Ugyanazt az Admin gombot látod a fejlécben, de kisebb felület nyílik: jóváhagyhatsz, elutasíthatsz, elrejthetsz és bejelentést zárhatsz le. Nem törölhetsz, nem tilthatsz felhasználót, nem látsz felhasználólistát, statisztikát és kérelmeket, és szerepkört sem adhatsz.'}
        </p>
        <details className="mt-3 rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7]/60 p-3">
          <summary className="min-h-[44px] cursor-pointer text-sm font-bold text-[#7a1f2b]">Ki mit tud? Tulajdonos · Admin · Moderátor</summary>
          <div className="mt-2 grid gap-3 text-[13px] leading-relaxed text-[#211d1a] sm:grid-cols-3">
            <div><strong className="text-[#7a1f2b]">Tulajdonos</strong><ul className="mt-1 list-disc space-y-1 pl-4"><li>minden admin jog</li><li>csak ő ad/vesz el szerepkört</li><li>nem tiltható, szerepe nem módosítható</li></ul></div>
            <div><strong className="text-[#7a1f2b]">Admin</strong><ul className="mt-1 list-disc space-y-1 pl-4"><li>teljes vezérlő, statisztika, látogatószám</li><li>felhasználó tiltása, tartalom törlése, kiemelés</li><li>termelői/vállalkozói kérelem elbírálása</li><li>szerepkört nem adhat</li></ul></div>
            <div><strong className="text-[#7a1f2b]">Moderátor</strong><ul className="mt-1 list-disc space-y-1 pl-4"><li>moderáció, bejelentés, csalásfigyelő</li><li>hiba- és regisztrációs hibák, oldalhibák</li><li>saját döntései a Moderátor naplóban</li><li>nincs törlés, tiltás, lista, statisztika, kérelem</li></ul></div>
          </div>
          <p className="mt-2 text-xs text-[#6b5f52]">Privát üzenetet és CV-t egyik szerepkör sem olvashat adminként. Minden döntés naplózva van.</p>
        </details>
      </section>

      {/* ── Gyors státusz ───────────────────────────────────────────── */}
      <div className="piac-card rounded-2xl p-4 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isSuperAdmin ? 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/25' : 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/25'}`}>
            <Shield className={`w-5 h-5 ${isSuperAdmin ? 'text-[#7a1f2b]' : 'text-[#7a1f2b]'}`} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-serif text-base font-bold tracking-tight text-[#211d1a]">Most ezt nézd meg</h2>
              {isSuperAdmin && (
                <span className="text-[9px] font-bold bg-[#7a1f2b]/15 border border-[#7a1f2b]/25 text-[#7a1f2b] px-1.5 py-0.5 rounded-md tracking-wider">Szuperadmin</span>
              )}
            </div>
            <p className="text-[#6b5f52] text-[11px]">Ami jóváhagyásra vagy ellenőrzésre vár, egy kattintással elérhető</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && !initialLoading && daily.users?.today != null && (
            <button aria-label={`Új regisztráció ma: ${daily.users.today}`} onClick={() => selectTab('users')}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#7a1f2b] bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white transition-colors hover:brightness-110">
              <Users className="w-3.5 h-3.5" />Ma {daily.users.today} új regisztráció
            </button>
          )}
          {isAdmin && !initialLoading && daily.listings?.today != null && (
            <button aria-label={`Új hirdetés ma: ${daily.listings.today}`} onClick={() => selectTab('listings')}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors px-2.5 py-1.5">
              <LayoutGrid className="w-3.5 h-3.5" />Ma {daily.listings.today} új hirdetés
            </button>
          )}
          {isAdmin && !initialLoading && daily.applications?.today != null && daily.applications.today > 0 && (
            <button aria-label={`Új termelői vagy vállalkozói kérelem ma: ${daily.applications.today}`} onClick={() => selectTab('producers')}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors px-2.5 py-1.5">
              <Leaf className="w-3.5 h-3.5" />Ma {daily.applications.today} új kérelem
            </button>
          )}
          {isAdmin && !initialLoading && visitorStats && (
            <button aria-label={`Látogató ma: ${visitorStats.today_visitors}`} onClick={() => selectTab('stats')}
              className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors px-2.5 py-1.5">
              <Eye className="w-3.5 h-3.5" />Ma {visitorStats.today_visitors.toLocaleString('hu-HU')} látogató
            </button>
          )}
          {pendingReportCount > 0 && (
            <button aria-label={`Függő bejelentések: ${pendingReportCount}`} onClick={() => selectTab('reports')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Flag className="w-3.5 h-3.5" />{pendingReportCount}
            </button>
          )}
          {pendingListingCount > 0 && (
            <button aria-label={`Ellenőrzésre váró hirdetések: ${pendingListingCount}`} onClick={() => selectTab('moderation')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <ShieldAlert className="w-3.5 h-3.5" />{pendingListingCount} ellenőrzésre vár
            </button>
          )}
          {isAdmin && pendingProducerAppCount > 0 && (
            <button aria-label={`Függő termelői kérelmek: ${pendingProducerAppCount}`} onClick={() => selectTab('producers')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Leaf className="w-3.5 h-3.5" />{pendingProducerAppCount}
            </button>
          )}
          {isAdmin && pendingBusinessAppCount > 0 && (
            <button aria-label={`Függő vállalkozói kérelmek: ${pendingBusinessAppCount}`} onClick={() => selectTab('businesses')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Building2 className="w-3.5 h-3.5" />{pendingBusinessAppCount} vállalkozói kérelem
            </button>
          )}
          {(pendingJobCount + pendingSeekerCount) > 0 && (
            <button aria-label={`Függő állás és munkakereső: ${pendingJobCount + pendingSeekerCount}`} onClick={() => selectTab('moderation')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Briefcase className="w-3.5 h-3.5" />{pendingJobCount} állás + {pendingSeekerCount} munkakereső ellenőrzésre vár
            </button>
          )}
          {authFailuresToday > 0 && (
            <button aria-label={`Sikertelen regisztráció ma: ${authFailuresToday}`} onClick={() => selectTab('authfailures')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <AlertTriangle className="w-3.5 h-3.5" />{authFailuresToday} sikertelen regisztráció ma
            </button>
          )}
          {siteErrorsToday > 0 && (
            <button aria-label={`Nyitott oldalhiba ma: ${siteErrorsToday}`} onClick={() => selectTab('siteerrors')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Bug className="w-3.5 h-3.5" />{siteErrorsToday} nyitott oldalhiba ma
            </button>
          )}
          {totalBugCount > 0 && (
            <button aria-label={`Hibajelentések: ${pendingBugCount} függő, ${totalBugCount} összesen`} onClick={() => selectTab('bugreports')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Bug className="w-3.5 h-3.5" />{pendingBugCount} függő hiba / {totalBugCount} összesen
            </button>
          )}
          {isAdmin && pendingFeedbackCount > 0 && (
            <button aria-label={`Függő visszajelzések: ${pendingFeedbackCount}`} onClick={() => selectTab('feedback')}
              className="flex min-h-[44px] items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <MessageCircle className="w-3.5 h-3.5" />{pendingFeedbackCount} visszajelzés vár
            </button>
          )}
          {initialLoading && (<span className="text-xs font-semibold text-[#6b5f52]">Admin adatok betöltése…</span>)}
          {!initialLoading && pendingReportCount === 0 && pendingListingCount === 0 && pendingProducerAppCount === 0 && pendingBusinessAppCount === 0 && pendingJobCount === 0 && pendingSeekerCount === 0 && pendingBugCount === 0 && pendingFeedbackCount === 0 && authFailuresToday === 0 && siteErrorsToday === 0 && (
            <span className="text-xs font-semibold text-[#6b5f52]">Minden rendben, nincs függő teendő.</span>
          )}
        </div>
      </div>

      {/* ── Admin menü: minden funkció látható, csoportosítva ── */}
      <nav id="admin-menu" aria-label="Admin funkciók" className="piac-card scroll-mt-28 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg font-bold text-[#211d1a]">Mit szeretnél megnézni?</h2>
            <p className="mt-0.5 text-xs text-[#6b5f52]">Minden funkció itt van csoportosítva, nem kell vízszintesen görgetni. A bordó szám teendőt jelez.</p>
          </div>
          {!initialLoading && adminBadgeTotal > 0 && (
            <span className="rounded-full bg-[#7a1f2b] px-3 py-1 text-xs font-bold text-white">Jelvény összesen {adminBadgeTotal} = {todayRegistrations} mai regisztráció + {totalPending} nyitott teendő</span>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {tabGroups.map((group) => (
            <div key={group}>
              <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#7a1f2b]">{group}</h3>
              <div className="space-y-1.5">
                {visibleTabs.filter((t) => t.group === group).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-current={tab === t.id ? 'page' : undefined}
                    onClick={() => selectTab(t.id)}
                    className={`flex min-h-[52px] w-full items-center gap-2.5 rounded-2xl border px-3 py-2 text-left transition-colors ${
                      tab === t.id
                        ? 'border-[#7a1f2b] bg-[#7a1f2b] text-white shadow-sm'
                        : 'border-[#e3d5bd] bg-[#f7f1e7]/60 text-[#211d1a] hover:border-[#7a1f2b]/50 hover:bg-[#f7f1e7]'
                    }`}
                  >
                    <t.icon className={`h-4 w-4 flex-shrink-0 ${tab === t.id ? 'text-white' : 'text-[#7a1f2b]'}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold leading-tight">{t.label}</span>
                      <span className={`block truncate text-[11px] leading-tight ${tab === t.id ? 'text-white/80' : 'text-[#6b5f52]'}`}>{t.hint}</span>
                    </span>
                    {t.badge ? (
                      <span className={`flex h-5 min-w-[20px] flex-shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold ${tab === t.id ? 'bg-white text-[#7a1f2b]' : 'bg-[#7a1f2b] text-white'}`}>
                        {t.badge > 99 ? '99+' : t.badge}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </nav>

      {/* ── Content ─────────────────────────────────────────────────── */}
      <div>
        {/* Active section label */}
        <div className="sticky top-[var(--piac-sticky-header-h,4.5rem)] z-30 mb-4 flex items-center gap-2 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8]/95 px-3 py-2 shadow-sm backdrop-blur">
          {activeTab && <activeTab.icon className="w-4 h-4 text-[#7a1f2b]" />}
          <h2 className="font-serif font-semibold text-[#211d1a] text-sm">{activeTab?.label}</h2>
          {activeTab?.badge ? (
            <span className="bg-[#7a1f2b]/20 border border-[#7a1f2b]/30 text-[#7a1f2b] text-[11px] px-2 py-0.5 rounded-full font-bold">
              {activeTab.badge}
            </span>
          ) : null}
          <a href="#admin-menu" className="ml-auto flex min-h-[44px] items-center rounded-xl border border-[#7a1f2b]/35 bg-[#f7f1e7] px-3 text-xs font-semibold text-[#7a1f2b]">Összes funkció ↑</a>
        </div>
        {['users', 'listings', 'auctions', 'jobs', 'seekers', 'businesses', 'bugreports', 'feedback'].includes(tab) && (
          <p className="mb-3 text-[11px] text-[#6b5f52]">A lista a legfrissebb 200 tételt mutatja; a keresés csak ezek között keres.</p>
        )}
        {tab === 'reports' && (
          <p className="mb-3 text-[11px] text-[#6b5f52]">A lista a legfrissebb 100 bejelentést mutatja.</p>
        )}

      {loadError && !initialLoading && (<div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]"><span className="flex-1">{loadError}</span><button type="button" onClick={loadAll} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 font-bold text-white">Újrapróbálom</button></div>)}
      {tabLoading && !initialLoading && (
        <p role="status" aria-live="polite" className="mb-3 text-xs font-semibold text-[#6b5f52]">Fül adatainak frissítése…</p>
      )}
      {initialLoading ? (
        <div role="status" aria-live="polite" aria-label="Admin adatok betöltése" className="grid grid-cols-2 gap-3 animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="piac-bubble rounded-2xl h-24" />)}
        </div>
      ) : (
        <>
          {tab === 'authfailures' && (
            <div className="space-y-5">
              <div>
                <SectionTitle>Sikertelen regisztráció és jelszó-visszaállítás</SectionTitle>
                <p className="text-xs text-[#6b5f52]">Jelszó soha nem kerül naplóba. Moderátor maszkolt, tulajdonos/admin teljes e-mailt lát. Sorra kattintva nyílik a részlet: ki, pontos ok, eszköz és ismétlődés.</p>
              </div>
              {authLogMissing ? (
                <div role="alert" className="rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">
                  A napló tábla még nincs élesítve a Supabase-ben. Futtatni kell a 20261219130000_auth_failure_log.sql migrációt, utána itt látszik minden sikertelen próbálkozás oka.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <StatCard icon={AlertTriangle} label="Ma sikertelen" value={authFailuresToday} color="text-[#7a1f2b]" />
                    <StatCard icon={AlertTriangle} label="Utolsó 7 nap" value={authFailuresWeek} color="text-[#7a1f2b]" />
                    <StatCard icon={Users} label="Regisztráció hiba (200-as listában)" value={authFailures.filter((f) => f.action === 'register').length} />
                    <StatCard icon={RefreshCw} label="Jelszó-visszaállítás hiba" value={authFailures.filter((f) => f.action === 'password_reset').length} />
                  </div>
                  <div className="piac-card rounded-2xl p-5">
                    <SectionTitle>Nyitott hibák okonként (utolsó 7 nap)</SectionTitle>
                    {authFailuresWeek === 0 ? <p className="text-sm text-[#6b5f52]">Nincs sikertelen próbálkozás az utolsó 7 napban.</p> : (
                      <ul className="space-y-1.5 text-sm">
                        {Object.entries(authFailures.filter((f) => Date.now() - new Date(f.created_at).getTime() < 7 * 24 * 3600 * 1000).reduce<Record<string, number>>((acc, f) => { acc[f.reason] = (acc[f.reason] ?? 0) + 1; return acc; }, {}))
                          .sort((a, b) => b[1] - a[1])
                          .map(([reason, count]) => (
                            <li key={reason} className="flex justify-between gap-3"><span>{AUTH_FAILURE_REASON_LABELS[reason as AuthFailureReason] ?? reason}</span><strong>{count}</strong></li>
                          ))}
                      </ul>
                    )}
                  </div>
                  <div className="piac-card rounded-2xl p-5">
                    <SectionTitle>Legutóbbi próbálkozások</SectionTitle>
                    {authFailures.length === 0 ? <p className="text-sm text-[#6b5f52]">Még nincs naplózott sikertelen próbálkozás.</p> : (
                      <ul className="divide-y divide-[#e3d5bd]">
                        {authFailures.map((f) => (
                          <li key={f.id} className="py-2.5 text-sm">
                            <details>
                              <summary className="flex min-h-[44px] cursor-pointer flex-wrap items-center justify-between gap-2">
                                <span><strong>{AUTH_FAILURE_ACTION_LABELS[f.action] ?? f.action}</strong> · {AUTH_FAILURE_REASON_LABELS[f.reason] ?? f.reason}</span>
                                <span className="text-xs text-[#6b5f52]">{f.attempted_username ? `@${f.attempted_username} · ` : ''}{f.email_full || f.email_masked} · {new Date(f.created_at).toLocaleString('hu-HU')}</span>
                              </summary>
                              <dl className="mt-2 grid gap-2 rounded-xl bg-[#f7f1e7] p-3 text-xs sm:grid-cols-2">
                                <div><dt className="font-bold">Ki próbálkozott</dt><dd>{f.attempted_full_name || 'Név nincs naplózva'}{f.attempted_username ? ` (@${f.attempted_username})` : ''}</dd></div>
                                <div><dt className="font-bold">E-mail</dt><dd className="break-all">{f.email_full || (isAdmin ? `${f.email_masked} (régi bejegyzés, teljes cím nem tárolódott)` : `${f.email_masked} (moderátornak maszkolva)`)}</dd></div>
                                <div><dt className="font-bold">Pontos ok</dt><dd>{f.detail || AUTH_FAILURE_REASON_LABELS[f.reason] || f.reason}{f.error_code ? ` · Hibakód: ${f.error_code}` : ''}</dd></div>
                                <div><dt className="font-bold">Idő, eszköz, ismétlődés</dt><dd>{new Date(f.created_at).toLocaleString('hu-HU')} · {f.device || 'eszköz nincs naplózva'} · {f.repeat_count ?? 1} próbálkozás ezzel az e-maillel</dd></div>
                              </dl>
                              <div className="mt-2">{seenButton('auth_failure', f.id)}</div>
                            </details>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'authfailures' && (
            <div className="piac-card mt-5 rounded-2xl p-5">
              <SectionTitle>Megerősítésre váró regisztrációk</SectionTitle>
              <p className="mb-3 text-xs text-[#6b5f52]">Regisztrált, de a megerősítő linkre még nem kattintott. Jelszó és token nem látszik; moderátor maszkolt, tulajdonos/admin teljes e-mailt lát.</p>
              {unconfirmedMissing ? (
                <p role="alert" className="text-sm text-[#7a1f2b]">Ez a lista még nincs élesítve: futtatni kell a 20261221140000_admin_unconfirmed_registrations.sql migrációt.</p>
              ) : unconfirmed.length === 0 ? (
                <p className="text-sm text-[#6b5f52]">Nincs megerősítésre váró regisztráció.</p>
              ) : (
                <ul className="divide-y divide-[#e3d5bd]">
                  {unconfirmed.map((u) => {
                    const days = Math.floor((Date.now() - new Date(u.created_at).getTime()) / 86400000);
                    return (
                      <li key={u.id} className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <span><strong>{u.full_name || 'Név nélkül'}</strong>{u.username ? ` (@${u.username})` : ''} · {u.email_full || u.email_masked}</span>
                        <span className="text-xs text-[#6b5f52]">{new Date(u.created_at).toLocaleString('hu-HU')} · {days === 0 ? 'ma' : `${days} napja vár`} · {u.provider === 'google' ? 'Google' : 'e-mail'}{u.confirmation_sent_at ? ` · levél: ${new Date(u.confirmation_sent_at).toLocaleString('hu-HU')}` : ''}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {tab === 'siteerrors' && (
            <div className="space-y-5">
              <div>
                <SectionTitle>Oldalhibák és sikertelen műveletek</SectionTitle>
                <OwnerAlertCard />
                <p className="text-xs text-[#6b5f52]">Sorra kattintva nyílik a teljes üzenet, felhasználó vagy vendég, művelet, útvonal, eszköz és idő. A megoldott jelölés nem töröl: a sor megmarad, csak nem számít nyitott teendőnek. Jelszó, token, e-mail és telefon nem kerül naplóba.</p>
              </div>
              {siteLogMissing ? (
                <div role="alert" className="rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">
                  A napló tábla még nincs élesítve a Supabase-ben. Futtatni kell a 20261219150000_site_error_log.sql migrációt, utána itt látszik minden oldalhiba és sikertelen művelet oka. Addig az automatikus hibajelentések a Hibajelentések fülre érkeznek.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <StatCard icon={Bug} label="Nyitott oldalhiba ma" value={siteErrorsToday} color="text-[#7a1f2b]" />
                    <StatCard icon={Bug} label="Nyitott az utolsó 7 napban" value={siteErrorsWeek} color="text-[#7a1f2b]" />
                    <StatCard icon={CheckCircle} label="Megoldott oldalhiba ma" value={siteErrorsResolvedToday} />
                    <StatCard icon={Users} label="Nyitott, bejelentkezve történt" value={openSiteErrors.filter((f) => f.is_authenticated).length} />
                  </div>
                  <div className="piac-card rounded-2xl p-5">
                    <SectionTitle>Nyitott hibák okonként (utolsó 7 nap)</SectionTitle>
                    {siteErrorsWeek === 0 ? <p className="text-sm text-[#6b5f52]">Nincs nyitott oldalhiba az utolsó 7 napban.</p> : (
                      <ul className="space-y-1.5 text-sm">
                        {Object.entries(openSiteErrors.filter((f) => Date.now() - new Date(f.created_at).getTime() < 7 * 24 * 3600 * 1000).reduce<Record<string, number>>((acc, f) => { acc[f.reason] = (acc[f.reason] ?? 0) + 1; return acc; }, {}))
                          .sort((a, b) => b[1] - a[1])
                          .map(([reason, count]) => (
                            <li key={reason} className="flex justify-between gap-3"><span>{SITE_ERROR_REASON_LABELS[reason as SiteErrorReason] ?? reason}</span><strong>{count}</strong></li>
                          ))}
                      </ul>
                    )}
                  </div>
                  {siteErrorGroups.length > 0 && (
                    <div className="piac-card rounded-2xl p-5">
                      <SectionTitle>Ismétlődő nyitott hibák csoportosan</SectionTitle>
                      <p className="mb-3 text-xs text-[#6b5f52]">Azonos forrás, ok, hibakód és művelet egy csoport. Lezáráskor csak a mostanáig keletkezett sorok kapnak megoldott állapotot; új hiba ezután újra nyitottként jelenik meg.</p>
                      <ul className="space-y-2">
                        {siteErrorGroups.map((group) => (
                          <li key={group.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f7f1e7] px-3 py-2 text-sm">
                            <span><strong>{group.count} db</strong> · {group.label}</span>
                            <button type="button" onClick={() => resolveSiteErrorGroup(group)} className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white">Csoport megoldva ({group.count})</button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="piac-card rounded-2xl p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <SectionTitle>Legutóbbi oldalhibák</SectionTitle>
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Oldalhiba állapot szűrő">
                        {([['open', `Nyitott (${openSiteErrors.length} sor, ${groupSiteErrors(openSiteErrors).length} csoport)`], ['resolved', `Megoldott (${resolvedSiteErrors.length})`], ['all', `Mind (${siteErrors.length})`]] as const).map(([value, label]) => (
                          <button key={value} type="button" aria-pressed={siteErrorFilter === value} onClick={() => setSiteErrorFilter(value)} className={siteErrorFilter === value ? 'min-h-[44px] rounded-full bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white' : 'piac-pill min-h-[44px] rounded-full px-3 py-1.5 text-xs text-[#6b5f52]'}>{label}</button>
                        ))}
                      </div>
                    </div>
                    {visibleSiteErrors.length === 0 ? <p className="text-sm text-[#6b5f52]">{siteErrorFilter === 'open' ? 'Nincs nyitott oldalhiba.' : siteErrorFilter === 'resolved' ? 'Még nincs megoldott oldalhiba.' : 'Még nincs naplózott oldalhiba.'}</p> : (
                      <ul className="divide-y divide-[#e3d5bd]">
                        {visibleSiteErrorGroups.map((group) => { const f = group.latest; return (
                          <li key={group.key} className="py-2.5 text-sm">
                            <details>
                              <summary className="flex min-h-[44px] cursor-pointer flex-wrap items-center justify-between gap-2">
                                <span><span className={f.status === 'resolved' ? 'mr-1 rounded-full bg-[#e3d5bd] px-2 py-0.5 text-[10px] font-bold text-[#6b5f52]' : 'mr-1 rounded-full bg-[#7a1f2b] px-2 py-0.5 text-[10px] font-bold text-white'}>{f.status === 'resolved' ? 'Megoldva' : 'Nyitott'}</span><strong>{SITE_ERROR_SOURCE_LABELS[f.source] ?? f.source}</strong>{group.count > 1 ? ` · ${group.count}×` : ''} · {SITE_ERROR_REASON_LABELS[f.reason] ?? f.reason}{f.error_code ? ` · ${f.error_code}` : ''}<span className="mt-0.5 block max-w-[62ch] truncate text-xs font-normal text-[#6b5f52]">{(f.detail || f.message || '').split('\n')[0]}</span></span>
                                <span className="text-xs text-[#6b5f52]">{f.path} · {f.user_display || (f.is_authenticated ? 'bejelentkezett felhasználó' : 'vendég')} · {new Date(f.created_at).toLocaleString('hu-HU')}</span>
                              </summary>
                              <dl className="mt-2 grid gap-2 rounded-xl bg-[#f7f1e7] p-3 text-xs sm:grid-cols-2">
                                <div><dt className="font-bold">Ki</dt><dd>{f.user_display || (f.is_authenticated ? 'Bejelentkezett felhasználó (régi bejegyzés, név nélkül)' : 'Vendég')}</dd></div>
                                <div><dt className="font-bold">Művelet és útvonal</dt><dd>{f.operation || SITE_ERROR_SOURCE_LABELS[f.source] || f.source} · {f.path}</dd></div>
                                <div><dt className="font-bold">Eszköz és idő</dt><dd>{f.device || 'eszköz nincs naplózva'} · {new Date(f.created_at).toLocaleString('hu-HU')}</dd></div>
                                <div><dt className="font-bold">Hibakód</dt><dd>{f.error_code || 'nincs'}</dd></div>
                                <div className="sm:col-span-2"><dt className="font-bold">Teljes üzenet</dt><dd><pre className="mt-1 whitespace-pre-wrap break-words font-sans">{f.detail || f.message}</pre></dd></div>
                                {f.status === 'resolved' && <div className="sm:col-span-2"><dt className="font-bold">Megoldva</dt><dd>{f.resolved_at ? new Date(f.resolved_at).toLocaleString('hu-HU') : 'időpont nincs rögzítve'}{f.resolved_by_display ? ` · ${f.resolved_by_display}` : ''}{f.resolution_note ? ` · ${f.resolution_note}` : ''}</dd></div>}
                              </dl>
                              {group.count > 1 && <p className="mt-2 text-xs text-[#6b5f52]">{group.count} azonos előfordulás összevonva · először: {new Date(group.firstAt).toLocaleString('hu-HU')} · utoljára: {new Date(group.lastAt).toLocaleString('hu-HU')}{group.paths.length > 1 ? ` · útvonalak: ${group.paths.join(', ')}` : ''}</p>}
                              {f.status !== 'resolved' && <button type="button" disabled={actionLoading === f.id} onClick={() => resolveSiteError(f.id, group.items.map((item) => item.id))} className="mt-2 min-h-[44px] rounded-xl bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Elintézve{group.count > 1 ? ` (${group.count} egyben)` : ''}</button>}
                            </details>
                          </li>
                        ); })}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── STATS TAB ─────────────────────────────────────────────────── */}
          {tab === 'auditlog' && (
            <div className="space-y-5">
              <div>
                <SectionTitle>Moderátor napló</SectionTitle>
                <p className="text-xs text-[#6b5f52]">Ki, mit és mikor döntött: jóváhagyás, elutasítás, törlés, tiltás, szerepkör és kérelem. A naplót a szerver írja, kézzel nem módosítható. Tulajdonos, admin és moderátor látja. A lista a legfrissebb 200 döntést mutatja.</p>
              </div>
              {auditLogMissing ? (
                <div role="alert" className="rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">
                  A napló tábla még nincs élesítve a Supabase-ben. Futtatni kell a 20261219190000_admin_overview_audit.sql migrációt, utána minden moderációs döntés itt látszik.
                </div>
              ) : auditLog.length === 0 && tabLoading ? (
                <div role="status" className="piac-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">Moderátor napló betöltése…</div>
              ) : auditLog.length === 0 ? (
                <div className="piac-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">Még nincs naplózott moderációs döntés.</div>
              ) : (
                <div className="piac-card rounded-2xl p-5">
                  <ul className="divide-y divide-[#e3d5bd]">
                    {auditLog.map((entry) => {
                      const actor = users.find((u) => u.id === entry.actor_id);
                      return (
                        <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                          <span><strong>{AUDIT_ACTION_LABELS[entry.action] ?? entry.action}</strong>{entry.detail ? ` · ${entry.detail}` : ''}</span>
                          <span className="text-xs text-[#6b5f52]">
                            {actor?.full_name || actor?.username || entry.actor_role || 'ismeretlen'} · {new Date(entry.created_at).toLocaleString('hu-HU')}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          )}

          {tab === 'stats' && (
            <div className="space-y-6">

              {/* Látogatószám: saját mérés, külső követőkód nélkül */}
              <div>
                <SectionTitle>Látogatók</SectionTitle>
                {visitorStatsMissing ? (
                  <div className="piac-card rounded-2xl p-5">
                    <p className="text-sm font-semibold text-[#211d1a]">A látogatószám-mérés még nincs élesítve.</p>
                    <p className="mt-1 text-sm leading-relaxed text-[#6b5f52]">
                      A felület kész, de a 20261222090000_site_visitor_admin_group.sql migrációt még futtatni kell a Supabase-ben.
                      Addig itt nem mutatunk számot, mert a 0 félrevezető lenne. A mérés csak az élesítés után indul, visszamenőleg nem tud számolni.
                    </p>
                  </div>
                ) : visitorStats ? (
                  <div className="space-y-3">
                    {visitorStatsError && (
                      <p role="alert" className="rounded-2xl border border-[#7a1f2b]/40 bg-[#fff3f0] px-4 py-3 text-sm font-semibold text-[#7a1f2b]">{visitorStatsError}</p>
                    )}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <StatCard icon={Eye} label="Látogató ma" value={visitorStats.today_visitors.toLocaleString('hu-HU')} />
                      <StatCard icon={Eye} label="Látogató tegnap" value={visitorStats.yesterday_visitors.toLocaleString('hu-HU')} />
                      <StatCard icon={Eye} label="Látogató 7 nap alatt" value={visitorStats.last_7_days_visitors.toLocaleString('hu-HU')} />
                      <StatCard icon={Eye} label="Látogató 30 nap alatt" value={visitorStats.last_30_days_visitors.toLocaleString('hu-HU')} />
                      <StatCard icon={LayoutGrid} label="Oldalnézés ma" value={visitorStats.today_pageviews.toLocaleString('hu-HU')} />
                      <StatCard icon={LayoutGrid} label="Oldalnézés tegnap" value={visitorStats.yesterday_pageviews.toLocaleString('hu-HU')} />
                      <StatCard icon={LayoutGrid} label="Oldalnézés 7 nap alatt" value={visitorStats.last_7_days_pageviews.toLocaleString('hu-HU')} />
                      <StatCard icon={LayoutGrid} label="Oldalnézés 30 nap alatt" value={visitorStats.last_30_days_pageviews.toLocaleString('hu-HU')} />
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      <div className="piac-card rounded-2xl p-5">
                        <SectionTitle>Látogatók az utolsó 14 napban</SectionTitle>
                        {visitorStats.daily.every((d) => d.visitors === 0) ? (
                          <p className="text-sm text-[#6b5f52]">Még nincs mért látogató. A grafikon az első látogatások után telik meg.</p>
                        ) : (
                          <div className="flex items-end gap-1 overflow-x-auto pb-1" role="img" aria-label="Napi látogatószám az utolsó 14 napban">
                            {visitorStats.daily.map((d) => {
                              const max = Math.max(1, ...visitorStats.daily.map((x) => x.visitors));
                              const label = new Date(`${d.day}T12:00:00`).toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' });
                              return (
                                <div key={d.day} className="flex min-w-[34px] flex-1 flex-col items-center gap-1">
                                  <div className="flex h-28 items-end">
                                    <div title={`${label}: ${d.visitors} látogató, ${d.pageviews} oldalnézés`} className="w-3 rounded-t bg-[#7a1f2b]" style={{ height: `${Math.max(3, (d.visitors / max) * 100)}%` }} />
                                  </div>
                                  <span className="text-[9px] text-[#6b5f52]">{label}</span>
                                  <span className="text-[9px] font-semibold text-[#211d1a]">{d.visitors}</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      <div className="piac-card rounded-2xl p-5">
                        <SectionTitle>Legnézettebb oldalak (30 nap)</SectionTitle>
                        {visitorStats.top_pages.length === 0 ? (
                          <p className="text-sm text-[#6b5f52]">Még nincs oldalnézés-adat.</p>
                        ) : (
                          <ul className="space-y-2">
                            {visitorStats.top_pages.map((row) => (
                              <li key={row.path_group} className="flex items-center justify-between gap-3 piac-pill px-3 py-2 rounded-xl">
                                <span className="text-sm text-[#211d1a]">{SITE_VISITOR_PATH_LABELS[row.path_group]}</span>
                                <span className="text-xs font-semibold text-[#7a1f2b]">{row.pageviews.toLocaleString('hu-HU')} nézés · {row.visitors.toLocaleString('hu-HU')} látogató</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#6b5f52]">
                      Közelítő szám: egy böngésző naponta egyszer számít látogatónak, a saját adminmegnyitásod is számít (külön „Admin” csoportban látszik), így azonnal látod, hogy a mérés él. Ugyanaz az ember telefonon és gépen két látogatónak látszik, közös böngészőben több ember egynek.
                      A 7 és 30 napos érték a napi látogatók összege. Külső követőkód nincs; IP-címet, keresőszót és teljes oldalcímet nem tárolunk.
                      {visitorStats.measurement_started_on ? ` Mérés kezdete: ${new Date(`${visitorStats.measurement_started_on}T12:00:00`).toLocaleDateString('hu-HU')}.` : ' A mérés az élesítés után indul.'}
                    </p>
                  </div>
                ) : (
                  <div className="piac-card rounded-2xl p-5 text-sm text-[#6b5f52]">{visitorStatsError || 'Látogatószám betöltése…'}</div>
                )}
              </div>

              {/* KPI row */}
              <div>
                <SectionTitle>Platform összesítő</SectionTitle>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <StatCard icon={Users} label="Felhasználók" value={stats.users} />
                  <StatCard icon={LayoutGrid} label="Nem törölt hirdetések" value={stats.listings} />
                  <StatCard icon={Gavel} label="Aukciók (admin összesen)" value={stats.auctions} color="text-[#7a1f2b]" />
                  <StatCard icon={Building2} label="Jóváhagyott aktív vállalkozások" value={stats.businesses} color="text-[#7a1f2b]" />
                  <StatCard icon={Leaf} label="Aktív termelők" value={stats.producers} color="text-[#7a1f2b]" />
                  <StatCard icon={Briefcase} label="Aktív álláshirdetések" value={stats.jobs} color="text-[#7a1f2b]" />
                  <StatCard icon={UserSearch} label="Munkakeresők" value={stats.seekers} color="text-[#7a1f2b]" />
                  <StatCard icon={Flag} label="Függő bejelentések" value={pendingReportCount} color="text-[#7a1f2b]" />
                </div>
              </div>

              {/* Napi összefoglaló tegnaphoz viszonyítva */}
              <div>
                <SectionTitle>Ma történt</SectionTitle>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {([
                    ['Új felhasználó', daily.users, 'users'],
                    ['Új hirdetés', daily.listings, 'listings'],
                    ['Üzenet', daily.messages, 'stats'],
                    ['Oldalhiba összes előfordulás', daily.errors, 'siteerrors'],
                    ['Sikertelen regisztráció', daily.auth, 'authfailures'],
                    ['Bejelentés', daily.reports, 'reports'],
                    ['Gyanús tartalom jelzés', daily.risk, 'scam'],
                    ['Kérelem', daily.applications, 'producers'],
                  ] as [string, { today: number | null; yesterday: number | null } | undefined, Tab][]).map(([label, value, target]) => (
                    <button key={label} type="button" onClick={() => { setTab(target); setSearch(''); }}
                      className="piac-card rounded-2xl p-4 text-left hover:bg-[#f7f1e7] transition-colors min-h-[44px]">
                      <p className="text-xs text-[#6b5f52] font-medium">{label} ma</p>
                      <p className="mt-1 text-2xl font-bold tracking-tight text-[#7a1f2b]">{value?.today ?? '–'}</p>
                      <p className="mt-0.5 text-[11px] text-[#6b5f52]">{deltaLabel(value?.today ?? null, value?.yesterday ?? null)}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Növekedési grafikon valós adatokból */}
              <div className="piac-card rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SectionTitle>Növekedés: felhasználók és hirdetések</SectionTitle>
                  <div className="flex gap-1">
                    {(['daily', 'weekly'] as const).map((mode) => (
                      <button key={mode} type="button" onClick={() => setGrowthMode(mode)}
                        className={`min-h-[44px] rounded-xl px-3 py-1.5 text-xs font-semibold ${growthMode === mode ? 'bg-[#7a1f2b] text-white' : 'bg-[#f7f1e7] text-[#6b5f52]'}`}>
                        {mode === 'daily' ? 'Napi (14 nap)' : 'Heti (8 hét)'}
                      </button>
                    ))}
                  </div>
                </div>
                {(() => {
                  const series = growthSeries(growthDates.users, growthDates.listings, growthMode);
                  const max = Math.max(1, ...series.map((b) => Math.max(b.users, b.listings)));
                  const total = series.reduce((acc, b) => acc + b.users + b.listings, 0);
                  if (total === 0) return <p className="text-sm text-[#6b5f52]">Ebben az időszakban még nincs új felhasználó vagy hirdetés. A grafikon valós adatokból rajzolódik, amint érkezik tartalom.</p>;
                  return (
                    <div>
                      <div className="flex items-end gap-1 overflow-x-auto pb-1" role="img" aria-label="Növekedési grafikon felhasználók és hirdetések szerint">
                        {series.map((b) => (
                          <div key={b.label} className="flex min-w-[34px] flex-1 flex-col items-center gap-1">
                            <div className="flex h-28 items-end gap-0.5">
                              <div title={`Felhasználó: ${b.users}`} className="w-2.5 rounded-t bg-[#7a1f2b]" style={{ height: `${Math.max(3, (b.users / max) * 100)}%` }} />
                              <div title={`Hirdetés: ${b.listings}`} className="w-2.5 rounded-t bg-[#c9a86a]" style={{ height: `${Math.max(3, (b.listings / max) * 100)}%` }} />
                            </div>
                            <span className="text-[9px] text-[#6b5f52]">{b.label}</span>
                            <span className="text-[9px] font-semibold text-[#211d1a]">{b.users}/{b.listings}</span>
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] text-[#6b5f52]">Bordó: új felhasználó · Arany: új hirdetés · A számok felhasználó/hirdetés sorrendben.</p>
                    </div>
                  );
                })()}
              </div>

              {/* Automatikus eladói rangok (nem kézzel állítható) */}
              <div className="piac-card rounded-2xl p-5">
                <SectionTitle>PiacPro tag rangok (automatikus, eladások és értékelések alapján)</SectionTitle>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {RANK_LEVELS.map((rank) => {
                    const count = users.filter((u) => profileRole(u) !== 'owner' && resolveRank(u).level === rank.level).length;
                    const pct = users.length > 0 ? Math.round((count / users.length) * 100) : 0;
                    return (
                      <div key={rank.level} className={`rounded-xl border p-3 text-center ${rank.color} ${rank.bg} ${rank.border}`}>
                        <p className="text-lg font-bold">{count}</p>
                        <p className="mt-0.5 text-[10px] opacity-80">{rank.title}</p>
                        <p className="text-[10px] opacity-50">{pct}%</p>
                      </div>
                    );
                  })}
                </div>
                <p className="mt-3 text-[11px] text-[#6b5f52]">A rangot nem lehet kézzel állítani: sikeres eladások és értékelések alapján számolódik. A jogosultságot a szerepkör adja (Tulajdonos / Admin / Moderátor / Felhasználó).</p>
              </div>

              {/* Two column: banned + admins */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Banned users */}
                <div className="piac-card rounded-2xl p-5">
                  <SectionTitle>Tiltott felhasználók ({users.filter((u) => u.is_banned).length})</SectionTitle>
                  {users.filter((u) => u.is_banned).length === 0 ? (
                    <p className="text-[#6b5f52] text-sm">Nincs tiltott felhasználó</p>
                  ) : (
                    <div className="space-y-2">
                      {users.filter((u) => u.is_banned).map((u) => (
                        <div key={u.id} className="flex items-center justify-between piac-pill px-3 py-2 rounded-xl">
                          <div>
                            <p className="text-sm text-[#211d1a]">{u.full_name || u.username || u.id.slice(0, 8)}</p>
                            {u.username && <p className="text-[10px] text-[#6b5f52]">@{u.username}</p>}
                          </div>
                          <button onClick={() => banUser(u.id, false)} className="text-xs text-[#7a1f2b] hover:text-[#5f1620] transition-colors">Felold</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Admins — super admin only */}
                {isSuperAdmin && (
                  <div className="piac-card rounded-2xl p-5 border border-[#7a1f2b]/10">
                    <SectionTitle>Adminisztrátorok</SectionTitle>
                    {users.filter((u) => u.is_admin && !u.is_super_admin).length === 0 ? (
                      <p className="text-[#6b5f52] text-sm">Nincs más admin</p>
                    ) : (
                      <div className="space-y-2">
                        {users.filter((u) => u.is_admin && !u.is_super_admin).map((u) => (
                          <div key={u.id} className="flex items-center justify-between piac-pill px-3 py-2 rounded-xl">
                            <span className="text-sm text-[#211d1a]">{u.full_name || u.username || u.id.slice(0, 8)}</span>
                            <button onClick={() => setRole(u.id, 'user')} disabled={actionLoading === u.id}
                              className="text-xs text-[#7a1f2b] hover:text-[#5f1620] transition-colors flex items-center gap-1">
                              <ShieldOff className="w-3 h-3" />Elvesz
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="piac-card rounded-2xl p-5">
                  <SectionTitle>Helyi vállalkozással rendelkezők ({users.filter((u) => u.is_business_owner).length})</SectionTitle>
                  {users.filter((u) => u.is_business_owner).length === 0 ? (
                    <p className="text-[#6b5f52] text-sm">Még senki</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {users.filter((u) => u.is_business_owner).map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => selectTab('businesses')}
                          className="inline-flex min-h-[44px] items-center gap-2 piac-pill px-3 py-1.5 rounded-xl text-sm"
                        >
                          <Building2 className="w-3.5 h-3.5 text-[#7a1f2b]" />
                          <span className="text-[#211d1a]">{u.full_name || u.username || u.id.slice(0, 8)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="mt-3 text-xs leading-relaxed text-[#6b5f52]">
                    A jelző a vállalkozásprofil létrehozásakor áll be; önmagában nem ad
                    jogosultságot, ezért itt nem kapcsolható.
                  </p>
                </div>

                <div className="piac-card rounded-2xl p-5 border border-[#7a1f2b]/10">
                  <SectionTitle>AI-hirdetéssegítő hozzáférés ({users.filter((u) => u.ai_access).length})</SectionTitle>
                  {users.filter((u) => u.ai_access).length === 0 ? (
                    <p className="text-[#6b5f52] text-sm">Az AI kitöltés rangtól függő heti kerettel jár (Megbízható heti 1, Profi heti 10, Kiemelt/Partner heti 30, admin/tulajdonos korlátlan).</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {users.filter((u) => u.ai_access).map((u) => (
                        <div key={u.id} className="inline-flex items-center gap-2 piac-pill px-3 py-1.5 rounded-xl text-sm border border-[#7a1f2b]/15">
                          <Wifi className="w-3.5 h-3.5 text-[#7a1f2b]" />
                          <span className="text-[#211d1a]">{u.full_name || u.username || u.id.slice(0, 8)}</span>
                          <button
                            type="button"
                            aria-label={`AI-jog elvétele: ${u.full_name || u.username || u.id}`}
                            onClick={() => toggleAiAccess(u.id, false)}
                            disabled={actionLoading === u.id + '-ai'}
                            className="ml-1 flex min-h-[44px] min-w-[44px] items-center justify-center text-[#6b5f52] hover:text-[#5f1620] transition-colors disabled:opacity-50"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent registrations */}
              <div className="piac-card rounded-2xl p-5">
                <SectionTitle>Legutóbbi regisztrációk</SectionTitle>
                <div className="space-y-2">
                  {users.slice(0, 10).map((u) => (
                    <div key={u.id} className="flex items-center justify-between py-1.5 border-b border-[#e3d5bd] last:border-0">
                      <div>
                        <p className="text-sm text-[#211d1a]">{u.full_name || u.username || 'Névtelen'}</p>
                        {u.username && <p className="text-[10px] text-[#6b5f52]">@{u.username}</p>}
                      </div>
                      <span className="text-[10px] text-[#6b5f52]">{formatRelativeTime(u.created_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── USERS TAB ─────────────────────────────────────────────────── */}
          {tab === 'users' && (
            <div className="space-y-4">
              {!usersInternalKnown && (
                <div role="alert" className="rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">
                  A felhasználólista belső mezői (szerepkör, tiltás, admin jog) most nem olvashatók — az admin lista RPC hibázott. A szerepkör- és tiltásvezérlők ezért le vannak tiltva; a lent látható állapot nem tekinthető valósnak. Ellenőrizni kell a Supabase jogosultságokat / javító SQL-t, majd frissíteni.
                </div>
              )}
              {/* Search */}
              <div className="piac-card rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Keresés neve vagy felhasználóneve alapján…"
                  className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredUsers.length} fő</span>
              </div>

              {users.some((u) => u.created_at && new Date(u.created_at).toDateString() === new Date().toDateString()) && (
                <div className="piac-card rounded-2xl p-4">
                  <SectionTitle>Mai új regisztrációk</SectionTitle>
                  <p className="mb-2 text-xs text-[#6b5f52]">„Láttam” jelölés után a tétel kikerül a fejléc-jelvényből.</p>
                  <ul className="divide-y divide-[#e3d5bd]">
                    {users.filter((u) => u.created_at && new Date(u.created_at).toDateString() === new Date().toDateString()).map((u) => (
                      <li key={u.id} className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span><strong>{u.full_name || u.username || 'Névtelen'}</strong>{u.username ? ` (@${u.username})` : ''} · {new Date(u.created_at).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' })}</span>
                        {seenButton('registration', u.id)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {filteredUsers.length === 0 && (
                <div className="piac-card rounded-2xl p-8 text-center" role="status">
                  <p className="text-sm font-semibold text-[#211d1a]">Nincs találat{search ? ` erre: „${search}”` : ''}.</p>
                  <p className="mt-1 text-xs text-[#6b5f52]">A keresés a betöltött felhasználók között keres név, felhasználónév, e-mail, telefon, település és azonosító alapján.</p>
                  {search && (
                    <button type="button" onClick={() => setSearch('')} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white">Keresés törlése</button>
                  )}
                </div>
              )}

              {/* Banned users section */}
              {filteredUsers.some((u) => u.is_banned) && (
                <div className="piac-card rounded-2xl overflow-hidden border border-[#7a1f2b]/10">
                  <div className="px-4 py-3 border-b border-[#e3d5bd] flex items-center gap-2">
                    <Ban className="w-4 h-4 text-[#7a1f2b]" />
                    <SectionTitle>Tiltott felhasználók</SectionTitle>
                  </div>
                  <div className="divide-y divide-[#e3d5bd]">
                    {filteredUsers.filter((u) => u.is_banned).map((u) => (
                      <UserRow key={u.id} u={u} currentUserId={user!.id} isSuperAdmin={isSuperAdmin} actionLoading={actionLoading}
                        onBan={banUser} onVerify={setVerified} onRole={setRole} onAiAccess={toggleAiAccess} navigate={navigate} internalKnown={usersInternalKnown} />
                    ))}
                  </div>
                </div>
              )}

              {/* Normal users */}
              <div className="piac-card rounded-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#e3d5bd] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#6b5f52]" />
                  <SectionTitle>Összes felhasználó</SectionTitle>
                </div>
                <div className="divide-y divide-[#e3d5bd]">
                  {filteredUsers.filter((u) => !u.is_banned).map((u) => (
                    <UserRow key={u.id} u={u} currentUserId={user!.id} isSuperAdmin={isSuperAdmin} actionLoading={actionLoading}
                      onBan={banUser} onVerify={setVerified} onRole={setRole} onAiAccess={toggleAiAccess} navigate={navigate} internalKnown={usersInternalKnown} />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── LISTINGS TAB ──────────────────────────────────────────────── */}
          {tab === 'listings' && (
            <div className="space-y-4">
              <div className="piac-card rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Hirdetés keresése…"
                  className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredListings.length} db</span>
              </div>
              <div className="piac-card rounded-2xl overflow-hidden">
                <div className="piac-table-scroll">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                        <th className="text-left px-4 py-3">Cím</th>
                        <th className="text-left px-4 py-3">Eladó</th>
                        <th className="text-left px-4 py-3">Ár</th>
                        <th className="text-left px-4 py-3">Állapot</th>
                        <th className="text-right px-4 py-3">Műveletek</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredListings.map((l) => (
                        <tr key={l.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#211d1a] text-xs truncate max-w-[200px]">{l.title}</p>
                            <p className="text-[10px] text-[#6b5f52]">{formatRelativeTime(l.created_at)}</p>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{l.seller?.full_name || l.seller?.username || '—'}</td>
                          <td className="px-4 py-3 text-[#7a1f2b] font-semibold text-xs">{formatPrice(l.price)}</td>
                          <td className="px-4 py-3">
                            <span className={`text-[10px] px-2 py-0.5 rounded-lg border ${
                              l.status === 'active' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
                              l.status === 'sold' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
                              'bg-[#f7f1e7] border-[#e3d5bd] text-[#6b5f52]'
                            }`}>{{ active: 'Aktív', sold: 'Eladva', ended: 'Lezárult', deleted: 'Törölve' }[l.status] ?? translateStatus(l.status)}</span>
                            <p className="mt-1 text-[10px] text-[#6b5f52]">{{ pending: 'Ellenőrzésre vár', active: 'Jóváhagyva', rejected: 'Elutasítva', hidden: 'Elrejtve' }[l.moderation_status ?? 'active'] ?? l.moderation_status} · Kockázat: {assessListingRisk({ title: l.title, description: l.description, price: l.price, listingType: l.listing_type, imageCount: l.images?.length ?? 0 }).score}/100</p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button aria-label="Megnyitás" onClick={() => navigate(`/listing/${l.id}`)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Eye className="w-3.5 h-3.5" /></button>
                              {isAdmin && <button aria-label={l.is_featured ? 'Kiemelés levétele' : 'Kiemelés 7 napra'} title={l.is_featured ? 'Kiemelés levétele' : 'Kiemelés 7 napra'} onClick={() => toggleListingFeatured(l)} disabled={actionLoading === l.id} className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg disabled:opacity-50 ${l.is_featured ? 'text-[#7a1f2b]' : 'text-[#6b5f52] hover:text-[#7a1f2b]'}`}><Star className={`w-3.5 h-3.5 ${l.is_featured ? 'fill-[#7a1f2b]' : ''}`} /></button>}
                              {l.moderation_status === 'pending' && <button aria-label="Jóváhagyás" title="Jóváhagyás" onClick={() => moderateListing(l.id, 'active')} disabled={actionLoading === l.id} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] disabled:opacity-50"><CheckCircle className="w-3.5 h-3.5" /></button>}
                              {l.moderation_status !== 'rejected' && <button aria-label="Elutasítás" title="Elutasítás" onClick={() => moderateListing(l.id, 'rejected')} disabled={actionLoading === l.id} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] disabled:opacity-50"><XCircle className="w-3.5 h-3.5" /></button>}
                              <button aria-label="Eladó tiltása" title="Eladó tiltása" onClick={() => banUser(l.seller_id, true)} disabled={actionLoading === l.seller_id} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] disabled:opacity-50"><Ban className="w-3.5 h-3.5" /></button>
                              <button aria-label="Törlés" onClick={() => deleteListing(l.id)} disabled={actionLoading === l.id}
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredListings.length === 0 && (
                        <tr><td colSpan={5} className="px-4 py-10 text-center text-[#6b5f52] text-sm">Nincs megjeleníthető hirdetés</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── REPORTS TAB ───────────────────────────────────────────────── */}
          {tab === 'reports' && (
            <div className="space-y-4">
              {/* Pending */}
              {pendingReports.length > 0 && (
                <div>
                  <SectionTitle>Függő bejelentések ({pendingReportCount})</SectionTitle>
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-[#f7f1e7] p-3">
                    <span className="text-xs font-semibold text-[#6b5f52]">Kijelölve: {selectedReports.size} · Tömeges művelet csak kijelölt, átnézett elemekre</span>
                    <button type="button" disabled={selectedReports.size === 0} onClick={() => bulkResolveReports('resolved')} className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Kijelöltek lezárása</button>
                    <button type="button" disabled={selectedReports.size === 0} onClick={() => bulkResolveReports('dismissed')} className="min-h-[44px] rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[#7a1f2b] disabled:opacity-50">Kijelöltek elutasítása</button>
                    {selectedReports.size > 0 && <button type="button" onClick={() => setSelectedReports(new Set())} className="min-h-[44px] px-2 text-xs text-[#6b5f52]">Kijelölés törlése</button>}
                  </div>
                  <div className="space-y-2">
                    {pendingReports.map((report) => (
                      <div key={report.id} className="flex items-start gap-2">
                        <label className="flex min-h-[44px] min-w-[44px] items-center justify-center" aria-label="Bejelentés kijelölése tömeges művelethez">
                          <input type="checkbox" className="h-5 w-5 accent-[#7a1f2b]" checked={selectedReports.has(report.id)}
                            onChange={() => setSelectedReports((prev) => toggleSelection(prev, report.id))} />
                        </label>
                        <div className="min-w-0 flex-1">
                          <ReportCard report={report} actionLoading={actionLoading} onResolve={resolveReport} onBan={isAdmin && reportsInternalKnown ? banUser : undefined} onDeleteListing={isAdmin ? deleteListing : undefined} onModerateListing={moderateListing} navigate={navigate} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Resolved */}
              {closedReports.length > 0 && (
                <div>
                  <SectionTitle>Lezárt bejelentések</SectionTitle>
                  <div className="space-y-2">
                    {closedReports.map((report) => (
                      <ReportCard key={report.id} report={report} actionLoading={actionLoading} onResolve={resolveReport} onBan={isAdmin && reportsInternalKnown ? banUser : undefined} onDeleteListing={isAdmin ? deleteListing : undefined} onModerateListing={moderateListing} navigate={navigate} />
                    ))}
                  </div>
                </div>
              )}

              {reports.length === 0 && (
                <div className="piac-card rounded-2xl p-12 text-center">
                  <Flag className="w-10 h-10 text-[#6b5f52] mx-auto mb-3" />
                  <p className="text-[#6b5f52]">Nincs bejelentés</p>
                </div>
              )}
            </div>
          )}

          {/* ── AUCTIONS TAB ──────────────────────────────────────────────── */}
          {tab === 'auctions' && (
            <div className="space-y-4">
              <div className="piac-card rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Aukció keresése…"
                  className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredAuctions.length} db</span>
              </div>
              <div className="piac-card rounded-2xl overflow-hidden">
                <div className="piac-table-scroll">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                        <th className="text-left px-4 py-3">Hirdetés</th>
                        <th className="text-left px-4 py-3">Eladó</th>
                        <th className="text-left px-4 py-3">Jelenlegi ár</th>
                        <th className="text-left px-4 py-3">Licitek száma</th>
                        <th className="text-left px-4 py-3">Állapot</th>
                        <th className="text-left px-4 py-3">Nyertes / átvétel</th>
                        <th className="text-left px-4 py-3">Lejár</th>
                        <th className="text-right px-4 py-3">Műveletek</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAuctions.map((a) => (
                        <tr key={a.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#211d1a] text-xs truncate max-w-[180px]">{a.listing?.title ?? '—'}</p>
                            <p className="text-[10px] text-[#6b5f52]">{formatRelativeTime(a.created_at)}</p>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">
                            {(a.listing as AuctionAdmin['listing'] & { seller?: Pick<Profile,'username'|'full_name'|'id'> })?.seller?.full_name ||
                             (a.listing as AuctionAdmin['listing'] & { seller?: Pick<Profile,'username'|'full_name'|'id'> })?.seller?.username || '—'}
                          </td>
                          <td className="px-4 py-3 text-[#7a1f2b] font-semibold text-xs">{formatPrice(a.current_price)}</td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{a.bid_count}</td>
                          <td className="px-4 py-3">
                            <span className={`text-[10px] px-2 py-0.5 rounded-lg border ${
                              a.status === 'active' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
                              a.status === 'sold' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
                              'bg-[#f7f1e7] border-[#e3d5bd] text-[#6b5f52]'
                            }`}>{{ active: 'Aktív', sold: 'Eladva', ended: 'Lezárult', cancelled: 'Törölve' }[a.status] ?? translateStatus(a.status)}</span>{a.listing?.moderation_status && a.listing.moderation_status !== 'active' && <p className="mt-1 text-[10px] font-bold text-[#8a5a00]">Hirdetés: ellenőrzés alatt</p>}
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">
                            {a.winner_name ? (
                              <>
                                <p className="font-semibold text-[#211d1a]">{a.winner_name}</p>
                                <p>{({ awaiting_pickup: 'Átvételre vár', handed_over: 'Átadva', not_collected: 'Nem vette át', not_applicable: '—' } as Record<string, string>)[a.fulfillment_status || 'not_applicable']}</p>
                              </>
                            ) : a.has_reserve && !a.reserve_met ? 'Minimálár nincs elérve' : '—'}
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{a.ends_at ? new Date(a.ends_at).toLocaleDateString('hu-HU') : '—'}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {a.listing?.moderation_status === 'pending' && <button aria-label="Aukció jóváhagyása" title="Aukció jóváhagyása" onClick={() => moderateListing(a.listing_id, 'active')} disabled={actionLoading === a.listing_id} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] disabled:opacity-50"><CheckCircle className="w-3.5 h-3.5" /></button>}
                              {a.listing?.moderation_status === 'pending' && <button aria-label="Aukció elutasítása" title="Aukció elutasítása" onClick={() => moderateListing(a.listing_id, 'rejected')} disabled={actionLoading === a.listing_id} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] disabled:opacity-50"><XCircle className="w-3.5 h-3.5" /></button>}
                              {a.listing?.id && (
                                <button aria-label="Megnyitás" onClick={() => navigate(`/auction/${a.listing!.id}`)}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button aria-label="Törlés" onClick={() => deleteAuction(a.id, a.listing_id)} disabled={actionLoading === a.id}
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredAuctions.length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-10 text-center text-[#6b5f52] text-sm">Nincs megjeleníthető licithirdetés</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── JOBS TAB ──────────────────────────────────────────────────── */}
          {tab === 'jobs' && (
            <div className="space-y-4">
              <div className="piac-card rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Állás keresése…"
                  className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredJobs.length} db</span>
              </div>
              <div className="piac-card rounded-2xl overflow-hidden">
                <div className="piac-table-scroll">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                        <th className="text-left px-4 py-3">Pozíció / Cég</th>
                        <th className="text-left px-4 py-3">Hirdető</th>
                        <th className="text-left px-4 py-3">Kategória</th>
                        <th className="text-left px-4 py-3">Helyszín</th>
                        <th className="text-left px-4 py-3">Állapot</th>
                        <th className="text-left px-4 py-3">Feladva</th>
                        <th className="text-right px-4 py-3">Műveletek</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredJobs.map((j) => (
                        <tr key={j.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#211d1a] text-xs truncate max-w-[180px]">{j.title}</p>
                            <div className="flex items-center gap-1 mt-0.5">
                              <Building2 className="w-2.5 h-2.5 text-[#6b5f52]" />
                              <p className="text-[10px] text-[#6b5f52] truncate max-w-[160px]">{j.company || '—'}</p>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{j.poster?.full_name || j.poster?.username || '—'}</td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{j.category || '—'}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1 text-[#6b5f52] text-xs">
                              {j.remote ? <Wifi className="w-3 h-3 text-[#7a1f2b]" /> : <MapPin className="w-3 h-3" />}
                              <span className="truncate max-w-[100px]">{j.remote ? 'Távmunka' : (j.location || '—')}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className={`text-[10px] px-2 py-0.5 rounded-lg border ${
                              j.status === 'active' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
                              j.status === 'closed' ? 'bg-[#f7f1e7] border-[#e3d5bd] text-[#6b5f52]' :
                              'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]'
                            }`}>{j.moderation_status === 'pending' ? 'Ellenőrzésre vár' : j.moderation_status === 'rejected' ? 'Elutasítva' : j.moderation_status === 'hidden' ? 'Elrejtve' : ({ active: 'Aktív', closed: 'Lezárva', deleted: 'Törölve', expired: 'Lejárt' } as Record<string, string>)[j.status] ?? translateStatus(j.status)}</span>
                            {j.moderation_status && j.moderation_status !== 'active' && <p className="mt-1 text-[10px] text-[#6b5f52]">Státusz: {translateStatus(j.status)}</p>}
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{formatRelativeTime(j.created_at)}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" aria-label="Álláshirdetés megnyitása" onClick={() => navigate(`/jobs/${j.id}`)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Eye className="w-3.5 h-3.5" /></button>
                              <button type="button" aria-label="Álláshirdetés törlése" onClick={() => deleteJob(j.id)} disabled={actionLoading === j.id}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredJobs.length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-10 text-center text-[#6b5f52] text-sm">Nincs megjeleníthető álláshirdetés</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── SEEKERS TAB ───────────────────────────────────────────────── */}
          {tab === 'seekers' && (
            <div className="space-y-4">
              <div className="piac-card rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Munkakereső keresése…"
                  className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredSeekers.length} db</span>
              </div>
              <div className="piac-card rounded-2xl overflow-hidden">
                <div className="piac-table-scroll">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                        <th className="text-left px-4 py-3">Munkakör</th>
                        <th className="text-left px-4 py-3">Felhasználó</th>
                        <th className="text-left px-4 py-3">Kategória</th>
                        <th className="text-left px-4 py-3">Helyszín</th>
                        <th className="text-left px-4 py-3">Tapasztalat</th>
                        <th className="text-left px-4 py-3">Feladva</th>
                        <th className="text-right px-4 py-3">Műveletek</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredSeekers.map((s) => (
                        <tr key={s.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#211d1a] text-xs truncate max-w-[180px]">{s.title}</p>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{s.user?.full_name || s.user?.username || '—'}</td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs truncate max-w-[120px]">{s.category}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1 text-[#6b5f52] text-xs">
                              {s.remote ? <Wifi className="w-3 h-3 text-[#7a1f2b]" /> : <MapPin className="w-3 h-3" />}
                              <span className="truncate max-w-[100px]">{s.remote ? 'Távmunka' : (s.location || '—')}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{s.experience || '—'}</td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{formatRelativeTime(s.created_at)}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" aria-label="Álláskereső hirdetés megnyitása" onClick={() => navigate(`/jobs/seeker/${s.id}`)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Eye className="w-3.5 h-3.5" /></button>
                              <button type="button" aria-label="Álláskereső hirdetés törlése" onClick={() => deleteSeeker(s.id)} disabled={actionLoading === s.id}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {filteredSeekers.length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-10 text-center text-[#6b5f52] text-sm">Nincs megjeleníthető álláskereső hirdetés</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── SCAM TAB ──────────────────────────────────────────────────── */}
          {tab === 'scam' && <ScamTab reports={reports} isAdmin={isAdmin} actionLoading={actionLoading} onModerate={moderateListing} onDelete={deleteListing} onBan={banUser} />}

          {/* ── PRODUCERS TAB ─────────────────────────────────────────────── */}
          {tab === 'producers' && (
            <div className="space-y-6">
              {/* Kérelmek */}
              <div className="space-y-3">
                <h2 className="font-bold text-[#211d1a] flex items-center gap-2">
                  <Leaf className="w-5 h-5 text-[#7a1f2b]" /> Termelői kérelmek
                  {producerApps.filter(a => a.status === 'pending').length > 0 && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#7a1f2b]/20 text-[#7a1f2b] font-semibold">
                      {producerApps.filter(a => a.status === 'pending').length} függőben
                    </span>
                  )}
                </h2>
                {approvedWithoutProfile.length > 0 && (
                  <p role="status" className="text-xs text-[#6b5f52]">
                    {approvedWithoutProfile.length} jóváhagyott kérelemhez még nem jött létre termelői profil — ők a /producers/apply oldalon tudják létrehozni, addig nem számítanak aktív termelőnek.
                  </p>
                )}
                {producerApps.length === 0 ? (
                  <div className="piac-card rounded-2xl p-8 text-center text-[#6b5f52]">Nincsenek termelői kérelmek.</div>
                ) : (
                  <div className="space-y-2">
                    {producerApps.map((app) => (
                      <div key={app.id} className="piac-card rounded-2xl p-4 flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-medium text-[#211d1a] text-sm">
                              {app.profile?.full_name || app.profile?.username || 'Felhasználó'}
                            </p>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                              app.status === 'pending' ? 'bg-[#7a1f2b]/20 text-[#7a1f2b]' :
                              app.status === 'approved' ? 'bg-[#7a1f2b]/20 text-[#7a1f2b]' :
                              'bg-[#7a1f2b]/20 text-[#7a1f2b]'
                            }`}>
                              {app.status === 'pending' ? 'Függőben' : app.status === 'approved' ? 'Jóváhagyva' : 'Elutasítva'}
                            </span>
                          </div>
                          {app.status === 'approved' && (
                            <p className="text-xs text-[#6b5f52] mt-1">
                              {producerProfileUserIds.has(app.user_id)
                                ? 'Termelői profil létrehozva — aktív termelő.'
                                : 'Termelői profil még nincs létrehozva — a jóváhagyás csak jogosultság, a felhasználónak a /producers/apply oldalon kell létrehoznia.'}
                            </p>
                          )}
                          {app.message && <p className="text-xs text-[#6b5f52] mt-1 leading-relaxed">{app.message}</p>}
                          <p className="text-xs text-[#6b5f52] mt-1">{new Date(app.created_at).toLocaleDateString('hu-HU')}</p>
                        </div>
                        {app.status === 'pending' && (
                          <div className="flex gap-2 flex-shrink-0">
                            <button
                              onClick={() => approveProducerApp(app.id, app.user_id, true)}
                              disabled={actionLoading === app.id}
                              className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 text-[#7a1f2b] border border-[#7a1f2b]/25 text-xs font-medium hover:scale-105 transition-all disabled:opacity-50"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Jóváhagyás
                            </button>
                            <button
                              onClick={() => approveProducerApp(app.id, app.user_id, false)}
                              disabled={actionLoading === app.id}
                              className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 text-[#7a1f2b] border border-[#7a1f2b]/25 text-xs font-medium hover:scale-105 transition-all disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Elutasítás
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Termelői profilok */}
              <div className="space-y-3">
                <h2 className="font-bold text-[#211d1a] flex items-center gap-2">
                  <Leaf className="w-5 h-5 text-[#7a1f2b]" /> Termelői profilok
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#e3d5bd] text-[#6b5f52] font-semibold">{producers.length} db</span>
                </h2>
                {producers.length === 0 ? (
                  <div className="piac-card rounded-2xl p-8 text-center text-[#6b5f52]">Még nincs létrehozott termelői profil. A jóváhagyott kérelem csak jogosultságot ad, a termelőnek külön létre kell hoznia profilját.</div>
                ) : (
                  <div className="piac-card rounded-2xl piac-table-scroll">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                          <th className="text-left px-4 py-3">Termelő neve</th>
                          <th className="text-left px-4 py-3">Felhasználó</th>
                          <th className="text-left px-4 py-3">Helyszín</th>
                          <th className="text-left px-4 py-3">Státusz</th>
                          <th className="text-left px-4 py-3">Regisztrált</th>
                          <th className="text-right px-4 py-3">Műveletek</th>
                        </tr>
                      </thead>
                      <tbody>
                        {producers.map((p) => (
                          <tr key={p.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                            <td className="px-4 py-3">
                              <p className="font-medium text-[#211d1a] text-xs truncate max-w-[160px]">{p.name}</p>
                            </td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs">{p.profile?.full_name || p.profile?.username || '—'}</td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs truncate max-w-[120px]">{p.location || '—'}</td>
                            <td className="px-4 py-3">
                              {p.is_active === false
                                ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#211d1a] text-white font-semibold">Jog visszavonva · nyilvánosan rejtett</span>
                                : p.is_verified
                                  ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#7a1f2b]/20 text-[#7a1f2b] font-semibold">Aktív · admin által jóváhagyott</span>
                                  : <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#e3d5bd] text-[#6b5f52] font-semibold">Aktív</span>
                              }
                            </td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs">{formatRelativeTime(p.created_at)}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => revokeProducerRights(p.id, p.user_id)}
                                  disabled={!!actionLoading}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50"
                                  title="Jog visszavonása (profil és termékek azonnal rejtve)" aria-label={`Jog visszavonása: ${p.name}`}
                                >
                                  <ShieldOff className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => deleteProducer(p.id, p.user_id)}
                                  disabled={!!actionLoading}
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50"
                                  title="Termelő törlése (profil, termékek és képek törlése; rendelés anonimizálva marad)" aria-label={`Termelő törlése: ${p.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
          {/* ── MODERATION TAB ───────────────────────────────────────────── */}
          {tab === 'moderation' && (
            <div className="space-y-6">
              {/* Pending listings (automatikus figyelő) */}
              <div>
                <h3 className="text-sm font-bold text-[#211d1a] mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#7a1f2b]" />
                  Ellenőrzésre váró hirdetések
                  {pendingListings.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#7a1f2b]/15 text-[#7a1f2b] text-xs font-bold border border-[#7a1f2b]/20">{pendingListings.length}</span>
                  )}
                </h3>
                {pendingListings.length === 0 ? (
                  <div className="piac-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">Nincs ellenőrzésre váró hirdetés</div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#f7f1e7] p-3">
                      <span className="text-xs font-semibold text-[#6b5f52]">Kijelölve: {selectedPending.size} · Tömeges elbírálás csak kijelölt, átnézett elemekre, törlés nélkül</span>
                      <button type="button" disabled={selectedPending.size === 0} onClick={() => bulkModeratePending('active')} className="min-h-[44px] rounded-xl bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">Kijelöltek jóváhagyása</button>
                      <button type="button" disabled={selectedPending.size === 0} onClick={() => bulkModeratePending('rejected')} className="min-h-[44px] rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-[#7a1f2b] disabled:opacity-50">Kijelöltek elutasítása</button>
                      {selectedPending.size > 0 && <button type="button" onClick={() => setSelectedPending(new Set())} className="min-h-[44px] px-2 text-xs text-[#6b5f52]">Kijelölés törlése</button>}
                    </div>
                    {pendingListings.map((l) => {
                      const risk = assessListingRisk({ title: l.title, description: l.description, price: l.price, listingType: l.listing_type, imageCount: l.images?.length ?? 0, accountCreatedAt: l.seller?.created_at, accountVerified: l.seller?.verified, accountTotalSales: l.seller?.total_sales, accountTotalReviews: l.seller?.total_reviews });
                      return (
                        <div key={l.id} className="piac-bubble rounded-2xl p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <label className="flex min-h-[44px] min-w-[44px] items-center justify-center" aria-label="Hirdetés kijelölése tömeges művelethez">
                              <input type="checkbox" className="h-5 w-5 accent-[#7a1f2b]" checked={selectedPending.has(l.id)}
                                onChange={() => setSelectedPending((prev) => toggleSelection(prev, l.id))} />
                            </label>
                            <div className="flex-1 min-w-[220px]">
                              <p className="font-semibold text-[#211d1a] text-sm">{l.title}</p>
                              <p className="text-xs text-[#6b5f52] mt-0.5">{l.seller?.full_name || l.seller?.username || '—'} · {formatPrice(l.price)} · {formatRelativeTime(l.created_at)} · Kockázat: {risk.score}/100</p>
                              <p className="text-xs text-[#6b5f52] mt-1 line-clamp-2">{l.description}</p>
                              <div className="flex flex-wrap gap-1 mt-2">
                                {risk.reasons.map((r) => <span key={r.code} className="px-1.5 py-0.5 bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 rounded-md text-[10px] text-[#7a1f2b] font-medium">{r.label}</span>)}
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              <button onClick={() => navigate(`/listing/${l.id}`)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#6b5f52]">Megnyitás</button>
                              <button disabled={actionLoading === l.id} onClick={() => moderateListing(l.id, 'active')} className="min-h-[44px] px-2.5 rounded-lg bg-[#7a1f2b] text-white text-xs font-bold disabled:opacity-50">Jóváhagy</button>
                              <button disabled={actionLoading === l.id} onClick={() => moderateListing(l.id, 'rejected')} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Elutasít</button>
                              {isAdmin && <button disabled={actionLoading === l.id} onClick={() => deleteListing(l.id)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Törlés</button>}
                              {isAdmin && pendingInternalKnown && <button disabled={actionLoading === l.seller_id} onClick={() => banUser(l.seller_id, !l.seller?.is_banned)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">{l.seller?.is_banned ? 'Tiltás feloldása' : 'Eladó tiltása'}</button>}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              {/* Sürgős segítség kérelmek */ }
              <div>
                <h3 className="text-sm font-bold text-[#211d1a] mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#7a1f2b]" />
                  Sürgős segítség kérelmek
                  {pendingUrgency.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#7a1f2b]/15 text-[#7a1f2b] text-xs font-bold border border-[#7a1f2b]/20">{pendingUrgency.length}</span>
                  )}
                </h3>
                {pendingUrgency.length === 0 ? (
                  <div className="piac-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">Nincs elbírálásra váró sürgősségi kérelem</div>
                ) : (
                  <div className="space-y-3">
                    {pendingUrgency.map((l) => (
                      <div key={l.id} className="piac-bubble rounded-2xl p-4 flex flex-wrap items-start gap-4">
                        <div className="flex-1 min-w-[220px]">
                          <p className="font-semibold text-[#211d1a] text-sm">{l.title}</p>
                          <p className="text-xs text-[#6b5f52] mt-0.5">{l.seller?.full_name || l.seller?.username || '—'} · {l.settlement || l.location} · {formatRelativeTime(l.created_at)}</p>
                          <p className="text-xs text-[#6b5f52] mt-1 line-clamp-2">{l.description}</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button onClick={() => navigate(`/listing/${l.id}`)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#6b5f52]">Megnyitás</button>
                          <button disabled={actionLoading === l.id} onClick={() => moderateHelpUrgency(l.id, true)} className="min-h-[44px] px-2.5 rounded-lg bg-[#7a1f2b] text-white text-xs font-bold disabled:opacity-50">Sürgősnek jóváhagy</button>
                          <button disabled={actionLoading === l.id} onClick={() => moderateHelpUrgency(l.id, false)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Elutasít</button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Pending jobs */}
              <div>
                <h3 className="text-sm font-bold text-[#211d1a] mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#7a1f2b]" />
                  Jóváhagyásra váró állások
                  {pendingJobs.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#7a1f2b]/15 text-[#7a1f2b] text-xs font-bold border border-[#7a1f2b]/20">
                      {pendingJobs.length}
                    </span>
                  )}
                </h3>
                {pendingJobs.length === 0 ? (
                  <div className="piac-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">
                    Nincs jóváhagyásra váró állás
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingJobs.map((j) => (
                      <div key={j.id} className="piac-bubble rounded-2xl p-4 flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[#211d1a] text-sm">{j.title}</p>
                          <p className="text-xs text-[#6b5f52] mt-0.5">{j.company} — {j.location}</p>
                          <p className="text-xs text-[#6b5f52] mt-1 line-clamp-2">{j.description}</p>
                          {suspiciousJobReasons(`${j.title} ${j.company} ${j.description}`).length > 0 && (
                            <p className="text-xs font-semibold text-amber-800 mt-1">
                              Gyanús jel: {suspiciousJobReasons(`${j.title} ${j.company} ${j.description}`).join(', ')} — csaló állás gyanúja, alaposan nézd át jóváhagyás előtt.
                            </p>
                          )}
                          <div className="flex items-center gap-3 mt-2 text-xs text-[#6b5f52]">
                            <span>Feladó: <strong className="text-[#6b5f52]">{j.poster?.full_name || j.poster?.username}</strong></span>
                            <span>Megbízhatósági szint: <strong className="text-[#6b5f52]">{j.poster?.trust_level ?? 1}</strong></span>
                          </div>
                        </div>
                        <div className="flex gap-2 flex-shrink-0">
                          <button onClick={() => navigate(`/jobs/${j.id}`)} className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl border border-[#e3d5bd] text-xs font-semibold">Megnyitás</button>
                          <button
                            onClick={() => moderateJob(j.id, 'active')}
                            disabled={actionLoading === j.id}
                            className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />Jóváhagy
                          </button>
                          <button
                            onClick={() => moderateJob(j.id, 'rejected')}
                            disabled={actionLoading === j.id}
                            className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />Elutasít
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Pending seeker ads */}
              <div>
                <h3 className="text-sm font-bold text-[#211d1a] mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#7a1f2b]" />
                  Jóváhagyásra váró álláskereső hirdetések
                  {pendingSeekers.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#7a1f2b]/15 text-[#7a1f2b] text-xs font-bold border border-[#7a1f2b]/20">
                      {pendingSeekers.length}
                    </span>
                  )}
                </h3>
                {pendingSeekers.length === 0 ? (
                  <div className="piac-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">
                    Nincs jóváhagyásra váró álláskereső hirdetés
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingSeekers.map((s) => (
                      <div key={s.id} className="piac-bubble rounded-2xl p-4 flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[#211d1a] text-sm">{s.title}</p>
                          <p className="text-xs text-[#6b5f52] mt-0.5">{s.location} — {s.category}</p>
                          <p className="text-xs text-[#6b5f52] mt-1 line-clamp-2">{s.description}</p>
                          <div className="flex items-center gap-3 mt-2 text-xs text-[#6b5f52]">
                            <span>Feladó: <strong className="text-[#6b5f52]">{s.user?.full_name || s.user?.username}</strong></span>
                            <span>Megbízhatósági szint: <strong className="text-[#6b5f52]">{s.user?.trust_level ?? 1}</strong></span>
                          </div>
                        </div>
                        <div className="flex gap-2 flex-shrink-0">
                          <button onClick={() => navigate(`/jobs/seeker/${s.id}`)} className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl border border-[#e3d5bd] text-xs font-semibold">Megnyitás</button>
                          <button
                            onClick={() => moderateSeekerAd(s.id, 'active')}
                            disabled={actionLoading === s.id}
                            className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />Jóváhagy
                          </button>
                          <button
                            onClick={() => moderateSeekerAd(s.id, 'rejected')}
                            disabled={actionLoading === s.id}
                            className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />Elutasít
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── BUG REPORTS TAB ───────────────────────────────────────────── */}
          {tab === 'bugreports' && (
            <div className="space-y-4">
              {/* Filter bar */}
              <div className="piac-card rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Keresés cím alapján…"
                  className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{pendingBugCount} függő · {totalBugCount} db összesen</span>
              </div>

              {/* Open reports */}
              {['open', 'in_progress', 'resolved', 'closed', 'duplicate'].map((status) => {
                const items = bugReports.filter((r) =>
                  r.status === status &&
                  (!search || r.title.toLowerCase().includes(search.toLowerCase()) || r.description?.toLowerCase().includes(search.toLowerCase()))
                );
                if (items.length === 0) return null;

                const statusMeta: Record<string, { label: string; color: string; dot: string }> = {
                  open:        { label: 'Nyitott',      color: 'text-[#7a1f2b]', dot: 'bg-[#7a1f2b]' },
                  in_progress: { label: 'Folyamatban',  color: 'text-[#7a1f2b]',   dot: 'bg-[#7a1f2b]' },
                  resolved:    { label: 'Megoldva',     color: 'text-[#7a1f2b]', dot: 'bg-[#7a1f2b]' },
                  closed:      { label: 'Lezárva',      color: 'text-[#6b5f52]',  dot: 'bg-[#6b5f52]' },
                  duplicate:   { label: 'Duplikált',    color: 'text-[#6b5f52]',  dot: 'bg-[#6b5f52]' },
                };
                const sm = statusMeta[status];

                return (
                  <div key={status}>
                    <div className="flex items-center gap-2 mb-2">
                      <span className={`w-2 h-2 rounded-full ${sm.dot}`} />
                      <h3 className={`text-xs font-semibold uppercase tracking-wider ${sm.color}`}>{sm.label} ({items.length})</h3>
                    </div>
                    <div className="space-y-2">
                      {items.map((r) => (
                        <BugReportAdminCard
                          key={r.id}
                          report={r}
                          actionLoading={actionLoading}
                          onUpdate={updateBugReport}
                          onDelete={deleteBugReport}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}

              {feedbackBugs
                .filter((f) => !search || f.message.toLowerCase().includes(search.toLowerCase()) || (f.title || '').toLowerCase().includes(search.toLowerCase()))
                .map((f) => (
                  <div key={`feedback-bug-${f.id}`} className="piac-card rounded-2xl p-4 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full bg-[#7a1f2b]/10 px-2 py-1 font-bold text-[#7a1f2b]">Hiba</span>
                      <span className="text-[#6b5f52]">{formatRelativeTime(f.created_at)}{(f.page_url || f.page_path) ? ` • ${f.page_url || f.page_path}` : ''}</span>
                    </div>
                    <p className="text-sm text-[#211d1a]">{f.message}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {[['new','Új'],['reviewed','Láttam'],['planned','Tervezve'],['done','Megvalósult'],['rejected','Elutasítva']].map(([value,label]) => (
                        <button key={value} type="button" aria-pressed={f.status === value} onClick={() => setFeedbackStatus(f.id, value)} className={f.status === value ? 'inline-flex min-h-[44px] items-center rounded-full bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white' : 'piac-pill inline-flex min-h-[44px] items-center rounded-full px-3 py-1.5 text-xs text-[#6b5f52]'}>{label}</button>
                      ))}
                    </div>
                  </div>
                ))}

              {bugReports.filter((r) => !search || r.title.toLowerCase().includes(search.toLowerCase())).length === 0
                && feedbackBugs.filter((f) => !search || f.message.toLowerCase().includes(search.toLowerCase())).length === 0 && (
                <div className="piac-card rounded-2xl p-12 text-center">
                  <Bug className="w-10 h-10 text-[#6b5f52] mx-auto mb-3" />
                  <p className="text-[#6b5f52]">Nincs hibajelentés</p>
                </div>
              )}
            </div>
          )}

          {tab === 'feedback' && (
            <div className="space-y-3">
              {feedbackError && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]"><span className="flex-1">{feedbackError}</span><button type="button" onClick={loadFeedback} className="min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 font-bold text-white">Újrapróbálom</button></div>}
              {!feedbackError && nonBugFeedback.length === 0 && <div className="piac-card rounded-2xl p-12 text-center"><p className="text-[#6b5f52]">Még nincs visszajelzés</p></div>}
              {nonBugFeedback.map((f) => (
                <div key={f.id} className="piac-card rounded-2xl p-4 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-[#7a1f2b]/10 px-2 py-1 font-bold text-[#7a1f2b]">{{ bug: 'Hiba', idea: 'Ötlet', question: 'Kérdés' }[(f.category || f.type) as string] || f.category || f.type}</span>
                    <span className="text-[#6b5f52]">{formatRelativeTime(f.created_at)}{(f.page_url || f.page_path) ? ` • ${f.page_url || f.page_path}` : ''}{f.category === 'idea' && f.type === 'idea' ? ` • ${f.votes ?? 0} szavazat` : ''}{f.merged_into_id ? ' • összevonva' : ''}</span>
                  </div>
                  <p className="text-sm text-[#211d1a]">{f.message}</p>
                  {f.category === 'idea' && f.type === 'idea' && <p className="text-xs text-[#6b5f52]">Nyilvános: Tervezve / Megvalósult. Új / Láttam / Elutasítva: csak a beküldő és az admin látja.</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {[['new','Új'],['reviewed','Láttam'],['planned','Tervezve'],['done','Megvalósult'],['rejected','Elutasítva']].map(([value,label]) => (
                      <button key={value} type="button" aria-pressed={f.status === value} onClick={() => setFeedbackStatus(f.id, value)} className={f.status === value ? 'inline-flex min-h-[44px] items-center rounded-full bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white' : 'piac-pill inline-flex min-h-[44px] items-center rounded-full px-3 py-1.5 text-xs text-[#6b5f52]'}>{label}</button>
                    ))}
                  </div>
                  {isAdmin && f.category === 'idea' && f.type === 'idea' && (
                    <div className="pt-1">
                      <button type="button" disabled={actionLoading === f.id} onClick={() => deleteIdeaAdmin(f)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#7a1f2b]/40 px-4 py-2 text-xs font-bold text-[#7a1f2b] disabled:opacity-50">
                        <Trash2 className="h-4 w-4" /> Ötlet törlése
                      </button>
                    </div>
                  )}
                  {f.category === 'idea' && f.type === 'idea' && !f.merged_into_id && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label className="text-xs font-bold text-[#6b5f52]" htmlFor={`merge-${f.id}`}>Duplikátum összevonása ebbe:</label>
                      <select id={`merge-${f.id}`} value={ideaMergeTargets[f.id] ?? ''}
                        onChange={(e) => setIdeaMergeTargets((prev) => ({ ...prev, [f.id]: e.target.value }))}
                        className="min-h-[44px] max-w-full rounded-full border border-[#e3d5bd] bg-[#fffdf8] px-3 py-2 text-xs text-[#211d1a]">
                        <option value="">Válassz célötletet…</option>
                        {nonBugFeedback.filter((other) => other.id !== f.id && other.category === 'idea' && other.type === 'idea' && !other.merged_into_id)
                          .map((other) => <option key={other.id} value={other.id}>{other.message.slice(0, 80)} ({other.votes ?? 0} szavazat)</option>)}
                      </select>
                      <button type="button" onClick={() => mergeIdea(f)} className="min-h-[44px] rounded-full border border-[#7a1f2b]/40 px-4 py-2 text-xs font-bold text-[#7a1f2b]">Összevonás szavazatokkal</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'developer' && isDeveloper && <DeveloperStudioTab />}

          {tab === 'businesses' && (
            <div className="space-y-6">
              <div className="space-y-3">
                <h2 className="font-serif font-bold text-[#211d1a] flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-[#7a1f2b]" /> Ellenőrzési kérelmek
                  {businessApps.filter((app) => app.status === 'pending').length > 0 && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#7a1f2b]/15 text-[#7a1f2b] font-semibold">
                      {businessApps.filter((app) => app.status === 'pending').length} függőben
                    </span>
                  )}
                </h2>
                {businessApps.length === 0 ? (
                  <div className="piac-card rounded-2xl p-8 text-center text-[#6b5f52]">Nincsenek vállalkozói ellenőrzési kérelmek.</div>
                ) : (
                  <div className="space-y-2">
                    {businessApps.map((app) => (
                      <div key={app.id} className="piac-card rounded-2xl p-4 flex flex-wrap items-start gap-4">
                        <div className="flex-1 min-w-[220px]">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-medium text-[#211d1a] text-sm">
                              {app.applicant?.full_name || app.applicant?.username || 'Felhasználó'}
                            </p>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#f7f1e7] border border-[#e3d5bd] text-[#6b5f52] font-semibold">
                              {BUSINESS_TYPE_LABELS[app.business_type] ?? app.business_type}
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#7a1f2b]/15 text-[#7a1f2b] font-semibold">
                              {app.status === 'pending' ? 'Függőben' : app.status === 'approved' ? 'Jóváhagyva' : 'Elutasítva'}
                            </span>
                          </div>
                          {app.message && <p className="text-xs text-[#6b5f52] mt-1 leading-relaxed">{app.message}</p>}
                          <p className="text-xs text-[#6b5f52] mt-1">{new Date(app.created_at).toLocaleDateString('hu-HU')}</p>
                        </div>
                        {app.status === 'pending' && (
                          <div className="flex gap-2 flex-shrink-0">
                            <button
                              type="button"
                              onClick={() => reviewBusinessApp(app, true)}
                              disabled={actionLoading === app.id}
                              className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Ellenőrzött jelzés
                            </button>
                            <button
                              type="button"
                              onClick={() => reviewBusinessApp(app, false)}
                              disabled={actionLoading === app.id}
                              className="flex min-h-[44px] items-center gap-1 px-3 py-1.5 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] text-[#7a1f2b] text-xs font-semibold disabled:opacity-50"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Elutasítás
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <h2 className="font-serif font-bold text-[#211d1a] flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-[#7a1f2b]" /> Vállalkozásprofilok
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#e3d5bd] text-[#6b5f52] font-semibold">{businesses.length} db</span>
                </h2>
                <div className="piac-card rounded-2xl px-4 py-3 flex items-center gap-3">
                  <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                  <input
                    type="text"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Vállalkozás neve vagy települése…"
                    className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm"
                  />
                  <span className="text-xs text-[#6b5f52] flex-shrink-0">
                    {businesses.filter((business) => !search || business.name.toLowerCase().includes(search.toLowerCase()) || business.location?.toLowerCase().includes(search.toLowerCase())).length} db
                  </span>
                </div>
                <div className="piac-card rounded-2xl overflow-hidden">
                  <div className="piac-table-scroll">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                          <th className="text-left px-4 py-3">Vállalkozás</th>
                          <th className="text-left px-4 py-3">Tulajdonos</th>
                          <th className="text-left px-4 py-3">Település</th>
                          <th className="text-left px-4 py-3">Típus</th>
                          <th className="text-left px-4 py-3">Állapot</th>
                          <th className="text-right px-4 py-3">Műveletek</th>
                        </tr>
                      </thead>
                      <tbody>
                        {businesses
                          .filter((business) => !search || business.name.toLowerCase().includes(search.toLowerCase()) || business.location?.toLowerCase().includes(search.toLowerCase()))
                          .map((business) => (
                            <tr key={business.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                              <td className="px-4 py-3">
                                <p className="font-medium text-[#211d1a] text-xs truncate max-w-[200px]">{business.name}</p>
                                <p className="text-[10px] text-[#6b5f52]">{formatRelativeTime(business.created_at)}</p>
                              </td>
                              <td className="px-4 py-3 text-[#6b5f52] text-xs">{business.owner?.full_name || business.owner?.username || '—'}</td>
                              <td className="px-4 py-3 text-[#6b5f52] text-xs truncate max-w-[140px]">{business.location || '—'}</td>
                              <td className="px-4 py-3 text-[#6b5f52] text-xs">{BUSINESS_TYPE_LABELS[business.business_type] ?? business.business_type}</td>
                              <td className="px-4 py-3">
                                <span className={`text-[10px] px-2 py-0.5 rounded-lg border ${business.is_active ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' : 'bg-[#f7f1e7] border-[#e3d5bd] text-[#6b5f52]'}`}>
                                  {business.is_active ? 'Aktív' : 'Elrejtve'}
                                </span>
                                {business.is_verified && (
                                  <span className="ml-1 text-[10px] px-2 py-0.5 rounded-lg border bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]">Ellenőrzött</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    aria-label={`${business.name} profiljának megnyitása`}
                                    onClick={() => navigate(`/helyi-vallalkozasok/${business.slug || business.id}`)}
                                    className="flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setBusinessActive(business, !business.is_active)}
                                    disabled={actionLoading === business.id}
                                    className="min-h-[44px] rounded-lg border border-[#e3d5bd] bg-[#fffdf8] px-2.5 text-[11px] font-semibold text-[#7a1f2b] disabled:opacity-50"
                                  >
                                    {business.is_active ? 'Elrejtés' : 'Újra aktív'}
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`${business.name} törlése`}
                                    onClick={() => deleteBusiness(business)}
                                    disabled={actionLoading === business.id}
                                    className="flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {businesses.filter((business) => !search || business.name.toLowerCase().includes(search.toLowerCase()) || business.location?.toLowerCase().includes(search.toLowerCase())).length === 0 && (
                      <div className="py-12 text-center text-[#6b5f52] text-sm">
                        {search ? 'Nincs a keresésnek megfelelő vállalkozás.' : 'Nincsenek vállalkozásprofilok.'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}
      </div>
    </div>
  );
}

// ── User Row ──────────────────────────────────────────────────────────────────
function UserRow({ u, currentUserId, isSuperAdmin, actionLoading, onBan, onVerify, onRole, onAiAccess, navigate, internalKnown }: {
  u: Profile;
  currentUserId: string;
  isSuperAdmin: boolean;
  actionLoading: string | null;
  onBan: (id: string, ban: boolean) => void;
  onVerify: (id: string, v: boolean) => void;
  onRole: (id: string, role: PiacRole) => void;
  onAiAccess: (id: string, v: boolean) => void;
  navigate: (path: string) => void;
  internalKnown: boolean;
}) {
  const isCurrentUser = u.id === currentUserId;
  const canModify = internalKnown && !isCurrentUser && profileRole(u) !== 'owner';
  const rank = resolveRank(u);

  return (
    <div className={`px-4 py-3 flex items-center gap-3 flex-wrap transition-colors ${u.is_banned ? 'bg-[#7a1f2b]/3' : 'hover:bg-[#f7f1e7]'}`}>
      {/* Identity — clickable to profile */}
      <div className="flex-1 min-w-0 basis-full sm:basis-auto">
        <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
          <button
            onClick={() => navigate(`/profile/${u.id}`)}
            className="min-h-[44px] break-words font-semibold text-[#211d1a] text-sm hover:text-[#5f1620] transition-colors text-left"
          >
            {u.full_name || u.username || 'Névtelen'}
          </button>
          <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md">{ROLE_LABELS[profileRole(u)]}</span>
          {u.is_business_owner && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><Building2 className="w-2.5 h-2.5" />VÁLLALKOZÁS</span>}
          {u.ai_access && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><Wifi className="w-2.5 h-2.5" />AI</span>}
          {u.is_banned && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><Ban className="w-2.5 h-2.5" />TILTOTT</span>}
          {u.verified && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><CheckCircle className="w-2.5 h-2.5" />Ellenőrzött</span>}
          {isCurrentUser && <span className="text-[9px] text-[#6b5f52] px-1.5 py-0.5 rounded-md bg-[#f7f1e7]">te</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          {u.username && <p className="break-all text-[11px] text-[#6b5f52]">@{u.username}</p>}
          <p className="text-[10px] text-[#6b5f52]">{formatRelativeTime(u.created_at)} · {u.total_sales ?? 0} eladás · {u.total_reviews ?? 0} értékelés{u.location ? ` · ${u.location}` : ''}</p>
        </div>
      </div>

      {/* Automatikus eladói rang — nem szerkeszthető */}
      <RankBadge rank={rank} size="xs" />

      {/* Actions */}
      {canModify && (
        <div className="flex w-full flex-wrap items-center gap-1 sm:w-auto">
          {isSuperAdmin && (
            <select aria-label="Szerepkör" value={profileRole(u)} disabled={actionLoading === u.id} onChange={(e) => onRole(u.id, e.target.value as PiacRole)} className="min-h-[44px] max-w-full rounded-lg border border-[#e3d5bd] bg-white px-2 text-xs font-semibold text-[#211d1a]">
              <option value="user">Felhasználó</option>
              <option value="moderator">PiacPro Moderátor</option>
              <option value="admin">PiacPro Admin</option>
            </select>
          )}
          <button onClick={() => onAiAccess(u.id, !u.ai_access)} disabled={actionLoading === u.id + '-ai'} title="AI jog" aria-label="AI jog" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-[#f7f1e7] text-[#6b5f52] disabled:opacity-40"><Wifi className="w-3.5 h-3.5" /></button>
          <button onClick={() => onVerify(u.id, !u.verified)} disabled={actionLoading === u.id} title="Ellenőrzött" aria-label="Ellenőrzött" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-[#f7f1e7] text-[#6b5f52] disabled:opacity-40"><CheckCircle className="w-3.5 h-3.5" /></button>
          <button onClick={() => onBan(u.id, !u.is_banned)} disabled={actionLoading === u.id} title="Tiltás" aria-label="Tiltás" className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-[#f7f1e7] text-[#7a1f2b] disabled:opacity-40"><Ban className="w-3.5 h-3.5" /></button>
        </div>
      )}
    </div>
  );
}

function BugReportAdminCard({ report, actionLoading, onUpdate, onDelete }: {
  report: BugReport; actionLoading: string | null;
  onUpdate: (id: string, updates: Partial<BugReport>) => void;
  onDelete: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [adminNote, setAdminNote] = useState(report.admin_note || '');
  return (
    <div className="piac-card rounded-2xl p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex-1 min-w-[160px] text-sm font-semibold text-[#211d1a]">{report.title}</p>
        <select aria-label="Prioritás" value={report.priority || 'medium'} onChange={(e) => onUpdate(report.id, { priority: e.target.value as BugReport['priority'] })} disabled={actionLoading === report.id} className="min-h-[44px] piac-input rounded-lg px-2 py-1 text-xs text-[#211d1a]">
          <option value="low">Alacsony</option><option value="medium">Közepes</option><option value="high">Magas</option><option value="critical">Kritikus</option>
        </select>
        <select aria-label="Állapot" value={report.status} onChange={(e) => onUpdate(report.id, { status: e.target.value as BugReport['status'] })} disabled={actionLoading === report.id} className="min-h-[44px] piac-input rounded-lg px-2 py-1 text-xs text-[#211d1a]">
          <option value="open">Nyitott</option><option value="in_progress">Folyamatban</option><option value="resolved">Megoldva</option><option value="closed">Lezárva</option><option value="duplicate">Duplikált</option>
        </select>
        <button aria-label="Részletek" onClick={() => setExpanded(!expanded)} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#6b5f52]">{expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}</button>
        <button aria-label="Törlés" onClick={() => onDelete(report.id)} disabled={actionLoading === report.id} className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#7a1f2b] disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-[#e3d5bd] pt-3">
          <p className="text-xs text-[#6b5f52] whitespace-pre-wrap">{report.description}</p>
          {report.steps_to_reproduce && <p className="text-xs text-[#6b5f52] whitespace-pre-wrap">{report.steps_to_reproduce}</p>}
          <textarea value={adminNote} onChange={(e) => setAdminNote(e.target.value)} rows={2} placeholder="Admin megjegyzés" className="w-full px-3 py-2 piac-input rounded-xl text-[#211d1a] text-xs resize-none" />
          <button onClick={() => onUpdate(report.id, { admin_note: adminNote })} className="min-h-[44px] px-3 py-1.5 piac-pill-active text-[#7a1f2b] rounded-xl text-xs font-medium">Megjegyzés mentése</button>
        </div>
      )}
    </div>
  );
}

// ── Report Card ───────────────────────────────────────────────────────────────
function ReportCard({ report, actionLoading, onResolve, onBan, onDeleteListing, onModerateListing, navigate }: {
  report: Report;
  actionLoading: string | null;
  onResolve: (id: string, status: 'resolved' | 'dismissed') => void;
  onBan?: (id: string, ban: boolean) => void;
  onDeleteListing?: (id: string) => void;
  onModerateListing?: (id: string, status: 'active' | 'rejected' | 'hidden') => void;
  navigate: (path: string) => void;
}) {
  const listing = report.reported_listing;
  const risk = listing ? assessListingRisk({
    title: listing.title, description: listing.description, price: listing.price,
    listingType: listing.listing_type, imageCount: listing.images?.length ?? 0,
    accountCreatedAt: report.reported_user?.created_at,
    accountVerified: report.reported_user?.verified,
    accountTotalSales: report.reported_user?.total_sales,
    accountTotalReviews: report.reported_user?.total_reviews,
  }) : null;
  return (
    <div className={`piac-card rounded-2xl p-4 border ${isOpenReportStatus(report.status) ? 'border-[#7a1f2b]/10' : 'border-[#e3d5bd] opacity-60'}`}>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex-1 min-w-[240px]">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg border bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]">{{ pending: 'Függőben', new: 'Új', in_progress: 'Folyamatban', reviewed: 'Átnézve', resolved: 'Megoldva', dismissed: 'Elutasítva' }[report.status] ?? translateStatus(report.status)}</span>
            <span className="text-[10px] piac-pill px-2 py-0.5 rounded-lg text-[#6b5f52]">{{ spam: 'Spam', scam: 'Csalásgyanú', inappropriate: 'Nem megfelelő tartalom', duplicate: 'Duplikált', offensive: 'Sértő tartalom', other: 'Egyéb' }[report.reason] ?? report.reason}</span>
            <span className="text-[10px] text-[#6b5f52]">{formatRelativeTime(report.created_at)}</span>
            {risk && <span className="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-[#7a1f2b] text-white">Kockázat: {risk.score}/100</span>}
          </div>
          <p className="text-xs text-[#211d1a]"><span className="text-[#6b5f52]">Bejelentő:</span> {report.reporter?.full_name || report.reporter?.username || '—'}</p>
          {report.reported_user && (
            <p className="text-xs text-[#6b5f52]">
              <span>Érintett:</span> {report.reported_user.full_name || report.reported_user.username}
              {report.reported_user.username ? ` (@${report.reported_user.username})` : ''}
              {report.reported_user.created_at ? ` · fiók: ${formatRelativeTime(report.reported_user.created_at)}` : ''}
              {report.reported_user.is_banned ? ' · TILTOTT' : ''}
              {report.reported_user.verified ? ' · Ellenőrzött' : ''}
            </p>
          )}
          {listing && (
            <>
              <p className="text-xs text-[#6b5f52]"><span>Hirdetés:</span> {listing.title} · {formatPrice(listing.price)} · {listing.status}/{listing.moderation_status ?? 'active'}</p>
              {listing.description && <p className="text-xs text-[#6b5f52] mt-1 line-clamp-2">{listing.description}</p>}
            </>
          )}
          {report.description && <p className="text-xs text-[#6b5f52] mt-1 italic">„{report.description}”</p>}
          {risk && risk.reasons.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {risk.reasons.map((r) => <span key={r.code} className="px-1.5 py-0.5 bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 rounded-md text-[10px] text-[#7a1f2b] font-medium">{r.label}</span>)}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {listing && <button onClick={() => navigate(`/listing/${listing.id}`)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#6b5f52]">Hirdetés</button>}
          {report.reported_user_id && <button onClick={() => navigate(`/profile/${report.reported_user_id}`)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#6b5f52]">Felhasználó</button>}
          {isOpenReportStatus(report.status) && (
            <>
              {listing && onModerateListing && listing.moderation_status !== 'active' && (
                <button disabled={actionLoading === listing.id} onClick={() => onModerateListing(listing.id, 'active')} className="min-h-[44px] px-2.5 rounded-lg bg-[#7a1f2b] text-white text-xs font-bold disabled:opacity-50">Hirdetés jóváhagyása</button>
              )}
              {listing && onModerateListing && listing.moderation_status !== 'rejected' && (
                <button disabled={actionLoading === listing.id} onClick={() => onModerateListing(listing.id, 'rejected')} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Hirdetés elutasítása</button>
              )}
              {listing && onDeleteListing && (
                <button disabled={actionLoading === listing.id} onClick={() => onDeleteListing(listing.id)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Hirdetés törlése</button>
              )}
              {onBan && report.reported_user_id && (
                <button disabled={actionLoading === report.reported_user_id} onClick={() => onBan(report.reported_user_id!, !report.reported_user?.is_banned)} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">{report.reported_user?.is_banned ? 'Tiltás feloldása' : 'Felhasználó tiltása'}</button>
              )}
              <button onClick={() => onResolve(report.id, 'resolved')} disabled={actionLoading === report.id} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#7a1f2b] disabled:opacity-50">Jelentés megoldva</button>
              <button onClick={() => onResolve(report.id, 'dismissed')} disabled={actionLoading === report.id} className="min-h-[44px] px-2.5 piac-pill rounded-lg text-xs text-[#6b5f52] disabled:opacity-50">Jelentés elutasítása</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
