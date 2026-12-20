import { supabase } from './supabase';
import type { Conversation } from './types';

/**
 * Szándék gombok sablonszöveg helyett: a felhasználó azt jelzi, mit
 * szeretne (megnézné, árajánlatot tesz, félretétetné, időpontot javasol),
 * a rendszer a hirdetés/állás/termék adataival személyes üzenetet készít,
 * amit küldés előtt át lehet írni. Nincs üres sablonszöveg.
 */

export type IntentContextKind =
  | 'listing' | 'shop_product' | 'job' | 'seeker' | 'producer' | 'business' | 'general';

export function intentContextKind(conv: Pick<Conversation, 'listing_id' | 'shop_product_id' | 'context_key'>): IntentContextKind {
  if (conv.listing_id) return 'listing';
  if (conv.shop_product_id) return 'shop_product';
  const key = conv.context_key ?? '';
  if (key.startsWith('job:')) return 'job';
  if (key.startsWith('seeker:')) return 'seeker';
  if (key.startsWith('producer:') || key.startsWith('general:producer_contact:')) return 'producer';
  if (key.startsWith('shop:') || key.startsWith('general:business_contact:')) return 'business';
  return 'general';
}

export type IntentId =
  | 'view' | 'offer' | 'hold' | 'schedule' | 'photo'
  | 'apply_cv' | 'weekend_order' | 'quote' | 'work_offer';

export interface IntentDef {
  id: IntentId;
  label: string;
  /** Milyen mezőket kér a panel. */
  fields: Array<'amount' | 'deadline' | 'when' | 'place' | 'what' | 'where' | 'byWhen' | 'note'>;
}

const VIEW: IntentDef = { id: 'view', label: 'Megnézném személyesen', fields: ['when', 'place'] };
const OFFER: IntentDef = { id: 'offer', label: 'Árajánlatot teszek', fields: ['amount', 'note'] };
const HOLD: IntentDef = { id: 'hold', label: 'Félreteszed nekem?', fields: ['deadline'] };
const SCHEDULE: IntentDef = { id: 'schedule', label: 'Időpontot javaslok', fields: ['when', 'place', 'note'] };
const PHOTO: IntentDef = { id: 'photo', label: 'Fotót kérnék', fields: ['note'] };

export function intentsFor(kind: IntentContextKind): IntentDef[] {
  switch (kind) {
    case 'listing':
    case 'shop_product':
      return [VIEW, OFFER, HOLD, SCHEDULE, PHOTO];
    case 'job':
      return [
        { id: 'apply_cv', label: 'Jelentkezem önéletrajzzal', fields: ['note'] },
        { id: 'schedule', label: 'Interjúidőpontot javaslok', fields: ['when', 'place', 'note'] },
        { id: 'offer', label: 'Bérről kérdeznék', fields: ['amount', 'note'] },
      ];
    case 'seeker':
      return [
        { id: 'work_offer', label: 'Munkát ajánlok', fields: ['what', 'where', 'when'] },
        SCHEDULE,
      ];
    case 'producer':
      return [
        { id: 'weekend_order', label: 'Rendelnék a hétvégére', fields: ['what', 'when', 'place'] },
        OFFER,
        { id: 'schedule', label: 'Átvételi időpontot javaslok', fields: ['when', 'place', 'note'] },
        PHOTO,
      ];
    case 'business':
      return [
        { id: 'quote', label: 'Árajánlatot kérek', fields: ['what', 'where', 'byWhen'] },
        OFFER,
        SCHEDULE,
        PHOTO,
      ];
    default:
      return [VIEW, OFFER, HOLD, SCHEDULE, PHOTO];
  }
}

export interface IntentFields {
  amount?: string;
  deadline?: string;
  when?: string;
  place?: string;
  what?: string;
  where?: string;
  byWhen?: string;
  note?: string;
}

export function formatFt(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '';
  return `${Math.round(value).toLocaleString('hu-HU')} Ft`;
}

export function formatWhen(value: string | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('hu-HU', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function subjectOf(conv: Conversation, kind: IntentContextKind): string {
  const title = conv.listing?.title || conv.shop_product?.name || conv.context_title || '';
  if (title) return `„${title}”`;
  switch (kind) {
    case 'job': return 'az álláshirdetésre';
    case 'seeker': return 'az álláskereső hirdetésedre';
    case 'producer': return 'a termékeidre';
    case 'business': return 'a szolgáltatásodra';
    default: return 'a hirdetésedre';
  }
}

/** Személyes, átírható üzenetszöveg a szándékból és a beszélgetés adataiból. */
export function buildIntentDraft(conv: Conversation, intent: IntentId, f: IntentFields): string {
  const kind = intentContextKind(conv);
  const subject = subjectOf(conv, kind);
  const price = conv.listing?.price ?? conv.shop_product?.price ?? null;
  const priceText = price ? ` (${formatFt(price)})` : '';
  const when = formatWhen(f.when);
  const place = f.place?.trim();
  const note = f.note?.trim();
  const lines: string[] = [];

  switch (intent) {
    case 'view':
      lines.push(`Szia! A ${subject}${priceText} személyesen is megnézném, ha megfelel.`);
      if (when) lines.push(`Nekem ${when} környékén lenne jó${place ? `, ${place} helyszínen` : ''}.`);
      else if (place) lines.push(`A ${place} helyszín nekem megfelelne.`);
      lines.push('Mikor és hol tudnánk találkozni?');
      break;
    case 'offer': {
      const amount = f.amount?.trim();
      if (kind === 'job') {
        lines.push(`Szia! A ${subject} jelentkeznék, és a bérről szeretnék kérdezni.`);
        if (amount) lines.push(`Amit én keresek: ${amount}.`);
        lines.push('Mennyi a várható fizetés, és milyen műszakban lenne a munka?');
      } else {
        const amountNumber = amount ? Number(amount.replace(/[^0-9]/g,'')) : NaN;
        const amountText = Number.isFinite(amountNumber) && amountNumber>0 ? `${amountNumber.toLocaleString('hu-HU')} Ft` : amount;
        lines.push(`Szia! A ${subject}${priceText} árajánlatot tennék${amountText ? `: ${amountText}` : ''}.`);
        lines.push('Elfogadható neked ez az összeg? Ha igen, egyeztetünk az átvételről.');
      }
      break;
    }
    case 'hold':
      lines.push(`Szia! A ${subject}${priceText} komolyan érdekel. Félre tudnád tenni nekem${f.deadline ? ` ${formatWhen(f.deadline)} időpontig` : ' pár napra'}?`);
      lines.push('Addig biztosan jelentkezem az átvétel miatt.');
      break;
    case 'schedule':
      lines.push(kind === 'job'
        ? `Szia! A ${subject} interjúidőpontot javasolnék${when ? `: ${when}` : ''}${place ? `, helyszín: ${place}` : ''}.`
        : `Szia! Átvételi időpontot javaslok a ${subject} kapcsolatban${when ? `: ${when}` : ''}${place ? `, helyszín: ${place}` : ''}.`);
      lines.push('Megfelel neked? Ha nem, javasolj másik időpontot.');
      break;
    case 'photo':
      lines.push(`Szia! A ${subject} kapcsolatban fotót szeretnék küldeni cserefelajánlás érdekében, ha engedélyezed.`);
      lines.push('A fotóküldési kérést elküldtem, engedély után csatolom a képet.');
      break;
    case 'apply_cv':
      lines.push(`Szia! A ${subject} jelentkezem, az önéletrajzomat csatolom ebben a beszélgetésben.`);
      lines.push('Szívesen egyeztetek a részletekről és egy személyes találkozóról.');
      break;
    case 'weekend_order':
      lines.push(`Szia! Hétvégére rendelnék tőled${f.what?.trim() ? `: ${f.what.trim()}` : ''}.`);
      if (when || place) lines.push(`Átvételnek ${when || 'a hétvégén'}${place ? `, ${place} helyszínen` : ''} lenne jó.`);
      lines.push('Elérhető lesz, és mennyibe kerülne összesen?');
      break;
    case 'quote':
      lines.push(`Szia! Árajánlatot szeretnék kérni${f.what?.trim() ? ` erre: ${f.what.trim()}` : ''}.`);
      if (f.where?.trim()) lines.push(`Helyszín: ${f.where.trim()}.`);
      if (f.byWhen?.trim()) lines.push(`Határidő: ${f.byWhen.trim()}.`);
      lines.push('Küldenél egy hozzávetőleges árat és időpontot?');
      break;
    case 'work_offer':
      lines.push(`Szia! A ${subject} válaszolva munkát ajánlanék${f.what?.trim() ? `: ${f.what.trim()}` : ''}.`);
      if (f.where?.trim()) lines.push(`Helyszín: ${f.where.trim()}.`);
      if (when) lines.push(`Kezdésnek ${when} környéke lenne jó.`);
      lines.push('Érdekel, egyeztessünk a részletekről?');
      break;
  }
  if (note) lines.push(note);
  return lines.join('\n');
}

// ── Átvételi hely és idő strukturált egyeztetése ────────────────────────────

export interface PickupProposal {
  id: string;
  conversation_id: string;
  proposer_id: string;
  place: string;
  starts_at: string;
  note: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'superseded';
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

/** SQL élesítés előtt a tábla hiányzik: üres lista, a felület nem törik el. */
export async function fetchPickupProposals(conversationId: string): Promise<{ items: PickupProposal[]; error: boolean }> {
  try {
    const { data, error } = await supabase
      .from('message_pickup_proposals')
      .select('id,conversation_id,proposer_id,place,starts_at,note,status,decided_by,decided_at,created_at')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(5);
    if (error || !data) return { items: [], error: true };
    return { items: data as PickupProposal[], error: false };
  } catch {
    return { items: [], error: true };
  }
}

export async function createPickupProposal(options: {
  conversationId: string;
  place: string;
  startsAt: string;
  note?: string;
}): Promise<{ error: string | null; unavailable?: boolean }> {
  const place = options.place.trim();
  if (place.length < 2) return { error: 'Add meg az átvétel helyét.' };
  const when = new Date(options.startsAt);
  if (!options.startsAt || Number.isNaN(when.getTime())) return { error: 'Add meg az átvétel napját és óráját.' };
  try {
    const { data, error } = await supabase.rpc('create_pickup_proposal', {
      p_conversation_id: options.conversationId,
      p_place: place,
      p_starts_at: when.toISOString(),
      p_note: options.note?.trim() || null,
    });
    if (error) {
      const unavailable = error.code === 'PGRST202'; if (!unavailable) console.error('[messageIntents]', error.code, error.message, (error as {details?:string}).details, (error as {hint?:string}).hint);
      return {
        error: unavailable
          ? 'Az időpont-javaslat még nem éles az adatbázisban, az üzenetet szövegként készítettem elő.'
          : 'Az időpont-javaslat nem mentődött el. Próbáld újra.',
        unavailable,
      };
    }
    const result = data as { success?: boolean; error?: string } | null;
    if (result && result.success === false) return { error: result.error || 'Az időpont-javaslat nem mentődött el.' };
    return { error: null };
  } catch {
    return { error: 'Az időpont-javaslat nem mentődött el. Ellenőrizd a kapcsolatot.' };
  }
}

export async function decidePickupProposal(
  proposalId: string,
  accept: boolean,
): Promise<{ error: string | null }> {
  try {
    const { data, error } = await supabase.rpc('decide_pickup_proposal', {
      p_proposal_id: proposalId,
      p_accept: accept,
    });
    if (error) return { error: 'A válasz nem mentődött el. Próbáld újra.' };
    const result = data as { success?: boolean; error?: string } | null;
    if (result && result.success === false) return { error: result.error || 'A válasz nem mentődött el.' };
    return { error: null };
  } catch {
    return { error: 'A válasz nem mentődött el. Ellenőrizd a kapcsolatot.' };
  }
}

export function pickupProposalLabel(p: PickupProposal): string {
  const when = formatWhen(p.starts_at);
  switch (p.status) {
    case 'accepted': return `Átvétel elfogadva: ${when}, ${p.place}`;
    case 'declined': return `Időpont elutasítva: ${when}, ${p.place}`;
    case 'superseded': return `Korábbi javaslat: ${when}, ${p.place}`;
    default: return `Időpont-javaslat: ${when}, ${p.place}`;
  }
}

export function parseOfferAmount(value: string | undefined): number | null {
  const cleaned = (value ?? '').replace(/[\s\u00a0]/g, '').replace(/ft$/i, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 100_000_000 ? amount : null;
}

export function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface PriceOffer {
  id: string; conversation_id: string; proposer_id: string; amount_ft: number;
  note: string | null; status: 'pending' | 'accepted' | 'declined' | 'countered' | 'superseded';
  decided_by: string | null; decided_at: string | null; created_at: string;
}
export async function fetchPriceOffers(conversationId: string): Promise<{ items: PriceOffer[]; error: boolean }> {
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return { items: [], error: false };
  const { data, error } = await supabase.from('message_price_offers')
    .select('id,conversation_id,proposer_id,amount_ft,note,status,decided_by,decided_at,created_at')
    .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(5);
  return error || !data ? { items: [], error: true } : { items: data as PriceOffer[], error: false };
}
export async function createPriceOffer(conversationId: string, amountFt: number, note?: string): Promise<{ error: string | null; unavailable?: boolean }> {
  const { data, error } = await supabase.rpc('create_price_offer', { p_conversation_id: conversationId, p_amount_ft: amountFt, p_note: note?.trim() || null });
  if (error) {
    // Pontos backend kód a konzolba: PGRST202 = PostgREST schema cache /
    // függvény-aláírás eltérés, nem találgatásból mondjuk „nem éles”-nek.
    console.error('[price-offer]', error.code, error.message, error.details, error.hint);
    const unavailable = error.code === 'PGRST202'; if (!unavailable) console.error('[messageIntents]', error.code, error.message, (error as {details?:string}).details, (error as {hint?:string}).hint);
    return { error: unavailable ? 'Az árajánlat még nem éles az adatbázisban, az üzenetet szövegként készítettem elő.' : 'Az árajánlat nem mentődött el. Próbáld újra.', unavailable };
  }
  const result = data as { success?: boolean; error?: string } | null;
  return result?.success === false ? { error: result.error || 'Az árajánlat nem mentődött el.' } : { error: null };
}
export async function decidePriceOffer(offerId: string, accept: boolean): Promise<{ error: string | null }> {
  const { data, error } = await supabase.rpc('decide_price_offer', { p_offer_id: offerId, p_accept: accept });
  if (error) return { error: 'A válasz nem mentődött el. Próbáld újra.' };
  const result = data as { success?: boolean; error?: string } | null;
  return result?.success === false ? { error: result.error || 'A válasz nem mentődött el.' } : { error: null };
}
export function priceOfferLabel(offer: PriceOffer): string {
  const amount = formatFt(offer.amount_ft);
  return offer.status === 'accepted' ? `Árajánlat elfogadva: ${amount}`
    : offer.status === 'declined' ? `Árajánlat elutasítva: ${amount}`
    : offer.status === 'countered' ? `Ellenajánlat érkezett: ${amount}`
    : offer.status === 'superseded' ? `Korábbi árajánlat: ${amount}` : `Árajánlat: ${amount}`;
}
