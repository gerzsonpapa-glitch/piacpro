import { useEffect, useState, useRef, useCallback, useMemo, useLayoutEffect, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { enrichConversations, enrichMessages, fetchBlockState, fetchIsConversationParticipant, isConversationParticipant } from '../lib/conversations';
import { emailGateMessage, isEmailGateError, needsEmailConfirmation } from '../lib/emailGate';
import { useAuth } from '../contexts/AuthContext';
import { useSiteCustomization } from '../contexts/SiteCustomizationContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import { ensureChatMount, syncChatViewportOffset, computeChatBottomPx } from '../lib/chatPortalRoot';
import { useMediaQuery } from '../hooks/useMediaQuery';
import type { Conversation, Message } from '../lib/types';
import { formatRelativeTime } from '../lib/utils';
import { X, Send, ArrowLeft, ChevronDown, ChevronUp, MessageCircle, ExternalLink, CheckCheck } from 'lucide-react';
import { isSafeMessageImageUrl, removeMessageImage, uploadMessageImage } from '../lib/messageImages';
import { canAttachCv, removeCv, sendMessageWithImage, uploadCv, type UploadedCv } from '../lib/messageAttachments';
import MessageAttachmentControls, { CvAttachment } from './chat/MessageAttachmentControls';
import MessageIntentBar from './chat/MessageIntentBar';
import Avatar from './Avatar';
import PiacChatBrand from './chat/PiacChatBrand';
import PiacLogo from './PiacLogo';

export default function ChatWidget() {
  const { user, unreadCount, refreshUnread, markAllMessagesRead } = useAuth();
  const { devModeActive } = useSiteCustomization();
  const { showToast } = useNotification();
  const { path, search, navigate } = useRouter();
  const [mounted, setMounted] = useState(false);
  const [mountNode, setMountNode] = useState<HTMLElement | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [launcherCovered, setLauncherCovered] = useState(false);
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
  const [pendingCv, setPendingCv] = useState<File | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  conversationsRef.current = conversations;
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (open) { setLauncherCovered(false); return; }
    const check = () => {
      const zone = { left: window.innerWidth - 210, top: window.innerHeight - 180 };
      const covered = [...document.querySelectorAll<HTMLElement>('.piac-content-map,.piac-real-map,[data-hide-chat-launcher="true"]')]
        .some((el) => { const r = el.getBoundingClientRect(); return r.right > zone.left && r.bottom > zone.top && r.left < window.innerWidth && r.top < window.innerHeight; });
      setLauncherCovered(covered);
    };
    check();
    const timer = window.setTimeout(check, 350);
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => { window.clearTimeout(timer); window.removeEventListener('scroll', check); window.removeEventListener('resize', check); observer.disconnect(); };
  }, [open, path]);

  const isMessagesPage = path === '/messages' || path.startsWith('/chat/')
    || ['/login', '/register', '/onboarding', '/reset-password'].includes(path);
  const hideLauncherForPage = path === '/profile' || path.startsWith('/profile/')
    || (path === '/search' && new URLSearchParams(search).get('view') === 'map');
  const isMobile = useMediaQuery('(max-width: 767px)');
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

  const scrollToBottom = useCallback((force = false) => {
    setTimeout(() => {
      const el = messagesScrollRef.current;
      if (!el) return;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
      if (force || nearBottom) el.scrollTo({ top: el.scrollHeight, behavior: force ? 'auto' : 'smooth' });
    }, 50);
  }, []);

  useEffect(() => {
    if (!user || !activeConv) { setBlocked(false); return; }
    const otherId = user.id === activeConv.buyer_id ? activeConv.seller_id : activeConv.buyer_id;
    let alive = true;
    void fetchBlockState(user.id, otherId).then((s) => { if (alive) setBlocked(s.blockedByMe || s.blockedMe); });
    return () => { alive = false; };
  }, [user, activeConv]);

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
        if (data && data.length > 0) {
          const enriched = await enrichConversations(data as unknown as Record<string, unknown>[]);
          const withUnread = await Promise.all(enriched.map(async (c) => {
            const [{ count }, { count: totalCount }] = await Promise.all([
              supabase
                .from('messages')
                .select('id', { count: 'exact', head: true })
                .eq('conversation_id', c.id as string)
                .neq('sender_id', user.id)
                .eq('is_read', false),
              supabase
                .from('messages')
                .select('id', { count: 'exact', head: true })
                .eq('conversation_id', c.id as string),
            ]);
            return { ...c, unread_count: count || 0, message_count: totalCount || 0 };
          }));
          // Üres (üzenet nélküli) szálak a widget listájában sem látszanak.
          setConversations((withUnread as unknown as Conversation[]).filter((c) => (c.message_count ?? 1) > 0));
        } else {
          setConversations([]);
        }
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
            if (msg.sender_id !== user.id) { await supabase.from('messages').update({ is_read: true, seen_at: new Date().toISOString() }).eq('id', msg.id); await refreshUnread(); }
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
                ? { ...c, last_message_at: msg.created_at, unread_count: (c.unread_count || 0) + 1 }
                : c
            ).sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()));
          }

          if (open && !activeConvRef.current) void fetchConversations();
          if (!open && known) {
            // Új, még listában nem szereplő saját beszélgetésnél a globális
            // értesítés jelez; itt csak ismert partner nevét mutatjuk.
            const sender = user.id === known.buyer_id ? known.seller : known.buyer;
            showToast('message', 'Új üzenet — PiacPro Üzenetek', sender?.full_name || sender?.username || 'Valakitől');
          }
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, async (payload) => {
        const updated = payload.new as Message;
        if (activeConvRef.current && updated.conversation_id === activeConvRef.current.id) {
          setMessages((prev) => prev.map((m) => m.id === updated.id
            ? { ...m, is_read: updated.is_read, seen_at: updated.seen_at }
            : m));
        }
        await refreshUnread();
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
      const unseenIds = (data || [])
        .filter((m: Message) => m.sender_id !== user.id && !m.seen_at)
        .map((m: Message) => m.id);
      if (unseenIds.length > 0) {
        await supabase.from('messages').update({ seen_at: new Date().toISOString() }).in('id', unseenIds);
      }
      setConversations((prev) => prev.map((c) => c.id === convId ? { ...c, unread_count: 0 } : c));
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
    scrollToBottom(true);
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (sending || (!newMsg.trim() && !pendingImage && !pendingCv) || !activeConv || !user) return;
    if (activeConv.buyer_id !== user.id && activeConv.seller_id !== user.id) return;
    if (needsEmailConfirmation(user as never)) { showToast('error', 'Az első üzenet előtt erősítsd meg az e-mail-címedet.'); return; }
    if (newMsg.trim().length > 2000) { showToast('error', 'Az üzenet legfeljebb 2000 karakter lehet.'); return; }
    if (/https?:\/\/|www\./i.test(newMsg)) { showToast('error', 'Biztonsági okból http://, https:// vagy www. kezdetű link nem küldhető.'); return; }
    setSending(true);
    let uploadedImageUrl = '';
    let uploadedCv: UploadedCv | null = null;
    try {
    if (pendingCv && !canAttachCv(activeConv)) {
      showToast('error', 'Önéletrajz csak álláschatben csatolható');
      return;
    }
    if (pendingImage) uploadedImageUrl = await uploadMessageImage(user.id, activeConv.id, pendingImage);
    if (pendingCv) uploadedCv = await uploadCv(activeConv.id, user.id, pendingCv);
    const isSwap = activeConv.listing?.listing_type === 'swap';
    const content = newMsg.trim() || (uploadedCv ? 'Önéletrajzot csatoltam.' : isSwap ? 'Csereajánlat képe' : 'Kép csatolva');
    const { data, error } = uploadedImageUrl && !uploadedCv
      ? await sendMessageWithImage(activeConv.id, content, uploadedImageUrl)
      : await supabase.from('messages').insert({ conversation_id: activeConv.id, sender_id: user.id, content,
        ...(uploadedCv ? { attachment_path: uploadedCv.path, attachment_name: uploadedCv.name, attachment_size: uploadedCv.size } : {}) }).select('*').single();
    if (error) {
      if (uploadedImageUrl) await removeMessageImage(uploadedImageUrl);
      if (uploadedCv) await removeCv(uploadedCv.path);
      if (isEmailGateError(error)) {
        showToast('error', 'Erősítsd meg az e-mail-címedet', emailGateMessage(error) ?? undefined);
      } else {
        showToast('error', 'Üzenet küldése sikertelen', uploadedImageUrl ? (error.message || 'A képüzenet nem mentődött el.') : uploadedCv ? 'Az önéletrajz nem mentődött el. Csak álláschatben csatolható.' : 'Az üzenet nem mentődött el. Kérjük, próbáld újra.');
      }
    }
    if (data) {
      setMessages((prev) => prev.some((m) => m.id === data.id) ? prev : [...prev, data]);
      setNewMsg(''); setPendingImage(null); setPendingImageUrl(''); setPendingCv(null);
      await supabase.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', activeConv.id);
      scrollToBottom(true);
    }
    } catch (err) {
      if (uploadedImageUrl) await removeMessageImage(uploadedImageUrl);
      if (uploadedCv) await removeCv(uploadedCv.path);
      const gateText = emailGateMessage(err instanceof Error ? err.message : null);
      if (gateText) showToast('error', 'Erősítsd meg az e-mail-címedet', gateText);
      else showToast('error', 'Üzenet küldése sikertelen', err instanceof Error ? err.message : 'Az üzenet nem mentődött el. Kérjük, próbáld újra.');
    } finally {
      setSending(false);
    }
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
      {!open && !launcherCovered && !hideLauncherForPage && (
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
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#6b5f52]">Beszélgetések</p>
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
                    <p role="status" className="text-center text-[#6b5f52] text-xs py-8 px-4">Beszélgetések betöltése…</p>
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
                      <p className="text-[#6b5f52] text-xs mt-1 max-w-[14rem] leading-relaxed">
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
                            <p className={`text-[#211d1a] text-sm truncate ${(conv.unread_count || 0) > 0 ? 'font-extrabold' : 'font-semibold'}`}>
                              {other?.full_name || other?.username || 'Felhasználó'}
                            </p>
                            <p className="text-[11px] text-[#6b5f52] truncate mt-0.5">
                              {conv.listing?.title || 'Általános üzenet'}
                            </p>
                          </div>
                          {(conv.unread_count || 0) > 0 && (
                            <span className="piac-chat-launcher__badge piac-chat-launcher__badge--inline flex-shrink-0" aria-label={`${conv.unread_count} olvasatlan üzenet`}>
                              {(conv.unread_count || 0) > 9 ? '9+' : conv.unread_count}
                            </span>
                          )}
                          <span className="text-[10px] text-[#5c5145] flex-shrink-0 tabular-nums">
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
                      <p className="text-xs text-[#211d1a] truncate mt-0.5">{activeConv.listing.title}</p>
                    </div>
                  )}
                  <div ref={messagesScrollRef} className="piac-chat-messages">
                    {messagesLoading ? (
                      <p role="status" className="text-center text-[#6b5f52] text-xs py-8 px-4">Üzenetek betöltése…</p>
                    ) : messagesError ? (
                      <div role="alert" className="text-center py-8 px-4">
                        <div className="mx-auto mb-2 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
                        <p className="text-sm font-medium">Az üzenetek betöltése nem sikerült.</p>
                        <button type="button" onClick={() => activeConv && fetchMessages(activeConv.id)} className="mt-2 rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white">Újrapróbálom</button>
                      </div>
                    ) : messages.length === 0 && (
                      <div className="text-center py-8 px-4">
                        <div className="mx-auto mb-2 flex justify-center"><PiacLogo variant="icon" alt="" className="h-12 w-12 rounded-2xl object-cover" /></div>
                        <p className="text-[#6b5f52] text-xs leading-relaxed">Írd meg az első üzeneted.</p>
                      </div>
                    )}
                    {messages.map((msg, i) => {
                      const isOwn = msg.sender_id === user.id;
                      const showSeen = isOwn && i === messages.length - 1 && !!msg.seen_at && !msg.deleted_at;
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
                            {!msg.deleted_at && msg.attachment_path && (
                              <CvAttachment path={msg.attachment_path} name={msg.attachment_name} size={msg.attachment_size} />
                            )}
                            <p className={`text-sm leading-snug whitespace-pre-wrap break-words ${msg.deleted_at ? 'italic opacity-80' : ''}`}>{msg.deleted_at ? 'Ezt az üzenetet visszavonták.' : msg.content}</p>
                            <time className="piac-chat-bubble__time">{formatRelativeTime(msg.created_at)}{msg.edited_at && !msg.deleted_at ? ' · szerkesztve' : ''}</time>
                            {showSeen && (
                              <p className="flex items-center justify-end gap-1 text-[11px] text-[#6b5f52]">
                                <CheckCheck aria-hidden="true" className="h-3 w-3" /> Megtekintve
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  {otherUser && !blocked && (
                    <MessageIntentBar
                      compact
                      conversation={activeConv}
                      userId={user.id}
                      otherId={otherUser.id}
                      onDraft={setNewMsg}
                      showToast={showToast}
                      refreshKey={`${messages.length}:${messages[messages.length - 1]?.id ?? ''}`}
                      onStructuredChange={() => { void fetchMessages(activeConv.id); scrollToBottom(true); }}
                    />
                  )}
                    <div ref={messagesEndRef} />
                  </div>
                  {otherUser && !blocked && (
                    <MessageAttachmentControls
                      compact
                      conversation={activeConv}
                      userId={user.id}
                      otherId={otherUser.id}
                      sending={sending}
                      pendingImage={pendingImage}
                      pendingImageUrl={pendingImageUrl}
                      onPendingImage={(file, url) => { setPendingImage(file); setPendingImageUrl(url); if (file && activeConv.listing?.listing_type === 'swap' && !newMsg.trim()) setNewMsg('Ezt tudnám cserébe adni:'); }}
                      pendingCv={pendingCv}
                      onPendingCv={setPendingCv}
                      showToast={showToast}
                    />
                  )}
                  <form onSubmit={sendMessage} className="piac-chat-compose">
                    <textarea rows={1} disabled={blocked}
                      value={newMsg}
                      onChange={(e) => setNewMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
                      placeholder={activeConv.listing?.listing_type === 'swap' ? 'Írd le, mire cserélnél…' : 'Írj üzenetet…'} aria-label="Üzenet szövege" maxLength={2000}
                      className="piac-chat-compose__input"
                    />
                    <button type="submit" disabled={sending || (!newMsg.trim() && !pendingImage && !pendingCv)} className="piac-chat-compose__send" aria-label="Küldés">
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
