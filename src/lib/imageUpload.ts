/**
 * Feltöltés előtti képtömörítés: telefonos fotó gyakran 5–10 MB.
 * Max 1600 px széles JPEG lesz belőle (jellemzően 200–500 KB),
 * így a részletező is gyorsan tölt. Hiba esetén az eredeti megy fel.
 */
export async function compressListingImage(file: File): Promise<{ blob: Blob; ext: string }> {
  const fallback = { blob: file as Blob, ext: '' };
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') return fallback;
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 600 * 1024) { bitmap.close(); return fallback; }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) { bitmap.close(); return fallback; }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return fallback;
    return { blob, ext: 'jpg' };
  } catch {
    return fallback;
  }
}
