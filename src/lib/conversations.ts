import { supabase } from './supabase';
import { EMAIL_GATE_MESSAGE, isEmailGateError } from './emailGate';
import { badColumnFromError, withTimeout, QUERY_TIMEOUT_MS } from './resilientQuery';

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

interface DbErrorLike { message?: string; code?: string }

/**
 * Az RPC ilyen hibánál biztosan nem hozott létre semmit (hiányzó
 * függvény/oszlop/tábla, jogosultság), ezért a direkt kliens út
 * (find-or-create + üzenet) megpróbálható. Üzleti hiba (tiltott fiók,
 * saját magadnak írás, hiányzó eladóprofil — magyar üzenet) és
 * timeout/hálózati hiba esetén NEM próbálunk újra: előbbinél a direkt
 * út is elhasalna vagy megkerülné a szabályt, utóbbinál az RPC már
 * létrehozhatta a beszélgetést és az üzenetet (duplikátum lenne).
 *
 * Korábban csak a „could not find / schema cache” szöveg esett vissza;
 * ha az élő RPC teste hivatkozott hiányzó oszlopra (context_key,
 * shop_product_id, is_read…), a SQLERRM angolul jött vissza, és az
 * állásjelentkezés generikus hibával megállt fallback nélkül.
 */
export function isRpcFallbackError(error: DbErrorLike | string | null | undefined): boolean {
  if (!error) return false;
  // Szerveroldali e-mail kapu: üzleti hiba, a direkt út is elhasalna
  // (és üres beszélgetést hozna létre), ezért sosem fallback.
  if (isEmailGateError(error)) return false;
  const code = typeof error === 'string' ? '' : error.code || '';
  const message = typeof error === 'string' ? error : error.message || '';
  if (['42703', '42P01', '42883', '42501', 'PGRST202', 'PGRST204', 'PGRST205'].includes(code)) return true;
  return /could not find|schema cache|does not exist|permission denied|column .* (?:of relation|does not exist)|relation .* does not exist|function .* does not exist/i.test(message);
}

/** Oszlop-/sémahiba-e (ilyenkor az opcionális oszlop elhagyható és újrapróbálható). */
function isSchemaError(error: DbErrorLike | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  if (['42703', '42P01', 'PGRST204', 'PGRST205'].includes(code)) return true;
  return /column|schema cache|does not exist/i.test(error.message || '');
}

/**
 * Szerveroldali e-mail kapu állapota a piacpro_my_email_gate RPC-ből.
 * Csak akkor true, ha az RPC kifejezetten megerősítetlennek mondja a
 * saját fiókot. Ha a migráció még nem futott élesen (nincs RPC), hiba
 * vagy timeout van: false (fail-open) — a valódi őr a trigger, ez csak
 * arra való, hogy a kapu hibáját magyarul mutassuk, és ne hozzunk
 * létre üres beszélgetést egy biztosan elhasaló első üzenet előtt.
 */
export async function fetchServerEmailGateBlocked(): Promise<boolean> {
  try {
    const { data, error } = await withTimeout<{ data: { confirmed?: boolean } | null; error: DbErrorLike | null }>(
      supabase.rpc('piacpro_my_email_gate'),
      QUERY_TIMEOUT_MS,
      { data: null, error: { message: 'timeout', code: 'timeout' } },
    );
    return !error && data?.confirmed === false;
  } catch {
    return false;
  }
}

function newConversationId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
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

/**
 * Meglévő beszélgetés keresése. maybeSingle() helyett limit(1): ha
 * duplikált sorok keletkeztek, a maybeSingle hibát ad és a kliens
 * újabb sort próbált beszúrni (unique-hiba, „sikertelen jelentkezés”).
 * Hiányzó kontextus-oszlopnál (context_key / shop_product_id) a szűrő
 * nélkül, a két résztvevő hirdetés nélküli beszélgetését keressük.
 */
async function findExistingConversation(options: {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
}): Promise<string | null> {
  const { buyerId, sellerId, context } = options;
  const key = contextKey(context);
  const attempts: Array<() => PromiseLike<{ data: unknown; error: DbErrorLike | null }>> = [];
  if (context.kind === 'listing') {
    attempts.push(() => supabase.from('conversations').select('id')
      .eq('listing_id', context.listingId).eq('buyer_id', buyerId).limit(1));
  } else if (context.kind === 'shop_product') {
    attempts.push(() => supabase.from('conversations').select('id')
      .eq('buyer_id', buyerId).eq('seller_id', sellerId)
      .eq('shop_product_id', context.shopProductId).limit(1));
  } else if (key) {
    attempts.push(() => supabase.from('conversations').select('id')
      .eq('buyer_id', buyerId).eq('seller_id', sellerId)
      .eq('context_key', key).limit(1));
  }
  // Tartalék: kontextus-oszlop nélkül csak a résztvevők alapján, és csak
  // hirdetéshez nem kötött sort használunk újra (állás/termelő/bolt).
  if (context.kind !== 'listing') {
    attempts.push(() => supabase.from('conversations').select('id,listing_id')
      .eq('buyer_id', buyerId).eq('seller_id', sellerId).is('listing_id', null).limit(1));
    attempts.push(() => supabase.from('conversations').select('id')
      .eq('buyer_id', buyerId).eq('seller_id', sellerId).limit(1));
  }
  for (const attempt of attempts) {
    try {
      const { data, error } = await withTimeout(attempt(), QUERY_TIMEOUT_MS,
        { data: null, error: { message: 'timeout', code: 'timeout' } });
      if (error) {
        if (isSchemaError(error)) continue;
        return null;
      }
      const rows = (data ?? []) as Array<{ id?: string }>;
      if (rows[0]?.id) return rows[0].id;
      return null; // A lekérdezés működött, csak nincs ilyen sor.
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Beszélgetés beszúrása visszatérő sor olvasása nélkül: az azonosítót a
 * kliens adja (mint a hirdetésközzétételnél), így az INSERT utáni SELECT
 * RLS/grant hibája nem dobja el a sikeres létrehozást. Sémahibánál a
 * hibás opcionális oszlopot (context_key, shop_product_id, listing_id)
 * elhagyjuk és újrapróbáljuk; 23505 = a sor már létrejött, az siker.
 */
async function insertConversationResilient(options: {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
}): Promise<{ id: string | null; error: DbErrorLike | null }> {
  const { buyerId, sellerId, context } = options;
  const key = contextKey(context);
  const id = newConversationId();
  const payload: Record<string, unknown> = {
    id,
    buyer_id: buyerId,
    seller_id: sellerId,
    listing_id: context.kind === 'listing' ? context.listingId : null,
  };
  if (context.kind === 'shop_product') payload.shop_product_id = context.shopProductId;
  if (key) payload.context_key = key;

  let lastError: DbErrorLike | null = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    let result: { data?: unknown; error: DbErrorLike | null };
    try {
      result = 'id' in payload
        ? await withTimeout<{ error: DbErrorLike | null }>(supabase.from('conversations').insert(payload), QUERY_TIMEOUT_MS,
          { error: { message: 'timeout', code: 'timeout' } })
        : await withTimeout<{ data: unknown; error: DbErrorLike | null }>(
          supabase.from('conversations').insert(payload).select('id').limit(1),
          QUERY_TIMEOUT_MS,
          { data: null, error: { message: 'timeout', code: 'timeout' } },
        );
    } catch {
      return { id: null, error: { message: 'network' } };
    }
    if (!result.error) {
      if ('id' in payload) return { id, error: null };
      const rows = (result.data ?? []) as Array<{ id?: string }>;
      return rows[0]?.id ? { id: rows[0].id, error: null } : { id: null, error: { message: 'missing id' } };
    }
    lastError = result.error;
    if (result.error.code === '23505' && 'id' in payload) return { id, error: null };
    if (!isSchemaError(result.error)) break;
    const bad = badColumnFromError(result.error);
    if (bad && bad in payload && bad !== 'buyer_id' && bad !== 'seller_id') {
      delete payload[bad];
      continue;
    }
    // Nem nevesített oszlophiba: az opcionális mezőket sorban elhagyjuk.
    const optional = ['context_key', 'shop_product_id', 'listing_id', 'id'].find((c) => c in payload);
    if (!optional) break;
    delete payload[optional];
  }
  return { id: null, error: lastError };
}

/**
 * Résztvevő-/blokkellenőrzés beszélgetés megnyitása előtt. Nem hoz létre
 * sort: a puszta megnyitás (draft) és a valódi létrehozás közös őre.
 */
async function checkConversationAccess(options: {
  buyerId: string;
  sellerId: string;
}): Promise<{ error: string | null }> {
  const { buyerId, sellerId } = options;
  if (!buyerId || !sellerId) return { error: 'A beszélgetés résztvevői hiányoznak.' };
  if (buyerId === sellerId) return { error: 'Saját magaddal nem indíthatsz beszélgetést.' };
  let authUser: { id: string } | null = null;
  try {
    const { data } = await withTimeout(supabase.auth.getUser(), QUERY_TIMEOUT_MS,
      { data: { user: null } } as Awaited<ReturnType<typeof supabase.auth.getUser>>);
    authUser = data.user;
  } catch {
    return { error: 'A beszélgetés megnyitása sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.' };
  }
  if (!authUser) return { error: 'Bejelentkezés szükséges.' };
  if (authUser.id !== buyerId && authUser.id !== sellerId) return { error: 'Csak a saját beszélgetéseidet nyithatod meg.' };
  const otherId = authUser.id === buyerId ? sellerId : buyerId;
  const block = await fetchBlockState(authUser.id, otherId);
  if (block.blockedByMe) return { error: 'Ezt a felhasználót blokkoltad. Előbb oldd fel a blokkolást az Üzenetekben.' };
  if (block.blockedMe) return { error: 'Ennek a felhasználónak nem küldhetsz üzenetet.' };
  return { error: null };
}

export async function findOrCreateConversation(options: {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
}): Promise<{ id: string | null; error: string | null }> {
  const { error: accessError } = await checkConversationAccess(options);
  if (accessError) return { id: null, error: accessError };

  const existingId = await findExistingConversation(options);
  if (existingId) return { id: existingId, error: null };

  const inserted = await insertConversationResilient(options);
  if (inserted.id) return { id: inserted.id, error: null };

  // Unique-ütközés / párhuzamos létrehozás: a sor közben létrejött.
  const racedId = await findExistingConversation(options);
  if (racedId) return { id: racedId, error: null };
  return { id: null, error: 'A beszélgetés megnyitása sikertelen. Próbáld újra.' };
}

// ── Draft beszélgetés: puszta megnyitásra nem jön létre üres szál ──────────
// Korábban az „Üzenet” gomb azonnal sort írt a conversations táblába, így
// üzenet nélkül is üres beszélgetések halmozódtak mindkét fél listájában.
// Most meglévő szál közvetlenül nyílik, új kapcsolatnál draft URL nyílik,
// és a sor csak az első üzenet elküldésekor jön létre.

export interface DraftConversationTarget {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
}

function contextTargetId(context: ConversationContext): string {
  switch (context.kind) {
    case 'listing': return context.listingId;
    case 'shop_product': return context.shopProductId;
    case 'shop': return context.shopId;
    case 'producer': return context.producerId;
    case 'job': return context.jobId;
    case 'seeker': return context.seekerAdId;
    case 'general': return context.tag;
  }
}

export function draftConversationUrl(target: DraftConversationTarget): string {
  const params = new URLSearchParams({
    buyer: target.buyerId,
    seller: target.sellerId,
    ctx: target.context.kind,
    ctx_id: contextTargetId(target.context),
  });
  return `/chat/new?${params.toString()}`;
}

export function parseDraftConversation(search: string): DraftConversationTarget | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const buyerId = params.get('buyer') || '';
  const sellerId = params.get('seller') || '';
  const kind = params.get('ctx') || '';
  const ctxId = params.get('ctx_id') || '';
  if (!buyerId || !sellerId || buyerId === sellerId || !ctxId || ctxId.length > 200) return null;
  let context: ConversationContext;
  switch (kind) {
    case 'listing': context = { kind, listingId: ctxId }; break;
    case 'shop_product': context = { kind, shopProductId: ctxId }; break;
    case 'shop': context = { kind, shopId: ctxId }; break;
    case 'producer': context = { kind, producerId: ctxId }; break;
    case 'job': context = { kind, jobId: ctxId }; break;
    case 'seeker': context = { kind, seekerAdId: ctxId }; break;
    case 'general': context = { kind, tag: ctxId }; break;
    default: return null;
  }
  return { buyerId, sellerId, context };
}

/** Meglévő szál URL-je, vagy draft URL — sort nem hoz létre. */
export async function resolveConversationOpenUrl(
  target: DraftConversationTarget,
): Promise<{ url: string | null; error: string | null }> {
  const { error: accessError } = await checkConversationAccess(target);
  if (accessError) return { url: null, error: accessError };
  const existingId = await findExistingConversation(target);
  return { url: existingId ? `/chat/${existingId}` : draftConversationUrl(target), error: null };
}

export function isDraftConversationId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('draft:');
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
  let authUser: { id: string } | null = null;
  try {
    const { data } = await withTimeout(supabase.auth.getUser(), QUERY_TIMEOUT_MS,
      { data: { user: null } } as Awaited<ReturnType<typeof supabase.auth.getUser>>);
    authUser = data.user;
  } catch {
    return { error: 'Az üzenet küldése sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.' };
  }
  if (!authUser || authUser.id !== senderId) return { error: 'Bejelentkezés szükséges az üzenet küldéséhez.' };

  // is_read oszlop hiányában az egész üzenet elhasalt; nélküle is megy
  // (a DB alapértelmezése / olvasatlan-számláló ilyenkor a sor meglétére épül).
  const variants: Record<string, unknown>[] = [
    { conversation_id: conversationId, sender_id: senderId, content: trimmed, is_read: false },
    { conversation_id: conversationId, sender_id: senderId, content: trimmed },
  ];
  let msgError: DbErrorLike | null = null;
  for (const payload of variants) {
    try {
      ({ error: msgError } = await withTimeout<{ error: DbErrorLike | null }>(supabase.from('messages').insert(payload), QUERY_TIMEOUT_MS,
        { error: { message: 'timeout', code: 'timeout' } }));
    } catch {
      return { error: 'Az üzenet küldése sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.' };
    }
    if (!msgError) break;
    if (!isSchemaError(msgError)) break;
  }
  if (msgError) {
    return { error: isEmailGateError(msgError) ? EMAIL_GATE_MESSAGE : 'Az üzenet küldése sikertelen. Próbáld újra.' };
  }

  // Best-effort: hiányzó last_message_at oszlop nem teheti sikertelenné
  // a már elküldött üzenetet.
  try {
    await withTimeout<{ error: DbErrorLike | null }>(
      supabase.from('conversations')
        .update({ last_message_at: new Date().toISOString() })
        .eq('id', conversationId),
      QUERY_TIMEOUT_MS,
      { error: { message: 'timeout' } },
    );
  } catch { /* best-effort */ }

  return { error: null };
}

/** Direkt kliens út: find-or-create + első üzenet (RPC-fallback). */
async function openConversationDirect(options: {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
  message: string;
}): Promise<{ conversationId: string | null; error: string | null }> {
  // Kapuzott első üzenetnél ne jöjjön létre üres beszélgetés.
  if (await fetchServerEmailGateBlocked()) {
    return { conversationId: null, error: EMAIL_GATE_MESSAGE };
  }
  const { id, error: convError } = await findOrCreateConversation({
    buyerId: options.buyerId, sellerId: options.sellerId, context: options.context,
  });
  if (!id) return { conversationId: null, error: convError ?? 'Beszélgetés létrehozása sikertelen.' };
  const { error: msgError } = await sendConversationMessage({
    conversationId: id, senderId: options.buyerId, content: options.message,
  });
  return msgError ? { conversationId: id, error: msgError } : { conversationId: id, error: null };
}

/** Meglévő beszélgetés + első üzenet — RPC-vel, séma-/jogosultsági hibánál direkt úttal. */
export async function openConversationWithMessage(options: {
  buyerId: string;
  sellerId: string;
  context: ConversationContext;
  message: string;
}): Promise<{ conversationId: string | null; error: string | null }> {
  if (!options.buyerId || !options.sellerId) return { conversationId: null, error: 'A beszélgetés résztvevői hiányoznak.' };
  if (options.buyerId === options.sellerId) return { conversationId: null, error: 'Saját magaddal nem indíthatsz beszélgetést.' };
  const trimmedMessage = options.message.trim();
  if (!trimmedMessage) return { conversationId: null, error: 'Üres üzenet nem küldhető.' };
  if (trimmedMessage.length > 2000) return { conversationId: null, error: 'Az üzenet legfeljebb 2000 karakter lehet.' };
  const { data: authData } = await supabase.auth.getUser();
  if (authData.user) {
    const otherId = authData.user.id === options.buyerId ? options.sellerId : options.buyerId;
    const block = await fetchBlockState(authData.user.id, otherId);
    if (block.blockedByMe) return { conversationId: null, error: 'Ezt a felhasználót blokkoltad. Előbb oldd fel a blokkolást az Üzenetekben.' };
    if (block.blockedMe) return { conversationId: null, error: 'Ennek a felhasználónak nem küldhetsz üzenetet.' };
  }
  const rpcParams = contextToRpcParams(options.context);

  let data: { success?: boolean; conversation_id?: string; error?: string } | null = null;
  let error: DbErrorLike | null = null;
  try {
    ({ data, error } = await withTimeout<{ data: { success?: boolean; conversation_id?: string; error?: string } | null; error: DbErrorLike | null }>(
      supabase.rpc('open_conversation_with_message', {
        p_seller_id: options.sellerId,
        p_message: trimmedMessage,
        p_listing_id: rpcParams.p_listing_id,
        p_shop_product_id: rpcParams.p_shop_product_id,
        p_context_key: rpcParams.p_context_key,
      }),
      QUERY_TIMEOUT_MS,
      { data: null, error: { message: 'timeout', code: 'timeout' } },
    ));
  } catch {
    // Hálózati hiba: az RPC már létrehozhatta az üzenetet, nem küldjük újra.
    return { conversationId: null, error: 'A beszélgetés megnyitása sikertelen. Ellenőrizd a kapcsolatot, majd próbáld újra.' };
  }

  if (error) {
    if (isEmailGateError(error)) {
      return { conversationId: null, error: EMAIL_GATE_MESSAGE };
    }
    if (isRpcFallbackError(error)) {
      return openConversationDirect({ ...options, message: trimmedMessage });
    }
    // Az RPC a trigger hibáját is generikus üzenetbe csomagolhatja;
    // a saját kapuállapot dönti el, kapuhiba volt-e.
    if (await fetchServerEmailGateBlocked()) {
      return { conversationId: null, error: EMAIL_GATE_MESSAGE };
    }
    return { conversationId: null, error: 'A beszélgetés megnyitása sikertelen. Próbáld újra.' };
  }

  if (data?.success && data?.conversation_id) {
    return { conversationId: data.conversation_id, error: null };
  }

  const rpcError = data?.error ?? 'Beszélgetés létrehozása sikertelen.';
  if (isEmailGateError(rpcError)) {
    return { conversationId: null, error: EMAIL_GATE_MESSAGE };
  }
  // Az RPC exception-ága SQLERRM-et ad vissza: hiányzó oszlop/tábla esetén
  // a tranzakció visszatekerődött, a direkt út biztonságosan próbálható.
  if (isRpcFallbackError(rpcError)) {
    return openConversationDirect({ ...options, message: trimmedMessage });
  }
  // open_conversation_with_message exception-ága generikus magyar
  // üzenetet ad vissza (SQLERRM nem szivárog ki), így a trigger
  // EMAIL_NOT_CONFIRMED jelölése sem érkezik meg: a saját
  // kapuállapotból derül ki, hogy e-mail kapu fogta meg az üzenetet.
  if (await fetchServerEmailGateBlocked()) {
    return { conversationId: null, error: EMAIL_GATE_MESSAGE };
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
  'id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,last_seen,total_sales,avg_rating,total_reviews,rank_level,rank_title,is_piacpro_owner,public_badge_role,created_at,updated_at';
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
  const contextId = (c: Record<string, unknown>, prefix: string) => {
    const key = String(c.context_key ?? '');
    return key.startsWith(prefix) ? key.slice(prefix.length) : null;
  };
  const [profiles, listings, shopProducts, jobs, producers, businesses] = await Promise.all([
    fetchProfilesMap(rows.flatMap((c) => [String(c.buyer_id ?? ''), String(c.seller_id ?? '')])),
    fetchByIds('listings', 'id,title,images,price,status,listing_type', rows.map((c) => c.listing_id as string | null)),
    fetchByIds('shop_products', 'id,name,images,price', rows.map((c) => c.shop_product_id as string | null)),
    fetchByIds('jobs', 'id,title,company', rows.map((c) => contextId(c, 'job:'))),
    fetchByIds('producers', 'id,name,location', rows.flatMap((c) => [contextId(c, 'producer:'), contextId(c, 'general:producer_contact:')])),
    fetchByIds('local_businesses', 'id,name,location', rows.flatMap((c) => [contextId(c, 'general:business_contact:'), contextId(c, 'general:business_quote:')])),
  ]);
  return rows.map((c) => {
    const job = jobs.get(contextId(c, 'job:') ?? '');
    const producer = producers.get(contextId(c, 'producer:') ?? contextId(c, 'general:producer_contact:') ?? '');
    const business = businesses.get(contextId(c, 'general:business_contact:') ?? contextId(c, 'general:business_quote:') ?? '');
    const contextTitle = job
      ? [job.title, job.company].filter(Boolean).join(' – ')
      : producer ? String(producer.name ?? '')
      : business ? String(business.name ?? '')
      : null;
    return {
      ...c,
      buyer: profiles.get(String(c.buyer_id)),
      seller: profiles.get(String(c.seller_id)),
      listing: c.listing_id ? listings.get(String(c.listing_id)) : undefined,
      shop_product: c.shop_product_id ? shopProducts.get(String(c.shop_product_id)) : undefined,
      context_title: contextTitle || null,
    };
  });
}

/** Üzenetek csatolt feladó-profillal, join nélkül. */
export async function enrichMessages<T extends Record<string, unknown>>(rows: T[]): Promise<T[]> {
  if (rows.length === 0) return rows;
  const profiles = await fetchProfilesMap(rows.map((m) => String(m.sender_id ?? '')));
  return rows.map((m) => ({ ...m, sender: profiles.get(String(m.sender_id)) }));
}

// ── Üzenet szerkesztés / visszavonás / blokkolás ────────────────────────────
export async function editOwnMessage(messageId: string, senderId: string, content: string): Promise<{ error: string | null }> {
  const trimmed = content.trim();
  if (!trimmed || trimmed.length > 2000) return { error: 'Az üzenet 1–2000 karakter lehet.' };
  if (/https?:\/\/|www\./i.test(trimmed)) return { error: 'Biztonsági okból link nem küldhető üzenetben.' };
  const { data, error } = await supabase.from('messages')
    .update({ content: trimmed, edited_at: new Date().toISOString() })
    .eq('id', messageId).eq('sender_id', senderId).is('deleted_at', null).select('id');
  if (error || !data?.length) return { error: 'Az üzenet szerkesztése nem sikerült. Lehet, hogy az adatbázis-frissítés még nincs élesítve.' };
  return { error: null };
}

export async function recallOwnMessage(messageId: string, senderId: string): Promise<{ error: string | null }> {
  const { data, error } = await supabase.from('messages')
    .update({ content: 'Ezt az üzenetet visszavonták.', image_url: null, attachment_path: null, attachment_name: null, attachment_size: null, deleted_at: new Date().toISOString() })
    .eq('id', messageId).eq('sender_id', senderId).is('deleted_at', null).select('id');
  if (error || !data?.length) return { error: 'Az üzenet visszavonása nem sikerült. Lehet, hogy az adatbázis-frissítés még nincs élesítve.' };
  return { error: null };
}

export async function fetchBlockState(userId: string, otherId: string): Promise<{ blockedByMe: boolean; blockedMe: boolean; available: boolean }> {
  const { data, error } = await supabase.from('user_blocks')
    .select('blocker_id,blocked_id')
    .or(`and(blocker_id.eq.${userId},blocked_id.eq.${otherId}),and(blocker_id.eq.${otherId},blocked_id.eq.${userId})`);
  if (error) return { blockedByMe: false, blockedMe: false, available: false };
  const rows = (data || []) as Array<{ blocker_id: string; blocked_id: string }>;
  return {
    blockedByMe: rows.some((r) => r.blocker_id === userId),
    blockedMe: rows.some((r) => r.blocker_id === otherId),
    available: true,
  };
}

export async function setUserBlocked(userId: string, otherId: string, blocked: boolean): Promise<{ error: string | null }> {
  if (userId === otherId) return { error: 'Saját magadat nem blokkolhatod.' };
  // Nem upsert: az ON CONFLICT DO UPDATE UPDATE-jogot és update policyt is
  // igényelne, miközben a blokk sor soha nem módosul. Sima insert + a már
  // meglévő sor (23505) sikerként kezelése elég a select/insert/delete joghoz.
  const result = blocked
    ? await supabase.from('user_blocks').insert({ blocker_id: userId, blocked_id: otherId }).select('blocker_id')
    : await supabase.from('user_blocks').delete().eq('blocker_id', userId).eq('blocked_id', otherId).select('blocker_id');
  const alreadyBlocked = blocked && result.error?.code === '23505';
  if ((result.error && !alreadyBlocked) || (blocked && !alreadyBlocked && !result.data?.length)) {
    return { error: 'A blokkolás módosítása nem sikerült. Próbáld újra.' };
  }
  return { error: null };
}
