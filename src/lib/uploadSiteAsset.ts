import { supabase } from './supabase';
import { prepareImageForUpload } from './imageUpload';
import { validateImageFile } from './uploadValidation';

async function uploadToBucket(
  bucket: string,
  path: string,
  blob: Blob,
  contentType: string,
): Promise<{ url: string | null; error: string | null }> {
  const { error } = await supabase.storage.from(bucket).upload(path, blob, {
    cacheControl: '3600',
    upsert: true,
    contentType,
  });
  if (error) return { url: null, error: 'A kép feltöltése sikertelen.' };
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { url: data.publicUrl, error: null };
}

/** Fejlesztői/oldal kép: mindig közös standard tömörítés, base64 fallback nélkül. */
export async function uploadSiteAsset(file: File): Promise<{ url: string | null; error: string | null }> {
  const validationError = validateImageFile(file);
  if (validationError) return { url: null, error: validationError };

  let prepared;
  try {
    prepared = await prepareImageForUpload(file, 'standard');
  } catch (e) {
    return { url: null, error: e instanceof Error ? e.message : 'A kép tömörítése sikertelen.' };
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { url: null, error: 'A kép feltöltéséhez be kell jelentkezni.' };
  const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${prepared.ext}`;
  const attempts: { bucket: string; path: string }[] = [
    { bucket: 'site-assets', path: `editor/${fileName}` },
    { bucket: 'listing-images', path: `${user.id}/site/${fileName}` },
  ];
  for (const { bucket, path } of attempts) {
    const res = await uploadToBucket(bucket, path, prepared.blob, prepared.contentType);
    if (res.url) return res;
  }
  return { url: null, error: 'A kép feltöltése sikertelen. Próbáld újra.' };
}
