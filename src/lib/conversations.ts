import { supabase } from './supabase';

export type ConversationContext =
  | { kind: 'listing'; listingId: string }
  | { kind: 'shop_product'; shopProductId: string }
  | { kind: 'shop'; shopId: string }
  | { kind: 'producer'; producerId: string }
  | { kind: 'job'; jobId: string }
  | { kind: 'seeker'; seekerAdId: string }
  | { kind: 'general'; tag: string };

function contextKey(ctx: ConversationContext): string | null {
  switch (ctx.kind) {
    case 'listing':
      return null;
    case 'shop_product':
      return `shop_product:${ctx.shopProductId}`;
    case 'shop':
      return `shop:${ctx.shopId}`;
    case 'producer':
      return `producer:${ctx.producerId}`;
    case 'job':
      return `job:${ctx.jobId}`;
    case 'seeker':
      return `seeker:${ctx.seekerAdId}`;
    case 'general':
      return `general:${ctx.tag}`;
  }
}

function contextToRpcParams(context: ConversationContext): {
  p_listing_id: string | null;
  p_shop_product_id: string | null;
  p_context_key: string | null;
} {
  switch (context.kind) {
    case 'listing':
      return { p_listing_id: context.listingId, p_shop_product_id: null, p_context_key: null };
    case 'shop_product':
      return { p_listing_id: null, p_shop_product_id: context.shopProductId, p_context_key: contextKey(context) };
    case 'shop':
    case 'producer':
    case 'job':
    case 'seeker':
    case 'general':
      return { p_listing_id: null, p_shop_product_id: null, p_context_key: contextKey(context) };
  }
}

/**
 * Résztvevő-e a felhasználó a beszélgetésben? Admin/developer fióknál az
 * RLS mások beszélgetéseit/üzeneteit is visszaadhatja (moderálás), ezért
 * a jelvény, a lista és az „új üzenet” értesítés sosem alapulhat pusztán
 * azon, hogy egy sor látható — mindig a saját részvétel dönt. Enélkül a
 * jelvény 2-t mutatott üres saját lista mellett.
 */
export function isConversationParticipant(
  conversation: { buyer_id?: string | null; seller_id?: string | null } | null | undefined,
  userId: string | null | undefined,
): boolean {
  if (!conversation || !userId) return false;
  return conversation.buyer_id === userId || conversation.seller_id === userId;
}

/** Realtime eseménynél: csak saját beszélgetés üzenete számít. */
export async function fetchIsConversationParticipant(
  conversationId: string | null | undefined,
  userId: string | null | undefined,
): Promise<boolean> {
  if (!conversationId || !userId) return false;
  try {
    const { data, error } = await supabase
      .from('conversations')
      .select('buyer_id,seller_id')
      .eq('id', conversationId)
      .or(`buyer_id.eq.${userId},seller_id.eq.${userId}`)
      .maybeSingle();
    if (error || !data) return false;
    return isConversationParticipant(data as { buyer_id?: string | null; seller_id?: string | null }, userId);
  } catch {
    return false;
  }
}

export async function findOrCreateConversation(options: {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
}): Promise<{ id: string | null; error: string | null }> {
  const { buyerId, sellerId, context } = options;
  if (!buyerId || !sellerId) return { id: null, error: 'A beszélgetés résztvevői hiányoznak.' };
  if (buyerId === sellerId) return { id: null, error: 'Saját magaddal nem indíthatsz beszélgetést.' };
  let authUser;
  try {
    ({ data: { user: authUser } } = await supabase.auth.getUser());
  } catch {
    return { id: null, error: 'A beszélgetés megnyitása sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.' };
  }
  if (!authUser) return { id: null, error: 'Bejelentkezés szükséges.' };
  if (authUser.id !== buyerId && authUser.id !== sellerId) return { id: null, error: 'Csak a saját beszélgetéseidet nyithatod meg.' };
  const key = contextKey(context);

  if (context.kind === 'listing') {
    const { data: existing } = await supabase
      .from('conversations')
      .select('id')
      .eq('listing_id', context.listingId)
      .eq('buyer_id', buyerId)
      .maybeSingle();
    if (existing?.id) return { id: existing.id, error: null };

    const { data, error } = await supabase
      .from('conversations')
      .insert({
        listing_id: context.listingId,
        buyer_id: buyerId,
        seller_id: sellerId,
      })
      .select('id')
      .single();
    return { id: data?.id ?? null, error: error ? 'A beszélgetés megnyitása sikertelen. Próbáld újra.' : null };
  }

  if (context.kind === 'shop_product') {
    const { data: existing } = await supabase
      .from('conversations')
      .select('id')
      .eq('buyer_id', buyerId)
      .eq('seller_id', sellerId)
      .eq('shop_product_id', context.shopProductId)
      .maybeSingle();
    if (existing?.id) return { id: existing.id, error: null };
  } else if (key) {
    const { data: existing } = await supabase
      .from('conversations')
      .select('id')
      .eq('buyer_id', buyerId)
      .eq('seller_id', sellerId)
      .eq('context_key', key)
      .maybeSingle();
    if (existing?.id) return { id: existing.id, error: null };
  }

  const insertPayload: Record<string, unknown> = {
    buyer_id: buyerId,
    seller_id: sellerId,
    listing_id: null,
  };
  if (context.kind === 'shop_product') {
    insertPayload.shop_product_id = context.shopProductId;
  }
  if (key) insertPayload.context_key = key;

  const { data, error } = await supabase
    .from('conversations')
    .insert(insertPayload)
    .select('id')
    .single();

  return { id: data?.id ?? null, error: error ? 'A beszélgetés megnyitása sikertelen. Próbáld újra.' : null };
}

export async function sendConversationMessage(options: {
  conversationId: string;
  senderId: string;
  content: string;
}): Promise<{ error: string | null }> {
  const { conversationId, senderId, content } = options;
  const trimmed = content.trim();
  if (!trimmed) return { error: 'Üres üzenet nem küldhető.' };
  if (trimmed.length > 2000) return { error: 'Az üzenet legfeljebb 2000 karakter lehet.' };
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser || authUser.id !== senderId) return { error: 'Bejelentkezés szükséges az üzenet küldéséhez.' };

  const { error: msgError } = await supabase.from('messages').insert({
    conversation_id: conversationId,
    sender_id: senderId,
    content: trimmed,
    is_read: false,
  });

  if (msgError) return { error: 'Az üzenet küldése sikertelen. Próbáld újra.' };

  await supabase
    .from('conversations')
    .update({ last_message_at: new Date().toISOString() })
    .eq('id', conversationId);

  return { error: null };
}

/** Meglévő beszélgetés + első üzenet — RPC-vel (megbízható). */
export async function openConversationWithMessage(options: {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
  message: string;
}): Promise<{ conversationId: string | null; error: string | null }> {
  if (options.buyerId === options.sellerId) return { conversationId: null, error: 'Saját magaddal nem indíthatsz beszélgetést.' };
  const trimmedMessage = options.message.trim();
  if (!trimmedMessage) return { conversationId: null, error: 'Üres üzenet nem küldhető.' };
  if (trimmedMessage.length > 2000) return { conversationId: null, error: 'Az üzenet legfeljebb 2000 karakter lehet.' };
  const rpcParams = contextToRpcParams(options.context);

  const { data, error } = await supabase.rpc('open_conversation_with_message', {
    p_seller_id: options.sellerId,
    p_message: trimmedMessage,
    p_listing_id: rpcParams.p_listing_id,
    p_shop_product_id: rpcParams.p_shop_product_id,
    p_context_key: rpcParams.p_context_key,
  });

  if (error) {
    // RPC-hiány esetén a lenti fallback fut; más hiba magyar üzenetet kap.
    if (!/could not find|schema cache|open_conversation_with_message/i.test(error.message || '')) {
      return { conversationId: null, error: 'A beszélgetés megnyitása sikertelen. Próbáld újra.' };
    }
    const { id, error: convError } = await findOrCreateConversation({
      buyerId: options.buyerId, sellerId: options.sellerId, context: options.context,
    });
    if (!id) return { conversationId: null, error: convError ?? 'Beszélgetés létrehozása sikertelen.' };
    const { error: msgError } = await sendConversationMessage({
      conversationId: id, senderId: options.buyerId, content: trimmedMessage,
    });
    return msgError ? { conversationId: id, error: msgError } : { conversationId: id, error: null };
  }

  if (data?.success && data?.conversation_id) {
    return { conversationId: data.conversation_id as string, error: null };
  }

  const rpcError = (data?.error as string | undefined) ?? 'Beszélgetés létrehozása sikertelen.';

  // Fallback: régi kliens út, ha az RPC még nincs telepítve
  if (
    rpcError.includes('Could not find the function') ||
    rpcError.includes('schema cache') ||
    rpcError.includes('open_conversation_with_message')
  ) {
    const { id, error: convError } = await findOrCreateConversation({
      buyerId: options.buyerId,
      sellerId: options.sellerId,
      context: options.context,
    });
    if (!id) return { conversationId: null, error: convError ?? 'Beszélgetés létrehozása sikertelen.' };

    const { error: msgError } = await sendConversationMessage({
      conversationId: id,
      senderId: options.buyerId,
      content: trimmedMessage,
    });
    if (msgError) return { conversationId: id, error: msgError };

    return { conversationId: id, error: null };
  }

  return { conversationId: null, error: /[áéíóöőüű]/i.test(rpcError) ? rpcError : 'A beszélgetés megnyitása sikertelen. Próbáld újra.' };
}

// ── Betöltés beágyazott join nélkül ─────────────────────────────────────────
// Korábban egyetlen PostgREST lekérdezés kérte a beszélgetést + hirdetést +
// shop_terméket + profilokat. Ha bármelyik kapcsolódó tábla/oszlop hiányzott
// az élő sémából (pl. shop_products.category_tag), az EGÉSZ lista hibára
// futott („A beszélgetések betöltése nem sikerült"), miközben az olvasatlan
// jelvény (messages count) működött. Ezért a magot külön kérjük, a
// kapcsolódó adatokat best-effort, külön lekérdezésekben csatoljuk.

const PROFILE_COLUMNS =
  'id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,last_seen,total_sales,avg_rating,total_reviews,rank_level,rank_title,created_at,updated_at';
const PROFILE_COLUMNS_MINIMAL = 'id,username,full_name,avatar_url';

export async function fetchProfilesMap(ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, Record<string, unknown>>();
  if (unique.length === 0) return map;
  for (const columns of [PROFILE_COLUMNS, PROFILE_COLUMNS_MINIMAL]) {
    const { data, error } = await supabase.from('profiles').select(columns).in('id', unique);
    if (!error && data) {
      (data as unknown as Record<string, unknown>[]).forEach((p) => map.set(String(p.id), p));
      return map;
    }
  }
  return map;
}

async function fetchByIds(table: string, columns: string, ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const map = new Map<string, Record<string, unknown>>();
  if (unique.length === 0) return map;
  const { data, error } = await supabase.from(table).select(columns).in('id', unique);
  if (!error && data) {
    (data as unknown as Record<string, unknown>[]).forEach((row) => map.set(String(row.id), row));
  }
  return map;
}

/** Beszélgetések csatolt hirdetéssel/termékkel/profilokkal, join nélkül. */
export async function enrichConversations<T extends Record<string, unknown>>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const [profiles, listings, shopProducts] = await Promise.all([
    fetchProfilesMap(rows.flatMap((c) => [String(c.buyer_id ?? ''), String(c.seller_id ?? '')])),
    fetchByIds('listings', 'id,title,images,price,status', rows.map((c) => c.listing_id as string | null)),
    fetchByIds('shop_products', 'id,name,images,price', rows.map((c) => c.shop_product_id as string | null)),
  ]);
  return rows.map((c) => ({
    ...c,
    buyer: profiles.get(String(c.buyer_id)),
    seller: profiles.get(String(c.seller_id)),
    listing: c.listing_id ? listings.get(String(c.listing_id)) : undefined,
    shop_product: c.shop_product_id ? shopProducts.get(String(c.shop_product_id)) : undefined,
  }));
}

/** Üzenetek csatolt feladó-profillal, join nélkül. */
export async function enrichMessages<T extends Record<string, unknown>>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const profiles = await fetchProfilesMap(rows.map((m) => String(m.sender_id ?? '')));
  return rows.map((m) => ({ ...m, sender: profiles.get(String(m.sender_id)) }));
}
