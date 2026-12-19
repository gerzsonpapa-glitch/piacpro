import { supabase } from './supabase';
import { isRpcFallbackError, openConversationWithMessage } from './conversations';
import { requestImagePermission } from './messageAttachments';

export type BusinessQuoteStatus =
  | 'pending' | 'viewed' | 'replied' | 'accepted' | 'declined' | 'cancelled';

export interface BusinessQuoteRequest {
  id: string;
  business_id: string;
  requester_id: string;
  owner_id: string;
  conversation_id: string | null;
  service_name: string;
  what: string;
  where_text: string;
  when_text: string;
  wants_photos: boolean;
  status: BusinessQuoteStatus;
  response_note: string | null;
  created_at: string;
  updated_at: string;
  responded_at: string | null;
}

export interface BusinessQuoteInput {
  serviceName: string;
  what: string;
  whereText: string;
  whenText: string;
  wantsPhotos: boolean;
}

export const BUSINESS_QUOTE_STATUS_LABELS: Record<BusinessQuoteStatus, string> = {
  pending: 'Válaszra vár',
  viewed: 'Megtekintve',
  replied: 'Válaszolt',
  accepted: 'Elfogadva',
  declined: 'Elutasítva',
  cancelled: 'Visszavonva',
};

export function validateBusinessQuote(input: BusinessQuoteInput): string | null {
  if (input.serviceName.trim().length < 2 || input.serviceName.trim().length > 120) {
    return 'Válassz szolgáltatást, vagy írd le röviden, mire kérsz árajánlatot.';
  }
  if (input.what.trim().length < 10 || input.what.trim().length > 1000) {
    return 'Írd le legalább 10 karakterben, mit kell elvégezni.';
  }
  if (input.whereText.trim().length < 2 || input.whereText.trim().length > 200) {
    return 'Add meg a települést vagy a munka helyét. Pontos címet csak üzenetben egyeztessetek.';
  }
  if (input.whenText.trim().length < 2 || input.whenText.trim().length > 120) {
    return 'Add meg, mikorra kellene a munka.';
  }
  if (/https?:\/\/|www\./i.test(`${input.what} ${input.whereText} ${input.whenText}`)) {
    return 'Biztonsági okból link nem küldhető árajánlatkérésben.';
  }
  return null;
}

export function businessQuoteMessage(businessName: string, input: BusinessQuoteInput): string {
  const lines = [
    `Árajánlatot kérek – ${businessName}`,
    `Szolgáltatás: ${input.serviceName.trim()}`,
    `Mit kell elvégezni: ${input.what.trim()}`,
    `Hol: ${input.whereText.trim()}`,
    `Mikorra: ${input.whenText.trim()}`,
  ];
  if (input.wantsPhotos) {
    lines.push('Fotót is szeretnék küldeni a munkáról. Kérlek, engedélyezd a fotóküldést az üzenetekben.');
  }
  return lines.join('\n').slice(0, 2000);
}

const QUOTE_COLUMNS =
  'id,business_id,requester_id,owner_id,conversation_id,service_name,what,where_text,when_text,wants_photos,status,response_note,created_at,updated_at,responded_at';

/** Saját (kérőként vagy vállalkozóként) árajánlatkérések egy profilhoz. SQL előtt üres. */
export async function fetchBusinessQuotes(businessId: string): Promise<BusinessQuoteRequest[]> {
  const { data, error } = await supabase
    .from('business_quote_requests')
    .select(QUOTE_COLUMNS)
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) return [];
  return (data ?? []) as BusinessQuoteRequest[];
}

export async function createBusinessQuote(options: {
  businessId: string;
  businessName: string;
  ownerId: string;
  requesterId: string;
  input: BusinessQuoteInput;
}): Promise<{ conversationId: string | null; tracked: boolean; error: string | null }> {
  const validation = validateBusinessQuote(options.input);
  if (validation) return { conversationId: null, tracked: false, error: validation };
  if (options.ownerId === options.requesterId) {
    return { conversationId: null, tracked: false, error: 'Saját vállalkozásodtól nem kérhetsz árajánlatot.' };
  }

  const { data, error } = await supabase.rpc('create_business_quote_request', {
    p_business_id: options.businessId,
    p_service_name: options.input.serviceName.trim(),
    p_what: options.input.what.trim(),
    p_where_text: options.input.whereText.trim(),
    p_when_text: options.input.whenText.trim(),
    p_wants_photos: options.input.wantsPhotos,
  });
  const result = data as { success?: boolean; conversation_id?: string; error?: string } | null;
  if (!error && result?.success) {
    return { conversationId: result.conversation_id ?? null, tracked: true, error: null };
  }
  if (!error && result?.error) {
    return { conversationId: null, tracked: false, error: result.error };
  }

  // Fallback csak akkor, ha az RPC biztosan nem futott le (hiányzó
  // függvény/séma): hálózati vagy üzleti hibánál a kérés már rögzülhetett,
  // az üzenetes újraküldés duplikálná az árajánlatkérést.
  if (!isRpcFallbackError(error)) {
    return { conversationId: null, tracked: false, error: 'Az árajánlatkérés nem mentődött el. Ellenőrizd a kapcsolatot, majd próbáld újra — ha már elküldted, nézd meg a beszélgetéseid között.' };
  }
  // SQL előtt sem szakad meg a folyamat: strukturált üzenet megy a meglévő
  // beszélgetésbe, fotónál engedélykéréssel. Állapotkövetés SQL után él.
  const fallback = await openConversationWithMessage({
    buyerId: options.requesterId,
    sellerId: options.ownerId,
    context: { kind: 'general', tag: `business_quote:${options.businessId}` },
    message: businessQuoteMessage(options.businessName, options.input),
  });
  if (fallback.error || !fallback.conversationId) {
    return { conversationId: fallback.conversationId, tracked: false, error: fallback.error ?? 'Az árajánlatkérés nem mentődött el. Próbáld újra.' };
  }
  if (options.input.wantsPhotos) {
    await requestImagePermission({
      conversationId: fallback.conversationId,
      requesterId: options.requesterId,
      recipientId: options.ownerId,
    });
  }
  return { conversationId: fallback.conversationId, tracked: false, error: null };
}

export async function decideBusinessQuote(
  quoteId: string,
  status: BusinessQuoteStatus,
  responseNote = '',
): Promise<{ error: string | null }> {
  const { data, error } = await supabase.rpc('decide_business_quote_request', {
    p_quote_id: quoteId,
    p_status: status,
    p_response_note: responseNote.trim() || null,
  });
  const result = data as { success?: boolean; error?: string } | null;
  if (error || !result?.success) {
    return { error: result?.error ?? 'Az állapot mentése nem sikerült. Próbáld újra.' };
  }
  return { error: null };
}
