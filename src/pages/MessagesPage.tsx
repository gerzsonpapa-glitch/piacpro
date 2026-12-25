import { useEffect, useState, useRef, useCallback } from 'react';
import { isTestDataText } from '../lib/testData';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { emailGateMessage, isEmailGateError, needsEmailConfirmation } from '../lib/emailGate';
import EmailConfirmGate from '../components/EmailConfirmGate';
import { supabase } from '../lib/supabase';
import { enrichConversations, enrichMessages, fetchIsConversationParticipant, editOwnMessage, recallOwnMessage, fetchBlockState, setUserBlocked, parseDraftConversation, findOrCreateConversation, fetchServerEmailGateBlocked, isDraftConversationId, type DraftConversationTarget } from '../lib/conversations';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { useRouter } from '../lib/router';
import type { Conversation, Message, ListingReview, ProducerOrder, ProducerOrderStatus } from '../lib/types';
import { formatRelativeTime } from '../lib/utils';
import { resolveRank } from '../lib/rank';
import RankBadge from '../components/RankBadge';
import PiacLogo from '../components/PiacLogo';
import ReportModal from '../components/ReportModal';
import { useConfirm } from '../components/ConfirmModal';
import Avatar from '../components/Avatar';
import {
  MessageCircle, Send, ArrowLeft, CheckCheck, Flag, Shield,
  ShoppingBag, Tag, Star, ThumbsUp, X, CheckCircle2, Package,
  BadgeCheck, ShoppingCart, Minus, Plus, Leaf, Pencil, Trash2, Ban, MoreHorizontal,
} from 'lucide-react';
import { useSEO, SEO_PAGES } from '../lib/seo';
import WorldZonePageHeader from '../components/world/WorldZonePageHeader';
import PiacChatBrand from '../components/chat/PiacChatBrand';
import { logFailedOperation } from '../lib/siteErrorLog';
import { isSafeMessageImageUrl, removeMessageImage, uploadMessageImage } from '../lib/messageImages';
import { canAttachCv, removeCv, sendMessageWithImage, uploadCv, type UploadedCv } from '../lib/messageAttachments';
import MessageAttachmentControls, { CvAttachment } from '../components/chat/MessageAttachmentControls';
import MessageIntentBar from '../components/chat/MessageIntentBar';
import ModalPortal from '../components/ModalPortal';
import { pairOrdersWithMessages, PRODUCER_ORDER_STATUS_LABEL } from '../lib/producerOrders';

// ── Parsed order item ─────────────────────────────────────────────────────────
interface OrderItem {
  name: string;
  quantity: number;
  unit: string;
  productId?: string | null;
}

function parseOrderMessage(content: string): OrderItem[] | null {
  if (!content.includes('Szeretnék rendelni:')) return null;
  const lines = content.split('\n').filter((l) => l.startsWith('•'));
  if (lines.length === 0) return null;
  return lines.map((line) => {
    // format: "• Termék neve: 3 kg — 1 234 Ft"
    const noPrefix = line.replace('• ', '');
    const colonIdx = noPrefix.indexOf(':');
    if (colonIdx === -1) return { name: noPrefix.trim(), quantity: 1, unit: 'db' };
    const name = noPrefix.slice(0, colonIdx).trim();
    const rest = noPrefix.slice(colonIdx + 1).trim().split('—')[0].trim(); // "3 kg"
    const parts = rest.split(' ');
    const qty = parseFloat(parts[0]) || 1;
    const unit = parts[1] ?? 'db';
    return { name, quantity: qty, unit };
  });
}

// ── Producer order confirm modal ───────────────────────────────────────────────
function ConfirmOrderModal({
  conversationId,
  producerId,
  orderId,
  parsedItems,
  onClose,
  onConfirmed,
}: {
  conversationId: string;
  producerId: string;
  orderId?: string | null;
  parsedItems: OrderItem[];
  onClose: () => void;
  onConfirmed: () => void;
}) {
  useEscapeClose(onClose);
  const { showToast } = useNotification();
  const { user } = useAuth();
  const [quantities, setQuantities] = useState<Record<number, string>>(
    Object.fromEntries(parsedItems.map((item, i) => [i, String(item.quantity)]))
  );
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);
  // Products with IDs — load from DB
  const [products, setProducts] = useState<{ id: string; name: string; unit: string; stock_quantity: number | null; is_available?: boolean }[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const { data, error } = await supabase
          .from('producer_products')
          .select('id, name, unit, stock_quantity, is_available')
          .eq('producer_id', producerId)
          .limit(500);
        setProductsError(Boolean(error));
        setProducts(data ?? []);
      } catch {
        setProductsError(true);
      } finally {
        setLoadingProducts(false);
      }
    })();
  }, [producerId]);

  const [manualProductIds, setManualProductIds] = useState<Record<number, string>>({});
  const normalizeName = (value: string) => value.toLocaleLowerCase('hu-HU').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  function matchProduct(itemName: string, index?: number) {
    const knownId = index != null ? parsedItems[index]?.productId : null;
    if (knownId) return products.find((p) => p.id === knownId);
    if (index != null && manualProductIds[index]) return products.find((p) => p.id === manualProductIds[index]);
    const wanted = normalizeName(itemName);
    return products.find((p) => normalizeName(p.name) === wanted)
      ?? products.find((p) => normalizeName(p.name).includes(wanted) || wanted.includes(normalizeName(p.name)))
      ?? (products.length === 1 ? products[0] : undefined);
  }

  async function confirm() {
    if (!user || confirmingRef.current) return;
    confirmingRef.current = true;
    setConfirming(true);

    const parsedQuantities = parsedItems.map((item, i) => parseFloat(String(quantities[i]).replace(',', '.')));
    if (parsedQuantities.some((q) => !Number.isFinite(q) || q <= 0)) {
      showToast('error', 'Hiba', 'Minden mennyiségnek 0-nál nagyobb számnak kell lennie.');
      confirmingRef.current = false;
      setConfirming(false);
      return;
    }
    const items = parsedItems.map((item, i) => {
      const matched = matchProduct(item.name, i);
      return {
        product_id: matched?.id ?? null,
        product_name: item.name,
        quantity: parsedQuantities[i],
        unit: matched?.unit ?? item.unit,
      };
    }).filter((it) => it.product_id !== null);

    if (items.length === 0) {
      showToast('error', 'Hiba', 'Nem sikerült azonosítani a rendelt termékeket.');
      confirmingRef.current = false;
      setConfirming(false);
      return;
    }
    const blockedItem = items.find((it) => {
      const prod = products.find((p) => p.id === it.product_id);
      return prod && (prod.is_available === false
        || (prod.stock_quantity != null && prod.stock_quantity < it.quantity));
    });
    if (blockedItem) {
      showToast('error', 'Nem fogadható el', `A(z) ${blockedItem.product_name} nem elérhető vagy nincs belőle elég készlet.`);
      confirmingRef.current = false;
      setConfirming(false);
      return;
    }
    if (items.length < parsedItems.length) {
      showToast('error', 'Hiba', 'Nem minden rendelt termék azonosítható, ezért a rendelést nem fogadtuk el részlegesen. Egyeztesd a vevővel üzenetben.');
      confirmingRef.current = false;
      setConfirming(false);
      return;
    }

    let data: { success?: boolean; error?: string } | null = null;
    let error: { message?: string; code?: string; details?: string } | null = null;
    try {
      ({ data, error } = orderId
        ? await supabase.rpc('accept_producer_order', { p_order_id: orderId, p_items: items, p_note: note.trim() })
        : await supabase.rpc('confirm_producer_order', { p_conversation_id: conversationId, p_producer_id: producerId, p_items: items, p_note: note.trim() }));
    } catch {
      error = { message: 'network' };
    }

    confirmingRef.current = false;
      setConfirming(false);
    if (error || data?.error || data?.success === false || data == null) {
      if (error) console.error('accept_producer_order hiba', error.code, error.details, error.message);
      showToast('error', 'Rendelés elfogadása sikertelen', data?.error || error?.message || 'Ismeretlen adatbázishiba');
      return;
    }
    showToast('success', 'Rendelés elfogadva!', 'A készlet automatikusan frissült.');
    onConfirmed();
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Rendelés elfogadása" className="relative w-full sm:max-w-md piac-card rounded-t-3xl sm:rounded-3xl p-6 space-y-4 max-h-[92dvh] overflow-y-auto" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }} onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label="Bezárás" onClick={onClose} className="absolute top-3 right-3 min-h-[44px] min-w-[44px] piac-bubble rounded-full flex items-center justify-center text-[#4a4239] hover:text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
          <X aria-hidden="true" className="w-4 h-4" />
        </button>
        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-[#7a1f2b]" />
          <h3 className="font-bold text-[#211d1a] text-lg pr-12">Rendelés elfogadása</h3>
        </div>
        <p className="text-xs text-[#6b5f52]">A jóváhagyott mennyiségek levonódnak a készletből.</p>

        {productsError && !loadingProducts && (
          <p role="alert" className="rounded-xl border border-[#e3d5bd] bg-[#fffdf8] p-3 text-xs text-[#7a1f2b]">A termékek betöltése nem sikerült, a rendelés most nem fogadható el. Zárd be, és próbáld újra.</p>
        )}
        {loadingProducts ? (
          <div className="space-y-2 animate-pulse">
            {parsedItems.map((_, i) => <div key={i} className="h-12 piac-card rounded-xl" />)}
          </div>
        ) : (
          <div className="space-y-3">
            {parsedItems.map((item, i) => {
              const matched = matchProduct(item.name, i);
              return (
                <div key={i} className={`p-3 rounded-xl border ${matched ? 'border-[#7a1f2b]/20 bg-[#7a1f2b]/5' : 'border-[#e3d5bd] bg-[#f7f1e7]'}`}>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <p className="text-sm font-medium text-[#211d1a] [overflow-wrap:anywhere]">{item.name}</p>
                      {matched ? (
                        <p className="text-[10px] text-[#7a1f2b]">Azonosítva: {matched.name}
                          {matched.stock_quantity != null && ` — készlet: ${matched.stock_quantity} ${matched.unit}`}
                        </p>
                      ) : (
                        <p className="text-[10px] text-[#7a1f2b]">Válaszd ki, melyik termék ez:</p>
                      )}
                      {!matched && products.length > 0 && (
                        <select aria-label="Termék kiválasztása" value={manualProductIds[i] ?? ''} onChange={(e) => setManualProductIds((prev) => ({ ...prev, [i]: e.target.value }))}
                          className="mt-2 min-h-[44px] w-full rounded-xl border border-[#e3d5bd] bg-white px-3 text-sm text-[#211d1a]">
                          <option value="">Termék kiválasztása…</option>
                          {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label="Mennyiség csökkentése" onClick={() => setQuantities((q) => ({ ...q, [i]: String(Math.max(0, (parseFloat(q[i]) || 0) - 1) )}))}
                      className="min-h-[44px] min-w-[44px] flex-shrink-0 piac-card rounded-xl flex items-center justify-center text-[#4a4239] hover:text-[#7a1f2b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                      <Minus aria-hidden="true" className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number" min="0" step="0.1" inputMode="decimal" aria-label="Mennyiség"
                      value={quantities[i]}
                      onChange={(e) => setQuantities((q) => ({ ...q, [i]: e.target.value }))}
                      className="min-w-0 flex-1 min-h-[44px] text-center px-2 py-1.5 piac-input rounded-xl text-[#211d1a] text-sm focus:outline-none"
                    />
                    <button type="button" aria-label="Mennyiség növelése" onClick={() => setQuantities((q) => ({ ...q, [i]: String((parseFloat(q[i]) || 0) + 1)}))}
                      className="min-h-[44px] min-w-[44px] flex-shrink-0 piac-card rounded-xl flex items-center justify-center text-[#4a4239] hover:text-[#7a1f2b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                      <Plus aria-hidden="true" className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs text-[#6b5f52] min-w-8 flex-shrink-0">{matched?.unit ?? item.unit}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Megjegyzés a vevőnek (szállítási idő, átvétel helye...)" aria-label="Megjegyzés a vevőnek"
          rows={2}
          className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] text-sm focus:outline-none resize-none"
        />

        <button
          type="button"
          onClick={confirm}
          disabled={confirming || loadingProducts || productsError}
          className="w-full min-h-[44px] py-3 piac-pill-active text-white rounded-xl font-medium text-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
        >
          <CheckCircle2 className="w-4 h-4" />
          {confirming ? 'Feldolgozás…' : 'Rendelés jóváhagyása'}
        </button>
      </div>
    </div></ModalPortal>
  );
}

// ── StarPicker ───────────────────────────────────────────────────────────────
function StarPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex flex-wrap gap-1">
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button" aria-label={`${i} csillag`} aria-pressed={value === i}
          onClick={() => onChange(i)}
          onMouseEnter={() => setHover(i)}
          onMouseLeave={() => setHover(0)}
          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
        >
          <Star className={`w-7 h-7 ${i <= (hover || value) ? 'text-[#7a1f2b] fill-[#7a1f2b]' : 'text-[#c9b48c]'}`} />
        </button>
      ))}
    </div>
  );
}

// ── ReviewModal ───────────────────────────────────────────────────────────────
function ReviewModal({
  reviewedName,
  listingTitle,
  onClose,
  onSubmit,
}: {
  transactionId: string;
  listingId: string;
  reviewedId: string;
  reviewedName: string;
  listingTitle: string;
  onClose: () => void;
  onSubmit: (review: { score: number; comment: string; recommended: boolean }) => Promise<void>;
}) {
  useEscapeClose(onClose);
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState('');
  const [recommended, setRecommended] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!comment.trim() || score < 1) return;
    setSubmitting(true);
    try {
      await onSubmit({ score, comment: comment.trim(), recommended });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Értékeld az eladót" className="piac-card rounded-t-3xl sm:rounded-3xl p-6 w-full max-w-md space-y-5 max-h-[92dvh] overflow-y-auto" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-[#211d1a]">Értékeld az eladót</h2>
            <p className="text-sm text-[#6b5f52] mt-0.5">Sikeresen megvásároltad: <span className="text-[#211d1a]">{listingTitle}</span></p>
          </div>
          <button type="button" aria-label="Bezárás" onClick={onClose} className="flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center piac-pill rounded-xl text-[#4a4239] hover:text-[#7a1f2b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
            <X aria-hidden="true" className="w-4 h-4" />
          </button>
        </div>

        <div className="piac-bubble rounded-2xl p-4 space-y-1">
          <p className="text-xs text-[#6b5f52]">Eladó</p>
          <p className="font-semibold text-[#211d1a]">{reviewedName}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <p className="text-sm text-[#4a4239] mb-2">Értékelés (1–5 csillag)</p>
            <StarPicker value={score} onChange={setScore} />
            <p className="text-xs text-[#6b5f52] mt-1">
              {score === 1 && 'Nagyon rossz tapasztalat'}
              {score === 2 && 'Rossz tapasztalat'}
              {score === 3 && 'Közepes, semleges'}
              {score === 4 && 'Jó, ajánlom'}
              {score === 5 && 'Kiváló, határozottan ajánlom!'}
            </p>
          </div>

          <div>
            <p className="text-sm text-[#4a4239] mb-2">Vélemény</p>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Pl. Gyors és korrekt eladó, pont olyan volt mint a képen…" aria-label="Vélemény"
              rows={3} maxLength={1000}
              className="w-full px-4 py-3 piac-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-sm resize-none"
            />
          </div>

          <button
            type="button"
            aria-pressed={recommended}
            onClick={() => setRecommended(!recommended)}
            className={`w-full min-h-[44px] flex items-center gap-3 p-3 rounded-xl border transition-all ${recommended ? 'border-[#7a1f2b]/30 bg-[#7a1f2b]/10 text-[#7a1f2b]' : 'border-[#e3d5bd] bg-[#f7f1e7] text-[#6b5f52]'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2`}
          >
            <ThumbsUp className={`w-4 h-4 ${recommended ? 'fill-[#7a1f2b]' : ''}`} />
            <span className="text-sm font-medium">{recommended ? 'Ajánlom ezt az eladót' : 'Nem ajánlom'}</span>
          </button>

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 min-h-[44px] py-3 piac-pill rounded-xl text-[#4a4239] hover:text-[#7a1f2b] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
              Kihagyom most
            </button>
            <button type="submit" disabled={!comment.trim() || score < 1 || submitting}
              className="flex-1 min-h-[44px] py-3 piac-pill-active text-white rounded-xl text-sm font-medium disabled:opacity-50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
              {submitting ? 'Küldés…' : 'Értékelés elküldése'}
            </button>
          </div>
        </form>
      </div>
    </div></ModalPortal>
  );
}

// ── CloseSaleModal ─────────────────────────────────────────────────────────────
function CloseSaleModal({
  buyerName,
  listingTitle,
  onConfirm,
  onCancel,
  loading,
}: {
  buyerName: string;
  listingTitle: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading: boolean;
}) {
  useEscapeClose(onCancel);
  return (
    <ModalPortal><div className="piac-modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label="Eladás lezárása" className="piac-card rounded-t-3xl sm:rounded-3xl p-6 w-full max-w-sm space-y-5 max-h-[92dvh] overflow-y-auto" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}>
        <div className="w-14 h-14 rounded-2xl bg-[#7a1f2b]/15 flex items-center justify-center mx-auto">
          <CheckCircle2 className="w-7 h-7 text-[#7a1f2b]" />
        </div>
        <div className="text-center space-y-1">
          <h2 className="text-lg font-bold text-[#211d1a]">Eladás lezárása</h2>
          <p className="text-sm text-[#4a4239]">
            Megerősíted, hogy eladtad a <span className="text-[#211d1a] font-medium">{listingTitle}</span> terméket{' '}
            <span className="text-[#211d1a] font-medium">{buyerName}</span> vásárlónak?
          </p>
        </div>
        <p className="text-xs text-[#6b5f52] text-center piac-bubble rounded-xl p-3">
          A hirdetés „Elkelt" státuszra vált, 48 óra után a hirdetés törlődik.
        </p>
        <div className="flex gap-3">
          <button onClick={onCancel} disabled={loading}
            className="flex-1 min-h-[44px] py-3 piac-pill rounded-xl text-[#4a4239] hover:text-[#7a1f2b] text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
            Mégsem
          </button>
          <button onClick={onConfirm} disabled={loading}
            className="flex-1 min-h-[44px] py-3 piac-pill-active text-white rounded-xl text-sm font-medium transition-all disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
            {loading ? 'Feldolgozás…' : 'Igen, eladtam'}
          </button>
        </div>
      </div>
    </div></ModalPortal>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function MessagesPage() {
  const { askConfirm, confirmModal } = useConfirm();
  useSEO(SEO_PAGES.messages);
  const { user, loading: authLoading, refreshUnread, unreadCount, markAllMessagesRead } = useAuth();
  const [loadError, setLoadError] = useState('');
  const { showToast } = useNotification();
  const { params, search, navigate, goBack } = useRouter();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState(false);
  const [newMessage, setNewMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ userId?: string; listingId?: string } | null>(null);
  const [showCloseSale, setShowCloseSale] = useState(false);
  const [closingSale, setClosingSale] = useState(false);
  const [reviewModal, setReviewModal] = useState<{ transactionId: string; listingId: string; reviewedId: string; reviewedName: string; listingTitle: string } | null>(null);
  const [myReview, setMyReview] = useState<ListingReview | null>(null);
  const [confirmOrderModal, setConfirmOrderModal] = useState<{ message: Message; producerId: string; order: ProducerOrder | null } | null>(null);
  const [myProducerId, setMyProducerId] = useState<string | null>(null);
  const [clearingUnread, setClearingUnread] = useState(false);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [pendingImageUrl, setPendingImageUrl] = useState('');
  const [pendingCv, setPendingCv] = useState<File | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [editText, setEditText] = useState('');
  const [messageActionBusy, setMessageActionBusy] = useState(false);
  const [openMessageMenuId, setOpenMessageMenuId] = useState<string | null>(null);
  const [blockState, setBlockState] = useState<{ blockedByMe: boolean; blockedMe: boolean; available: boolean }>({ blockedByMe: false, blockedMe: false, available: true });
  const [blockBusy, setBlockBusy] = useState(false);
  const [legacyConfirmedConversationIds, setLegacyConfirmedConversationIds] = useState<Set<string>>(new Set());
  // Rendelésenkénti állapot: egy beszélgetésben több rendelés is lehet.
  const [producerOrders, setProducerOrders] = useState<ProducerOrder[]>([]);
  const [orderActionBusyId, setOrderActionBusyId] = useState<string | null>(null);
  const [producerReviewDrafts, setProducerReviewDrafts] = useState<Record<string, { rating: number; comment: string }>>({});
  const [producerReviewDoneIds, setProducerReviewDoneIds] = useState<Set<string>>(new Set());
  const [orderCheckDoneIds, setOrderCheckDoneIds] = useState<Set<string>>(new Set());
  const [blockStateConvId, setBlockStateConvId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const activeConvRef = useRef<Conversation | null>(null);
  const conversationsRef = useRef<Conversation[]>([]);
  conversationsRef.current = conversations;
  const messagesRequestRef = useRef(0);
  const chatId = params.id || new URLSearchParams(search).get('conv') || undefined;
  const draftTarget: DraftConversationTarget | null = chatId === 'new' ? parseDraftConversation(search) : null;
  const draftTargetRef = useRef<DraftConversationTarget | null>(null);
  const draftOpenedRef = useRef<string | null>(null);

  activeConvRef.current = activeConversation;
  useEffect(() => () => { if (pendingImageUrl) URL.revokeObjectURL(pendingImageUrl); }, [pendingImageUrl]);
  // Mobil beszélgetésben a globális szekciónavigáció/alsó dock/lebegő
  // gombok eltűnnek (index.css), hogy ne takarják a chatet és a composert.
  useEffect(() => {
    document.body.classList.toggle('piac-chat-conversation-open', !!activeConversation);
    return () => document.body.classList.remove('piac-chat-conversation-open');
  }, [activeConversation]);

  const scrollToBottom = useCallback((force = false) => {
    setTimeout(() => {
      const el = messagesScrollRef.current;
      if (!el) return;
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
      if (force || nearBottom) el.scrollTo({ top: el.scrollHeight, behavior: force ? 'auto' : 'smooth' });
    }, 50);
  }, []);

  const fetchConversations = useCallback(async () => {
    if (!user) return;
    try {
    // Join nélkül: kapcsolódó tábla/oszlop hibája nem dobhatja el a listát.
    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .or(`buyer_id.eq.${user.id},seller_id.eq.${user.id}`)
      .order('last_message_at', { ascending: false })
      .limit(200);

    if (error) { setLoadError('A beszélgetések betöltése nem sikerült.'); setConversations([]); setLoading(false); return; }
    setLoadError('');
    if (data && data.length > 0) {
      const withRelated = await enrichConversations(data as unknown as Record<string, unknown>[]);
      const enriched = await Promise.all(withRelated.map(async (c) => {
        const [{ count }, { count: totalCount }, { data: lastRows }] = await Promise.all([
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
          supabase.from('messages').select('content,sender_id,created_at,attachment_name,image_url').eq('conversation_id', c.id as string).order('created_at',{ascending:false}).limit(1),
        ]);
        const last = (lastRows as Array<Record<string,unknown>>|null)?.[0]; const preview = last ? `${last.sender_id===user.id?'Te: ':''}${String(last.content||'').trim() || (last.attachment_name?String(last.attachment_name):'Csatolmány')}` : ''; return { ...c, unread_count: count || 0, message_count: totalCount || 0, last_message_preview: preview };
      }));
      setConversations(enriched as unknown as Conversation[]);
    } else {
      setConversations(data || []);
    }
    setLoading(false);
    // Jelvény és lista ugyanarra a saját körre vonatkozzon.
    void refreshUnread();
    } catch {
      setLoadError('A beszélgetések betöltése nem sikerült.');
      setConversations([]);
      setLoading(false);
    }
  }, [user, refreshUnread]);

  const fetchMessages = useCallback(async (conversationId: string) => {
    const requestId = ++messagesRequestRef.current;
    setMessagesLoading(true);
    try {
    const { data, error } = await supabase
      .from('messages')
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true });
    if (requestId !== messagesRequestRef.current) return;
    setMessagesError(Boolean(error));
    setMessages(error ? [] : (await enrichMessages((data || []) as unknown as Record<string, unknown>[])) as unknown as Message[]);
    setMessagesLoading(false);

    if (user) {
      await supabase.from('messages').update({ is_read: true })
        .eq('conversation_id', conversationId).neq('sender_id', user.id).eq('is_read', false);
      const unseenIds = (data || [])
        .filter((m: Message) => m.sender_id !== user.id && !m.seen_at)
        .map((m: Message) => m.id);
      if (unseenIds.length > 0) {
        await supabase.from('messages').update({ seen_at: new Date().toISOString() }).in('id', unseenIds);
      }
      await refreshUnread();
    }
    } catch {
      if (requestId !== messagesRequestRef.current) return;
      setMessagesError(true);
      setMessagesLoading(false);
    }
  }, [user, refreshUnread]);

  const fetchMyReview = useCallback(async (conv: Conversation) => {
    if (!user || !conv.transaction_id) { setMyReview(null); return; }
    try {
      const { data, error } = await supabase
        .from('listing_reviews')
        .select('*')
        .eq('transaction_id', conv.transaction_id)
        .eq('reviewer_id', user.id)
        .maybeSingle();
      if (error) throw error;
      if (activeConvRef.current?.id === conv.id) setMyReview(data);
    } catch {
      // Nem állítjuk, hogy nincs értékelés: a meglévő állapot marad,
      // csak jelezzük, hogy az ellenőrzés nem sikerült.
      if (activeConvRef.current?.id === conv.id) {
        showToast('error', 'Az értékelés állapotának ellenőrzése nem sikerült', 'Frissítsd a beszélgetést, mielőtt újra értékelsz.');
      }
    }
  }, [user, showToast]);

  // Initial load + load my producer profile if any
  useEffect(() => {
    if (user) {
      fetchConversations();
      supabase.from('producers').select('id').eq('user_id', user.id).maybeSingle().then(({ data }) => {
        setMyProducerId(data?.id ?? null);
      });
    }
  }, [user, fetchConversations]);

  // Open conversation from URL param
  useEffect(() => {
    if (chatId && conversations.length > 0) {
      const conv = conversations.find((c) => c.id === chatId);
      if (conv && activeConvRef.current?.id !== conv.id) openConversation(conv);
    }
  }, [chatId, conversations]); // eslint-disable-line react-hooks/exhaustive-deps

  // Draft megnyitás: sor nem jön létre, csak helyi állapot; az első
  // üzenet küldésekor materializálódik (sendMessage).
  useEffect(() => {
    if (!draftTarget || !user) return;
    const key = JSON.stringify(draftTarget);
    if (draftOpenedRef.current === key && activeConvRef.current && isDraftConversationId(activeConvRef.current.id)) return;
    if (draftTarget.buyerId !== user.id && draftTarget.sellerId !== user.id) {
      showToast('error', 'Ez a beszélgetés nem a tiéd.');
      navigate('/messages', { replace: true });
      return;
    }
    draftOpenedRef.current = key;
    draftTargetRef.current = draftTarget;
    const ctx = draftTarget.context;
    const synthetic: Record<string, unknown> = {
      id: `draft:${key}`,
      buyer_id: draftTarget.buyerId,
      seller_id: draftTarget.sellerId,
      listing_id: ctx.kind === 'listing' ? ctx.listingId : null,
      shop_product_id: ctx.kind === 'shop_product' ? ctx.shopProductId : null,
      context_key: ctx.kind === 'listing' ? null
        : ctx.kind === 'general' ? `general:${ctx.tag}`
        : `${ctx.kind}:${'shopId' in ctx ? ctx.shopId : 'producerId' in ctx ? ctx.producerId : 'jobId' in ctx ? ctx.jobId : 'seekerAdId' in ctx ? ctx.seekerAdId : 'shopProductId' in ctx ? ctx.shopProductId : ''}`,
      last_message_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      transaction_id: null,
      sold_status: null,
      unread_count: 0,
      message_count: 0,
    };
    void (async () => {
      try {
        const [enriched] = await enrichConversations([synthetic]);
        if (draftOpenedRef.current !== key) return;
        if (!enriched) throw new Error('draft-enrich-empty');
        const conv = enriched as unknown as Conversation;
        setActiveConversation(conv);
        setMessages([]);
        setMessagesError(false);
        const otherId = conv.buyer_id === user.id ? conv.seller_id : conv.buyer_id;
        setBlockStateConvId(null);
        void fetchBlockState(user.id, otherId).then((state) => {
          if (activeConvRef.current?.id !== conv.id) return;
          setBlockState(state);
          setBlockStateConvId(conv.id);
        }).catch(() => {
          if (activeConvRef.current?.id !== conv.id) return;
          setBlockState({ blockedByMe: false, blockedMe: false, available: false });
          setBlockStateConvId(conv.id);
        });
      } catch {
        if (draftOpenedRef.current !== key) return;
        // A zár feloldása nélkül újrapróbálás sem indulna ugyanarra a célra.
        draftOpenedRef.current = null;
        draftTargetRef.current = null;
        showToast('error', 'A beszélgetés megnyitása nem sikerült', 'Ellenőrizd a kapcsolatot, és próbáld újra.');
        navigate('/messages', { replace: true });
      }
    })();
  }, [chatId, search, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // Realtime: new messages
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`messages-page-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, async (payload) => {
        const msg = payload.new as Message;
        if (activeConvRef.current && msg.conversation_id === activeConvRef.current.id) {
          const { data: rawFull } = await supabase.from('messages').select('*').eq('id', msg.id).maybeSingle();
          const full = rawFull ? (await enrichMessages([rawFull as unknown as Record<string, unknown>]))[0] as unknown as Message : null;
          if (full) {
            setMessages((prev) => prev.some((m) => m.id === full.id) ? prev : [...prev, full]);
            scrollToBottom();
            if (msg.sender_id !== user.id) {
              await supabase.from('messages').update({ is_read: true, seen_at: new Date().toISOString() }).eq('id', msg.id);
              await refreshUnread();
            }
          }
        } else if (msg.sender_id !== user.id) {
          const known = conversationsRef.current.some((c) => c.id === msg.conversation_id);
          // Adminnál mások üzenete is megérkezhet; új saját beszélgetés
          // viszont eddig nem került be a listába (jelvény nőtt, lista
          // üres maradt). Ismeretlennél résztvevő-ellenőrzés + újratöltés.
          if (!known && !(await fetchIsConversationParticipant(msg.conversation_id, user.id))) return;
          await refreshUnread();
          if (!known) {
            void fetchConversations();
            return;
          }
          setConversations((prev) => prev.map((c) =>
            c.id === msg.conversation_id
              ? { ...c, unread_count: (c.unread_count || 0) + 1, last_message_at: msg.created_at }
              : c
          ).sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime()));
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, async (payload) => {
        const updated = payload.new as Message;
        if (activeConvRef.current && updated.conversation_id === activeConvRef.current.id) {
          setMessages((prev) => prev.map((m) => m.id === updated.id
            ? {
                ...m,
                content: updated.content,
                image_url: updated.deleted_at ? null : updated.image_url,
                attachment_path: updated.deleted_at ? null : updated.attachment_path,
                attachment_name: updated.deleted_at ? null : updated.attachment_name,
                attachment_size: updated.deleted_at ? null : updated.attachment_size,
                edited_at: updated.edited_at,
                deleted_at: updated.deleted_at,
                is_read: updated.is_read,
                seen_at: updated.seen_at,
              }
            : m));
        }
        await refreshUnread();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, refreshUnread, scrollToBottom, fetchConversations]);

  // Realtime: conversations
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`conversations-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversations', filter: `buyer_id=eq.${user.id}` }, () => fetchConversations())
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'conversations', filter: `seller_id=eq.${user.id}` }, () => fetchConversations())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `buyer_id=eq.${user.id}` }, () => fetchConversations())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations', filter: `seller_id=eq.${user.id}` }, () => fetchConversations())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [user, fetchConversations]);

  async function clearUnreadBadge() {
    if (clearingUnread || unreadCount === 0) return;
    setClearingUnread(true);
    let ok = false;
    try {
      ok = await markAllMessagesRead();
    } catch {
      ok = false;
    }
    setClearingUnread(false);
    if (ok) {
      setConversations((prev) => prev.map((c) => ({ ...c, unread_count: 0 })));
      showToast('success', 'Jelzés törölve', 'Minden üzenetet olvasottnak jelöltünk.');
    } else {
      showToast('error', 'A jelzés törlése nem sikerült', 'Próbáld újra.');
      void fetchConversations();
    }
  }

  async function openConversation(conv: Conversation) {
    if (!user || (conv.buyer_id !== user.id && conv.seller_id !== user.id)) return;
    setActiveConversation(conv);
    setEditingMessage(null);
    const otherId = conv.buyer_id === user.id ? conv.seller_id : conv.buyer_id;
    // First-load védelem: amíg a blokk-/rendelésállapot nem töltött be, ne mutassunk
    // (rossz) aktív gombot; elavult válasz másik beszélgetésről ne írja felül az állapotot.
    setBlockStateConvId(null);
    setBlockState({ blockedByMe: false, blockedMe: false, available: true });
    void fetchBlockState(user.id, otherId).then((state) => {
      if (activeConvRef.current?.id !== conv.id) return;
      setBlockState(state);
      setBlockStateConvId(conv.id);
    });
    setProducerOrders([]);
    setProducerReviewDoneIds(new Set());
    setProducerReviewDrafts({});
    void (async () => {
      // Minden rendelés betöltése: állapotuk rendelésenként jelenik meg.
      const withMessage = await supabase.from('producer_orders')
        .select('id,conversation_id,message_id,producer_id,buyer_id,producer_user_id,items,total,note,status,created_at,updated_at')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: true })
        .limit(50);
      let rows = withMessage.data as ProducerOrder[] | null;
      if (withMessage.error) {
        const fallback = await supabase.from('producer_orders')
          .select('id,conversation_id,producer_id,buyer_id,producer_user_id,items,total,note,status,created_at,updated_at')
          .eq('conversation_id', conv.id)
          .order('created_at', { ascending: true })
          .limit(50);
        rows = fallback.data as ProducerOrder[] | null;
      }
      if (activeConvRef.current?.id !== conv.id) return;
      const orders = rows ?? [];
      setProducerOrders(orders);
      const deliveredIds = orders.filter((o) => o.status === 'delivered').map((o) => o.id);
      if (deliveredIds.length > 0) {
        const { data: reviews } = await supabase.from('producer_reviews')
          .select('order_id').in('order_id', deliveredIds).eq('reviewer_id', user.id);
        if (activeConvRef.current?.id === conv.id && reviews) {
          setProducerReviewDoneIds(new Set(reviews.map((r) => r.order_id as string)));
        }
      }
    })().catch(() => undefined);
    void (async () => {
      // Régi, rendeléssor nélküli megerősítés (order_id null) külön jelzés;
      // rendelésenkénti megerősítés nem zárja le a többi rendelést.
      const withOrder = await supabase.from('producer_order_confirmations')
        .select('conversation_id,order_id').eq('conversation_id', conv.id).limit(50);
      let legacy = false;
      if (!withOrder.error && withOrder.data) {
        legacy = withOrder.data.some((r) => !(r as { order_id?: string | null }).order_id);
      } else {
        const fallback = await supabase.from('producer_order_confirmations')
          .select('conversation_id').eq('conversation_id', conv.id).limit(1);
        legacy = Boolean(fallback.data?.length);
      }
      if (legacy) setLegacyConfirmedConversationIds((prev) => new Set(prev).add(conv.id));
      setOrderCheckDoneIds((prev) => new Set(prev).add(conv.id));
    })().catch(() => setOrderCheckDoneIds((prev) => new Set(prev).add(conv.id)));
    setConversations((prev) => prev.map((c) => c.id === conv.id ? { ...c, unread_count: 0 } : c));
    await fetchMessages(conv.id);
    await fetchMyReview(conv);
    scrollToBottom(true);
  }

  async function changeProducerOrderStatus(order: ProducerOrder, status: ProducerOrderStatus, chatText: string) {
    if (!activeConversation || !user || orderActionBusyId) return;
    setOrderActionBusyId(order.id);
    try {
      const { error } = await supabase.rpc('set_producer_order_status', {
        p_order_id: order.id,
        p_status: status,
      });
      if (error) throw error;
      setProducerOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status } : o)));
      await supabase.from('messages').insert({
        conversation_id: activeConversation.id,
        sender_id: user.id,
        content: chatText,
      });
      await fetchMessages(activeConversation.id);
      showToast('success', status === 'delivered' ? 'Rendelés átadva' : 'Rendelés állapota frissítve');
    } catch {
      showToast('error', 'Az állapot módosítása nem sikerült', 'Próbáld újra. Ha az adatbázis-frissítés még nem futott le, az üzenetben egyeztessetek.');
    } finally {
      setOrderActionBusyId(null);
    }
  }

  async function submitProducerReview(order: ProducerOrder) {
    const draft = producerReviewDrafts[order.id] ?? { rating: 0, comment: '' };
    if (draft.rating < 1 || orderActionBusyId) return;
    setOrderActionBusyId(order.id);
    try {
      const { error } = await supabase.rpc('submit_producer_review', {
        p_order_id: order.id,
        p_rating: draft.rating,
        p_comment: draft.comment.trim(),
      });
      if (error) throw error;
      setProducerReviewDoneIds((prev) => new Set(prev).add(order.id));
      showToast('success', 'Köszönjük az értékelést!');
    } catch {
      showToast('error', 'Az értékelés nem mentődött el', 'Próbáld újra.');
    } finally {
      setOrderActionBusyId(null);
    }
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (needsEmailConfirmation(user as never)) { showToast('error','Az első üzenet előtt erősítsd meg az e-mail-címedet.'); return; }
    if (sending || (!newMessage.trim() && !pendingImage && !pendingCv) || !activeConversation || !user) return;
    if (activeConversation.buyer_id !== user.id && activeConversation.seller_id !== user.id) return;
    if (blockState.blockedByMe || blockState.blockedMe) { showToast('error', blockState.blockedByMe ? 'Ezt a felhasználót blokkoltad.' : 'Ennek a felhasználónak nem küldhetsz üzenetet.'); return; }
    if (newMessage.trim().length > 2000) { showToast('error', 'Az üzenet legfeljebb 2000 karakter lehet.'); return; }
    const urlPattern = /https?:\/\/|www\./i;
    if (urlPattern.test(newMessage)) {
      showToast('error', 'Biztonsági okból http://, https:// vagy www. kezdetű link nem küldhető.');
      return;
    }
    setSending(true);
    let uploadedImageUrl = '';
    let uploadedCv: UploadedCv | null = null;
    try {
    // Első üzenetnél jön létre a valódi szál (draft materializálás).
    let effectiveConversation = activeConversation;
    if (isDraftConversationId(activeConversation.id)) {
      // Szerveroldali e-mail kapu: ha a trigger úgyis megfogná az első
      // üzenetet, ne hozzunk létre üres beszélgetést.
      if (await fetchServerEmailGateBlocked()) {
        showToast('error', 'Erősítsd meg az e-mail-címedet', emailGateMessage('EMAIL_NOT_CONFIRMED') ?? undefined);
        return;
      }
      const target = draftTargetRef.current;
      if (!target) { showToast('error', 'A beszélgetés megnyitása sikertelen. Próbáld újra.'); return; }
      const { id: realId, error: createError } = await findOrCreateConversation(target);
      if (!realId) { showToast('error', 'A beszélgetés létrehozása sikertelen', createError ?? 'Próbáld újra.'); return; }
      effectiveConversation = { ...activeConversation, id: realId };
      draftTargetRef.current = null;
      draftOpenedRef.current = null;
      setActiveConversation(effectiveConversation);
      navigate(`/chat/${realId}`, { replace: true });
    }
    if (pendingCv && !canAttachCv(effectiveConversation)) {
      showToast('error', 'Önéletrajz csak álláschatben csatolható');
      return;
    }
    if (pendingImage) uploadedImageUrl = await uploadMessageImage(user.id, effectiveConversation.id, pendingImage);
    if (pendingCv) uploadedCv = await uploadCv(effectiveConversation.id, user.id, pendingCv);
    const isSwap = effectiveConversation.listing?.listing_type === 'swap';
    const content = newMessage.trim() || (uploadedCv ? 'Önéletrajzot csatoltam.' : isSwap ? 'Csereajánlat képe' : 'Kép csatolva');
    const { data, error } = uploadedImageUrl && !uploadedCv
      ? await sendMessageWithImage(effectiveConversation.id, content, uploadedImageUrl)
      : await supabase.from('messages').insert({ conversation_id: effectiveConversation.id, sender_id: user.id, content,
        ...(uploadedCv ? { attachment_path: uploadedCv.path, attachment_name: uploadedCv.name, attachment_size: uploadedCv.size } : {}) }).select('*').single();
    if (error) {
      logFailedOperation('Üzenet küldése', error);
      if (uploadedImageUrl) await removeMessageImage(uploadedImageUrl);
      if (uploadedCv) await removeCv(uploadedCv.path);
      if (isEmailGateError(error)) {
        showToast('error', 'Erősítsd meg az e-mail-címedet', emailGateMessage(error) ?? undefined);
      } else {
        showToast('error', 'Üzenet küldése sikertelen', uploadedImageUrl ? (error.message || 'A képüzenet nem mentődött el.') : uploadedCv ? 'Az önéletrajz nem mentődött el. Csak álláschatben csatolható.' : 'Az üzenet nem mentődött el, a szöveg megmaradt. Próbáld újra.');
      }
    }
    if (data) {
      setMessages((prev) => prev.some((m) => m.id === data.id) ? prev : [...prev, data]);
      setNewMessage('');
      setPendingImage(null); setPendingImageUrl(''); setPendingCv(null);
      await supabase.from('conversations').update({ last_message_at: new Date().toISOString() }).eq('id', effectiveConversation.id);
      scrollToBottom(true);
      void fetchConversations();
    }
    } catch (err) {
      if (uploadedImageUrl) await removeMessageImage(uploadedImageUrl);
      if (uploadedCv) await removeCv(uploadedCv.path);
      const gateText = emailGateMessage(err instanceof Error ? err.message : null);
      if (gateText) showToast('error', 'Erősítsd meg az e-mail-címedet', gateText);
      else showToast('error', 'Üzenet küldése sikertelen', err instanceof Error ? err.message : 'Az üzenet nem mentődött el, a szöveg és a kép megmaradt. Próbáld újra.');
    } finally {
      setSending(false);
    }
  }


  async function saveEditedMessage() {
    if (!editingMessage || !user || messageActionBusy) return;
    setMessageActionBusy(true);
    const { error } = await editOwnMessage(editingMessage.id, user.id, editText);
    setMessageActionBusy(false);
    if (error) { showToast('error', error); return; }
    setMessages((prev) => prev.map((m) => m.id === editingMessage.id ? { ...m, content: editText.trim(), edited_at: new Date().toISOString() } : m));
    setEditingMessage(null); setEditText('');
    showToast('success', 'Üzenet szerkesztve');
  }

  function recallMessage(msg: Message) {
    if (!user || messageActionBusy) return;
    askConfirm({ title: 'Üzenet visszavonása', description: 'Biztosan visszavonod ezt az üzenetet? A partner ezután csak a visszavonás jelzését látja.', confirmLabel: 'Igen, visszavonom', danger: true, onConfirm: () => performRecallMessage(msg) });
  }
  async function performRecallMessage(msg: Message) {
    if (!user || messageActionBusy) return;
    setMessageActionBusy(true);
    const { error } = await recallOwnMessage(msg.id, user.id);
    setMessageActionBusy(false);
    if (error) { showToast('error', error); return; }
    if (msg.image_url) void removeMessageImage(msg.image_url);
    setMessages((prev) => prev.map((m) => m.id === msg.id ? { ...m, content: 'Ezt az üzenetet visszavonták.', image_url: null, deleted_at: new Date().toISOString() } : m));
    showToast('success', 'Üzenet visszavonva');
  }

  function toggleBlock() {
    if (!user || !otherUser || blockBusy || blockStateConvId !== activeConversation?.id) return;
    const next = !blockState.blockedByMe;
    askConfirm({ title: next ? 'Felhasználó blokkolása' : 'Blokkolás feloldása', description: next ? `Biztosan blokkolod ${otherUser.full_name || otherUser.username || 'ezt a felhasználót'}? Nem tudtok egymásnak üzenni, amíg fel nem oldod.` : 'Biztosan feloldod a blokkolást? Újra tudtok egymásnak üzenni.', confirmLabel: next ? 'Igen, blokkolom' : 'Igen, feloldom', danger: next, onConfirm: () => performToggleBlock(next) });
  }
  async function performToggleBlock(next: boolean) {
    if (!user || !otherUser || blockBusy) return;
    setBlockBusy(true);
    const { error } = await setUserBlocked(user.id, otherUser.id, next);
    setBlockBusy(false);
    if (error) { showToast('error', error); return; }
    setBlockState((prev) => ({ ...prev, blockedByMe: next, available: true }));
    showToast('success', next ? 'Felhasználó blokkolva' : 'Blokkolás feloldva');
  }

  async function handleCloseSale() {
    if (!activeConversation || !user || closingSale) return;
    if (activeConversation.seller_id !== user.id) { showToast('error', 'Csak az eladó zárhatja le az eladást.'); return; }
    const buyerId = activeConversation.buyer_id;
    setClosingSale(true);
    let data: { success?: boolean; error?: string; transaction_id?: string } | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data, error } = await supabase.rpc('close_sale', {
      p_listing_id: activeConversation.listing_id,
      p_buyer_id: buyerId,
      p_conversation_id: activeConversation.id,
      }));
    } catch {
      error = { message: 'network' };
    }
    setClosingSale(false);
    setShowCloseSale(false);

    if (error || data?.error || data?.success === false || data == null) {
      showToast('error', 'Hiba', typeof data?.error === 'string' && /[áéíóöőüű]/i.test(data.error) ? data.error : 'Az eladás lezárása sikertelen.');
      return;
    }

    showToast('success', 'Eladás lezárva!', 'A hirdetés „Elkelt" státuszra változott.');
    // Refresh conversation
    await fetchConversations();
    // Prompt buyer to review (buyer kapjon értesítést — ezt a chatben mutatjuk)
    const updatedConv = { ...activeConversation, sold_status: 'sold' as const, transaction_id: data?.transaction_id ?? activeConversation.transaction_id };
    setActiveConversation(updatedConv);
  }

  async function handleReviewSubmit({ score, comment, recommended }: { score: number; comment: string; recommended: boolean }) {
    if (!reviewModal || !user) return;
    if (reviewModal.reviewedId === user.id) { showToast('error', 'Saját magadat nem értékelheted.'); return; }
    if (!Number.isInteger(score) || score < 1 || score > 5) { showToast('error', 'Adj 1–5 közötti értékelést.'); return; }
    let error: { message?: string } | null = null;
    let transactionId = reviewModal.transactionId;
    if (!transactionId && activeConversation) {
      const { data: tx } = await supabase.from('transactions').select('id')
        .eq('conversation_id', activeConversation.id).eq('buyer_id', user.id)
        .order('created_at',{ascending:false}).limit(1).maybeSingle();
      transactionId = tx?.id ?? '';
    }
    if (!transactionId) { showToast('error','Értékelés még nem elérhető','Előbb az eladónak le kell zárnia az eladást ebben a beszélgetésben.'); return; }
    try {
      ({ error } = await supabase.from('listing_reviews').insert({
      transaction_id: transactionId,
      listing_id: reviewModal.listingId,
      reviewer_id: user.id,
      reviewed_id: reviewModal.reviewedId,
      score,
      comment,
      recommended,
      }));
    } catch {
      error = { message: 'network' };
    }
    if (error) {
      showToast('error', 'Hiba', 'Az értékelés elküldése sikertelen.');
      return;
    }
    showToast('success', 'Köszönjük az értékelést!');
    setReviewModal(null);
    // Refresh review state
    if (activeConversation) await fetchMyReview(activeConversation);
  }

  if (authLoading) return <div role="status" className="py-20 text-center"><p className="font-serif text-2xl text-[#211d1a]">Üzenetek betöltése…</p></div>;
  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-[#e3d5bd] bg-[#fffdf8] p-8 shadow-sm">
          <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" alt="" className="h-16 w-16 rounded-2xl object-cover" /></div>
          <h1 className="font-serif text-3xl text-[#211d1a]">Üzenetek</h1>
          <p className="mt-2 text-sm text-[#6b5f52]">Jelentkezz be a beszélgetéseid megtekintéséhez.</p>
          <button type="button" onClick={() => navigate('/login?next=/messages')} className="mt-6 min-h-[44px] rounded-full bg-[#7a1f2b] px-6 py-3 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Bejelentkezés</button>
        </div>
      </div>
    );
  }

  const otherUser = activeConversation
    ? user.id === activeConversation.buyer_id ? activeConversation.seller : activeConversation.buyer
    : null;

  const isSeller = activeConversation ? user.id === activeConversation.seller_id : false;
  const ordersByMessage = pairOrdersWithMessages(messages, producerOrders);
  const isBuyer = activeConversation ? user.id === activeConversation.buyer_id : false;
  const isSold = activeConversation?.sold_status === 'sold' || activeConversation?.listing?.status === 'sold';
  const listing = activeConversation?.listing;
  const shopProduct = activeConversation?.shop_product;
  // unified product info for display
  const productPanel = listing
    ? { image: listing.images?.[0] ?? null, title: listing.title, price: listing.price, subtitle: listing.condition ?? null, isShop: false }
    : shopProduct
    ? { image: shopProduct.images?.[0] ?? null, title: shopProduct.name, price: shopProduct.price, subtitle: shopProduct.category_tag ?? null, isShop: true }
    : null;

  const canReview = isSold && isBuyer && activeConversation?.listing_id && !myReview;
  // Meglévő üres szálak (üzenet nélkül létrejöttek) listában rejtve;
  // közvetlen URL-lel továbbra is megnyithatók.
  // Tesztbeszélgetés rejtve a listából, adat törlése nélkül.
  const visibleConversations = conversations.filter((c) => (c.message_count ?? 1) > 0 && !isTestDataText(c.listing?.title));

  return (
    <div className="piac-page-content max-w-[1440px] mx-auto px-2 sm:px-4 py-2 sm:py-6 space-y-2 sm:space-y-4">
      <div className={activeConversation ? 'hidden md:block' : undefined}>
      <WorldZonePageHeader
        zoneId="community"
        title="Üzenetek"
        subtitle="Beszélgetéseid eladók, vevők, termelők és vállalkozások között"
        count={visibleConversations.length}
        countLabel="beszélgetés"
        showLiveCount={false}
        compact
      />
      </div>
      {/* E-mail kapu: megerősítetlen címnél az első üzenet előtt itt
          látszik az újraküldés gomb, nem csak a küldési hibaüzenet. */}
      <EmailConfirmGate />
    <div className="piac-chat-page flex gap-4 h-[calc(var(--piac-visual-height,100dvh)-var(--piac-sticky-header-h,6rem)-1rem)] md:h-[calc(100dvh-var(--piac-sticky-header-h,7rem)-6rem)] min-h-0 md:min-h-[420px]">
      {/* Conversation list */}
      <div className={`${activeConversation ? 'hidden md:flex' : 'flex'} flex-col w-full md:w-80 lg:w-96 piac-chat-page__sidebar overflow-hidden flex-shrink-0`}>
        <div className="flex items-center justify-between gap-3 p-4 border-b border-[#e3d5bd] bg-[#f7f1e7]">
          <PiacChatBrand subtitle="Összes beszélgetésed" />
          {unreadCount > 0 && (
            <button type="button" onClick={() => void clearUnreadBadge()} disabled={clearingUnread}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#7a1f2b]/30 bg-[#fffdf8] px-3.5 py-2 text-sm font-bold text-[#7a1f2b] disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
              aria-label={`${unreadCount} olvasatlan üzenet jelzésének törlése`}>
              <CheckCheck className="h-4 w-4" aria-hidden="true" />
              {clearingUnread ? 'Törlés…' : 'Jelzés törlése'}
            </button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto">
          {!loading && !loadError && chatId && chatId !== 'new' && !conversations.some((c) => c.id === chatId) && (
            <div role="alert" className="m-4 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">
              Ez a beszélgetés nem található, vagy nem vagy a résztvevője.
            </div>
          )}
          {loadError && <div role="alert" className="m-4 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-4 text-sm text-[#7a1f2b]">{loadError} <button type="button" onClick={fetchConversations} className="inline-flex min-h-[44px] items-center px-2 font-bold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Újrapróbálom</button></div>}
          {loading ? (
            <div role="status" aria-label="Beszélgetések betöltése" className="p-4 space-y-3">
              <p className="rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] px-4 py-3 text-center text-sm font-bold text-[#7a1f2b]">Beszélgetések betöltése…</p>
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="flex gap-3 animate-pulse">
                  <div aria-hidden="true" className="w-12 h-12 bg-[#f3e7cf] rounded-full flex-shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div aria-hidden="true" className="h-4 bg-[#f3e7cf] rounded w-1/2" />
                    <div aria-hidden="true" className="h-3 bg-[#f3e7cf] rounded w-3/4" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError && visibleConversations.length === 0 ? null : visibleConversations.length > 0 ? (
            visibleConversations.map((conv) => {
              const other = user.id === conv.buyer_id ? conv.seller : conv.buyer;
              const isActive = activeConversation?.id === conv.id;
              const unread = conv.unread_count || 0;
              const convSold = conv.sold_status === 'sold' || conv.listing?.status === 'sold';
              return (
                <button key={conv.id} type="button" aria-current={isActive ? 'true' : undefined}
                  onClick={() => { openConversation(conv); navigate(`/chat/${conv.id}`); }}
                  className={`w-full min-h-[44px] flex items-center gap-3 p-4 transition-all text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#7a1f2b] ${isActive ? 'bg-[#7a1f2b]/10 border-l-2 border-[#7a1f2b]' : 'hover:bg-[#f7f1e7]'}`}>
                  <div className="relative flex-shrink-0">
                    <Avatar src={other?.avatar_url} name={other?.full_name || other?.username} size="md" rounded="full" />
                    {unread > 0 && (
                      <>
                        <span aria-hidden="true" className="absolute -top-1 -right-1 w-5 h-5 bg-[#7a1f2b] text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                          {unread > 9 ? '9+' : unread}
                        </span>
                        <span className="sr-only">{unread} olvasatlan üzenet</span>
                      </>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <p className={`font-medium truncate text-sm ${unread > 0 ? 'text-[#211d1a] font-bold' : 'text-[#211d1a]'}`}>
                        {other?.full_name || other?.username || 'Felhasználó'}
                      </p>
                      {convSold ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-[#7a1f2b]/20 text-[#7a1f2b] border border-[#7a1f2b]/20 font-bold flex-shrink-0">ELKELT</span>
                      ) : (
                        <span className="text-xs text-[#6b5f52] flex-shrink-0 ml-1">{formatRelativeTime(conv.last_message_at)}</span>
                      )}
                    </div>
                    <p className="text-xs text-[#6b5f52] truncate mt-0.5">{(conv as unknown as {last_message_preview?:string}).last_message_preview || conv.listing?.title || conv.shop_product?.name || 'Még nincs üzenet'}</p>
                  </div>
                </button>
              );
            })
          ) : (
            <div className="p-10 text-center">
              <div className="mx-auto mb-4 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
              <p className="text-[#211d1a] text-sm font-semibold">Még nincs beszélgetésed</p>
              <p className="text-[#6b5f52] text-xs mt-2 max-w-[16rem] mx-auto leading-relaxed">
                Hirdetésnél az „Üzenet az eladónak” gombbal indíthatsz beszélgetést.
              </p>
              <button type="button" onClick={() => navigate('/search')} className="mt-5 min-h-[44px] rounded-full bg-[#7a1f2b] px-5 py-2.5 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Hirdetések böngészése</button>
            </div>
          )}
        </div>
      </div>

      {/* Chat area */}
      <div className={`${activeConversation ? 'flex' : 'hidden md:flex'} flex-col flex-1 piac-chat-page__main overflow-hidden min-w-0`}>
        {activeConversation ? (
          <>
            {/* Chat header */}
            <div className="flex items-center gap-1.5 sm:gap-3 px-2 py-1.5 sm:p-4 border-b border-[#e3d5bd] bg-[#f7f1e7] flex-shrink-0">
              <button type="button" aria-label="Vissza a beszélgetésekhez" onClick={() => { setActiveConversation(null); goBack('/messages'); }}
                className="md:hidden flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-lg text-[#4a4239] hover:text-[#7a1f2b] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                <ArrowLeft aria-hidden="true" className="w-5 h-5" />
              </button>
              <button type="button" aria-label="Partner profilja" onClick={() => otherUser && navigate(`/profile/${otherUser.id}`)} className="flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                <Avatar src={otherUser?.avatar_url} name={otherUser?.full_name || otherUser?.username} size="sm" rounded="full" />
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => otherUser && navigate(`/profile/${otherUser.id}`)}
                    className="inline-flex min-h-[44px] max-w-full items-center truncate font-semibold text-[#211d1a] text-sm hover:text-[#7a1f2b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                  >
                    {otherUser?.full_name || otherUser?.username || 'Felhasználó'}
                  </button>
                  {otherUser?.verified && <CheckCheck className="w-3.5 h-3.5 text-[#7a1f2b] flex-shrink-0" />}
                  {(resolveRank(otherUser).staffRole || resolveRank(otherUser).level > 1) && (
                    <RankBadge rank={resolveRank(otherUser)} size="xs" />
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-[#6b5f52] truncate">{productPanel?.title || listing?.title || shopProduct?.name || 'Hirdetés'}</p>
              </div>
              <div className="flex items-center gap-1">
                {otherUser && (
                  <button type="button" onClick={() => void toggleBlock()} disabled={blockBusy || blockStateConvId !== activeConversation.id} aria-label={blockState.blockedByMe ? 'Blokkolás feloldása' : 'Felhasználó blokkolása'}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 piac-pill rounded-xl px-2 text-[#6b5f52] hover:text-[#7a1f2b] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" title={blockState.blockedByMe ? 'Blokkolás feloldása' : 'Felhasználó blokkolása'}>
                    <Ban aria-hidden="true" className="w-4 h-4" /><span className="hidden sm:inline text-xs font-semibold">{blockState.blockedByMe ? 'Feloldás' : 'Blokkolás'}</span>
                  </button>
                )}
                {otherUser && (
                  <button type="button" aria-label="Felhasználó bejelentése" onClick={() => setReportTarget({ userId: otherUser.id })}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" title="Felhasználó bejelentése">
                    <Flag className="w-4 h-4" />
                  </button>
                )}
                {listing && (
                  <button type="button" aria-label="Hirdetés bejelentése" onClick={() => setReportTarget({ listingId: listing.id })}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center piac-pill rounded-xl text-[#6b5f52] hover:text-[#7a1f2b] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2" title="Hirdetés bejelentése">
                    <Shield className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex min-h-0 flex-1 overflow-hidden">
              {/* Messages column */}
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <div ref={messagesScrollRef} role="log" aria-live="polite" aria-label="Üzenetek" className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain md:overscroll-auto px-2.5 py-2 sm:p-4 space-y-2 sm:space-y-3">
                  {messagesLoading ? (
                    <p role="status" className="text-center text-[#6b5f52] text-sm py-8">Üzenetek betöltése…</p>
                  ) : messagesError ? (
                    <div role="alert" className="text-center py-8 px-4">
                      <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
                      <p className="font-medium">Az üzenetek betöltése nem sikerült.</p>
                      <button type="button" onClick={() => activeConversation && fetchMessages(activeConversation.id)} className="mt-3 min-h-[44px] rounded-full bg-[#7a1f2b] px-4 py-2 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">Újrapróbálom</button>
                    </div>
                  ) : messages.length === 0 && (
                    <div className="text-center py-8 px-4">
                      <div className="mx-auto mb-3 flex justify-center"><PiacLogo variant="icon" alt="" className="h-14 w-14 rounded-2xl object-cover" /></div>
                      <p className="text-[#6b5f52] text-sm">Kezdd el a beszélgetést!</p>
                    </div>
                  )}
                  {messages.map((msg, i) => {
                    const isOwn = msg.sender_id === user.id;
                    const isLast = i === messages.length - 1;
                    const showSeen = isOwn && isLast && !!msg.seen_at;
                    const orderItems = parseOrderMessage(msg.content);
                    const isOrderMsg = orderItems !== null && orderItems.length > 0;
                    const pairedOrder = ordersByMessage.get(msg.id) ?? null;
                    const legacyConfirmed = !pairedOrder
                      && legacyConfirmedConversationIds.has(activeConversation?.id ?? '');
                    const canConfirmOrder = isOrderMsg && !isOwn && myProducerId && isSeller
                      && orderCheckDoneIds.has(activeConversation?.id ?? '')
                      && (pairedOrder ? pairedOrder.status === 'sent' : !legacyConfirmed);

                    if (isOrderMsg) {
                      return (
                        <div key={msg.id} className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                          <div className="max-w-[85%] space-y-1">
                            <div className={`rounded-2xl overflow-hidden border ${isOwn ? 'border-[#7a1f2b]/40 bg-[#f7f1e7] rounded-br-md' : 'border-[#e3d5bd] bg-[#fffdf8] rounded-bl-md'}`}>
                              <div className={`flex items-center gap-2 px-4 py-2.5 border-b ${isOwn ? 'border-[#7a1f2b]/20' : 'border-[#e3d5bd]'}`}>
                                <ShoppingCart className="w-4 h-4 text-[#7a1f2b] flex-shrink-0" />
                                <span className="text-sm font-semibold text-[#211d1a]">Megrendelés</span>
                                <span className={`text-[11px] ml-auto ${isOwn ? 'text-[#7a1f2b]' : 'text-[#6b5f52]'}`}>{formatRelativeTime(msg.created_at)}</span>
                              </div>
                              <div className="px-4 py-3 space-y-1.5">
                                {orderItems.map((item, idx) => (
                                  <div key={idx} className="flex items-center justify-between gap-4 text-sm">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Leaf className="w-3 h-3 text-[#7a1f2b] flex-shrink-0" />
                                      <span className="text-[#211d1a] truncate">{item.name}</span>
                                    </div>
                                    <span className="font-bold text-[#7a1f2b] flex-shrink-0">{item.quantity} {item.unit}</span>
                                  </div>
                                ))}
                                {msg.content.includes('Megjegyzés:') && (
                                  <p className="text-xs text-[#6b5f52] pt-1 border-t border-[#e3d5bd] mt-1 [overflow-wrap:anywhere]">
                                    {msg.content.split('Megjegyzés:')[1]?.trim()}
                                  </p>
                                )}
                                {msg.content.includes('Becsült összeg:') && (
                                  <p className="text-xs font-semibold text-[#7a1f2b] pt-1">
                                    {msg.content.match(/Becsült összeg: ([\d\s]+ Ft)/)?.[1] ?? ''}
                                  </p>
                                )}
                              </div>
                              {(() => {
                                const status = pairedOrder?.status
                                  ?? (legacyConfirmed ? 'accepted' : 'sent');
                                const statusLabel = PRODUCER_ORDER_STATUS_LABEL[status];
                                const iAmProducer = !!pairedOrder && pairedOrder.producer_user_id === user.id;
                                const iAmBuyer = !!pairedOrder && pairedOrder.buyer_id === user.id;
                                const reviewDraft = pairedOrder
                                  ? (producerReviewDrafts[pairedOrder.id] ?? { rating: 0, comment: '' })
                                  : { rating: 0, comment: '' };
                                const reviewDone = !!pairedOrder && producerReviewDoneIds.has(pairedOrder.id);
                                const busy = !!pairedOrder && orderActionBusyId === pairedOrder.id;
                                return (
                                  <div className="space-y-2 px-4 pb-3">
                                    <p role="status" className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#7a1f2b]/30 bg-[#7a1f2b]/10 px-3 text-xs font-bold text-[#7a1f2b]">
                                      <CheckCircle2 aria-hidden="true" className="h-4 w-4" /> {statusLabel}
                                    </p>
                                    {pairedOrder && iAmProducer && status === 'sent' && (
                                      <button type="button" disabled={busy}
                                        onClick={() => void changeProducerOrderStatus(pairedOrder, 'rejected', 'Sajnos ezt a rendelést most nem tudom vállalni. Írj nyugodtan, egyeztetünk másik időpontot vagy mennyiséget.')}
                                        className="min-h-[44px] w-full rounded-xl border border-[#e3d5bd] bg-white px-3 text-xs font-semibold text-[#7a1f2b] disabled:opacity-50">
                                        Nem tudom vállalni
                                      </button>
                                    )}
                                    {pairedOrder && (iAmProducer || iAmBuyer) && status === 'accepted' && (
                                      <button type="button" disabled={busy}
                                        onClick={() => void changeProducerOrderStatus(pairedOrder, 'delivered', 'A rendelést átadtuk. Köszönjük a vásárlást!')}
                                        className="min-h-[44px] w-full rounded-xl bg-[#7a1f2b] px-3 text-xs font-bold text-white disabled:opacity-50">
                                        Átadás megtörtént
                                      </button>
                                    )}
                                    {pairedOrder && iAmBuyer && status === 'delivered' && !reviewDone && (
                                      <div className="space-y-2 rounded-xl border border-[#e3d5bd] bg-white p-3">
                                        <p className="text-xs font-bold text-[#211d1a]">Értékeld a termelőt</p>
                                        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Értékelés csillagokkal">
                                          {[1, 2, 3, 4, 5].map((star) => (
                                            <button key={star} type="button" role="radio"
                                              aria-checked={reviewDraft.rating === star}
                                              aria-label={`${star} csillag`}
                                              onClick={() => setProducerReviewDrafts((prev) => ({ ...prev, [pairedOrder.id]: { ...reviewDraft, rating: star } }))}
                                              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b]">
                                              <Star className={`h-6 w-6 ${star <= reviewDraft.rating ? 'fill-amber-400 text-amber-400' : 'text-[#c9b48c]'}`} aria-hidden="true" />
                                            </button>
                                          ))}
                                        </div>
                                        <textarea value={reviewDraft.comment}
                                          onChange={(e) => setProducerReviewDrafts((prev) => ({ ...prev, [pairedOrder.id]: { ...reviewDraft, comment: e.target.value } }))}
                                          placeholder="Milyen volt a termék és az átvétel? (opcionális)"
                                          aria-label="Értékelés szövege" rows={2} maxLength={1000}
                                          className="w-full rounded-xl border border-[#e3d5bd] px-3 py-2 text-sm text-[#211d1a] focus:outline-none focus:ring-2 focus:ring-[#7a1f2b]" />
                                        <button type="button" disabled={reviewDraft.rating < 1 || busy}
                                          onClick={() => void submitProducerReview(pairedOrder)}
                                          className="min-h-[44px] w-full rounded-xl bg-[#7a1f2b] px-3 text-xs font-bold text-white disabled:opacity-50">
                                          Értékelés elküldése
                                        </button>
                                      </div>
                                    )}
                                    {reviewDone && (
                                      <p className="text-center text-xs font-semibold text-[#7a1f2b]">Köszönjük, értékelted a termelőt.</p>
                                    )}
                                  </div>
                                );
                              })()}
                              {canConfirmOrder && (
                                <div className="px-4 pb-3">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmOrderModal({ message: msg, producerId: myProducerId!, order: pairedOrder })}
                                    className="w-full min-h-[44px] py-2 rounded-xl bg-[#7a1f2b]/10 hover:bg-[#7a1f2b]/20 border border-[#7a1f2b]/30 text-[#7a1f2b] text-xs font-semibold transition-all flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Rendelés elfogadása és készletcsökkentés
                                  </button>
                                </div>
                              )}
                            </div>
                            {showSeen && (
                              <p className="text-[11px] text-[#6b5f52] text-right flex items-center justify-end gap-1">
                                <CheckCheck className="w-3 h-3" />Megtekintve
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                        <div className="max-w-[86%] sm:max-w-[75%]">
                          <div className={`px-3 py-2 sm:px-4 sm:py-2.5 rounded-2xl text-[15px] leading-snug sm:text-sm ${isOwn ? 'bg-[#7a1f2b] text-white rounded-br-md' : 'border border-[#e3d5bd] bg-[#fffdf8] text-[#211d1a] rounded-bl-md'}`}>
                            {!msg.deleted_at && isSafeMessageImageUrl(msg.image_url) && (
                              <a href={msg.image_url} target="_blank" rel="noreferrer" className="mb-2 block overflow-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
                                <img src={msg.image_url} alt="Csatolt kép" loading="lazy" decoding="async" className="max-h-80 w-full min-w-48 object-cover" />
                              </a>
                            )}
                            {!msg.deleted_at && msg.attachment_path && (
                              <CvAttachment path={msg.attachment_path} name={msg.attachment_name} size={msg.attachment_size} />
                            )}
                            <p className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${msg.deleted_at ? 'italic opacity-80' : ''}`}>{msg.deleted_at ? 'Ezt az üzenetet visszavonták.' : msg.content}</p>
                            <p className={`flex items-center gap-1 text-[11px] mt-0.5 ${isOwn ? 'text-white/85' : 'text-[#6b5f52]'}`}>
                              <span>{formatRelativeTime(msg.created_at)}{msg.edited_at && !msg.deleted_at ? ' · szerkesztve' : ''}</span>
                              {isOwn && !msg.deleted_at && (
                                <button type="button" aria-label="Üzenet műveletei" aria-haspopup="menu" aria-expanded={openMessageMenuId === msg.id}
                                  onClick={() => setOpenMessageMenuId((prev) => (prev === msg.id ? null : msg.id))}
                                  className="ml-auto flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-white/15 px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
                                  <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                                </button>
                              )}
                            </p>
                            {isOwn && !msg.deleted_at && openMessageMenuId === msg.id && (
                              <div role="menu" aria-label="Üzenet műveletei" className="mt-1 flex gap-1">
                                <button type="button" role="menuitem" disabled={messageActionBusy} onClick={() => { setOpenMessageMenuId(null); setEditingMessage(msg); setEditText(msg.content); }} className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-white/15 px-3 text-xs font-semibold disabled:opacity-50"><Pencil aria-hidden="true" className="h-3 w-3" />Szerkesztés</button>
                                <button type="button" role="menuitem" disabled={messageActionBusy} onClick={() => { setOpenMessageMenuId(null); void recallMessage(msg); }} className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-white/15 px-3 text-xs font-semibold disabled:opacity-50"><Trash2 aria-hidden="true" className="h-3 w-3" />Visszavonás</button>
                              </div>
                            )}
                          </div>
                          {showSeen && (
                            <p className="text-[11px] text-[#6b5f52] text-right mt-0.5 flex items-center justify-end gap-1">
                              <CheckCheck className="w-3 h-3" />Megtekintve
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {otherUser && !(blockState.blockedByMe || blockState.blockedMe) && (
                    <MessageIntentBar
                      conversation={activeConversation}
                      userId={user.id}
                      otherId={otherUser.id}
                      onDraft={setNewMessage}
                      showToast={showToast}
                      refreshKey={`${messages.length}:${messages[messages.length - 1]?.id ?? ''}`}
                      onStructuredChange={() => { void fetchMessages(activeConversation.id); scrollToBottom(true); }}
                      onEnsureConversation={async () => {
                        if (!isDraftConversationId(activeConversation.id)) return activeConversation;
                        const target = draftTargetRef.current;
                        if (!target) return null;
                        const { id: realId } = await findOrCreateConversation(target);
                        if (!realId) return null;
                        const effective = { ...activeConversation, id: realId };
                        draftTargetRef.current = null; draftOpenedRef.current = null;
                        setActiveConversation(effective); navigate(`/chat/${realId}`, { replace: true });
                        return effective;
                      }}
                    />
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Review prompt for buyer */}
                {canReview && (
                  <div className="mx-3 sm:mx-4 mb-3 p-3 rounded-2xl bg-[#f7f1e7] border border-[#e3d5bd] flex flex-wrap items-center gap-3">
                    <Star className="w-5 h-5 text-[#7a1f2b] flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[#211d1a]">Értékeld az eladót!</p>
                      <p className="text-xs text-[#6b5f52]">Sikeresen megvetted ezt a terméket.</p>
                    </div>
                    <button
                      onClick={() => setReviewModal({
                        transactionId: activeConversation.transaction_id ?? '',
                        listingId: activeConversation.listing_id ?? '',
                        reviewedId: activeConversation.seller_id,
                        reviewedName: activeConversation.seller?.full_name || activeConversation.seller?.username || 'Eladó',
                        listingTitle: productPanel?.title || listing?.title || 'Termék',
                      })}
                      className="flex-shrink-0 min-h-[44px] px-4 py-1.5 bg-[#7a1f2b] text-white rounded-xl text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                    >
                      Értékelés
                    </button>
                  </div>
                )}

                {/* Already reviewed */}
                {isSold && isBuyer && myReview && (
                  <div className="mx-3 sm:mx-4 mb-3 p-3 rounded-2xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 flex items-center gap-2">
                    <BadgeCheck className="w-4 h-4 text-[#7a1f2b] flex-shrink-0" />
                    <p className="text-xs text-[#4a4239]">Már értékelted ezt az eladót — köszönjük!</p>
                  </div>
                )}

                {/* Sold banner */}
                {isSold && (
                  <div className="mx-3 sm:mx-4 mb-2 p-2.5 rounded-xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/20 text-center">
                    <p className="text-xs text-[#7a1f2b] font-semibold flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Ez a hirdetés elkelt — az átadás részleteit itt beszélhetitek meg
                    </p>
                  </div>
                )}

                {editingMessage && (
                  <div className="mx-3 sm:mx-4 mb-2 rounded-2xl border border-[#e3d5bd] bg-[#fffdf8] p-3">
                    <label htmlFor="edit-message" className="text-xs font-bold text-[#211d1a]">Üzenet szerkesztése</label>
                    <textarea id="edit-message" value={editText} onChange={(e) => setEditText(e.target.value)} rows={3} maxLength={2000} className="mt-2 w-full rounded-xl border border-[#e3d5bd] bg-white px-3 py-2 text-sm text-[#211d1a]" />
                    <div className="mt-2 flex gap-2">
                      <button type="button" disabled={messageActionBusy || !editText.trim()} onClick={() => void saveEditedMessage()} className="min-h-[44px] flex-1 rounded-xl bg-[#7a1f2b] px-4 text-sm font-bold text-white disabled:opacity-50">Mentés</button>
                      <button type="button" disabled={messageActionBusy} onClick={() => { setEditingMessage(null); setEditText(''); }} className="min-h-[44px] rounded-xl border border-[#e3d5bd] px-4 text-sm font-semibold">Mégse</button>
                    </div>
                  </div>
                )}
                {(blockState.blockedByMe || blockState.blockedMe) && (
                  <div role="alert" className="mx-3 sm:mx-4 mb-2 rounded-2xl border border-[#e3d5bd] bg-[#f7f1e7] p-3 text-center text-sm text-[#4a4239]">
                    {blockState.blockedByMe ? 'Blokkoltad ezt a felhasználót. Üzenetküldéshez oldd fel a blokkolást fent.' : 'Ennek a felhasználónak nem küldhetsz üzenetet.'}
                  </div>
                )}
                <form onSubmit={sendMessage} className="z-10 min-w-0 shrink-0 overflow-x-hidden bg-[#fffdf8] px-2.5 pt-2 sm:p-4 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] sm:pb-4 border-t border-[#e3d5bd]">
                  {otherUser && !(blockState.blockedByMe || blockState.blockedMe) && (
                    <MessageAttachmentControls
                      conversation={activeConversation}
                      userId={user.id}
                      otherId={otherUser.id}
                      sending={sending}
                      pendingImage={pendingImage}
                      pendingImageUrl={pendingImageUrl}
                      onPendingImage={(file, url) => { setPendingImage(file); setPendingImageUrl(url); if (file && listing?.listing_type === 'swap' && !newMessage.trim()) setNewMessage('Ezt tudnám cserébe adni:'); }}
                      pendingCv={pendingCv}
                      onPendingCv={setPendingCv}
                      showToast={showToast}
                    />
                  )}
                  <div className="flex gap-2">
                    <textarea rows={1} disabled={blockState.blockedByMe || blockState.blockedMe} value={newMessage} onChange={(e) => setNewMessage(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
                      placeholder={listing?.listing_type === 'swap' ? 'Írd le, mire cserélnél…' : 'Írj üzenetet…'} aria-label="Üzenet szövege" maxLength={2000}
                      className="min-w-0 flex-1 min-h-[44px] max-h-32 resize-none overflow-y-auto px-3.5 py-2.5 piac-input rounded-xl text-[#211d1a] placeholder-[#6b5f52] focus:outline-none text-base sm:text-sm transition-all" />
                    <button type="submit" aria-label="Üzenet küldése" disabled={sending || (!newMessage.trim() && !pendingImage && !pendingCv)}
                      className="flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center px-3.5 py-2.5 bg-[#7a1f2b] text-white rounded-xl transition-all disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2">
                      <Send aria-hidden="true" className="w-5 h-5" />
                    </button>
                  </div>
                  <p className="text-[11px] leading-tight text-[#6b5f52] mt-1 text-center">Kép csak partnerengedéllyel (max. 8 MB); link nem küldhető.</p>
                </form>
              </div>

              {/* Product panel (right side) */}
              {productPanel && (
                <div className="hidden lg:flex flex-col w-64 border-l border-[#e3d5bd] p-4 space-y-4 flex-shrink-0 overflow-y-auto">
                  {/* Product image */}
                  {productPanel.image ? (
                    <div className="relative rounded-2xl overflow-hidden aspect-square">
                      <img src={productPanel.image} alt={productPanel.title} loading="lazy" decoding="async" width={512} height={512} className="w-full h-full object-cover" />
                      {isSold && !productPanel.isShop && (
                        <div className="absolute inset-0 bg-[#211d1a]/45 flex items-center justify-center">
                          <span className="text-white font-bold text-lg tracking-widest rotate-[-15deg] border-2 border-white/60 px-3 py-1 rounded-lg">ELKELT</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="aspect-square piac-bubble rounded-2xl flex items-center justify-center">
                      <Package aria-hidden="true" className="w-10 h-10 text-[#c9b48c]" />
                    </div>
                  )}

                  {/* Product info */}
                  <div className="space-y-2">
                    {productPanel.isShop ? (
                      <p className="text-sm font-semibold text-[#211d1a] leading-snug [overflow-wrap:anywhere]">{productPanel.title}</p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => listing && navigate(`/listing/${listing.id}`)}
                        className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#211d1a] hover:text-[#7a1f2b] transition-colors text-left leading-snug [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                      >
                        {productPanel.title}
                      </button>
                    )}
                    <div className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-[#7a1f2b] flex-shrink-0" />
                      <span className="text-[#7a1f2b] font-bold text-base">
                        {productPanel.price != null && Number.isFinite(productPanel.price) ? new Intl.NumberFormat('hu-HU').format(productPanel.price) + ' Ft' : '—'}
                      </span>
                    </div>
                    {productPanel.subtitle && (
                      <div className="flex items-center gap-1.5">
                        <ShoppingBag className="w-3 h-3 text-[#6b5f52]" />
                        <span className="text-xs text-[#6b5f52]">{productPanel.subtitle}</span>
                      </div>
                    )}
                  </div>

                  {/* Status — only for listings, not shop products */}
                  {!productPanel.isShop && (
                    <div className={`text-xs font-semibold px-3 py-2 rounded-xl border text-center ${isSold ? 'bg-[#7a1f2b]/15 border-[#7a1f2b]/30 text-[#7a1f2b]' : 'bg-[#f7f1e7] border-[#e3d5bd] text-[#4a4239]'}`}>
                      {isSold ? '✓ Elkelt' : 'Aktív hirdetés'}
                    </div>
                  )}

                  {/* Seller: close sale button — only for listings */}
                  {isSeller && !isSold && !productPanel.isShop && (
                    <button
                      onClick={() => setShowCloseSale(true)}
                      className="w-full flex min-h-[44px] items-center justify-center gap-2 py-3 piac-pill-active text-white rounded-xl text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Eladás lezárása
                    </button>
                  )}

                  {/* Buyer: review button if sold */}
                  {canReview && (
                    <button
                      onClick={() => setReviewModal({
                        transactionId: activeConversation.transaction_id!,
                        listingId: activeConversation.listing_id ?? '',
                        reviewedId: activeConversation.seller_id,
                        reviewedName: activeConversation.seller?.full_name || activeConversation.seller?.username || 'Eladó',
                        listingTitle: productPanel.title,
                      })}
                      className="w-full flex min-h-[44px] items-center justify-center gap-2 py-3 rounded-xl bg-[#f7f1e7] border border-[#e3d5bd] text-[#7a1f2b] text-sm font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7a1f2b] focus-visible:ring-offset-2"
                    >
                      <Star className="w-4 h-4" />
                      Értékeld az eladót
                    </button>
                  )}

                  {/* Other user's rank */}
                  {otherUser && (
                    <div className="piac-bubble rounded-xl p-3 space-y-1">
                      <p className="text-xs text-[#6b5f52]">{resolveRank(otherUser).isOwner ? 'Jelvény' : `${isSeller ? 'Vásárló' : 'Eladó'} rangja`}</p>
                      <div className="flex items-center gap-1.5">
                        <RankBadge rank={resolveRank(otherUser)} />
                      </div>
                      {(otherUser.avg_rating ?? 0) > 0 && (
                        <div className="flex items-center gap-1 mt-1">
                          {[1,2,3,4,5].map((i) => (
                            <Star key={i} className={`w-3 h-3 ${i <= Math.round(otherUser.avg_rating ?? 0) ? 'text-[#7a1f2b] fill-[#7a1f2b]' : 'text-[#c9b48c]'}`} />
                          ))}
                          <span className="text-xs text-[#6b5f52] ml-1">{(otherUser.avg_rating ?? 0).toFixed(1).replace('.', ',')}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-sm">
              <div className="mx-auto w-16 h-16 rounded-2xl bg-[#7a1f2b]/10 border border-[#7a1f2b]/15 flex items-center justify-center mb-4">
                <MessageCircle className="w-8 h-8 text-[#7a1f2b]/75" />
              </div>
              <p className="text-[#211d1a] font-semibold">PiacPro Üzenetek</p>
              <p className="text-[#6b5f52] text-sm mt-2 leading-relaxed">Válassz egy beszélgetést bal oldalon, vagy írj valakinek egy hirdetésről.</p>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      {reportTarget && (
        <ReportModal userId={reportTarget.userId} listingId={reportTarget.listingId} onClose={() => setReportTarget(null)} />
      )}

      {showCloseSale && activeConversation && (
        <CloseSaleModal
          buyerName={activeConversation.buyer?.full_name || activeConversation.buyer?.username || 'Vásárló'}
          listingTitle={listing?.title || 'Termék'}
          onConfirm={handleCloseSale}
          onCancel={() => setShowCloseSale(false)}
          loading={closingSale}
        />
      )}

      {reviewModal && (
        <ReviewModal
          {...reviewModal}
          onClose={() => setReviewModal(null)}
          onSubmit={handleReviewSubmit}
        />
      )}
      {confirmOrderModal && activeConversation && (
        <ConfirmOrderModal
          conversationId={activeConversation.id}
          producerId={confirmOrderModal.producerId}
          orderId={confirmOrderModal.order?.status === 'sent' ? confirmOrderModal.order.id : null}
          parsedItems={confirmOrderModal.order
            ? confirmOrderModal.order.items.map((it) => ({
                name: it.product_name ?? it.name ?? 'Termék',
                quantity: it.quantity,
                unit: it.unit,
                productId: it.product_id ?? null,
              }))
            : parseOrderMessage(confirmOrderModal.message.content) ?? []}
          onClose={() => setConfirmOrderModal(null)}
          onConfirmed={async () => {
            if (confirmOrderModal.order) {
              const acceptedId = confirmOrderModal.order.id;
              setProducerOrders((prev) => prev.map((o) => (o.id === acceptedId ? { ...o, status: 'accepted' as const } : o)));
            } else {
              setLegacyConfirmedConversationIds((prev) => new Set(prev).add(activeConversation.id));
            }
            setConfirmOrderModal(null);
            // Send a confirmation message in the chat
            await supabase.from('messages').insert({
              conversation_id: activeConversation.id,
              sender_id: user!.id,
              content: 'Rendelésedet elfogadtam! Hamarosan felveszem veled a kapcsolatot az átvétel részleteivel.',
            });
            await fetchMessages(activeConversation.id);
          }}
        />
      )}
      {confirmModal}
    </div>
    </div>
  );
}
