import { useEffect, useState, useRef, useCallback, useMemo, useLayoutEffect, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { enrichConversations, enrichMessages, fetchIsConversationParticipant, isConversationParticipant } from '../lib/conversations';
import { useAuth } from '../contexts/AuthContext';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import { ensureChatMount, syncChatViewportOffset, computeChatBottomPx } from '../lib/chatPortalRoot';
import { useIsMobile } from '../hooks/useMediaQuery';
import type { Conversation, Message } from '../lib/types';
import { formatRelativeTime } from '../lib/utils';
import { X, Send, ArrowLeft, ChevronDown, ChevronUp, MessageCircle, ExternalLink, CheckCheck, ImagePlus, Repeat2 } from 'lucide-react';
import { IMAGE_ACCEPT, validateImageFile } from '../lib/uploadValidation';
import { isSafeMessageImageUrl, removeMessageImage, uploadMessageImage, MESSAGE_IMAGE_MAX_BYTES } from '../lib/messageImages';
import Avatar from './Avatar';
import PiacChatBrand from './chat/PiacChatBrand';
import PiacLogo from './PiacLogo';

export default function ChatWidget() {
  const { user, unreadCount, refreshUnread, markAllMessagesRead } = useAuth();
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
  const [conversationsLoaded, setConversationsLoaded] = useState(false);
  const conversationsRequestRef = useRef(0);
  const [clearingUnread, setClearingUnread] = useState(false);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [pendingImageUrl, setPendingImageUrl] = useState('');
  const imageInputRef = useRef<HTMLInputElement>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  conversationsRef.current = conversations;
  const [messagesLoading, setMessagesLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activeConvRef = useRef<Conversation | null>(null);

  activeConvRef.current = activeConv;
  useEffect(() => () => { if (pendingImageUrl) URL.revokeObjectURL(pendingImageUrl); }, [pendingImageUrl]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { setOpen(false); setActiveConv(null); } }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Nyitott chat mobilon modális lap: a fejléc és a fejlesztői sáv fölé
  // kerül, a háttér pedig nem görgethető/ kattintható át rajta.
  useEffect(() => {
    document.body.classList.toggle('piac-chat-open', open && !minimized);
    return () => document.body.classList.remove('piac-chat-open');
  }, [open, minimized]);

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
    const requestId = ++conversationsRequestRef.current;
    // Csak első betöltésnél mutatunk töltést; újranyitásnál a meglévő
    // lista marad a helyén, nem villan üresre és nem ugrik a panel.
    if (conversationsRef.current.length === 0) setConversationsLoading(true);
    try {
      const { data, error } = await supabase
        .from('conversations')
        .select('*')
        .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
        .order('last_message_at', { ascending: false, nullsFirst: false })
        .limit(20);
      if (requestId !== conversationsRequestRef.current) return;
      setConversationsError(Boolean(error));
      if (!error) {
        setConversationsLoaded(true);
        setConversations(data && data.length > 0
          ? (await enrichConversations(data as unknown as Record<string, unknown>[])) as unknown as Conversation[]
          : []);
        // Jelvény és lista ugyanarra a saját körre vonatkozzon.
        void refreshUnread();
      }
    } catch {
      if (requestId === conversationsRequestRef.current) setConversationsError(true);
    } finally {
      if (requestId === conversationsRequestRef.current) setConversationsLoading(false);
    }
  }, [user, refreshUnread]);

  const userIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (userIdRef.current !== (user?.id ?? null)) {
      // Kijelentkezés / fiókváltás: az előző fiók üzenetei nem maradhatnak.
      userIdRef.current = user?.id ?? null;
      setConversations([]);
      setConversationsLoaded(false);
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
            .select('*')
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
          // Adminnál mások üzenete is megérkezhet: csak saját
          // beszélgetésnél frissítünk listát/jelvényt és adunk jelzést.
          const known = conversationsRef.current.find((c) => c.id === msg.conversation_id);
          if (!known && !(await fetchIsConversationParticipant(msg.conversation_id, user.id))) return;
          await refreshUnread();
          if (!known) {
            void fetchConversations();
          } else {
            setConversations((prev) => prev.map((c) =>
              c.id === msg.conversation_id
                ? { ...c, last_message_at: msg.created_at }
                : c
            ).sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()));
          }

          if (!open && known) {
            // Új, még listában nem szereplő saját beszélgetésnél a globális
            // értesítés jelez; itt csak ismert partner nevét mutatjuk.
            const sender = user.id === known.buyer_id ? known.seller : known.buyer;
            showToast('message', 'Új üzenet — PiacPro Üzenetek', sender?.full_name || sender?.username || 'Valakitől');
          }
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user, open, isMessagesPage, refreshUnread, scrollToBottom, showToast, fetchConversations]);

  const fetchMessages = useCallback(async (convId: string) => {
    setMessagesLoading(true);
    try {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: false })
      .limit(50);
    setMessagesError(Boolean(error));
    setMessages(((await enrichMessages((data || []) as unknown as Record<string, unknown>[])) as unknown as Message[]).slice().reverse());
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
    if (!isConversationParticipant(conv, user?.id)) return;
    setActiveConv(conv);
    await fetchMessages(conv.id);
    scrollToBottom();
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (sending || (!newMsg.trim() && !pendingImage) || !activeConv || !user) return;
    if (activeConv.buyer_id !== user.id && activeConv.seller_id !== user.id) return;
    if (newMsg.trim().length > 2000) { showToast('error', 'Az üzenet legfeljebb 2000 karakter lehet.'); return; }
    if (/https?:\/\/|www\./i.test(newMsg)) { showToast('error', 'Biztonsági okból http://, https:// vagy www. kezdetű link nem küldhető.'); return; }
    setSending(true);
    let uploadedImageUrl = '';
    try {
    if (pendingImage) uploadedImageUrl = await uploadMessageImage(user.id, activeConv.id, pendingImage);
    const isSwap = activeConv.listing?.listing_type === 'swap';
    const content = newMsg.trim() || (isSwap ? 'Csereajánlat képe' : 'Kép csatolva');
    const { data, error } = await supabase
      .from('messages')
      .insert({ conversation_id: activeConv.id, sender_id: user.id, content, ...(uploadedImageUrl ? { image_url: uploadedImageUrl } : {}) })
      .select('*').single();
    if (error) {
      if (uploadedImageUrl) await removeMessageImage(uploadedImageUrl);
      showToast('error', 'Üzenet küldése sikertelen', uploadedImageUrl ? 'A képüzenet nem mentődött el. Lehet, hogy az adatbázis képmezője még nincs élesítve.' : 'Az üzenet nem mentődött el. Kérjük, próbáld újra.');
    }
    if (data) {
      setMessages((prev) => prev.some((m) => m.id === data.id) ? prev : [...prev, data]);
      setNewMsg(''); setPendingImage(null); setPendingImageUrl('');
      await supabase.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', activeConv.id);
      scrollToBottom();
    }
    } catch (err) {
      if (uploadedImageUrl) await removeMessageImage(uploadedImageUrl);
      showToast('error', 'Üzenet küldése sikertelen', err instanceof Error ? err.message : 'Az üzenet nem mentődött el. Kérjük, próbáld újra.');
    } finally {
      setSending(false);
    }
  }

  function chooseMessageImage(file: File | undefined) {
    if (!file) return;
    const error = validateImageFile(file, { maxSizeBytes: MESSAGE_IMAGE_MAX_BYTES });
    if (error) { showToast('error', 'Kép nem küldhető', error); return; }
    setPendingImage(file); setPendingImageUrl(URL.createObjectURL(file));
    if (activeConv?.listing?.listing_type === 'swap' && !newMsg.trim()) setNewMsg('Ezt tudnám cserébe adni:');
  }

  async function clearUnreadBadge() {
    if (clearingUnread || unreadCount === 0) return;
    setClearingUnread(true);
    const ok = await markAllMessagesRead();
    setClearingUnread(false);
    if (ok) showToast('success', 'Jelzés törölve', 'Minden üzenetet olvasottnak jelöltünk.');
    else showToast('error', 'A jelzés törlése nem sikerült', 'Próbáld újra.');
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

      {open && !minimized && (
        <button
          type="button"
          className="piac-chat-backdrop"
          aria-label="Üzenetek bezárása"
          onClick={() => { setOpen(false); setActiveConv(null); }}
        />
      )}
      {open && (
        <div role="dialog" aria-modal="true" aria-label="PiacPro Üzenetek" className={`piac-chat-panel ${minimized ? 'piac-chat-panel--min' : ''}`}>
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
                {minimized ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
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
                    <span className="flex items-center gap-1">
                      {unreadCount > 0 && (
                        <button type="button" onClick={() => void clearUnreadBadge()} disabled={clearingUnread}
                          className="piac-chat-link-btn inline-flex min-h-[44px] items-center gap-1 disabled:opacity-60"
                          aria-label={`${unreadCount} olvasatlan üzenet jelzésének törlése`}>
                          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          {clearingUnread ? 'Törlés…' : 'Jelzés törlése'}
                        </button>
                      )}
                      <button type="button" onClick={openFullMessages} className="piac-chat-link-btn min-h-[44px]">
                        Teljes nézet
                      </button>
                    </span>
                  </div>
                  {conversationsLoading && !conversationsLoaded && conversations.length === 0 ? (
                    <p role="status" className="text-center text-zinc-500 text-xs py-8 px-4">Beszélgetések betöltése…</p>
                  ) : conversationsError && conversations.length === 0 ? (
                    <div role="alert" className="text-center py-8 px-4">
                      <p className="text-sm font-medium">A beszélgetések betöltése nem sikerült.</p>
                      <button type="button" onClick={() => void fetchConversations()} className="mt-2 rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
                    </div>
                  ) : conversations.length === 0 ? (
                    <div className="piac-chat-empty">
                      <div className="mx-auto flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
                      <p className="text-[#211d1a] text-sm font-semibold">
                        {unreadCount > 0 ? 'A jelzés frissítése folyamatban' : 'Még nincs beszélgetésed'}
                      </p>
                      <p className="text-zinc-500 text-xs mt-1 max-w-[14rem] leading-relaxed">
                        {unreadCount > 0
                          ? 'Olvasatlan jelzés látszik, de saját beszélgetés nem található. Frissíts, vagy töröld a jelzést a fenti gombbal.'
                          : 'Hirdetésnél az „Üzenet az eladónak” gombbal indíthatsz beszélgetést; ugyanaz jelenik meg itt és az Üzenetek oldalon.'}
                      </p>
                      {unreadCount > 0 && (
                        <button type="button" onClick={() => void fetchConversations()} className="mt-3 min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">
                          Újrapróbálom
                        </button>
                      )}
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
                            {isSafeMessageImageUrl(msg.image_url) && (
                              <a href={msg.image_url} target="_blank" rel="noreferrer" className="mb-2 block overflow-hidden rounded-xl">
                                <img src={msg.image_url} alt="Csatolt kép" loading="lazy" decoding="async" className="max-h-64 w-full min-w-44 object-cover" />
                              </a>
                            )}
                            <p className="text-sm leading-snug whitespace-pre-wrap break-words">{msg.content}</p>
                            <time className="piac-chat-bubble__time">{formatRelativeTime(msg.created_at)}</time>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>
                  {activeConv.listing?.listing_type === 'swap' && (
                    <button type="button" disabled={sending} onClick={() => imageInputRef.current?.click()}
                      className="mx-3 mb-2 flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#7a1f2b]/30 bg-[#7a1f2b]/10 px-3 py-2 text-sm font-bold text-[#7a1f2b] disabled:opacity-50">
                      <Repeat2 aria-hidden="true" className="h-5 w-5" /> Kép küldése arról, mire cserélnél
                    </button>
                  )}
                  {pendingImage && pendingImageUrl && (
                    <div className="mx-3 mb-2 flex items-center gap-3 rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-2">
                      <img src={pendingImageUrl} alt="Küldendő kép előnézete" className="h-14 w-14 rounded-lg object-cover" />
                      <p className="min-w-0 flex-1 truncate text-xs text-[#6b5f52]">{pendingImage.name}</p>
                      <button type="button" aria-label="Csatolt kép eltávolítása" disabled={sending}
                        onClick={() => { setPendingImage(null); setPendingImageUrl(''); }}
                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#7a1f2b] disabled:opacity-50"><X aria-hidden="true" className="h-5 w-5" /></button>
                    </div>
                  )}
                  <form onSubmit={sendMessage} className="piac-chat-compose">
                    <input ref={imageInputRef} type="file" accept={IMAGE_ACCEPT} className="sr-only" aria-label="Kép kiválasztása üzenethez"
                      onChange={(e) => { chooseMessageImage(e.target.files?.[0]); e.target.value = ''; }} />
                    <button type="button" aria-label="Kép csatolása" title="Kép csatolása" disabled={sending}
                      onClick={() => imageInputRef.current?.click()}
                      className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-[#7a1f2b] disabled:opacity-50">
                      <ImagePlus aria-hidden="true" className="h-5 w-5" />
                    </button>
                    <input
                      type="text"
                      value={newMsg}
                      onChange={(e) => setNewMsg(e.target.value)}
                      placeholder={activeConv.listing?.listing_type === 'swap' ? 'Írd le, mire cserélnél…' : 'Írj üzenetet…'} aria-label="Üzenet szövege" maxLength={2000}
                      className="piac-chat-compose__input"
                    />
                    <button type="submit" disabled={sending || (!newMsg.trim() && !pendingImage)} className="piac-chat-compose__send" aria-label="Küldés">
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
