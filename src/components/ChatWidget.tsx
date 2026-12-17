import { useEffect, useState, useRef, useCallback, useMemo, useLayoutEffect, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import { ensureChatMount, syncChatViewportOffset, computeChatBottomPx } from '../lib/chatPortalRoot';
import { useIsMobile } from '../hooks/useMediaQuery';
import type { Conversation, Message, Profile } from '../lib/types';
import { formatRelativeTime } from '../lib/utils';
import { X, Send, ArrowLeft, Minimize2, MessageCircle, ExternalLink } from 'lucide-react';
import Avatar from './Avatar';
import PiacChatBrand from './chat/PiacChatBrand';
import PiacLogo from './PiacLogo';

export default function ChatWidget() {
  const { user, unreadCount, refreshUnread } = useAuth();
  const { devModeActive } = useSiteCustomization();
  const { showToast } = useNotification();
  const { path, navigate } = useRouter();
  const [mounted, setMounted] = useState(false);
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMsg, setNewMsg] = useState('');
  const [sending, setSending] = useState(false);
  const [messagesError, setMessagesError] = useState(false);
  const [conversationsError, setConversationsError] = useState(false);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const conversationsRef = useRef<Conversation[]>([]);
  conversationsRef.current = conversations;
  const [messagesLoading, setMessagesLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeConvRef = useRef<Conversation | null>(null);

  activeConvRef.current = activeConv;

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { setOpen(false); setActiveConv(null); } }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    setMounted(true);
    setMountNode(ensureChatMount());
  }, []);

  const isMessagesPage = path === '/messages' || path.startsWith('/chat/');
  const isMobile = useIsMobile();
  const bottomPx = computeChatBottomPx({ path, devModeActive, isMobile });

  useLayoutEffect(() => {
    if (!user || isMessagesPage) return;
    syncChatViewportOffset(bottomPx);
    ensureChatMount();
  }, [bottomPx, user, isMessagesPage, path, open, minimized]);

  const anchorStyle = useMemo(
    (): CSSProperties => ({
      display: 'flex',
      flexDirection: 'column-reverse',
      alignItems: 'flex-end',
    }),
    [],
  );

  const scrollToBottom = useCallback(() => {
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  }, []);

  const fetchConversations = useCallback(async () => {
    if (!user) return;
    setConversationsLoading(true);
    try {
    const { data, error } = await supabase
      .from('conversations')
      .select('*, listing:listings(id, title, images, price)')
      .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
      .order('last_message_at', { ascending: false })
      .limit(20);

    setConversationsError(Boolean(error));
    if (data && data.length > 0) {
      const profileIds = data.flatMap((c: Conversation) => [c.buyer_id, c.seller_id]);
      const { data: profiles } = await supabase
        .from('profiles').select('id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at').in('id', [...new Set(profileIds)]);
      const pm = new Map<string, Profile>();
      (profiles as unknown as Profile[] | null)?.forEach((p: Profile) => pm.set(p.id, p));
      setConversations(data.map((c: Conversation) => ({ ...c, buyer: pm.get(c.buyer_id), seller: pm.get(c.seller_id) })));
    } else if (!error) {
      setConversations(data || []);
    }
    } catch {
      setConversationsError(true);
    } finally {
      setConversationsLoading(false);
    }
  }, [user]);

  const userIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (userIdRef.current !== (user?.id ?? null)) {
      // Kijelentkezés / fiókváltás: az előző fiók üzenetei nem maradhatnak.
      userIdRef.current = user?.id ?? null;
      setConversations([]);
      setActiveConv(null);
      setMessages([]);
      setNewMsg('');
      setOpen(false);
      setMinimized(false);
    }
    if (!user) return;
    fetchConversations();
  }, [user, open, fetchConversations]);

  useEffect(() => {
    if (!user || isMessagesPage) return;

    const channel = supabase
      .channel(`chat-widget-${user.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
      }, async (payload) => {
        const msg = payload.new as Message;
        if (msg.sender_id === user.id) return;

        if (open && activeConvRef.current && msg.conversation_id === activeConvRef.current.id) {
          const { data: full } = await supabase
            .from('messages')
            .select('*, sender:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at)')
            .eq('id', msg.id)
            .maybeSingle();
          if (full) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === full.id)) return prev;
              return [...prev, full];
            });
            scrollToBottom();
            await supabase.from('messages').update({ is_read: true, seen_at: new Date().toISOString() }).eq('id', msg.id);
            await refreshUnread();
          }
        } else {
          await refreshUnread();
          setConversations((prev) => prev.map((c) =>
            c.id === msg.conversation_id
              ? { ...c, last_message_at: msg.created_at }
              : c
          ).sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()));

          if (!open) {
            const conv = conversationsRef.current.find((c) => c.id === msg.conversation_id);
            const sender = conv
              ? (user.id === conv.buyer_id ? conv.seller : conv.buyer)
              : null;
            showToast('message', 'Új üzenet — PiacPro Üzenetek', sender?.full_name || sender?.username || 'Valakitől');
          }
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user, open, isMessagesPage, refreshUnread, scrollToBottom, showToast]);

  const fetchMessages = useCallback(async (convId: string) => {
    setMessagesLoading(true);
    try {
    const { data, error } = await supabase
      .from('messages')
      .select('*, sender:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at)')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: false })
      .limit(50);
    setMessagesError(Boolean(error));
    setMessages(((data || []) as Message[]).slice().reverse());
    setMessagesLoading(false);

    if (user && !error) {
      await supabase.from('messages').update({ is_read: true })
        .eq('conversation_id', convId).neq('sender_id', user.id).eq('is_read', false);
      await refreshUnread();
    }
    } catch {
      setMessagesError(true);
    } finally {
      setMessagesLoading(false);
    }
  }, [user, refreshUnread]);

  async function openConversation(conv: Conversation) {
    setActiveConv(conv);
    await fetchMessages(conv.id);
    scrollToBottom();
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (sending || !newMsg.trim() || !activeConv || !user) return;
    if (activeConv.buyer_id !== user.id && activeConv.seller_id !== user.id) return;
    if (newMsg.trim().length > 2000) { showToast('error', 'Az üzenet legfeljebb 2000 karakter lehet.'); return; }
    if (/https?:\/\/|www\./i.test(newMsg)) { showToast('error', 'Biztonsági okból http://, https:// vagy www. kezdetű link nem küldhető.'); return; }
    setSending(true);
    try {
    const { data, error } = await supabase
      .from('messages')
      .insert({ conversation_id: activeConv.id, sender_id: user.id, content: newMsg.trim() })
      .select('*, sender:profiles(id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,created_at,updated_at)').single();
    if (error) showToast('error', 'Üzenet küldése sikertelen', 'Az üzenet nem mentődött el. Kérjük, próbáld újra.');
    if (data) {
      setMessages((prev) => [...prev, data]);
      setNewMsg('');
      await supabase.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', activeConv.id);
      scrollToBottom();
    }
    } catch {
      showToast('error', 'Üzenet küldése sikertelen', 'Az üzenet nem mentődött el. Kérjük, próbáld újra.');
    } finally {
      setSending(false);
    }
  }

  function openFullMessages() {
    setOpen(false);
    setActiveConv(null);
    if (activeConv) navigate(`/chat/${activeConv.id}`);
    else navigate('/messages');
  }

  if (!mounted || !mountNode || !user || isMessagesPage) return null;

  const otherUser = activeConv
    ? (user.id === activeConv.buyer_id ? activeConv.seller : activeConv.buyer)
    : null;

  const headerSubtitle = activeConv && !minimized
    ? (otherUser?.full_name || otherUser?.username || 'Partner')
    : 'Gyors üzenetek';

  const ui = (
    <div ref={anchorRef} className="piac-chat-anchor" style={anchorStyle} data-piac-chat-anchor>
      {!open && (
        <button
          type="button"
          onClick={() => { setOpen(true); setMinimized(false); }}
          className="piac-chat-launcher"
          aria-label="PiacPro Üzenetek megnyitása" aria-expanded={open}
        >
          <MessageCircle className="piac-chat-launcher__icon" strokeWidth={2.25} />
          <span className="piac-chat-launcher__label">Üzenetek</span>
          {unreadCount > 0 && (
            <span className="piac-chat-launcher__badge">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      )}

      {open && (
        <div role="dialog" aria-label="PiacPro Üzenetek" className={`piac-chat-panel ${minimized ? 'piac-chat-panel--min' : ''}`}>
          <header className="piac-chat-header">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {activeConv && !minimized && (
                <button type="button" onClick={() => setActiveConv(null)} className="piac-chat-icon-btn" aria-label="Vissza">
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <PiacChatBrand size="sm" subtitle={minimized ? undefined : headerSubtitle} />
              {unreadCount > 0 && !activeConv && !minimized && (
                <span className="piac-chat-launcher__badge piac-chat-launcher__badge--inline">{unreadCount > 9 ? '9+' : unreadCount}</span>
              )}
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {!minimized && (
                <button
                  type="button"
                  onClick={openFullMessages}
                  className="piac-chat-icon-btn piac-chat-icon-btn--accent hidden sm:flex"
                  title="Teljes üzenetnézet"
                  aria-label="Teljes nézet megnyitása"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
              <button type="button" onClick={() => setMinimized(!minimized)} className="piac-chat-icon-btn" aria-label={minimized ? 'Csevegés kibontása' : 'Csevegés minimalizálása'} aria-expanded={!minimized}>
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => { setOpen(false); setActiveConv(null); }} className="piac-chat-icon-btn" aria-label="Bezárás">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {!minimized && (
            <>
              {!activeConv && (
                <div className="piac-chat-list">
                  <div className="piac-chat-list__toolbar">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Beszélgetések</p>
                    <button type="button" onClick={openFullMessages} className="piac-chat-link-btn">
                      Teljes nézet
                    </button>
                  </div>
                  {conversationsLoading && conversations.length === 0 ? (
                    <p role="status" className="text-center text-zinc-500 text-xs py-8 px-4">Beszélgetések betöltése…</p>
                  ) : conversationsError && conversations.length === 0 ? (
                    <div role="alert" className="text-center py-8 px-4">
                      <p className="text-sm font-medium">A beszélgetések betöltése nem sikerült.</p>
                      <button type="button" onClick={() => void fetchConversations()} className="mt-2 rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
                    </div>
                  ) : conversations.length === 0 ? (
                    <div className="piac-chat-empty">
                      <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
                      <p className="text-[#211d1a] text-sm font-semibold">Még nincs beszélgetésed</p>
                      <p className="text-zinc-500 text-xs mt-1 max-w-[14rem] leading-relaxed">
                        Hirdetésnél az „Üzenet az eladónak” gombbal indíthatsz beszélgetést; ugyanaz jelenik meg itt és az Üzenetek oldalon.
                      </p>
                    </div>
                  ) : (
                    conversations.map((conv) => {
                      const other = user.id === conv.buyer_id ? conv.seller : conv.buyer;
                      return (
                        <button key={conv.id} type="button" onClick={() => openConversation(conv)} className="piac-chat-conv-row">
                          <Avatar src={other?.avatar_url} name={other?.full_name || other?.username} size="md" rounded="full" />
                          <div className="flex-1 min-w-0 text-left">
                            <p className="font-semibold text-[#211d1a] text-sm truncate">
                              {other?.full_name || other?.username || 'Felhasználó'}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate mt-0.5">
                              {conv.listing?.title || 'Általános üzenet'}
                            </p>
                          </div>
                          <span className="text-[10px] text-zinc-600 flex-shrink-0 tabular-nums">
                            {formatRelativeTime(conv.last_message_at)}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}

              {activeConv && (
                <div className="piac-chat-thread">
                  {activeConv.listing?.title && (
                    <div className="piac-chat-listing-tag">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#7a1f2b]">Kapcsolódó hirdetés</span>
                      <p className="text-xs text-zinc-300 truncate mt-0.5">{activeConv.listing.title}</p>
                    </div>
                  )}
                  <div className="piac-chat-messages">
                    {messagesLoading ? (
                      <p role="status" className="text-center text-zinc-500 text-xs py-8 px-4">Üzenetek betöltése…</p>
                    ) : messagesError ? (
                      <div role="alert" className="text-center py-8 px-4">
                        <div className="mx-auto mb-2 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
                        <p className="text-sm font-medium">Az üzenetek betöltése nem sikerült.</p>
                        <button type="button" onClick={() => activeConv && fetchMessages(activeConv.id)} className="mt-2 rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
                      </div>
                    ) : messages.length === 0 && (
                      <div className="text-center py-8 px-4">
                        <div className="mx-auto mb-2 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
                        <p className="text-zinc-500 text-xs leading-relaxed">Írd meg az első üzeneted.</p>
                      </div>
                    )}
                    {messages.map((msg) => {
                      const isOwn = msg.sender_id === user.id;
                      return (
                        <div key={msg.id} className={`piac-chat-msg ${isOwn ? 'piac-chat-msg--own' : 'piac-chat-msg--them'}`}>
                          {!isOwn && (
                            <Avatar
                              src={msg.sender?.avatar_url}
                              name={msg.sender?.full_name || msg.sender?.username}
                              size="sm"
                              rounded="full"
                            />
                          )}
                          <div className="piac-chat-bubble">
                            <p className="text-sm leading-snug whitespace-pre-wrap break-words">{msg.content}</p>
                            <time className="piac-chat-bubble__time">{formatRelativeTime(msg.created_at)}</time>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>
                  <form onSubmit={sendMessage} className="piac-chat-compose">
                    <input
                      type="text"
                      value={newMsg}
                      onChange={(e) => setNewMsg(e.target.value)}
                      placeholder="Írj üzenetet…" aria-label="Üzenet szövege" maxLength={2000}
                      className="piac-chat-compose__input"
                    />
                    <button type="submit" disabled={sending || !newMsg.trim()} className="piac-chat-compose__send" aria-label="Küldés">
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );

  return createPortal(ui, mountNode);
}
