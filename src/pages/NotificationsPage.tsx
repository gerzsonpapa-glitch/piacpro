import { useEffect, useState } from 'react';
import { Bell, Bookmark, Gavel, MessageCircle, Settings } from 'lucide-react';
import { useRouter } from '../lib/router';
import { listPriceAlerts, listSavedSearches } from '../lib/savedSearch';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import MessageAlertCard from '../components/MessageAlertCard';

type Item = { id: string; title: string; text: string; href: string; at?: string; kind: 'message' | 'auction' | 'watch'; notificationId?: string; unread?: boolean };
type NotificationRow = { id: string; title: string | null; body: string | null; message: string | null; url_path: string | null; link: string | null; kind: string | null; type: string | null; is_read: boolean | null; created_at: string };
type MessageRow = { id: string; conversation_id: string | null; content: string | null; created_at: string };
type AuctionOutcome = {
  auction_id: string;
  listing_id: string;
  title: string | null;
  is_winner: boolean | null;
  ended_at: string | null;
};

export default function NotificationsPage() {
  const { navigate } = useRouter();
  const { user, unreadCount, notificationUnreadCount, refreshNotificationUnread, loading: authLoading } = useAuth();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let live = true;
    // Amíg a bejelentkezési állapot nem dőlt el, ne mutassunk sem
    // vendég-felszólítást, sem üres állapotot.
    if (authLoading) { setLoading(true); return () => { live = false; }; }
    (async () => {
      setLoading(true);
      setLoadError(null);
      const out: Item[] = [];
      // Forrásenként külön hiba: egy hiányzó/hibázó RPC (pl.
      // get_my_auction_outcomes) nem viheti el az egész oldalt.
      // Betöltési hibát csak akkor mutatunk, ha minden szerverforrás
      // elbukott; részleges hiba mellett a betöltött rész megjelenik.
      let serverSources = 0;
      let serverFailures = 0;
      const withTimeout = <T,>(p: PromiseLike<T>): Promise<T> => Promise.race([
        Promise.resolve(p),
        new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), 10_000)),
      ]);
      if (user) {
        serverSources += 1;
        try {
          const { data, error } = await withTimeout(supabase
            .from('notifications')
            .select('id,title,body,message,url_path,link,kind,type,is_read,created_at')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(30));
          if (error) throw error;
          for (const n of (data ?? []) as NotificationRow[]) {
            const href = n.url_path || n.link || '/notifications';
            out.push({
              id: `n-${n.id}`, notificationId: n.id, unread: n.is_read !== true,
              kind: (n.kind || n.type) === 'message' ? 'message' : 'watch',
              title: n.title || 'Értesítés',
              text: String(n.body || n.message || '').slice(0, 160),
              href: href.startsWith('/') && !href.startsWith('//') ? href : '/notifications',
              at: n.created_at,
            });
          }
        } catch {
          serverFailures += 1;
        }
        serverSources += 1;
        try {
          const { data, error } = await withTimeout(supabase
            .from('messages')
            .select('id,conversation_id,content,created_at')
            .neq('sender_id', user.id)
            .eq('is_read', false)
            .order('created_at', { ascending: false })
            .limit(20));
          if (error) throw error;
          for (const m of (data ?? []) as MessageRow[]) {
            out.push({
              id: `m-${m.id}`, kind: 'message', title: 'Olvasatlan üzenet',
              text: String(m.content || 'Új üzeneted érkezett').slice(0, 120),
              href: m.conversation_id ? `/chat/${m.conversation_id}` : '/messages',
              at: m.created_at,
            });
          }
        } catch {
          serverFailures += 1;
        }
        serverSources += 1;
        try {
          const { data: auctions, error: auctionError } = await withTimeout(
            supabase.rpc('get_my_auction_outcomes'));
          if (auctionError) throw auctionError;
          if (Array.isArray(auctions)) {
            for (const a of auctions as AuctionOutcome[]) {
              out.push({
                id: `a-${a.auction_id}`, kind: 'auction',
                title: a.is_winner ? 'Nyerted az aukciót' : 'Aukció lezárult',
                text: String(a.title || 'Aukció'),
                href: `/auction/${a.listing_id}`,
                at: a.ended_at ?? undefined,
              });
            }
          }
        } catch {
          serverFailures += 1;
        }
      }
      let failed = serverSources > 0 && serverFailures === serverSources;
      try {
        for (const s of listSavedSearches(user?.id)) out.push({ id: `s-${s.id}`, kind: 'watch', title: 'Mentett keresés figyelése', text: s.name, href: '/search' });
        for (const a of listPriceAlerts(user?.id)) out.push({ id: `p-${a.id}`, kind: 'watch', title: 'Árfigyelés', text: a.title, href: '/search' });
      } catch {
        failed = true;
      }
      // Ha van notifications sor, az olvasatlan üzenet ne duplázódjon.
      const deduped = out.some((i) => i.notificationId)
        ? out.filter((i) => i.notificationId || i.kind !== 'message')
        : out;
      deduped.sort((a, b) => Number(b.unread ?? false) - Number(a.unread ?? false) || (Date.parse(b.at || '') || 0) - (Date.parse(a.at || '') || 0));
      out.length = 0;
      out.push(...deduped);
      if (live) {
        setItems(out);
        setLoadError(failed ? 'Az értesítések egy része most nem tölthető be. Ez betöltési hiba, nem azt jelenti, hogy nincs értesítésed.' : null);
        setLoading(false);
      }
    })();
    return () => { live = false; };
  }, [user, authLoading, reloadKey]);

  const Icon = (k: Item['kind']) => k === 'message' ? MessageCircle : k === 'auction' ? Gavel : Bookmark;
  const guest = !authLoading && !user;

  return <main className="mx-auto w-full max-w-3xl px-4 py-6 space-y-4">
    <div className="flex items-center justify-between gap-3"><h1 className="font-serif text-3xl font-bold">Értesítések</h1>
      <button className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#e3d5bd] bg-[#fffdf8] px-4 font-bold" onClick={() => navigate('/settings')}><Settings className="h-4 w-4" />Beállítások</button></div>
    <p className="text-sm text-[#6b5f52]">{notificationUnreadCount > 0 ? `${notificationUnreadCount} olvasatlan értesítésed van${unreadCount > 0 ? `, ebből ${unreadCount} üzenet` : ''}.` : unreadCount > 0 ? `${unreadCount} olvasatlan üzeneted van.` : 'Valódi eseményeid egy helyen.'}</p>
    {!guest && !authLoading && <MessageAlertCard />}
    {guest && !loading && (
      <section className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 text-center">
        <Bell className="mx-auto text-[#7a1f2b]" />
        <h2 className="mt-2 font-serif text-xl font-bold">Jelentkezz be az értesítéseidhez</h2>
        <p className="text-sm text-[#6b5f52]">Üzeneteid és aukcióeredményeid bejelentkezés után itt jelennek meg.</p>
        <button type="button" onClick={() => navigate('/login')} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 font-bold text-white">Bejelentkezés</button>
      </section>
    )}
    {loadError && !loading && (
      <section role="alert" className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-5 text-center">
        <h2 className="font-serif text-xl font-bold">Az értesítések most nem tölthetők be</h2>
        <p className="mt-1 text-sm text-[#6b5f52]">{loadError}</p>
        <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="mt-4 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 font-bold text-white">Újrapróbálom</button>
      </section>
    )}
    {loading ? <p role="status">Értesítések betöltése…</p>
      : items.length === 0
        ? (!loadError && !guest && <section className="piac-empty-compact rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] text-center"><Bell className="mx-auto text-[#7a1f2b]" /><h2 className="mt-2 font-serif text-xl font-bold">Még nincs értesítésed</h2><p className="text-sm text-[#6b5f52]">Új üzenet, aukcióeredmény és figyelés itt jelenik meg.</p></section>)
        : <ul className="space-y-2">{items.map(i => { const I = Icon(i.kind); return <li key={i.id}><button onClick={() => { if (i.notificationId && i.unread) { void supabase.from('notifications').update({ is_read: true }).eq('id', i.notificationId).then(() => refreshNotificationUnread()); } navigate(i.href); }} className="flex w-full gap-3 rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-left"><I className="shrink-0 text-[#7a1f2b]" /><span className="min-w-0"><b>{i.title}{i.unread ? ' • olvasatlan' : ''}</b><span className="block truncate text-sm text-[#6b5f52]">{i.text}</span>{i.at && <span className="text-xs text-[#6b5f52]">{new Date(i.at).toLocaleString('hu-HU')}</span>}</span></button></li>; })}</ul>}
  </main>;
}
