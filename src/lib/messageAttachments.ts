import { supabase } from './supabase';

/**
 * Chat csatolmány-szabályok (Vörös, 2026-12-19):
 * - Kép alapból NEM küldhető. A küldő fotóküldési kérést küld, a címzett
 *   engedélyezi vagy elutasítja. Egy engedély = egy képüzenet (a szerver
 *   trigger használja el), utána új kérés kell. Ez a biztonságosabb út:
 *   az engedély nem nyit tartós képküldési csatornát.
 * - Önéletrajz (PDF/DOC/DOCX) csak álláshirdetésnél vagy álláskereső
 *   hirdetésnél indított beszélgetésben csatolható. A kontextust a
 *   beszélgetés context_key mezője dönti el (job:<id> / seeker:<id>),
 *   nem a felhasználó bemondása. Szerveroldalon trigger + private bucket.
 */

export type ImageRequestStatus = 'pending' | 'approved' | 'rejected' | 'used';

export interface ImageSendRequest {
  id: string;
  conversation_id: string;
  requester_id: string;
  recipient_id: string;
  status: ImageRequestStatus;
  created_at: string;
  decided_at: string | null;
}

export const CV_BUCKET = 'message-cvs';
export const CV_MAX_BYTES = 5 * 1024 * 1024;
export const CV_ACCEPT =
  'application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,.doc,.docx';

const CV_TYPES: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** Állás-kontextusú beszélgetés-e (álláshirdetés vagy álláskereső)? */
export function isJobConversation(
  conversation: { context_key?: string | null } | null | undefined,
): boolean {
  const key = conversation?.context_key ?? '';
  return key.startsWith('job:') || key.startsWith('seeker:');
}

/** Önéletrajz csak állás-kontextusban csatolható. */
export function canAttachCv(
  conversation: { context_key?: string | null } | null | undefined,
): boolean {
  return isJobConversation(conversation);
}

export function cvExtension(file: { name: string; type: string }): string | null {
  const byType = CV_TYPES[file.type.toLowerCase()];
  if (byType) return byType;
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  return ['pdf', 'doc', 'docx'].includes(ext) ? ext : null;
}

/** Önéletrajz-fájl ellenőrzése; hibaüzenet vagy null. */
export function validateCvFile(file: { name: string; type: string; size: number }): string | null {
  if (!file || file.size <= 0) return 'A fájl üres.';
  if (!cvExtension(file)) return 'Önéletrajznak csak PDF, DOC vagy DOCX fájl csatolható.';
  if (file.size > CV_MAX_BYTES) return 'Az önéletrajz legfeljebb 5 MB lehet.';
  return null;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

/** A legutóbbi kérés állapota egy irányban (küldő -> címzett). */
export function latestRequest(
  requests: ImageSendRequest[],
  requesterId: string,
  recipientId: string,
): ImageSendRequest | null {
  const mine = requests
    .filter((r) => r.requester_id === requesterId && r.recipient_id === recipientId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return mine[0] ?? null;
}

/** Küldhet-e most képet: csak jóváhagyott, még fel nem használt engedéllyel. */
export function canSendImageNow(request: ImageSendRequest | null): boolean {
  return request?.status === 'approved';
}

export async function fetchImageRequests(conversationId: string): Promise<ImageSendRequest[]> {
  const { data, error } = await supabase
    .from('message_image_requests')
    .select('id,conversation_id,requester_id,recipient_id,status,created_at,decided_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) return [];
  return (data ?? []) as ImageSendRequest[];
}

export async function requestImagePermission(options: {
  conversationId: string;
  requesterId: string;
  recipientId: string;
}): Promise<{ error: string | null }> {
  const { error } = await supabase.from('message_image_requests').insert({
    conversation_id: options.conversationId,
    requester_id: options.requesterId,
    recipient_id: options.recipientId,
    status: 'pending',
  });
  return { error: error ? 'A fotóküldési kérés nem mentődött el. Próbáld újra.' : null };
}

export async function decideImageRequest(
  requestId: string,
  approve: boolean,
): Promise<{ error: string | null }> {
  const { data, error } = await supabase
    .from('message_image_requests')
    .update({ status: approve ? 'approved' : 'rejected', decided_at: new Date().toISOString() })
    .eq('id', requestId)
    .eq('status', 'pending')
    .select('id');
  if (error || !data?.length) return { error: 'A döntés nem mentődött el. Próbáld újra.' };
  return { error: null };
}

export interface UploadedCv {
  path: string;
  name: string;
  size: number;
}

/**
 * Önéletrajz feltöltése PRIVATE bucketbe. Útvonal:
 * <conversation_id>/<sender_id>/<uuid>.<ext> — a storage policy csak a
 * beszélgetés két résztvevőjének enged olvasást, aláírt URL-lel.
 */
export async function uploadCv(
  conversationId: string,
  senderId: string,
  file: File,
): Promise<UploadedCv> {
  const validation = validateCvFile(file);
  if (validation) throw new Error(validation);
  const ext = cvExtension(file) as string;
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `${conversationId}/${senderId}/${random}.${ext}`;
  const { error } = await supabase.storage
    .from(CV_BUCKET)
    .upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
  if (error) throw new Error('Az önéletrajz feltöltése nem sikerült. Próbáld újra.');
  return { path, name: file.name.slice(0, 200), size: file.size };
}

export async function removeCv(path: string): Promise<void> {
  await supabase.storage.from(CV_BUCKET).remove([path]);
}

/** Aláírt, rövid életű letöltési link önéletrajzhoz (csak résztvevőnek). */
export async function cvDownloadUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from(CV_BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/** Engedélyezett kép atomikus küldése: engedély+üzenet egy tranzakció. */
export async function sendMessageWithImage(conversationId: string, content: string, imageUrl: string) {
  return supabase.rpc('send_message_with_image', {
    p_conversation_id: conversationId, p_content: content, p_image_url: imageUrl,
  }).single();
}
