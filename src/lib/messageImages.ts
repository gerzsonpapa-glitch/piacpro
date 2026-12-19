import { supabase } from './supabase';
import { prepareImageForUpload } from './imageUpload';

export const MESSAGE_IMAGE_BUCKET = 'listing-images';
export const MESSAGE_IMAGE_MAX_BYTES = 400 * 1024;

export function messageImagePath(userId: string, conversationId: string, file: File, ext?: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${userId}/chat/${conversationId}/${random}.${ext || (file.type === 'image/webp' ? 'webp' : 'jpg')}`;
}

export function isSafeMessageImageUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:'
      && /^[a-z0-9]+\.supabase\.co$/i.test(url.hostname)
      && url.pathname.startsWith('/storage/v1/object/public/listing-images/')
      && !url.search && !url.hash;
  } catch { return false; }
}

export async function uploadMessageImage(userId: string, conversationId: string, file: File): Promise<string> {
  const prepared = await prepareImageForUpload(file, 'message');
  const path = messageImagePath(userId, conversationId, file, prepared.ext);
  const { error: uploadError } = await supabase.storage
    .from(MESSAGE_IMAGE_BUCKET)
    .upload(path, prepared.blob, { contentType: prepared.contentType, upsert: false });
  if (uploadError) throw new Error('A kép feltöltése nem sikerült. Próbáld újra.');
  const { data } = supabase.storage.from(MESSAGE_IMAGE_BUCKET).getPublicUrl(path);
  if (!isSafeMessageImageUrl(data.publicUrl)) throw new Error('A kép hivatkozása nem biztonságos.');
  return data.publicUrl;
}

export async function removeMessageImage(url: string): Promise<void> {
  if (!isSafeMessageImageUrl(url)) return;
  const marker = '/storage/v1/object/public/listing-images/';
  const path = decodeURIComponent(new URL(url).pathname.slice(marker.length));
  await supabase.storage.from(MESSAGE_IMAGE_BUCKET).remove([path]);
}
