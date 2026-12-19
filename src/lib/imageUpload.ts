import { IMAGE_INPUT_MAX_BYTES, validateImageFile } from './uploadValidation';

/**
 * Egységes feltöltés előtti képtömörítés minden PiacPro felületen.
 * A célérték egyben kemény felső határ: ha a böngésző nem tudja a képet
 * a profil méretére hozni, hibát adunk, és az eredeti óriásfájl nem megy fel.
 */
export type ImageUploadProfile = 'standard' | 'message' | 'profile' | 'logo' | 'cover';

export const IMAGE_UPLOAD_PROFILES: Record<ImageUploadProfile, { maxSide: number; maxBytes: number; label: string }> = {
  standard: { maxSide: 1600, maxBytes: 500 * 1024, label: 'kép' },
  message: { maxSide: 1280, maxBytes: 400 * 1024, label: 'üzenetkép' },
  profile: { maxSide: 512, maxBytes: 150 * 1024, label: 'profilkép' },
  logo: { maxSide: 800, maxBytes: 250 * 1024, label: 'logó' },
  cover: { maxSide: 1600, maxBytes: 600 * 1024, label: 'borítókép' },
};

export interface PreparedImage {
  blob: Blob;
  ext: string;
  contentType: string;
  width: number;
  height: number;
  originalSize: number;
}

type DecodedImage = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
    } catch {
      // Safari/HEIC esetén az Image elem néha több formátumot tud.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('A kép nem olvasható ebben a böngészőben. Próbálj JPG, PNG vagy WebP képet.');
  }
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function prepareImageForUpload(
  file: File,
  profile: ImageUploadProfile = 'standard',
): Promise<PreparedImage> {
  const validationError = validateImageFile(file, { maxSizeBytes: IMAGE_INPUT_MAX_BYTES });
  if (validationError) throw new Error(validationError);
  const rule = IMAGE_UPLOAD_PROFILES[profile];
  const decoded = await decodeImage(file);
  try {
    if (!decoded.width || !decoded.height) throw new Error('A kép mérete nem olvasható. Próbálj másik képet.');

    // Animált GIF-et canvas nem tud biztonságosan tömöríteni. Csak akkor
    // maradhat eredetiben, ha már eleve a kemény limiten belül van.
    if (file.type === 'image/gif') {
      if (file.size <= rule.maxBytes && Math.max(decoded.width, decoded.height) <= rule.maxSide) {
        return { blob: file, ext: 'gif', contentType: file.type, width: decoded.width, height: decoded.height, originalSize: file.size };
      }
      throw new Error(`A GIF túl nagy ${rule.label} célra. Legfeljebb ${Math.round(rule.maxBytes / 1024)} KB és ${rule.maxSide} px lehet, vagy használj JPG/WebP képet.`);
    }

    const preserveAlpha = profile === 'logo' || file.type === 'image/png' || file.type === 'image/webp';
    const outputTypes = preserveAlpha ? ['image/webp', 'image/jpeg'] : ['image/jpeg', 'image/webp'];
    const baseScale = Math.min(1, rule.maxSide / Math.max(decoded.width, decoded.height));
    const scaleSteps = [1, 0.85, 0.7, 0.55, 0.42, 0.32, 0.24];
    const qualities = [0.84, 0.76, 0.68, 0.58, 0.48, 0.4];
    let smallest: PreparedImage | null = null;

    for (const step of scaleSteps) {
      const width = Math.max(1, Math.round(decoded.width * baseScale * step));
      const height = Math.max(1, Math.round(decoded.height * baseScale * step));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('A kép tömörítése nem indult el ebben a böngészőben. Próbáld újra.');
      if (!preserveAlpha) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(decoded.source, 0, 0, width, height);

      for (const type of outputTypes) {
        for (const quality of qualities) {
          const blob = await canvasBlob(canvas, type, quality);
          if (!blob || blob.type !== type) continue;
          const prepared: PreparedImage = {
            blob,
            ext: type === 'image/webp' ? 'webp' : 'jpg',
            contentType: type,
            width,
            height,
            originalSize: file.size,
          };
          if (!smallest || blob.size < smallest.blob.size) smallest = prepared;
          if (blob.size <= rule.maxBytes) return prepared;
        }
      }
    }

    if (smallest && smallest.blob.size <= rule.maxBytes) return smallest;
    throw new Error(`A kép tömörítés után is túl nagy ${rule.label} célra. Legfeljebb ${Math.round(rule.maxBytes / 1024)} KB lehet; próbálj kisebb vagy egyszerűbb képet.`);
  } finally {
    decoded.close();
  }
}

/** Visszafelé kompatibilis hirdetés/aukció belépő, de már nincs eredeti fallback. */
export async function compressListingImage(file: File): Promise<PreparedImage> {
  return prepareImageForUpload(file, 'standard');
}
