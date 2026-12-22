import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { CheckCircle, AlertCircle, Info, X, Crown, MessageCircle, Gavel, Leaf, ChevronRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { translateMessage } from '../lib/hu';
import { formatPrice } from '../lib/utils';
import { loadNotificationPrefs } from '../lib/community';
import { fetchIsConversationParticipant } from '../lib/conversations';

export type ToastType = 'success' | 'error' | 'info' | 'outbid' | 'winner' | 'message' | 'auction_end' | 'producer_app';

interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
  href?: string;
}

interface NotificationContextType {
  showToast: (type: ToastType, title: string, message?: string, duration?: number, href?: string) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

function ToastItem({ toast, onRemove }: { toast: Toast; onRemove: (id: string) => void }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const show = setTimeout(() => setVisible(true), 10);
    const hide = setTimeout(() => {
      setVisible(false);
      setTimeout(() => onRemove(toast.id), 300);
    }, toast.duration ?? 5000);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [toast.id, toast.duration, onRemove]);

  const dismiss = () => { setVisible(false); setTimeout(() => onRemove(toast.id), 300); };

  const configs: Record<ToastType, { bg: string; border: string; icon: React.ElementType; iconCls: string }> = {
    success: { bg: 'bg-[#7a1f2b]/15', border: 'border-[#7a1f2b]/30', icon: CheckCircle, iconCls: 'text-[#7a1f2b]' },
    error: { bg: 'bg-red-500/15', border: 'border-red-500/30', icon: AlertCircle, iconCls: 'text-red-400' },
    info: { bg: 'bg-[#7a1f2b]/15', border: 'border-[#7a1f2b]/30', icon: Info, iconCls: 'text-[#7a1f2b]' },
    outbid: { bg: 'bg-red-500/15', border: 'border-red-500/30', icon: AlertCircle, iconCls: 'text-red-400' },
    winner: { bg: 'bg-amber-500/15', border: 'border-amber-500/30', icon: Crown, iconCls: 'text-amber-400' },
    message: { bg: 'bg-[#7a1f2b]/12', border: 'border-[#7a1f2b]/25', icon: MessageCircle, iconCls: 'text-[#7a1f2b]' },
    auction_end: { bg: 'bg-[#d8c8ab]/60', border: 'border-[#d8c8ab]/30', icon: Gavel, iconCls: 'text-[#211d1a]' },
    producer_app: { bg: 'bg-[#7a1f2b]/12', border: 'border-[#7a1f2b]/25', icon: Leaf, iconCls: 'text-[#7a1f2b]' },
  };

  const cfg = configs[toast.type];
  const Icon = cfg.icon;

  const handleClick = () => {
    // Csak belső útvonal nyitható; külső / protokollos cím nem.
    if (toast.href && toast.href.startsWith('/') && !toast.href.startsWith('//')) {
      const prev = (window.history.state ?? {}) as { piacDepth?: number };
      window.history.replaceState({ ...prev, piacScroll: window.scrollY }, '');
      window.history.pushState({ piacDepth: (prev.piacDepth ?? 0) + 1 }, '', toast.href);
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    }
    dismiss();
  };

  return (
    <div
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
      onClick={toast.href ? handleClick : undefined}
      className={`flex items-start gap-3 px-4 py-3.5 rounded-2xl border backdrop-blur-xl shadow-2xl transition-all duration-300 max-w-sm w-full ${cfg.bg} ${cfg.border} ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
      } ${toast.href ? 'cursor-pointer hover:brightness-110' : ''}`}
    >
      <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${cfg.iconCls}`} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-[#211d1a] leading-tight">{toast.title}</p>
        {toast.message && (
          <p className="text-xs text-[#6b5f52] mt-0.5 leading-relaxed">{toast.message}</p>
        )}
        {toast.href && (
          <p className="text-xs text-[#7a1f2b] mt-1 flex items-center gap-0.5 font-medium">
            Megnyitás <ChevronRight className="w-3 h-3" />
          </p>
        )}
      </div>
      <button
        type="button"
        aria-label="Értesítés bezárása"
        onClick={(e) => { e.stopPropagation(); dismiss(); }}
        className="flex-shrink-0 text-[#6b5f52] hover:text-[#211d1a] transition-colors mt-0.5"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counterRef = useRef(0);

  const showToast = useCallback((type: ToastType, title: string, message?: string, duration?: number, href?: string) => {
    const id = `toast-${++counterRef.current}`;
    const huMessage = message ? translateMessage(message) : undefined;
    setToasts((prev) => [...prev.slice(-4), { id, type, title, message: huMessage, duration, href }]);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Global watchers — auction wins + admin producer application alerts.
  // A figyelő a bejelentkezett fiókhoz kötött: kijelentkezéskor leáll,
  // fiókváltáskor újraindul (korábban csak az első betöltéskor indult,
  // ezért későbbi bejelentkezésnél nem volt értesítés, váltásnál pedig
  // az előző fiók admin-joga maradt érvényben).
  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let auctionTimer: ReturnType<typeof setInterval> | null = null;
    let watchedUserId: string | null = null;
    let isAdmin = false;

    const stop = () => {
      if (channel) { supabase.removeChannel(channel); channel = null; }
      if (auctionTimer) { clearInterval(auctionTimer); auctionTimer = null; }
      watchedUserId = null;
      isAdmin = false;
    };

    const checkAuctionOutcomes = async (userId: string) => {
      const { data, error } = await supabase.rpc('get_my_auction_outcomes');
      if (error || !Array.isArray(data) || watchedUserId !== userId) return;
      const storageKey = `piacpro-auction-outcomes-${userId}`;
      let seen: string[] = [];
      try { seen = JSON.parse(window.localStorage.getItem(storageKey) || '[]') as string[]; } catch { seen = []; }
      const nextSeen = new Set(seen);
      for (const row of data as Array<Record<string, unknown>>) {
        const auctionId = String(row.auction_id || '');
        if (!auctionId || nextSeen.has(auctionId)) continue;
        nextSeen.add(auctionId);
        const endedAt = row.ended_at ? new Date(String(row.ended_at)).getTime() : 0;
        if (Date.now() - endedAt > 60 * 60 * 1000) continue;
        if (row.is_winner === true) {
          showToast('winner', 'Gratulálunk! Nyerted az aukciót!',
            `${String(row.title || 'Aukció')} · záró ár: ${formatPrice(Number(row.current_price || 0))}`,
            12000, `/auction/${String(row.listing_id)}`);
        } else if (row.is_seller === true) {
          showToast('auction_end', 'Az aukciód lezárult',
            `${String(row.title || 'Aukció')} · záró ár: ${formatPrice(Number(row.current_price || 0))}`,
            12000, `/auction/${String(row.listing_id)}`);
        }
      }
      try { window.localStorage.setItem(storageKey, JSON.stringify([...nextSeen].slice(-50))); } catch { /* best effort */ }
    };

    const start = async (userId: string) => {
      if (watchedUserId === userId) return;
      stop();
      watchedUserId = userId;
      const { data: adminFlag, error: adminError } = await supabase.rpc('is_admin');
      if (cancelled || watchedUserId !== userId) return;
      isAdmin = !adminError && adminFlag === true;

      void checkAuctionOutcomes(userId);
      auctionTimer = setInterval(() => { void checkAuctionOutcomes(userId); }, 60000);
      channel = supabase
        .channel(`global-notifications-${userId}`)
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'producer_applications',
        }, () => {
          if (watchedUserId !== userId || !isAdmin) return;
          showToast('producer_app', 'Új termelői igénylés', 'Kattints a kérelem elbírálásához.', 12000, '/admin?tab=producers');
        })
        .on('postgres_changes', {
          event: 'UPDATE',
          schema: 'public',
          table: 'producer_applications',
        }, (payload) => {
          // Csak a saját kérelmünk jóváhagyását jelezzük a kérelmezőnek:
          // a jóváhagyás csak jogosultság, a profilt külön létre kell
          // hoznia a /producers/apply oldalon.
          if (watchedUserId !== userId) return;
          const updated = payload.new as { user_id?: string; status?: string };
          const previous = payload.old as { status?: string };
          if (updated.user_id !== userId || updated.status !== 'approved') return;
          if (previous.status === 'approved') return;
          showToast('producer_app', 'Termelői kérelmed jóváhagyva!', 'Kattints, és hozd létre a termelői profilodat — a jóváhagyás önmagában még nem hozza létre.', 12000, '/producers/apply');
        })
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
        }, async (payload) => {
          if (watchedUserId !== userId) return;
          if (!loadNotificationPrefs().messages) return;
          const msg = payload.new as { sender_id: string | null; conversation_id: string | null };
          if (!msg.sender_id || msg.sender_id === userId) return;
          // Admin RLS-sel mások üzenete is megérkezhet realtime-on:
          // csak akkor jelezzük, ha a fiók résztvevő a beszélgetésben.
          if (!(await fetchIsConversationParticipant(msg.conversation_id, userId))) return;
          if (watchedUserId !== userId) return;
          showToast('message', 'Új üzeneted érkezett', 'Kattints az üzenetek megnyitásához.', 8000,
            msg.conversation_id ? `/chat/${msg.conversation_id}` : '/messages');
        })
        .on('postgres_changes', {
          event: 'INSERT',
          schema: 'public',
          table: 'listings',
        }, (payload) => {
          if (watchedUserId !== userId) return;
          if (!loadNotificationPrefs().community) return;
          const listing = payload.new as { id: string; title: string | null; listing_type: string | null; seller_id: string | null; status: string | null };
          const communityTypes = ['free', 'swap', 'help', 'lost', 'event', 'wanted'];
          if (!listing.listing_type || !communityTypes.includes(listing.listing_type)) return;
          if (listing.seller_id === userId || (listing.status && listing.status !== 'active')) return;
          showToast('info', 'Új közösségi hirdetés', listing.title ?? 'Nézd meg a közösségi hirdetéseket.', 8000, `/listing/${listing.id}`);
        })
        .subscribe();
    };

    supabase.auth.getSession()
      .then(({ data: { session } }) => { if (!cancelled && session?.user) void start(session.user.id); })
      .catch(() => { /* értesítés best-effort */ });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void start(session.user.id);
      else stop();
    });

    return () => {
      cancelled = true;
      stop();
      subscription.unsubscribe();
    };
  }, [showToast]);

  return (
    <NotificationContext.Provider value={{ showToast }}>
      {children}
      {/* Toast container */}
      <div className="fixed top-20 right-4 z-[9999] flex flex-col gap-2 items-end pointer-events-none">
        {toasts.map((t) => (
          <div key={t.id} className="pointer-events-auto">
            <ToastItem toast={t} onRemove={removeToast} />
          </div>
        ))}
      </div>
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotification must be used within NotificationProvider');
  return ctx;
}
