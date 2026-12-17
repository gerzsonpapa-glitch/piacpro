import { useEffect, useState, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Profile, Listing, Report, Job, JobSeekerAd, Auction, ProducerApplication, ForumThread, BugReport } from '../lib/types';
import { formatRelativeTime, formatPrice } from '../lib/utils';
import {
  Shield, Users, LayoutGrid, Flag, TrendingUp,
  Ban, CheckCircle, Trash2, Eye, XCircle, Search,
  RefreshCw, BarChart3, ChevronDown, Save, X,
  AlertTriangle, ShieldAlert, Plus, ShieldCheck, ShieldOff, Store,
  Gavel, Briefcase, UserSearch, MapPin, Wifi, Building2, Leaf,
  MessageCircle, Pin, Lock, Bug, Lightbulb, Zap, HelpCircle, ChevronUp, Code2
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import { isSiteDeveloper } from '../lib/developer';
import DeveloperStudioTab from './DeveloperStudioTab';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';

type Tab = 'stats' | 'users' | 'listings' | 'auctions' | 'jobs' | 'seekers' | 'reports' | 'scam' | 'producers' | 'shops' | 'moderation' | 'forum' | 'bugreports' | 'feedback' | 'developer';

const DEFAULT_SCAM_KEYWORDS = [
  'előre utalás', 'előre fizet', 'előre pénz', 'crypto only', 'bitcoin only',
  'csak átutalás', 'kriptovaluta', 'western union', 'moneygram',
  'bit.ly', 'tinyurl', 't.me/+', 'whatsapp.com/invite',
  'nem találkozom', 'postán küldöm', 'ajándék küldök',
  'nigéria', 'örökség', 'nyeremény', '100% biztos',
];

const LEVEL_COLORS: Record<number, string> = {
  1: 'text-[#6b5f52] bg-[#f7f1e7] border-[#e3d5bd]',
  2: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  3: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  4: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20',
  5: 'text-white bg-[#7a1f2b] border-[#5f1620]',
};
// Az admin által állítható `level` NEM rang (a rangot a rank.ts számolja
// eladásokból/értékelésekből), ezért itt nem használjuk a rangcímeket.
const LEVEL_OPTIONS = [1, 2, 3, 4, 5].map((v) => ({ value: v, label: `Admin szint ${v}` }));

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
    <div className="glass rounded-2xl p-4 hover:bg-[#f7f1e7] transition-colors">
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

// ── Level Editor Modal ─────────────────────────────────────────────────────────
function LevelEditor({ user, onSave, onClose }: {
  user: Profile;
  onSave: (userId: string, level: number, title: string) => Promise<void>;
  onClose: () => void;
}) {
  const [level, setLevel] = useState(user.level ?? 1);
  const [title, setTitle] = useState(user.level_title || '');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    await onSave(user.id, level, title);
    setSaving(false);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Admin szint szerkesztése" className="glass rounded-3xl p-6 w-full max-w-sm space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-[#211d1a]">Admin szint szerkesztése</h3>
          <button onClick={onClose} className="p-1.5 glass-pill rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-sm text-[#6b5f52]">
          <span className="font-medium text-[#211d1a]">{user.full_name || user.username || 'Névtelen'}</span> kézi admin szintje. Ez nem a nyilvános rang: a rang a sikeres eladások és értékelések alapján automatikusan számolódik.
        </p>
        <div className="space-y-2">
          {LEVEL_OPTIONS.map((opt) => (
            <button key={opt.value} onClick={() => setLevel(opt.value)}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl border text-sm font-medium transition-all ${
                level === opt.value ? LEVEL_COLORS[opt.value] + ' border-current/40' : 'glass-pill text-[#6b5f52] border-transparent hover:text-[#7a1f2b]'
              }`}>
              <span className="w-6 h-6 glass-bubble rounded-lg flex items-center justify-center text-xs font-bold">{opt.value}</span>
              {opt.label}
            </button>
          ))}
        </div>
        <div>
          <label className="text-xs text-[#6b5f52] mb-1 block">Egyedi cím (opcionális)</label>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder="Egyéni cím (opcionális, nem rang)"
            className="w-full px-3 py-2 glass-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
        </div>
        <div className="flex gap-2">
          <button onClick={handleSave} disabled={saving}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 glass-pill-active text-[#7a1f2b] text-sm font-medium rounded-xl disabled:opacity-60">
            <Save className="w-4 h-4" />{saving ? 'Mentés…' : 'Mentés'}
          </button>
          <button onClick={onClose} className="px-4 py-2.5 glass-pill text-[#6b5f52] text-sm rounded-xl hover:text-[#7a1f2b] transition-colors">
            Mégse
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Scam Tab ──────────────────────────────────────────────────────────────────
function ScamTab() {
  const [keywords, setKeywords] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('scam_keywords') || 'null') || DEFAULT_SCAM_KEYWORDS; }
    catch { return DEFAULT_SCAM_KEYWORDS; }
  });
  const [newKw, setNewKw] = useState('');
  const [suspiciousListings, setSuspiciousListings] = useState<Listing[]>([]);
  const [scanning, setScanning] = useState(false);
  const { navigate } = useRouter();
  const { showToast } = useNotification();

  function saveKeywords(kws: string[]) { setKeywords(kws); localStorage.setItem('scam_keywords', JSON.stringify(kws)); }
  function addKeyword() { const kw = newKw.trim().toLowerCase(); if (kw && !keywords.includes(kw)) saveKeywords([...keywords, kw]); setNewKw(''); }
  function removeKeyword(kw: string) { saveKeywords(keywords.filter((k) => k !== kw)); }

  async function scanListings() {
    setScanning(true);
    const { data } = await supabase.from('listings').select('*, seller:profiles(id, username, full_name)')
      .neq('status', 'deleted').order('created_at', { ascending: false }).limit(500);
    const matches = (data || []).filter((l: Listing) => {
      const text = `${l.title} ${l.description} ${l.phone} ${l.contact_email}`.toLowerCase();
      return keywords.some((kw) => text.includes(kw));
    });
    setSuspiciousListings(matches);
    setScanning(false);
  }

  return (
    <div className="space-y-5">
      <div className="glass rounded-2xl p-5 border border-[#7a1f2b]/15 flex items-start gap-3">
        <div className="w-9 h-9 bg-[#7a1f2b]/10 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5">
          <ShieldAlert className="w-5 h-5 text-[#7a1f2b]" />
        </div>
        <div>
          <h3 className="font-semibold text-[#211d1a] text-sm mb-1">Csalásfigyelő rendszer</h3>
          <p className="text-[#6b5f52] text-xs leading-relaxed">Az alábbi kulcsszavak automatikusan szűrik a gyanús hirdetéseket.</p>
        </div>
      </div>

      <div className="glass rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <SectionTitle>Tiltott kulcsszavak ({keywords.length})</SectionTitle>
          <button onClick={() => saveKeywords(DEFAULT_SCAM_KEYWORDS)} className="text-xs text-[#6b5f52] hover:text-[#7a1f2b] transition-colors flex items-center gap-1">
            <RefreshCw className="w-3 h-3" />Alapértelmezett
          </button>
        </div>
        <div className="flex gap-2">
          <input type="text" value={newKw} onChange={(e) => setNewKw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addKeyword()}
            placeholder="Új kulcsszó…" className="flex-1 px-3 py-2.5 glass-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
          <button onClick={addKeyword} className="px-4 py-2.5 glass-pill-active text-[#7a1f2b] rounded-xl text-sm font-medium flex items-center gap-1.5">
            <Plus className="w-4 h-4" />Hozzáad
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {keywords.map((kw) => (
            <div key={kw} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 rounded-xl text-xs text-[#7a1f2b] font-medium">
              <AlertTriangle className="w-3 h-3" />{kw}
              <button onClick={() => removeKeyword(kw)} className="ml-0.5 text-[#7a1f2b] hover:text-[#5f1620] transition-colors"><X className="w-3 h-3" /></button>
            </div>
          ))}
        </div>
      </div>

      <button onClick={scanListings} disabled={scanning}
        className="w-full py-3.5 glass-pill-active text-[#7a1f2b] font-semibold rounded-2xl disabled:opacity-60 flex items-center justify-center gap-2 text-sm">
        <Search className="w-4 h-4" />{scanning ? 'Vizsgálat…' : 'Hirdetések vizsgálata'}
      </button>

      {suspiciousListings.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-[#7a1f2b] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4" />{suspiciousListings.length} gyanús hirdetés
          </p>
          {suspiciousListings.map((l) => {
            const text = `${l.title} ${l.description}`.toLowerCase();
            const matched = keywords.filter((kw) => text.includes(kw));
            return (
              <div key={l.id} className="glass rounded-2xl p-4 border border-[#7a1f2b]/10">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-[#211d1a] text-sm truncate">{l.title}</p>
                    <p className="text-xs text-[#6b5f52]">{l.seller?.full_name || l.seller?.username || '—'}</p>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {matched.map((kw) => (
                        <span key={kw} className="px-1.5 py-0.5 bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 rounded-md text-[10px] text-[#7a1f2b] font-medium">"{kw}"</span>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-1.5 flex-shrink-0">
                    <button onClick={() => navigate(`/listing/${l.id}`)} className="p-1.5 glass-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Eye className="w-3.5 h-3.5" /></button>
                    <button onClick={async () => { const { error } = await supabase.from('listings').update({ status: 'deleted' }).eq('id', l.id); if (error) { showToast('error', 'Hiba', 'A törlés sikertelen.'); } else { setSuspiciousListings((prev) => prev.filter((x) => x.id !== l.id)); showToast('success', 'Törölve', 'Hirdetés eltávolítva.'); } }}
                      className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : !scanning ? (
        <div className="glass rounded-2xl p-10 text-center">
          <CheckCircle className="w-10 h-10 text-[#6b5f52] mx-auto mb-3" />
          <p className="text-[#6b5f52] text-sm">Indítsd el a vizsgálatot a gyanús tartalmak megtalálásához.</p>
        </div>
      ) : null}
    </div>
  );
}

// ── Auction type with listing join ────────────────────────────────────────────
type AuctionAdmin = Auction & { listing?: { id: string; title: string; seller?: Pick<Profile, 'id' | 'username' | 'full_name'> } };
type JobAdmin = Job & { poster?: Pick<Profile, 'id' | 'username' | 'full_name'> };
type SeekerAdmin = JobSeekerAd & { user?: Pick<Profile, 'id' | 'username' | 'full_name'> };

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
    const valid: Tab[] = ['stats', 'users', 'listings', 'auctions', 'jobs', 'seekers', 'reports', 'scam', 'producers', 'shops', 'moderation', 'forum', 'bugreports', 'feedback', 'developer'];
    if (t === 'developer' && !isDeveloper) return 'stats';
    return t && valid.includes(t) ? t : 'stats';
  })();
  const [tab, setTab] = useState<Tab>(initialTab);

  useEffect(() => {
    const params = new URLSearchParams(routerSearch);
    const t = params.get('tab') as Tab | null;
    const valid: Tab[] = ['stats', 'users', 'listings', 'auctions', 'jobs', 'seekers', 'reports', 'scam', 'producers', 'shops', 'moderation', 'forum', 'bugreports', 'feedback', 'developer'];
    if (t === 'developer' && !isDeveloper) return;
    if (t && valid.includes(t)) setTab(t);
  }, [routerSearch, isDeveloper]);

  const [stats, setStats] = useState({ users: 0, listings: 0, auctions: 0, jobs: 0, seekers: 0, reports: 0, shops: 0 });
  const [users, setUsers] = useState<Profile[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [auctions, setAuctions] = useState<AuctionAdmin[]>([]);
  const [jobs, setJobs] = useState<JobAdmin[]>([]);
  const [seekers, setSeekers] = useState<SeekerAdmin[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [producerApps, setProducerApps] = useState<ProducerApplication[]>([]);
  const [producers, setProducers] = useState<any[]>([]);
  const [shops, setShops] = useState<any[]>([]);
  const [pendingDonations, setPendingDonations] = useState<any[]>([]);
  const [pendingJobs, setPendingJobs] = useState<any[]>([]);
  const [pendingSeekers, setPendingSeekers] = useState<any[]>([]);
  const [forumThreads, setForumThreads] = useState<ForumThread[]>([]);
  const [bugReports, setBugReports] = useState<BugReport[]>([]);
  const [feedbackItems, setFeedbackItems] = useState<any[]>([]);
  const [feedbackError, setFeedbackError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [editingUser, setEditingUser] = useState<Profile | null>(null);

  const ownProfile = user && profile?.id === user.id ? profile : null;
  const isSuperAdmin = ownProfile?.is_super_admin === true;
  const isAdmin = ownProfile?.is_admin === true || isSuperAdmin;
  // Minden admin művelet saját őrt kap (nem csak a render): ha a jogosultság
  // menet közben megszűnik vagy a fiók vált, a handler nem fut le.
  const requireAdmin = () => {
    if (user && ownProfile && isAdmin) return true;
    showToast('error', 'Nincs admin jogosultságod ehhez a művelethez.');
    return false;
  };

  useEffect(() => {
    if (authLoading || !user || !ownProfile) return;
    if (!isAdmin) return;
    loadAll();
  }, [authLoading, user, ownProfile, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadAll() {
    if (!requireAdmin()) return;
    setLoading(true);
    setLoadError('');
    try {
      const results = await Promise.all([loadStats(), loadUsers(), loadListings(), loadAuctions(), loadJobs(), loadSeekers(), loadReports(), loadProducerApps(), loadProducers(), loadShops(), loadPendingModeration(), loadForumThreads(), loadBugReports(), loadFeedback()]);
      if (results.some(Boolean)) setLoadError('Egyes admin adatok nem tölthetők be. Ellenőrizd a bejelentkezést és a Supabase jogosultságokat, majd próbáld újra.');
    } catch {
      setLoadError('Az admin adatok betöltése sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.');
    } finally {
      setLoading(false);
    }
  }

  async function loadStats() {
    const [u, l, a, j, sk, r, s] = await Promise.all([
      supabase.from('profiles').select('id', { count: 'exact', head: true }),
      supabase.from('listings').select('id', { count: 'exact', head: true }).neq('status', 'deleted'),
      supabase.from('auctions').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      supabase.from('jobs').select('id', { count: 'exact', head: true }).neq('status', 'deleted'),
      supabase.from('job_seeker_ads').select('id', { count: 'exact', head: true }).neq('status', 'deleted'),
      supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('shops').select('id', { count: 'exact', head: true }).eq('is_active', true),
    ]);
    setStats({ users: u.count ?? 0, listings: l.count ?? 0, auctions: a.count ?? 0, jobs: j.count ?? 0, seekers: sk.count ?? 0, reports: r.count ?? 0, shops: s.count ?? 0 });
    return Boolean(u.error || l.error || a.error || j.error || sk.error || r.error || s.error);
  }

  async function loadUsers() {
    let { data, error } = await supabase.rpc('admin_list_profiles');
    if (error) ({ data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(200));
    setUsers(data || []);
    return Boolean(error);
  }
  async function loadListings() {
    const { data, error } = await supabase.from('listings').select('*, seller:profiles(id, username, full_name)')
      .neq('status', 'deleted').order('created_at', { ascending: false }).limit(200);
    setListings(data || []);
    return Boolean(error);
  }
  async function loadAuctions() {
    const { data, error } = await supabase.from('auctions')
      .select('*, listing:listings(id, title, seller:profiles(id, username, full_name))')
      .neq('status', 'cancelled')
      .order('created_at', { ascending: false }).limit(200);
    setAuctions((data || []) as AuctionAdmin[]);
    return Boolean(error);
  }
  async function loadJobs() {
    const { data, error } = await supabase.from('jobs')
      .select('*, poster:profiles(id, username, full_name)')
      .neq('status', 'deleted')
      .order('created_at', { ascending: false }).limit(200);
    setJobs((data || []) as JobAdmin[]);
    return Boolean(error);
  }
  async function loadSeekers() {
    const { data, error } = await supabase.from('job_seeker_ads')
      .select('*, user:profiles(id, username, full_name)')
      .neq('status', 'deleted')
      .order('created_at', { ascending: false }).limit(200);
    setSeekers((data || []) as SeekerAdmin[]);
    return Boolean(error);
  }
  async function loadReports() {
    const { data: rawReports, error: reportsError } = await supabase.from('reports')
      .select('*')
      .order('created_at', { ascending: false }).limit(100);
    if (!rawReports || rawReports.length === 0) { setReports([]); return Boolean(reportsError); }

    const reporterIds = [...new Set(rawReports.map((r) => r.reporter_id).filter(Boolean))];
    const reportedIds = [...new Set(rawReports.map((r) => r.reported_user_id).filter(Boolean))];
    const listingIds = [...new Set(rawReports.map((r) => r.reported_listing_id).filter(Boolean))];
    const allUserIds = [...new Set([...reporterIds, ...reportedIds])];

    const [{ data: profilesData }, { data: listingsData }] = await Promise.all([
      allUserIds.length > 0 ? supabase.from('profiles').select('id, username, full_name').in('id', allUserIds) : Promise.resolve({ data: [] }),
      listingIds.length > 0 ? supabase.from('listings').select('id, title').in('id', listingIds) : Promise.resolve({ data: [] }),
    ]);

    const profileMap = Object.fromEntries((profilesData || []).map((p) => [p.id, p]));
    const listingMap = Object.fromEntries((listingsData || []).map((l) => [l.id, l]));

    setReports(rawReports.map((r) => ({
      ...r,
      reporter: profileMap[r.reporter_id] ?? null,
      reported_user: profileMap[r.reported_user_id] ?? null,
      reported_listing: listingMap[r.reported_listing_id] ?? null,
    })));
    return false;
  }

  async function loadProducerApps() {
    const { data: apps, error: appsError } = await supabase
      .from('producer_applications')
      .select('*')
      .order('created_at', { ascending: false });
    if (!apps || apps.length === 0) { setProducerApps([]); return Boolean(appsError); }

    const userIds = [...new Set(apps.map((a) => a.user_id))];
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, username, full_name, avatar_url')
      .in('id', userIds);

    const profileMap = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
    setProducerApps(apps.map((a) => ({ ...a, profile: profileMap[a.user_id] ?? null })) as ProducerApplication[]);
    return false;
  }

  async function loadProducers() {
    const { data, error } = await supabase
      .from('producers')
      .select('id, name, location, is_verified, created_at, user_id')
      .order('created_at', { ascending: false });
    if (!data || data.length === 0) { setProducers([]); return Boolean(error); }
    const userIds = [...new Set(data.map((p) => p.user_id))];
    const { data: profiles } = await supabase.from('profiles').select('id, username, full_name').in('id', userIds);
    const profileMap = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
    setProducers(data.map((p) => ({ ...p, profile: profileMap[p.user_id] ?? null })));
    return false;
  }

  async function deleteProducer(producerId: string, _userId: string) {
    if (!requireAdmin()) return;
    setActionLoading(producerId);
    const { error } = await supabase.rpc('admin_delete_producer', { p_producer_id: producerId });
    if (error) { showToast('error', 'Hiba', 'A művelet sikertelen. Ellenőrizd a jogosultságot, és próbáld újra.'); setActionLoading(null); return; }
    showToast('success', 'Termelő törölve');
    setActionLoading(null);
    loadProducers();
  }

  async function loadShops() {
    const { data, error } = await supabase
      .from('shops')
      .select('id, name, slug, location, category, is_active, is_verified, created_at, owner_id, owner:profiles(id, username, full_name)')
      .order('created_at', { ascending: false });
    setShops(data || []);
    return Boolean(error);
  }

  async function loadForumThreads() {
    const { data, error } = await supabase
      .from('forum_threads')
      .select('*, author:profiles!forum_threads_author_id_fkey(id, username, full_name, avatar_url), category:forum_categories(*)')
      .order('created_at', { ascending: false })
      .limit(300);
    setForumThreads((data ?? []) as ForumThread[]);
    return Boolean(error);
  }

  async function loadBugReports() {
    const { data, error } = await supabase
      .from('bug_reports')
      .select('*, reporter:profiles(id, username, full_name, avatar_url)')
      .order('created_at', { ascending: false })
      .limit(200);
    setBugReports((data ?? []) as BugReport[]);
    return Boolean(error);
  }

  async function loadFeedback() {
    const { data, error } = await supabase.from('feedback').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) { setFeedbackError('A visszajelzések nem tölthetők be — a feedback tábla vagy az admin jogosultság még nincs beállítva a Supabase-ben.'); setFeedbackItems([]); return true; }
    setFeedbackError(''); setFeedbackItems(data ?? []);
    return false;
  }
  async function setFeedbackStatus(id: string, status: string) {
    if (!requireAdmin()) return;
    const { error } = await supabase.from('feedback').update({ status }).eq('id', id);
    if (error) { showToast('error', 'Állapot módosítása sikertelen'); return; }
    setFeedbackItems((prev) => prev.map((f) => f.id === id ? { ...f, status } : f));
  }

  async function adminDeleteThread(threadId: string) {
    if (!requireAdmin()) return;
    setActionLoading(threadId);
    const { error } = await supabase.from('forum_threads').delete().eq('id', threadId);
    if (error) { showToast('error', 'Hiba', 'A téma törlése sikertelen.'); setActionLoading(null); return; }
    setForumThreads((prev) => prev.filter((t) => t.id !== threadId));
    showToast('success', 'Téma törölve');
    setActionLoading(null);
  }

  async function adminTogglePin(thread: ForumThread) {
    if (!requireAdmin()) return;
    setActionLoading('pin-' + thread.id);
    const { error } = await supabase.from('forum_threads').update({ is_pinned: !thread.is_pinned }).eq('id', thread.id);
    if (error) { showToast('error', 'Hiba', 'A rögzítés módosítása sikertelen.'); setActionLoading(null); return; }
    setForumThreads((prev) => prev.map((t) => t.id === thread.id ? { ...t, is_pinned: !t.is_pinned } : t));
    setActionLoading(null);
  }

  async function adminToggleLock(thread: ForumThread) {
    if (!requireAdmin()) return;
    setActionLoading('lock-' + thread.id);
    const { error } = await supabase.from('forum_threads').update({ is_locked: !thread.is_locked }).eq('id', thread.id);
    if (error) { showToast('error', 'Hiba', 'A zárolás módosítása sikertelen.'); setActionLoading(null); return; }
    setForumThreads((prev) => prev.map((t) => t.id === thread.id ? { ...t, is_locked: !t.is_locked } : t));
    setActionLoading(null);
  }

  async function updateBugReport(reportId: string, updates: Partial<BugReport>) {
    if (!requireAdmin()) return;
    setActionLoading(reportId);
    const { error } = await supabase.from('bug_reports').update(updates).eq('id', reportId);
    if (error) { showToast('error', 'Hiba', 'A hibajelentés frissítése sikertelen.'); setActionLoading(null); return; }
    setBugReports((prev) => prev.map((r) => r.id === reportId ? { ...r, ...updates } : r));
    setActionLoading(null);
  }

  async function deleteBugReport(reportId: string) {
    if (!requireAdmin()) return;
    setActionLoading(reportId);
    const { error } = await supabase.from('bug_reports').delete().eq('id', reportId);
    if (error) { showToast('error', 'Hiba', 'A bejegyzés törlése sikertelen.'); setActionLoading(null); return; }
    setBugReports((prev) => prev.filter((r) => r.id !== reportId));
    showToast('success', 'Bejegyzés törölve');
    setActionLoading(null);
  }

  async function loadPendingModeration() {
    const [donationRes, jobRes, seekerRes] = await Promise.all([
      supabase.from('donations').select('*, creator:profiles(id, username, full_name, trust_level)').eq('moderation_status', 'pending').order('created_at', { ascending: false }),
      supabase.from('jobs').select('*, poster:profiles(id, username, full_name, trust_level)').eq('moderation_status', 'pending').order('created_at', { ascending: false }),
      supabase.from('job_seeker_ads').select('*, user:profiles(id, username, full_name, trust_level)').eq('moderation_status', 'pending').order('created_at', { ascending: false }),
    ]);
    setPendingDonations(donationRes.data || []);
    setPendingJobs(jobRes.data || []);
    setPendingSeekers(seekerRes.data || []);
    return Boolean(donationRes.error || jobRes.error || seekerRes.error);
  }

  async function moderateDonation(id: string, status: 'active' | 'rejected') {
    if (!requireAdmin()) return;
    setActionLoading(id);
    const { error } = await supabase.rpc('admin_moderate_donation', { donation_id: id, new_status: status });
    if (error) { showToast('error', 'Hiba', 'A művelet sikertelen.'); }
    else { showToast('success', status === 'active' ? 'Kampány jóváhagyva' : 'Kampány elutasítva'); loadPendingModeration(); }
    setActionLoading(null);
  }

  async function moderateJob(id: string, status: 'active' | 'rejected') {
    if (!requireAdmin()) return;
    setActionLoading(id);
    const { error } = await supabase.rpc('admin_moderate_job', { job_id: id, new_status: status });
    if (error) { showToast('error', 'Hiba', 'A művelet sikertelen.'); }
    else { showToast('success', status === 'active' ? 'Állás jóváhagyva' : 'Állás elutasítva'); loadPendingModeration(); }
    setActionLoading(null);
  }

  async function moderateSeekerAd(id: string, status: 'active' | 'rejected') {
    if (!requireAdmin()) return;
    setActionLoading(id);
    const { error } = await supabase.rpc('admin_moderate_seeker_ad', { seeker_ad_id: id, new_status: status });
    if (error) { showToast('error', 'Hiba', 'A művelet sikertelen.'); }
    else { showToast('success', status === 'active' ? 'Álláskereső hirdetés jóváhagyva' : 'Álláskereső hirdetés elutasítva'); loadPendingModeration(); }
    setActionLoading(null);
  }

  async function deleteShop(shopId: string) {
    if (!requireAdmin()) return;
    if (!confirm('Biztosan törlöd ezt a boltot?')) return;
    setActionLoading(shopId);
    const { error } = await supabase.from('shops').delete().eq('id', shopId);
    if (error) { showToast('error', 'Hiba', 'A törlés sikertelen.'); }
    else { setShops((prev) => prev.filter((s) => s.id !== shopId)); showToast('success', 'Bolt törölve'); }
    setActionLoading(null);
  }

  async function revokeProducerRights(producerId: string, userId: string) {
    if (!requireAdmin()) return;
    setActionLoading(`revoke-${producerId}`);
    const { error } = await supabase.from('profiles').update({ is_producer_approved: false }).eq('id', userId);
    if (error) { showToast('error', 'Hiba', 'A művelet sikertelen. Ellenőrizd a jogosultságot, és próbáld újra.'); setActionLoading(null); return; }
    showToast('success', 'Termelői jog visszavonva');
    setActionLoading(null);
    loadProducers();
  }

  async function approveProducerApp(appId: string, userId: string, approve: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(appId);
    const { error: appError } = await supabase.from('producer_applications').update({
      status: approve ? 'approved' : 'rejected',
      reviewed_by: user!.id,
      reviewed_at: new Date().toISOString(),
    }).eq('id', appId);
    if (appError) { showToast('error', 'Hiba', 'A kérelem elbírálása sikertelen.'); setActionLoading(null); return; }
    if (approve) {
      const { error: profileError } = await supabase.from('profiles').update({ is_producer_approved: true }).eq('id', userId);
      if (profileError) { showToast('error', 'Hiba', 'A kérelem jóváhagyva, de a termelői jog beállítása sikertelen. Próbáld újra.'); setActionLoading(null); loadProducerApps(); return; }
    }
    showToast('success', approve ? 'Kérelem jóváhagyva' : 'Kérelem elutasítva');
    setActionLoading(null);
    loadProducerApps();
  }

  async function banUser(userId: string, ban: boolean) {
    if (!requireAdmin()) return;
    if (userId === user!.id) { showToast('error', 'Saját fiókodat nem tilthatod le.'); return; }
    setActionLoading(userId);
    const { error } = await supabase.from('profiles').update({ is_banned: ban }).eq('id', userId);
    if (error) { showToast('error', 'A tiltás módosítása sikertelen.'); setActionLoading(null); return; }
    await loadUsers();
    setActionLoading(null);
  }
  async function setVerified(userId: string, verified: boolean) {
    if (!requireAdmin()) return;
    setActionLoading(userId);
    const { error } = await supabase.from('profiles').update({ verified }).eq('id', userId);
    if (error) showToast('error', 'Hiba', 'Az ellenőrzött jelvény módosítása sikertelen.');
    await loadUsers();
    setActionLoading(null);
  }
  async function saveUserLevel(userId: string, level: number, levelTitle: string) {
    if (!requireAdmin()) return;
    const { error } = await supabase.from('profiles').update({ level, level_title: levelTitle || null }).eq('id', userId);
    if (error) { showToast('error', 'Hiba', 'Az admin szint mentése sikertelen.'); return; }
    await loadUsers();
  }
  async function toggleAdmin(userId: string, makeAdmin: boolean) {
    if (!isSuperAdmin) { showToast('error', 'Csak szuperadmin módosíthat admin jogosultságot.'); return; }
    setActionLoading(userId);
    const { error } = await supabase.rpc('set_user_admin', { target_user_id: userId, admin_value: makeAdmin });
    if (error) showToast('error', 'Hiba', 'Az admin jogosultság módosítása sikertelen.');
    else await loadUsers();
    setActionLoading(null);
  }
  async function toggleShopOwner(userId: string, grant: boolean) {
    if (!isSuperAdmin) { showToast('error', 'Csak szuperadmin módosíthatja ezt a jogosultságot.'); return; }
    setActionLoading(userId + '-shop');
    const { error } = await supabase.from('profiles').update({ is_shop_owner: grant }).eq('id', userId);
    if (error) showToast('error', 'Hiba', 'A boltos jogosultság módosítása sikertelen.');
    await loadUsers();
    setActionLoading(null);
  }
  async function toggleAiAccess(userId: string, grant: boolean) {
    if (!isAdmin) return;
    setActionLoading(userId + '-ai');
    const { error } = await supabase.from('profiles').update({ ai_access: grant }).eq('id', userId);
    if (error) showToast('error', 'Hiba', 'Az AI-hozzáférés módosítása sikertelen.');
    await loadUsers();
    setActionLoading(null);
  }
  async function deleteListing(listingId: string) {
    if (!requireAdmin()) return;
    setActionLoading(listingId);
    const { error } = await supabase.from('listings').update({ status: 'deleted' }).eq('id', listingId);
    if (error) { showToast('error', 'Hiba', 'A törlés sikertelen.'); }
    else { setListings((prev) => prev.filter((l) => l.id !== listingId)); showToast('success', 'Törölve', 'Hirdetés eltávolítva.'); }
    setActionLoading(null);
  }
  async function deleteAuction(auctionId: string, listingId: string) {
    if (!requireAdmin()) return;
    setActionLoading(auctionId);
    const [r1, r2] = await Promise.all([
      supabase.from('auctions').update({ status: 'cancelled' }).eq('id', auctionId),
      supabase.from('listings').update({ status: 'deleted' }).eq('id', listingId),
    ]);
    if (r1.error || r2.error) { showToast('error', 'Hiba', 'A törlés sikertelen.'); }
    else { setAuctions((prev) => prev.filter((a) => a.id !== auctionId)); showToast('success', 'Törölve', 'Aukció eltávolítva.'); }
    setActionLoading(null);
  }
  async function deleteJob(jobId: string) {
    if (!requireAdmin()) return;
    setActionLoading(jobId);
    const { error } = await supabase.from('jobs').delete().eq('id', jobId);
    if (error) { showToast('error', 'Hiba', 'A törlés sikertelen.'); }
    else { setJobs((prev) => prev.filter((j) => j.id !== jobId)); showToast('success', 'Törölve', 'Álláshirdetés eltávolítva.'); }
    setActionLoading(null);
  }
  async function deleteSeeker(seekerId: string) {
    if (!requireAdmin()) return;
    setActionLoading(seekerId);
    const { error } = await supabase.from('job_seeker_ads').delete().eq('id', seekerId);
    if (error) { showToast('error', 'Hiba', 'A törlés sikertelen.'); }
    else { setSeekers((prev) => prev.filter((s) => s.id !== seekerId)); showToast('success', 'Törölve', 'Hirdetés eltávolítva.'); }
    setActionLoading(null);
  }
  async function resolveReport(reportId: string, status: 'resolved' | 'dismissed') {
    if (!requireAdmin()) return;
    setActionLoading(reportId);
    const { error } = await supabase.from('reports').update({ status, reviewed_at: new Date().toISOString(), reviewed_by: user!.id }).eq('id', reportId);
    if (error) showToast('error', 'Hiba', 'A bejelentés lezárása sikertelen.');
    await loadReports();
    setActionLoading(null);
  }

  if (authLoading || (user && !ownProfile && !profileError)) {
    return <div className="piac-page-content mx-auto max-w-3xl px-4 py-16 text-center"><p className="font-serif text-2xl text-[#211d1a]">Admin vezérlő betöltése…</p><p className="mt-2 text-sm text-[#6b5f52]">A jogosultság ellenőrzése folyamatban van.</p></div>;
  }
  if (user && !ownProfile && profileError) {
    return <div className="piac-page-content mx-auto max-w-3xl px-4 py-16"><div role="alert" className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 text-center shadow-sm"><Shield className="mx-auto h-10 w-10 text-[#7a1f2b]" /><h1 className="mt-4 font-serif text-3xl text-[#211d1a]">Admin vezérlő</h1><p className="mx-auto mt-2 max-w-md text-sm text-[#6b5f52]">A profilod betöltése nem sikerült, ezért a jogosultságot sem tudjuk ellenőrizni. Ez nem azt jelenti, hogy nincs admin jogod.</p><button type="button" onClick={() => void refreshProfile()} className="mt-6 min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">Újrapróbálom</button></div></div>;
  }
  if (!user || !isAdmin) {
    return <div className="piac-page-content mx-auto max-w-3xl px-4 py-16"><div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 text-center shadow-sm"><Shield className="mx-auto h-10 w-10 text-[#7a1f2b]" /><h1 className="mt-4 font-serif text-3xl text-[#211d1a]">Admin vezérlő</h1><p className="mx-auto mt-2 max-w-md text-sm text-[#6b5f52]">{user ? 'Ehhez a fiókhoz nincs admin jogosultság beállítva. Ha szerinted tévedés, a Supabase profiles táblában ellenőrizni kell az is_admin / is_super_admin mezőt.' : 'Az admin felülethez be kell jelentkezned.'}</p><button type="button" onClick={() => navigate(user ? '/' : '/login')} className="mt-6 rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white">{user ? 'Vissza a főoldalra' : 'Bejelentkezés'}</button></div></div>;
  }

  const filteredUsers = users.filter((u) =>
    !search || u.username?.toLowerCase().includes(search.toLowerCase()) || u.full_name?.toLowerCase().includes(search.toLowerCase())
  );
  const filteredListings = listings.filter((l) =>
    !search || l.title.toLowerCase().includes(search.toLowerCase())
  );
  const filteredAuctions = auctions.filter((a) =>
    !search || a.listing?.title?.toLowerCase().includes(search.toLowerCase())
  );
  const filteredJobs = jobs.filter((j) =>
    !search || j.title.toLowerCase().includes(search.toLowerCase()) || j.company.toLowerCase().includes(search.toLowerCase())
  );
  const filteredSeekers = seekers.filter((s) =>
    !search || s.title.toLowerCase().includes(search.toLowerCase())
  );
  const pendingReports = reports.filter((r) => r.status === 'pending');

  const pendingProducerApps = producerApps.filter((a) => a.status === 'pending');

  const tabs: { id: Tab; label: string; icon: React.ElementType; badge?: number }[] = [
    { id: 'stats', label: 'Áttekintés', icon: BarChart3 },
    { id: 'users', label: 'Felhasználók', icon: Users, badge: users.filter((u) => u.is_banned).length || undefined },
    { id: 'listings', label: 'Hirdetések', icon: LayoutGrid },
    { id: 'auctions', label: 'Aukciók', icon: Gavel },
    { id: 'jobs', label: 'Állások', icon: Briefcase },
    { id: 'seekers', label: 'Munkakeresők', icon: UserSearch },
    { id: 'reports', label: 'Bejelentések', icon: Flag, badge: pendingReports.length || undefined },
    { id: 'scam', label: 'Csalásfigyelő', icon: ShieldAlert },
    { id: 'producers', label: 'Termelők', icon: Leaf, badge: pendingProducerApps.length || undefined },
    { id: 'moderation', label: 'Moderáció', icon: ShieldCheck, badge: (pendingDonations.length + pendingJobs.length + pendingSeekers.length) || undefined },
    { id: 'bugreports', label: 'Hibajelentések', icon: Bug, badge: bugReports.filter((r) => r.status === 'open').length || undefined },
    { id: 'feedback', label: 'Visszajelzések / Ötletfal', icon: MessageCircle, badge: feedbackItems.filter((f) => f.status === 'new').length || undefined },
    // Boltok/Fórum modul indításkor rejtve — fül nem jelenik meg.
    ...(isDeveloper ? [{ id: 'developer' as const, label: 'Weboldal szerkesztő', icon: Code2 }] : []),
  ];

  const activeTab = tabs.find((t) => t.id === tab);

  return (
    <div className="piac-page-content max-w-6xl mx-auto space-y-5 px-3 sm:px-4 py-4 sm:py-6">
      {editingUser && (
        <LevelEditor user={editingUser} onSave={saveUserLevel} onClose={() => setEditingUser(null)} />
      )}

      <WorldZonePageHeader
        zoneId="admin"
        title="Admin vezérlő"
        subtitle="Moderáció, tartalom és rendszer egy helyen"
        count={stats.users}
        countLabel="regisztrált felhasználó"
        compact
        actions={
          <button onClick={loadAll} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all hover:scale-[1.02]"
            style={{ background: 'rgba(122,31,43,0.12)', border: '1px solid rgba(122,31,43,0.35)', color: '#7a1f2b' }}>
            <RefreshCw className="w-3.5 h-3.5" />Frissítés
          </button>
        }
      />

      {/* ── Gyors státusz ───────────────────────────────────────────── */}
      <div className="world-control-room-panel glass rounded-2xl p-4 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${isSuperAdmin ? 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/25' : 'bg-[#7a1f2b]/15 border border-[#7a1f2b]/25'}`}>
            <Shield className={`w-5 h-5 ${isSuperAdmin ? 'text-[#7a1f2b]' : 'text-[#7a1f2b]'}`} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-serif text-base font-bold tracking-tight text-[#211d1a]">Moderációs panel</h2>
              {isSuperAdmin && (
                <span className="text-[9px] font-bold bg-[#7a1f2b]/15 border border-[#7a1f2b]/25 text-[#7a1f2b] px-1.5 py-0.5 rounded-md tracking-wider">Szuperadmin</span>
              )}
            </div>
            <p className="text-[#6b5f52] text-[11px]">Platformkezelés és jóváhagyások</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {pendingReports.length > 0 && (
            <button onClick={() => { setTab('reports'); setSearch(''); }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Flag className="w-3.5 h-3.5" />{pendingReports.length}
            </button>
          )}
          {pendingProducerApps.length > 0 && (
            <button onClick={() => { setTab('producers'); setSearch(''); }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/15 transition-colors">
              <Leaf className="w-3.5 h-3.5" />{pendingProducerApps.length}
            </button>
          )}
        </div>
      </div>

      {/* ── Tab navigation (scrollable pill row) ────────────────────── */}
      <div className="glass rounded-2xl p-1.5 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max" role="tablist" aria-label="Admin fülek">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => { setTab(t.id); setSearch(''); }}
              className={`relative flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-all ${
                tab === t.id
                  ? 'bg-[#f7f1e7] text-[#211d1a] shadow-sm'
                  : 'text-[#6b5f52] hover:text-[#7a1f2b] hover:bg-[#f7f1e7]'
              }`}
            >
              <t.icon className={`w-3.5 h-3.5 flex-shrink-0 ${tab === t.id ? 'text-[#7a1f2b]' : ''}`} />
              {t.label}
              {t.badge ? (
                <span className="ml-0.5 bg-[#7a1f2b] text-white text-[9px] min-w-[16px] h-4 px-1 rounded-full font-bold flex items-center justify-center flex-shrink-0">
                  {t.badge > 9 ? '9+' : t.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* ── Content ─────────────────────────────────────────────────── */}
      <div>
        {/* Active section label */}
        <div className="flex items-center gap-2 mb-4">
          {activeTab && <activeTab.icon className="w-4 h-4 text-[#7a1f2b]" />}
          <h2 className="font-serif font-semibold text-[#211d1a] text-sm">{activeTab?.label}</h2>
          {activeTab?.badge ? (
            <span className="bg-[#7a1f2b]/20 border border-[#7a1f2b]/30 text-[#7a1f2b] text-[11px] px-2 py-0.5 rounded-full font-bold">
              {activeTab.badge}
            </span>
          ) : null}
          <div className="ml-auto h-px flex-1 bg-[#f7f1e7]" />
        </div>

      {loadError && !loading && (<div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-[#7a1f2b]/40 bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]"><span className="flex-1">{loadError}</span><button type="button" onClick={loadAll} className="rounded-full bg-[#7a1f2b] px-4 py-2 font-bold text-white">Újrapróbálom</button></div>)}
      {loading ? (
        <div role="status" aria-live="polite" aria-label="Admin adatok betöltése" className="grid grid-cols-2 gap-3 animate-pulse">
          {Array.from({ length: 4 }).map((_, i) => <div key={i} className="glass-bubble rounded-2xl h-24" />)}
        </div>
      ) : (
        <>
          {/* ── STATS TAB ─────────────────────────────────────────────────── */}
          {tab === 'stats' && (
            <div className="space-y-6">

              {/* KPI row */}
              <div>
                <SectionTitle>Platform összesítő</SectionTitle>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <StatCard icon={Users} label="Felhasználók" value={stats.users} />
                  <StatCard icon={LayoutGrid} label="Nem törölt hirdetések" value={stats.listings} />
                  <StatCard icon={Gavel} label="Aktív aukciók" value={stats.auctions} color="text-[#7a1f2b]" />
                  <StatCard icon={Store} label="Aktív régi boltok" value={stats.shops} color="text-[#7a1f2b]" />
                  <StatCard icon={Briefcase} label="Álláshirdetések" value={stats.jobs} color="text-[#7a1f2b]" />
                  <StatCard icon={UserSearch} label="Munkakeresők" value={stats.seekers} color="text-[#7a1f2b]" />
                  <StatCard icon={Flag} label="Függő bejelentések" value={stats.reports} color="text-[#7a1f2b]" />
                </div>
              </div>

              {/* User levels */}
              <div className="glass rounded-2xl p-5">
                <SectionTitle>Admin szintek (kézi beállítás, nem nyilvános rang)</SectionTitle>
                <div className="grid grid-cols-5 gap-2">
                  {[1, 2, 3, 4, 5].map((lvl) => {
                    const count = users.filter((u) => (u.level ?? 1) === lvl).length;
                    const pct = users.length > 0 ? Math.round((count / users.length) * 100) : 0;
                    return (
                      <div key={lvl} className={`rounded-xl p-3 text-center border ${LEVEL_COLORS[lvl]}`}>
                        <p className="text-lg font-bold">{count}</p>
                        <p className="text-[10px] opacity-70 mt-0.5">{lvl}. admin szint</p>
                        <p className="text-[10px] opacity-50">{pct}%</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Two column: banned + admins */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Banned users */}
                <div className="glass rounded-2xl p-5">
                  <SectionTitle>Tiltott felhasználók ({users.filter((u) => u.is_banned).length})</SectionTitle>
                  {users.filter((u) => u.is_banned).length === 0 ? (
                    <p className="text-[#6b5f52] text-sm">Nincs tiltott felhasználó</p>
                  ) : (
                    <div className="space-y-2">
                      {users.filter((u) => u.is_banned).map((u) => (
                        <div key={u.id} className="flex items-center justify-between glass-pill px-3 py-2 rounded-xl">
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
                  <div className="glass rounded-2xl p-5 border border-[#7a1f2b]/10">
                    <SectionTitle>Adminisztrátorok</SectionTitle>
                    {users.filter((u) => u.is_admin && !u.is_super_admin).length === 0 ? (
                      <p className="text-[#6b5f52] text-sm">Nincs más admin</p>
                    ) : (
                      <div className="space-y-2">
                        {users.filter((u) => u.is_admin && !u.is_super_admin).map((u) => (
                          <div key={u.id} className="flex items-center justify-between glass-pill px-3 py-2 rounded-xl">
                            <span className="text-sm text-[#211d1a]">{u.full_name || u.username || u.id.slice(0, 8)}</span>
                            <button onClick={() => toggleAdmin(u.id, false)} disabled={actionLoading === u.id}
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

              {/* Shop owners + AI access in a 2-col grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="glass rounded-2xl p-5">
                  <SectionTitle>Boltnyitási joggal rendelkezők ({users.filter((u) => u.is_shop_owner).length})</SectionTitle>
                  {users.filter((u) => u.is_shop_owner).length === 0 ? (
                    <p className="text-[#6b5f52] text-sm">Még senki</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {users.filter((u) => u.is_shop_owner).map((u) => (
                        <div key={u.id} className="inline-flex items-center gap-2 glass-pill px-3 py-1.5 rounded-xl text-sm">
                          <Store className="w-3.5 h-3.5 text-[#7a1f2b]" />
                          <span className="text-[#211d1a]">{u.full_name || u.username || u.id.slice(0, 8)}</span>
                          {isSuperAdmin && (
                            <button onClick={() => toggleShopOwner(u.id, false)} disabled={actionLoading === u.id + '-shop'}
                              className="text-[10px] text-[#6b5f52] hover:text-[#5f1620] transition-colors ml-1">
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="glass rounded-2xl p-5 border border-[#7a1f2b]/10">
                  <SectionTitle>AI Asszisztens hozzáférés ({users.filter((u) => u.ai_access).length})</SectionTitle>
                  {users.filter((u) => u.ai_access).length === 0 ? (
                    <p className="text-[#6b5f52] text-sm">Még senki</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {users.filter((u) => u.ai_access).map((u) => (
                        <div key={u.id} className="inline-flex items-center gap-2 glass-pill px-3 py-1.5 rounded-xl text-sm border border-[#7a1f2b]/15">
                          <Wifi className="w-3.5 h-3.5 text-[#7a1f2b]" />
                          <span className="text-[#211d1a]">{u.full_name || u.username || u.id.slice(0, 8)}</span>
                          {isSuperAdmin && (
                            <button onClick={() => toggleAiAccess(u.id, false)} disabled={actionLoading === u.id + '-ai'}
                              className="text-[10px] text-[#6b5f52] hover:text-[#5f1620] transition-colors ml-1">
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent registrations */}
              <div className="glass rounded-2xl p-5">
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
              {/* Search */}
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Keresés neve vagy felhasználóneve alapján…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredUsers.length} fő</span>
              </div>

              {/* Banned users section */}
              {filteredUsers.some((u) => u.is_banned) && (
                <div className="glass rounded-2xl overflow-hidden border border-[#7a1f2b]/10">
                  <div className="px-4 py-3 border-b border-[#e3d5bd] flex items-center gap-2">
                    <Ban className="w-4 h-4 text-[#7a1f2b]" />
                    <SectionTitle>Tiltott felhasználók</SectionTitle>
                  </div>
                  <div className="divide-y divide-white/3">
                    {filteredUsers.filter((u) => u.is_banned).map((u) => (
                      <UserRow key={u.id} u={u} currentUserId={user!.id} isSuperAdmin={isSuperAdmin} actionLoading={actionLoading}
                        onBan={banUser} onVerify={setVerified} onAdmin={toggleAdmin} onShopOwner={toggleShopOwner} onLevel={setEditingUser} onAiAccess={toggleAiAccess} navigate={navigate} />
                    ))}
                  </div>
                </div>
              )}

              {/* Normal users */}
              <div className="glass rounded-2xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#e3d5bd] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#6b5f52]" />
                  <SectionTitle>Összes felhasználó</SectionTitle>
                </div>
                <div className="divide-y divide-white/3">
                  {filteredUsers.filter((u) => !u.is_banned).map((u) => (
                    <UserRow key={u.id} u={u} currentUserId={user!.id} isSuperAdmin={isSuperAdmin} actionLoading={actionLoading}
                      onBan={banUser} onVerify={setVerified} onAdmin={toggleAdmin} onShopOwner={toggleShopOwner} onLevel={setEditingUser} onAiAccess={toggleAiAccess} navigate={navigate} />
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── LISTINGS TAB ──────────────────────────────────────────────── */}
          {tab === 'listings' && (
            <div className="space-y-4">
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Hirdetés keresése…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredListings.length} db</span>
              </div>
              <div className="glass rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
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
                            }`}>{l.status}</span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button onClick={() => navigate(`/listing/${l.id}`)} className="p-1.5 glass-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors"><Eye className="w-3.5 h-3.5" /></button>
                              <button onClick={() => deleteListing(l.id)} disabled={actionLoading === l.id}
                                className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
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
                  <SectionTitle>Függő bejelentések ({pendingReports.length})</SectionTitle>
                  <div className="space-y-2">
                    {pendingReports.map((report) => (
                      <ReportCard key={report.id} report={report} actionLoading={actionLoading} onResolve={resolveReport} onBan={banUser} />
                    ))}
                  </div>
                </div>
              )}

              {/* Resolved */}
              {reports.filter((r) => r.status !== 'pending').length > 0 && (
                <div>
                  <SectionTitle>Lezárt bejelentések</SectionTitle>
                  <div className="space-y-2">
                    {reports.filter((r) => r.status !== 'pending').map((report) => (
                      <ReportCard key={report.id} report={report} actionLoading={actionLoading} onResolve={resolveReport} onBan={banUser} />
                    ))}
                  </div>
                </div>
              )}

              {reports.length === 0 && (
                <div className="glass rounded-2xl p-12 text-center">
                  <Flag className="w-10 h-10 text-[#6b5f52] mx-auto mb-3" />
                  <p className="text-[#6b5f52]">Nincs bejelentés</p>
                </div>
              )}
            </div>
          )}

          {/* ── AUCTIONS TAB ──────────────────────────────────────────────── */}
          {tab === 'auctions' && (
            <div className="space-y-4">
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Aukció keresése…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredAuctions.length} db</span>
              </div>
              <div className="glass rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                        <th className="text-left px-4 py-3">Hirdetés</th>
                        <th className="text-left px-4 py-3">Eladó</th>
                        <th className="text-left px-4 py-3">Jelenlegi ár</th>
                        <th className="text-left px-4 py-3">Licitek száma</th>
                        <th className="text-left px-4 py-3">Állapot</th>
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
                            }`}>{a.status}</span>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{a.ends_at ? new Date(a.ends_at).toLocaleDateString('hu-HU') : '—'}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {a.listing?.id && (
                                <button onClick={() => navigate(`/listing/${a.listing!.id}`)}
                                  className="p-1.5 glass-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button onClick={() => deleteAuction(a.id, a.listing_id)} disabled={actionLoading === a.id}
                                className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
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
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Állás keresése…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredJobs.length} db</span>
              </div>
              <div className="glass rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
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
                              <p className="text-[10px] text-[#6b5f52] truncate max-w-[160px]">{j.company}</p>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{j.poster?.full_name || j.poster?.username || '—'}</td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{j.category}</td>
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
                            }`}>{j.status}</span>
                          </td>
                          <td className="px-4 py-3 text-[#6b5f52] text-xs">{formatRelativeTime(j.created_at)}</td>
                          <td className="px-4 py-3 text-right">
                            <button onClick={() => deleteJob(j.id)} disabled={actionLoading === j.id}
                              className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Munkakereső keresése…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{filteredSeekers.length} db</span>
              </div>
              <div className="glass rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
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
                            <button onClick={() => deleteSeeker(s.id)} disabled={actionLoading === s.id}
                              className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
          {tab === 'scam' && <ScamTab />}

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
                {producerApps.length === 0 ? (
                  <div className="glass rounded-2xl p-8 text-center text-[#6b5f52]">Nincsenek termelői kérelmek.</div>
                ) : (
                  <div className="space-y-2">
                    {producerApps.map((app) => (
                      <div key={app.id} className="glass rounded-2xl p-4 flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-medium text-[#211d1a] text-sm">
                              {(app as any).profile?.full_name || (app as any).profile?.username || 'Felhasználó'}
                            </p>
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                              app.status === 'pending' ? 'bg-[#7a1f2b]/20 text-[#7a1f2b]' :
                              app.status === 'approved' ? 'bg-[#7a1f2b]/20 text-[#7a1f2b]' :
                              'bg-[#7a1f2b]/20 text-[#7a1f2b]'
                            }`}>
                              {app.status === 'pending' ? 'Függőben' : app.status === 'approved' ? 'Jóváhagyva' : 'Elutasítva'}
                            </span>
                          </div>
                          {app.message && <p className="text-xs text-[#6b5f52] mt-1 leading-relaxed">{app.message}</p>}
                          <p className="text-xs text-[#6b5f52] mt-1">{new Date(app.created_at).toLocaleDateString('hu-HU')}</p>
                        </div>
                        {app.status === 'pending' && (
                          <div className="flex gap-2 flex-shrink-0">
                            <button
                              onClick={() => approveProducerApp(app.id, app.user_id, true)}
                              disabled={actionLoading === app.id}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 text-[#7a1f2b] border border-[#7a1f2b]/25 text-xs font-medium hover:scale-105 transition-all disabled:opacity-50"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Jóváhagyás
                            </button>
                            <button
                              onClick={() => approveProducerApp(app.id, app.user_id, false)}
                              disabled={actionLoading === app.id}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 text-[#7a1f2b] border border-[#7a1f2b]/25 text-xs font-medium hover:scale-105 transition-all disabled:opacity-50"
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

              {/* Aktív termelők */}
              <div className="space-y-3">
                <h2 className="font-bold text-[#211d1a] flex items-center gap-2">
                  <Leaf className="w-5 h-5 text-[#7a1f2b]" /> Aktív termelők
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#e3d5bd] text-[#6b5f52] font-semibold">{producers.length} db</span>
                </h2>
                {producers.length === 0 ? (
                  <div className="glass rounded-2xl p-8 text-center text-[#6b5f52]">Nincsenek regisztrált termelők.</div>
                ) : (
                  <div className="glass rounded-2xl overflow-hidden">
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
                              {p.is_verified
                                ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#7a1f2b]/20 text-[#7a1f2b] font-semibold">Admin által jóváhagyott</span>
                                : <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#e3d5bd] text-[#6b5f52] font-semibold">Normál</span>
                              }
                            </td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs">{formatRelativeTime(p.created_at)}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => revokeProducerRights(p.id, p.user_id)}
                                  disabled={!!actionLoading}
                                  className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50"
                                  title="Jog visszavonása (profil megmarad)"
                                >
                                  <ShieldOff className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => deleteProducer(p.id, p.user_id)}
                                  disabled={!!actionLoading}
                                  className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50"
                                  title="Termelő törlése (profil + jog törlése)"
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
              {/* Pending donations */}
              <div>
                <h3 className="text-sm font-bold text-[#211d1a] mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-rose-400" />
                  Jóváhagyásra váró adománygyűjtések
                  {pendingDonations.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#7a1f2b]/15 text-[#7a1f2b] text-xs font-bold border border-[#7a1f2b]/20">
                      {pendingDonations.length}
                    </span>
                  )}
                </h3>
                {pendingDonations.length === 0 ? (
                  <div className="glass-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">
                    Nincs jóváhagyásra váró kampány
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingDonations.map((d: any) => (
                      <div key={d.id} className="glass-bubble rounded-2xl p-4 flex items-start gap-4">
                        {d.images?.[0] && (
                          <img src={d.images[0]} alt="" className="w-16 h-16 rounded-xl object-cover flex-shrink-0" />
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[#211d1a] text-sm">{d.title}</p>
                          <p className="text-xs text-[#6b5f52] mt-0.5 line-clamp-2">{d.description}</p>
                          <div className="flex items-center gap-3 mt-2 text-xs text-[#6b5f52]">
                            <span>Szervező: <strong className="text-[#6b5f52]">{d.creator?.full_name || d.creator?.username}</strong></span>
                            <span>Megbízhatósági szint: <strong className="text-[#6b5f52]">{d.creator?.trust_level ?? 1}</strong></span>
                            {d.goal_amount > 0 && <span>Cél: <strong className="text-[#7a1f2b]">{d.goal_amount.toLocaleString('hu-HU')} Ft</strong></span>}
                          </div>
                        </div>
                        <div className="flex gap-2 flex-shrink-0">
                          <button
                            onClick={() => moderateDonation(d.id, 'active')}
                            disabled={actionLoading === d.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />Jóváhagy
                          </button>
                          <button
                            onClick={() => moderateDonation(d.id, 'rejected')}
                            disabled={actionLoading === d.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />Elutasít
                          </button>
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
                  <div className="glass-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">
                    Nincs jóváhagyásra váró állás
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingJobs.map((j: any) => (
                      <div key={j.id} className="glass-bubble rounded-2xl p-4 flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-[#211d1a] text-sm">{j.title}</p>
                          <p className="text-xs text-[#6b5f52] mt-0.5">{j.company} — {j.location}</p>
                          <p className="text-xs text-[#6b5f52] mt-1 line-clamp-2">{j.description}</p>
                          <div className="flex items-center gap-3 mt-2 text-xs text-[#6b5f52]">
                            <span>Feladó: <strong className="text-[#6b5f52]">{j.poster?.full_name || j.poster?.username}</strong></span>
                            <span>Megbízhatósági szint: <strong className="text-[#6b5f52]">{j.poster?.trust_level ?? 1}</strong></span>
                          </div>
                        </div>
                        <div className="flex gap-2 flex-shrink-0">
                          <button
                            onClick={() => moderateJob(j.id, 'active')}
                            disabled={actionLoading === j.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />Jóváhagy
                          </button>
                          <button
                            onClick={() => moderateJob(j.id, 'rejected')}
                            disabled={actionLoading === j.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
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
                  <div className="glass-bubble rounded-2xl p-8 text-center text-[#6b5f52] text-sm">
                    Nincs jóváhagyásra váró álláskereső hirdetés
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pendingSeekers.map((s: any) => (
                      <div key={s.id} className="glass-bubble rounded-2xl p-4 flex items-start gap-4">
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
                          <button
                            onClick={() => moderateSeekerAd(s.id, 'active')}
                            disabled={actionLoading === s.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
                          >
                            <CheckCircle className="w-3.5 h-3.5" />Jóváhagy
                          </button>
                          <button
                            onClick={() => moderateSeekerAd(s.id, 'rejected')}
                            disabled={actionLoading === s.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#7a1f2b]/15 border border-[#7a1f2b]/20 text-[#7a1f2b] text-xs font-semibold hover:bg-[#7a1f2b]/25 transition-all disabled:opacity-50"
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

          {/* ── FORUM TAB ─────────────────────────────────────────────────── */}
          {tab === 'forum' && (
            <div className="space-y-4">
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Téma keresése cím vagy szerző alapján…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">
                  {forumThreads.filter((t) => !search || t.title.toLowerCase().includes(search.toLowerCase()) || (t.author?.full_name || t.author?.username || '').toLowerCase().includes(search.toLowerCase())).length} db
                </span>
              </div>

              <div className="glass rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                        <th className="text-left px-4 py-3">Cím</th>
                        <th className="text-left px-4 py-3">Szerző</th>
                        <th className="text-left px-4 py-3">Kategória</th>
                        <th className="text-left px-4 py-3">Válaszok</th>
                        <th className="text-left px-4 py-3">Állapot</th>
                        <th className="text-left px-4 py-3">Létrehozva</th>
                        <th className="text-right px-4 py-3">Műveletek</th>
                      </tr>
                    </thead>
                    <tbody>
                      {forumThreads
                        .filter((t) => !search || t.title.toLowerCase().includes(search.toLowerCase()) || (t.author?.full_name || t.author?.username || '').toLowerCase().includes(search.toLowerCase()))
                        .map((t) => (
                          <tr key={t.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                            <td className="px-4 py-3 max-w-[220px]">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {t.is_pinned && <Pin className="w-3 h-3 text-[#7a1f2b] flex-shrink-0" />}
                                {t.is_locked && <Lock className="w-3 h-3 text-[#6b5f52] flex-shrink-0" />}
                                <p className="font-medium text-[#211d1a] text-xs line-clamp-1">{t.title}</p>
                              </div>
                              <p className="text-[10px] text-[#6b5f52] mt-0.5 line-clamp-1">{t.content.slice(0, 60)}...</p>
                            </td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs whitespace-nowrap">{t.author?.full_name || t.author?.username || '—'}</td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs">{(t.category as any)?.name || '—'}</td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs text-center">{t.reply_count}</td>
                            <td className="px-4 py-3">
                              <span className={`text-[10px] px-2 py-0.5 rounded-lg border ${
                                t.status === 'active' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
                                'bg-[#f7f1e7] border-[#e3d5bd] text-[#6b5f52]'
                              }`}>{t.status === 'active' ? 'Aktív' : t.status}</span>
                            </td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs whitespace-nowrap">{formatRelativeTime(t.created_at)}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => adminTogglePin(t)}
                                  disabled={actionLoading === 'pin-' + t.id}
                                  title={t.is_pinned ? 'Kitűzés megszüntetése' : 'Kitűzés'}
                                  className={`p-1.5 glass-pill rounded-lg transition-colors ${t.is_pinned ? 'text-[#7a1f2b] hover:text-[#5f1620]' : 'text-[#6b5f52] hover:text-[#5f1620]'}`}>
                                  <Pin className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => adminToggleLock(t)}
                                  disabled={actionLoading === 'lock-' + t.id}
                                  title={t.is_locked ? 'Zárolás feloldása' : 'Téma zárolása'}
                                  className={`p-1.5 glass-pill rounded-lg transition-colors ${t.is_locked ? 'text-[#7a1f2b] hover:text-[#7a1f2b]' : 'text-[#6b5f52] hover:text-[#7a1f2b]'}`}>
                                  <Lock className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => adminDeleteThread(t.id)}
                                  disabled={actionLoading === t.id}
                                  title="Téma törlése"
                                  className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      {forumThreads.length === 0 && (
                        <tr><td colSpan={7} className="px-4 py-10 text-center text-[#6b5f52] text-sm">Nincs fórum téma</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ── BUG REPORTS TAB ───────────────────────────────────────────── */}
          {tab === 'bugreports' && (
            <div className="space-y-4">
              {/* Filter bar */}
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Keresés cím alapján…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{bugReports.length} db</span>
              </div>

              {/* Open reports */}
              {['open', 'in_progress', 'resolved', 'closed', 'duplicate'].map((status) => {
                const items = bugReports.filter((r) =>
                  r.status === status &&
                  (!search || r.title.toLowerCase().includes(search.toLowerCase()) || r.description?.toLowerCase().includes(search.toLowerCase()))
                );
                if (items.length === 0) return null;

                const statusMeta: Record<string, { label: string; color: string; dot: string }> = {
                  open:        { label: 'Nyitott',      color: 'text-[#7a1f2b]', dot: 'bg-amber-400' },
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

              {bugReports.filter((r) => !search || r.title.toLowerCase().includes(search.toLowerCase())).length === 0 && (
                <div className="glass rounded-2xl p-12 text-center">
                  <Bug className="w-10 h-10 text-[#6b5f52] mx-auto mb-3" />
                  <p className="text-[#6b5f52]">Nincs hibajelentés</p>
                </div>
              )}
            </div>
          )}

          {tab === 'feedback' && (
            <div className="space-y-3">
              {feedbackError && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]"><span className="flex-1">{feedbackError}</span><button type="button" onClick={loadFeedback} className="rounded-full bg-[#7a1f2b] px-4 py-2 font-bold text-white">Újrapróbálom</button></div>}
              {!feedbackError && feedbackItems.length === 0 && <div className="glass rounded-2xl p-12 text-center"><p className="text-[#6b5f52]">Még nincs visszajelzés</p></div>}
              {feedbackItems.map((f) => (
                <div key={f.id} className="glass rounded-2xl p-4 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-[#7a1f2b]/10 px-2 py-1 font-bold text-[#7a1f2b]">{{ bug: 'Hiba', idea: 'Ötlet', question: 'Kérdés' }[(f.category || f.type) as string] || f.category || f.type}</span>
                    <span className="text-[#6b5f52]">{formatRelativeTime(f.created_at)}{(f.page_url || f.page_path) ? ` • ${f.page_url || f.page_path}` : ''}</span>
                  </div>
                  <p className="text-sm text-[#211d1a]">{f.message}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[['new','Új'],['reviewed','Vizsgáljuk'],['planned','Tervezve'],['done','Elkészült'],['rejected','Elutasítva']].map(([value,label]) => (
                      <button key={value} type="button" aria-pressed={f.status === value} onClick={() => setFeedbackStatus(f.id, value)} className={f.status === value ? 'rounded-full bg-[#7a1f2b] px-3 py-1.5 text-xs font-bold text-white' : 'glass-pill rounded-full px-3 py-1.5 text-xs text-[#6b5f52]'}>{label}</button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'developer' && isDeveloper && <DeveloperStudioTab />}

          {/* ── SHOPS TAB ─────────────────────────────────────────────────── */}
          {tab === 'shops' && (
            <div className="space-y-4">
              <div className="glass rounded-2xl px-4 py-3 flex items-center gap-3">
                <Search className="w-4 h-4 text-[#6b5f52] flex-shrink-0" />
                <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Bolt neve vagy helyszín…"
                  className="flex-1 bg-transparent text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm" />
                <span className="text-xs text-[#6b5f52] flex-shrink-0">{shops.filter((s) => !search || s.name?.toLowerCase().includes(search.toLowerCase()) || s.location?.toLowerCase().includes(search.toLowerCase())).length} db</span>
              </div>
              <div className="glass rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#e3d5bd] text-[#6b5f52] text-xs">
                        <th className="text-left px-4 py-3">Bolt neve</th>
                        <th className="text-left px-4 py-3">Tulajdonos</th>
                        <th className="text-left px-4 py-3">Helyszín</th>
                        <th className="text-left px-4 py-3">Kategória</th>
                        <th className="text-left px-4 py-3">Állapot</th>
                        <th className="text-right px-4 py-3">Műveletek</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shops
                        .filter((s) => !search || s.name?.toLowerCase().includes(search.toLowerCase()) || s.location?.toLowerCase().includes(search.toLowerCase()))
                        .map((s) => (
                          <tr key={s.id} className="border-b border-[#e3d5bd] hover:bg-[#f7f1e7] transition-colors">
                            <td className="px-4 py-3">
                              <p className="font-medium text-[#211d1a] text-xs truncate max-w-[180px]">{s.name}</p>
                              <p className="text-[10px] text-[#6b5f52]">/{s.slug}</p>
                            </td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs">{s.owner?.full_name || s.owner?.username || '—'}</td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs truncate max-w-[120px]">{s.location || '—'}</td>
                            <td className="px-4 py-3 text-[#6b5f52] text-xs">{s.category || '—'}</td>
                            <td className="px-4 py-3">
                              <span className={`text-[10px] px-2 py-0.5 rounded-lg border ${
                                s.is_active
                                  ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]'
                                  : 'bg-[#f7f1e7] border-[#e3d5bd] text-[#6b5f52]'
                              }`}>{s.is_active ? 'Aktív' : 'Inaktív'}</span>
                              {s.is_verified && (
                                <span className="ml-1 text-[10px] px-2 py-0.5 rounded-lg border bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]">Admin által jóváhagyott</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                <button onClick={() => navigate(`/shops/${s.slug}`)}
                                  className="p-1.5 glass-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => deleteShop(s.id)} disabled={actionLoading === s.id}
                                  className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  {shops.filter((s) => !search || s.name?.toLowerCase().includes(search.toLowerCase()) || s.location?.toLowerCase().includes(search.toLowerCase())).length === 0 && (
                    <div className="py-12 text-center text-[#6b5f52] text-sm">{search ? 'Nincs a keresésnek megfelelő bolt.' : 'Nincsenek boltok'}</div>
                  )}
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
function UserRow({ u, currentUserId, isSuperAdmin, actionLoading, onBan, onVerify, onAdmin, onShopOwner, onLevel, onAiAccess, navigate }: {
  u: Profile;
  currentUserId: string;
  isSuperAdmin: boolean;
  actionLoading: string | null;
  onBan: (id: string, ban: boolean) => void;
  onVerify: (id: string, v: boolean) => void;
  onAdmin: (id: string, v: boolean) => void;
  onShopOwner: (id: string, v: boolean) => void;
  onLevel: (u: Profile) => void;
  onAiAccess: (id: string, v: boolean) => void;
  navigate: (path: string) => void;
}) {
  const isCurrentUser = u.id === currentUserId;
  const canModify = !isCurrentUser && !u.is_super_admin;
  const lvl = u.level ?? 1;

  return (
    <div className={`px-4 py-3 flex items-center gap-3 flex-wrap transition-colors ${u.is_banned ? 'bg-[#7a1f2b]/3' : 'hover:bg-white/[0.015]'}`}>
      {/* Identity — clickable to profile */}
      <div className="flex-1 min-w-[160px]">
        <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
          <button
            onClick={() => navigate(`/profile/${u.id}`)}
            className="font-semibold text-[#211d1a] text-sm hover:text-[#5f1620] transition-colors text-left"
          >
            {u.full_name || u.username || 'Névtelen'}
          </button>
          {u.is_super_admin && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md">Szuperadmin</span>}
          {u.is_admin && !u.is_super_admin && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md">ADMIN</span>}
          {u.is_shop_owner && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><Store className="w-2.5 h-2.5" />BOLT</span>}
          {u.ai_access && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><Wifi className="w-2.5 h-2.5" />AI</span>}
          {u.is_banned && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><Ban className="w-2.5 h-2.5" />TILTOTT</span>}
          {u.verified && <span className="text-[9px] font-bold text-[#7a1f2b] bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 px-1.5 py-0.5 rounded-md flex items-center gap-0.5"><CheckCircle className="w-2.5 h-2.5" />Ellenőrzött</span>}
          {isCurrentUser && <span className="text-[9px] text-[#6b5f52] px-1.5 py-0.5 rounded-md bg-[#f7f1e7]">te</span>}
        </div>
        <div className="flex items-center gap-2">
          {u.username && <p className="text-[11px] text-[#6b5f52]">@{u.username}</p>}
          <p className="text-[10px] text-[#6b5f52]">{formatRelativeTime(u.created_at)}</p>
        </div>
      </div>

      {/* Level badge */}
      <button
        onClick={() => canModify && onLevel(u)}
        disabled={!canModify}
        title="Admin szint szerkesztése (nem a nyilvános rang)"
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-semibold transition-all ${LEVEL_COLORS[lvl]} ${canModify ? 'hover:scale-105 cursor-pointer' : 'opacity-50 cursor-default'}`}
      >
        Admin szint {lvl}{u.level_title ? ` · ${u.level_title}` : ''}
        {canModify && <ChevronDown className="w-2.5 h-2.5 opacity-60" />}
      </button>

      {/* Actions */}
      {canModify && (
        <div className="flex items-center gap-1 flex-wrap">
          {isSuperAdmin && (
            u.is_admin
              ? <button onClick={() => onAdmin(u.id, false)} disabled={actionLoading === u.id}
                  title="Admin jog elvétele"
                  className="p-1.5 rounded-lg bg-[#7a1f2b]/10 hover:bg-[#7a1f2b]/20 text-[#7a1f2b] transition-colors disabled:opacity-40">
                  <ShieldOff className="w-3.5 h-3.5" />
                </button>
              : <button onClick={() => onAdmin(u.id, true)} disabled={actionLoading === u.id}
                  title="Admin joggá tétel"
                  className="p-1.5 rounded-lg bg-[#f7f1e7] hover:bg-[#7a1f2b]/10 text-[#6b5f52] hover:text-[#5f1620] transition-colors disabled:opacity-40">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </button>
          )}
          {isSuperAdmin && (
            u.is_shop_owner
              ? <button onClick={() => onShopOwner(u.id, false)} disabled={actionLoading === u.id + '-shop'}
                  title="Bolt jog elvétele"
                  className="p-1.5 rounded-lg bg-[#7a1f2b]/10 hover:bg-[#f7f1e7] text-[#7a1f2b] hover:text-[#7a1f2b] transition-colors disabled:opacity-40">
                  <Store className="w-3.5 h-3.5" />
                </button>
              : <button onClick={() => onShopOwner(u.id, true)} disabled={actionLoading === u.id + '-shop'}
                  title="Bolt jog adása"
                  className="p-1.5 rounded-lg bg-[#f7f1e7] hover:bg-[#7a1f2b]/10 text-[#6b5f52] hover:text-[#7a1f2b] transition-colors disabled:opacity-40">
                  <Store className="w-3.5 h-3.5" />
                </button>
          )}
          {canModify && (
            u.ai_access
              ? <button onClick={() => onAiAccess(u.id, false)} disabled={actionLoading === u.id + '-ai'}
                  title="AI jog elvétele"
                  className="p-1.5 rounded-lg bg-[#7a1f2b]/10 hover:bg-[#f7f1e7] text-[#7a1f2b] hover:text-[#7a1f2b] transition-colors disabled:opacity-40">
                  <Wifi className="w-3.5 h-3.5" />
                </button>
              : <button onClick={() => onAiAccess(u.id, true)} disabled={actionLoading === u.id + '-ai'}
                  title="AI jog adása"
                  className="p-1.5 rounded-lg bg-[#f7f1e7] hover:bg-[#7a1f2b]/10 text-[#6b5f52] hover:text-[#7a1f2b] transition-colors disabled:opacity-40">
                  <Wifi className="w-3.5 h-3.5" />
                </button>
          )}
          {u.verified
            ? <button onClick={() => onVerify(u.id, false)} disabled={actionLoading === u.id}
                title="Verifikáció elvétele"
                className="p-1.5 rounded-lg bg-[#7a1f2b]/10 hover:bg-[#f7f1e7] text-[#7a1f2b] hover:text-[#7a1f2b] transition-colors disabled:opacity-40">
                <CheckCircle className="w-3.5 h-3.5" />
              </button>
            : <button onClick={() => onVerify(u.id, true)} disabled={actionLoading === u.id}
                title="Verifikálás"
                className="p-1.5 rounded-lg bg-[#f7f1e7] hover:bg-[#7a1f2b]/10 text-[#6b5f52] hover:text-[#7a1f2b] transition-colors disabled:opacity-40">
                <CheckCircle className="w-3.5 h-3.5" />
              </button>
          }
          {u.is_banned
            ? <button onClick={() => onBan(u.id, false)} disabled={actionLoading === u.id}
                title="Tiltás feloldása"
                className="p-1.5 rounded-lg bg-[#7a1f2b]/10 hover:bg-[#7a1f2b]/20 text-[#7a1f2b] transition-colors disabled:opacity-40">
                <CheckCircle className="w-3.5 h-3.5" />
              </button>
            : <button onClick={() => onBan(u.id, true)} disabled={actionLoading === u.id}
                title="Felhasználó tiltása"
                className="p-1.5 rounded-lg bg-[#f7f1e7] hover:bg-[#7a1f2b]/10 text-[#6b5f52] hover:text-[#5f1620] transition-colors disabled:opacity-40">
                <Ban className="w-3.5 h-3.5" />
              </button>
          }
        </div>
      )}
    </div>
  );
}

// ── Bug Report Admin Card ─────────────────────────────────────────────────────
const BUG_TYPE_META: Record<string, { label: string; Icon: React.ElementType; color: string }> = {
  bug:         { label: 'Hiba',               Icon: Bug,         color: 'text-[#7a1f2b]' },
  suggestion:  { label: 'Fejlesztési ötlet',  Icon: Lightbulb,   color: 'text-[#7a1f2b]' },
  improvement: { label: 'Javítási javaslat',  Icon: Zap,         color: 'text-[#7a1f2b]' },
  question:    { label: 'Kérdés a csapatnak', Icon: HelpCircle,  color: 'text-[#7a1f2b]' },
};
const BUG_PRIORITY_META: Record<string, { label: string; color: string }> = {
  low:      { label: 'Alacsony', color: 'text-[#6b5f52] bg-[#f7f1e7] border-[#e3d5bd]' },
  medium:   { label: 'Közepes',  color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
  high:     { label: 'Magas',    color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
  critical: { label: 'Kritikus', color: 'text-[#7a1f2b] bg-[#7a1f2b]/10 border-[#7a1f2b]/20' },
};
const BUG_STATUS_OPTIONS = [
  { value: 'open',        label: 'Nyitott' },
  { value: 'in_progress', label: 'Folyamatban' },
  { value: 'resolved',    label: 'Megoldva' },
  { value: 'closed',      label: 'Lezárva' },
  { value: 'duplicate',   label: 'Duplikált' },
];

function BugReportAdminCard({ report, actionLoading, onUpdate, onDelete }: {
  report: BugReport;
  actionLoading: string | null;
  onUpdate: (id: string, updates: Partial<BugReport>) => void;
  onDelete: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [adminNote, setAdminNote] = useState(report.admin_note || '');
  const [savingNote, setSavingNote] = useState(false);
  const typeMeta = BUG_TYPE_META[report.type] ?? BUG_TYPE_META.bug;
  const priorityMeta = BUG_PRIORITY_META[report.priority] ?? BUG_PRIORITY_META.medium;
  const TypeIcon = typeMeta.Icon;

  async function saveNote() {
    setSavingNote(true);
    await onUpdate(report.id, { admin_note: adminNote });
    setSavingNote(false);
  }

  return (
    <div className="glass rounded-2xl overflow-hidden border border-[#e3d5bd]">
      <div className="p-4">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <TypeIcon className={`w-3.5 h-3.5 flex-shrink-0 ${typeMeta.color}`} />
              <p className="font-semibold text-[#211d1a] text-sm line-clamp-1">{report.title}</p>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-[10px]">
              <span className={`px-2 py-0.5 rounded-lg border font-semibold ${priorityMeta.color}`}>{priorityMeta.label}</span>
              <span className="text-[#6b5f52]">{typeMeta.label}</span>
              <span className="text-[#6b5f52]">{report.reporter?.full_name || report.reporter?.username || '—'}</span>
              <span className="text-[#6b5f52]">{formatRelativeTime(report.created_at)}</span>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            {/* Priority selector */}
            <select
              value={report.priority}
              onChange={(e) => onUpdate(report.id, { priority: e.target.value as BugReport['priority'] })}
              disabled={actionLoading === report.id}
              className="text-[10px] glass-input rounded-lg px-2 py-1 text-[#211d1a] focus:outline-none cursor-pointer">
              <option value="low">Alacsony</option>
              <option value="medium">Közepes</option>
              <option value="high">Magas</option>
              <option value="critical">Kritikus</option>
            </select>
            {/* Status selector */}
            <select
              value={report.status}
              onChange={(e) => onUpdate(report.id, { status: e.target.value as BugReport['status'] })}
              disabled={actionLoading === report.id}
              className="text-[10px] glass-input rounded-lg px-2 py-1 text-[#211d1a] focus:outline-none cursor-pointer">
              {BUG_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <button onClick={() => setExpanded(!expanded)}
              className="p-1.5 glass-pill rounded-lg text-[#6b5f52] hover:text-[#7a1f2b] transition-colors">
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            <button onClick={() => onDelete(report.id)} disabled={actionLoading === report.id}
              className="p-1.5 glass-pill rounded-lg text-[#7a1f2b] hover:text-[#5f1620] transition-colors disabled:opacity-50">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-[#e3d5bd] p-4 space-y-3 bg-white/[0.01]">
          <div>
            <p className="text-[10px] text-[#6b5f52] uppercase tracking-wider mb-1">Leírás</p>
            <p className="text-xs text-[#6b5f52] leading-relaxed whitespace-pre-wrap">{report.description}</p>
          </div>
          {report.steps_to_reproduce && (
            <div>
              <p className="text-[10px] text-[#6b5f52] uppercase tracking-wider mb-1">Reprodukálási lépések</p>
              <p className="text-xs text-[#6b5f52] leading-relaxed whitespace-pre-wrap">{report.steps_to_reproduce}</p>
            </div>
          )}
          <div>
            <p className="text-[10px] text-[#6b5f52] uppercase tracking-wider mb-1">Admin megjegyzés (látják a felhasználók)</p>
            <textarea
              value={adminNote}
              onChange={(e) => setAdminNote(e.target.value)}
              rows={2}
              placeholder="Pl: Köszönjük, a következő kiadásban javítjuk…"
              className="w-full px-3 py-2 glass-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-xs resize-none"
            />
            <button onClick={saveNote} disabled={savingNote}
              className="mt-1.5 flex items-center gap-1.5 px-3 py-1.5 glass-pill-active text-[#7a1f2b] rounded-xl text-xs font-medium disabled:opacity-60">
              <Save className="w-3 h-3" />{savingNote ? 'Mentés…' : 'Megjegyzés mentése'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Report Card ───────────────────────────────────────────────────────────────
function ReportCard({ report, actionLoading, onResolve, onBan }: {
  report: Report;
  actionLoading: string | null;
  onResolve: (id: string, status: 'resolved' | 'dismissed') => void;
  onBan: (id: string, ban: boolean) => void;
}) {
  return (
    <div className={`glass rounded-2xl p-4 border ${report.status === 'pending' ? 'border-[#7a1f2b]/10' : 'border-[#e3d5bd] opacity-60'}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg border ${
              report.status === 'pending' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
              report.status === 'resolved' ? 'bg-[#7a1f2b]/10 border-[#7a1f2b]/20 text-[#7a1f2b]' :
              'bg-[#f7f1e7] border-[#e3d5bd] text-[#6b5f52]'
            }`}>{report.status}</span>
            <span className="text-[10px] glass-pill px-2 py-0.5 rounded-lg text-[#6b5f52]">{report.reason}</span>
            <span className="text-[10px] text-[#6b5f52]">{formatRelativeTime(report.created_at)}</span>
          </div>
          <p className="text-xs text-[#211d1a]">
            <span className="text-[#6b5f52]">Bejelentő:</span> {report.reporter?.full_name || report.reporter?.username || '—'}
          </p>
          {report.reported_user && (
            <p className="text-xs text-[#6b5f52]"><span className="text-[#6b5f52]">Érintett:</span> {report.reported_user.full_name || report.reported_user.username}</p>
          )}
          {report.reported_listing && (
            <p className="text-xs text-[#6b5f52]"><span className="text-[#6b5f52]">Hirdetés:</span> {report.reported_listing.title}</p>
          )}
          {report.description && (
            <p className="text-xs text-[#6b5f52] mt-1 italic">"{report.description}"</p>
          )}
        </div>
        {report.status === 'pending' && (
          <div className="flex flex-col gap-1.5 flex-shrink-0">
            <button onClick={() => onResolve(report.id, 'resolved')} disabled={actionLoading === report.id}
              className="flex items-center gap-1 text-[10px] text-[#7a1f2b] hover:text-[#5f1620] glass-pill px-2.5 py-1.5 rounded-lg transition-colors">
              <CheckCircle className="w-3 h-3" />Elfogad
            </button>
            <button onClick={() => onResolve(report.id, 'dismissed')} disabled={actionLoading === report.id}
              className="flex items-center gap-1 text-[10px] text-[#6b5f52] hover:text-[#7a1f2b] glass-pill px-2.5 py-1.5 rounded-lg transition-colors">
              <XCircle className="w-3 h-3" />Elutasít
            </button>
            {report.reported_user_id && (
              <button onClick={() => onBan(report.reported_user_id!, true)} disabled={actionLoading === report.reported_user_id}
                className="flex items-center gap-1 text-[10px] text-[#7a1f2b] hover:text-[#5f1620] glass-pill px-2.5 py-1.5 rounded-lg transition-colors">
                <Ban className="w-3 h-3" />Tilt
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
