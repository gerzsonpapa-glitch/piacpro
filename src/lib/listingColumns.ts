/**
 * Hirdetés-oszlopok és kapcsolattartási adatok védelme.
 *
 * A listings.phone / contact_email oszlopra anon és authenticated
 * szerepkörnek nincs közvetlen SELECT joga (20261217220000 migráció).
 * Ezért minden közvetlen lekérdezés explicit, biztonságos oszlopokat kér;
 * a select('*') a migráció után jogosultsági hibát adna, és korábban
 * vendégként is kiadta az elérhetőségeket.
 *
 * Az elérhetőséget csak a get_listing_contact RPC adja vissza:
 * - vendégnek aktív hirdetésnél csak azt, hogy van-e telefon/e-mail;
 * - bejelentkezett, nem tiltott felhasználónak aktív hirdetésnél az értéket;
 * - tulajdonosnak és adminnak lezárt hirdetésnél is az értéket.
 */

export const PUBLIC_AUCTION_COLUMNS = 'id,listing_id,seller_id,starting_price,current_price,min_bid_increment,duration_hours,ends_at,timer_started,timer_started_at,extension_count,status,bid_count,has_reserve,reserve_met,fulfillment_status,ended_at,created_at,updated_at';

export const PUBLIC_LISTING_COLUMNS = 'id,seller_id,category_id,title,description,price,currency,condition,location,settlement,lat,lng,images,video_url,negotiable,bumped_at,is_featured,views,status,listing_type,moderation_status,trust_required,delivery_options,sold_at,ended_at,created_at,updated_at';

/** Közösségi csomag oszlopai; SQL előtt csak ellenálló/fallback lekérdezésben. */
export const COMMUNITY_LISTING_COLUMNS = 'community_resolution,community_resolved_at,event_starts_at,event_ends_at,event_place,help_urgency_requested,help_urgency_status';
export const PUBLIC_LISTING_COLUMNS_WITH_COMMUNITY = `${PUBLIC_LISTING_COLUMNS},${COMMUNITY_LISTING_COLUMNS}`;

export interface ListingContact {
  phone: string;
  contact_email: string;
  has_phone: boolean;
  has_email: boolean;
}

export interface ListingContactRow extends ListingContact {
  id: string;
}

export const EMPTY_LISTING_CONTACT: ListingContact = {
  phone: '',
  contact_email: '',
  has_phone: false,
  has_email: false,
};

import type { SupabaseClient } from '@supabase/supabase-js';

type QueryError = { message?: string; code?: string } | null;

type ContactResult = PromiseLike<{ data: unknown; error: QueryError }>;

interface ContactSelect {
  eq: (column: string, value: string) => ContactResult & {
    maybeSingle: () => ContactResult;
  };
  in: (column: string, values: string[]) => ContactResult;
}

interface ContactClient {
  rpc: (fn: string, args?: Record<string, unknown>) => ContactResult;
  from: (table: string) => { select: (columns: string) => ContactSelect };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return asRecord(value[0]);
  return value && typeof value === 'object'
    ? value as Record<string, unknown>
    : null;
}

export function normalizeListingContact(value: unknown): ListingContact {
  const row = asRecord(value);
  if (!row) return { ...EMPTY_LISTING_CONTACT };
  const phone = typeof row.phone === 'string' ? row.phone : '';
  const contactEmail = typeof row.contact_email === 'string' ? row.contact_email : '';
  return {
    phone,
    contact_email: contactEmail,
    has_phone: row.has_phone === true || Boolean(phone),
    has_email: row.has_email === true || Boolean(contactEmail),
  };
}

export function normalizeListingContactRows(value: unknown): ListingContactRow[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const row = asRecord(item);
    if (!row || typeof row.id !== 'string') return [];
    return [{ id: row.id, ...normalizeListingContact(row) }];
  });
}

export function isMissingContactRpc(error: QueryError): boolean {
  if (!error) return false;
  const text = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
  return text.includes('pgrst202')
    || text.includes('could not find the function')
    || text.includes('schema cache')
    || text.includes('get_listing_contact')
    || text.includes('admin_list_listing_contacts')
    || text.includes('get_my_listing_contacts');
}

/**
 * Egy hirdetés elérhetősége. A migráció előtti rövid átmenetben, ha az RPC
 * még nem létezik, közvetlen lekérdezésre esik vissza; a migráció után ez
 * az út jogosultság miatt már nem ad adatot, az RPC viszont működik.
 */
export async function fetchListingContact(
  clientInput: SupabaseClient | ContactClient,
  listingId: string,
): Promise<{ contact: ListingContact; error: QueryError }> {
  const client = clientInput as ContactClient;
  if (!listingId) return { contact: { ...EMPTY_LISTING_CONTACT }, error: null };
  try {
    const { data, error } = await client.rpc('get_listing_contact', {
      p_listing_id: listingId,
    });
    if (!error) return { contact: normalizeListingContact(data), error: null };
    if (!isMissingContactRpc(error)) {
      return { contact: { ...EMPTY_LISTING_CONTACT }, error };
    }
  } catch {
    return { contact: { ...EMPTY_LISTING_CONTACT }, error: { message: 'network' } };
  }

  try {
    const { data, error } = await client
      .from('listings')
      .select('phone,contact_email')
      .eq('id', listingId)
      .maybeSingle();
    return { contact: normalizeListingContact(data), error: error ?? null };
  } catch {
    return { contact: { ...EMPTY_LISTING_CONTACT }, error: { message: 'network' } };
  }
}

/** Admin csalásvizsgálathoz: legfeljebb 500 hirdetés elérhetősége. */
export async function fetchAdminListingContacts(
  clientInput: SupabaseClient | ContactClient,
  listingIds: string[],
): Promise<{ contacts: ListingContactRow[]; error: QueryError }> {
  const client = clientInput as ContactClient;
  const ids = [...new Set(listingIds.filter(Boolean))].slice(0, 500);
  if (!ids.length) return { contacts: [], error: null };
  try {
    const { data, error } = await client.rpc('admin_list_listing_contacts', {
      p_listing_ids: ids,
    });
    if (!error) return { contacts: normalizeListingContactRows(data), error: null };
    if (!isMissingContactRpc(error)) return { contacts: [], error };
  } catch {
    return { contacts: [], error: { message: 'network' } };
  }

  try {
    const { data, error } = await client
      .from('listings')
      .select('id,phone,contact_email')
      .in('id', ids);
    return { contacts: normalizeListingContactRows(data), error: error ?? null };
  } catch {
    return { contacts: [], error: { message: 'network' } };
  }
}

/** GDPR-exporthoz: a bejelentkezett felhasználó saját elérhetőségei. */
export async function fetchMyListingContacts(
  clientInput: SupabaseClient | ContactClient,
  userId: string,
): Promise<{ data: ListingContactRow[]; error: QueryError }> {
  const client = clientInput as ContactClient;
  try {
    const { data, error } = await client.rpc('get_my_listing_contacts');
    if (!error) return { data: normalizeListingContactRows(data), error: null };
    if (!isMissingContactRpc(error)) return { data: [], error };
  } catch {
    return { data: [], error: { message: 'network' } };
  }

  try {
    const { data, error } = await client
      .from('listings')
      .select('id,phone,contact_email')
      .eq('seller_id', userId);
    return { data: normalizeListingContactRows(data), error: error ?? null };
  } catch {
    return { data: [], error: { message: 'network' } };
  }
}

export function mergeListingContact<T extends object>(
  listing: T,
  contact: ListingContact,
): T & ListingContact {
  return { ...listing, ...contact };
}
