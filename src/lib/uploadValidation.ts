/**
 * Közös képfeltöltés-validáció (kliensoldali UX + visszaélés-csökkentés).
 * A valódi határ a Supabase Storage bucket mime/size korlátja és RLS-e;
 * ez a helper azt biztosítja, hogy minden felület ugyanazt a magyar
 * hibaüzenetet adja, és SVG/HTML (scriptet hordozható) fájl sose menjen fel.
 */

export interface UploadFileLike {
  name: string;
  type: string;
  size: number;
}

export interface ImageUploadOptions {
  /** Legfeljebb ennyi kép lehet összesen (meglévőkkel együtt). */
  maxCount?: number;
  /** Már meglévő képek száma. */
  existingCount?: number;
  /** Egy fájl maximális mérete bájtban. */
  maxSizeBytes?: number;
  /** Engedélyezett MIME típusok. */
  allowedTypes?: readonly string[];
}

export interface ImageUploadResult<T extends UploadFileLike> {
  accepted: T[];
  errors: string[];
}

export const MB = 1024 * 1024;
export const IMAGE_INPUT_MAX_BYTES = 15 * MB;
export const DEFAULT_IMAGE_MAX_BYTES = IMAGE_INPUT_MAX_BYTES;
export const DEFAULT_IMAGE_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
];
/** <input accept> érték minden képfeltöltőhöz (SVG szándékosan nincs benne). */
export const IMAGE_ACCEPT = DEFAULT_IMAGE_TYPES.join(',');

const EXT_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
};

const EXTS_BY_TYPE: Record<string, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
  'image/heic': ['heic'],
  'image/heif': ['heif'],
  'image/avif': ['avif'],
};

export function formatMb(bytes: number): string {
  const mb = bytes / MB;
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1).replace('.', ',')} MB`;
}

/** Biztonságos kiterjesztés a MIME típusból (nem a fájlnévből). */
export function imageExtension(file: UploadFileLike): string {
  return EXT_BY_TYPE[file.type.toLowerCase()] ?? 'jpg';
}

/** Egy kép ellenőrzése. Hibaüzenetet ad vissza, vagy null-t, ha rendben van. */
export function validateImageFile(
  file: UploadFileLike,
  options: Pick<ImageUploadOptions, 'maxSizeBytes' | 'allowedTypes'> = {},
): string | null {
  const maxSize = options.maxSizeBytes ?? DEFAULT_IMAGE_MAX_BYTES;
  const allowed = options.allowedTypes ?? DEFAULT_IMAGE_TYPES;
  const label = file.name?.trim() ? `„${file.name.trim()}”` : 'A fájl';
  const type = (file.type || '').toLowerCase();

  if (!file.size || file.size <= 0) return `${label} üres fájl, nem tölthető fel.`;
  if (type === 'image/svg+xml') {
    return `${label} SVG kép, biztonsági okból nem tölthető fel. Használj JPG, PNG vagy WebP képet.`;
  }
  if (!allowed.includes(type)) {
    return `${label} nem támogatott képformátum. Csak JPG, PNG, WebP, GIF, HEIC vagy AVIF kép tölthető fel.`;
  }
  if (file.size > maxSize) {
    return `${label} túl nagy (${formatMb(file.size)}). Egy kép legfeljebb ${formatMb(maxSize)} lehet.`;
  }
  // Kiterjesztés–MIME eltérés: átnevezett fájl gyanúja.
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const expected = EXTS_BY_TYPE[type];
  if (ext && expected && !expected.includes(ext)) {
    return `${label} kiterjesztése nem egyezik a kép típusával. Ellenőrizd a fájlt, és próbáld újra.`;
  }
  return null;
}

/**
 * Több kép ellenőrzése darabszám-korláttal. A jó fájlok mennek tovább,
 * a hibásakról tételes magyar üzenet készül (nem az egész feltöltés bukik).
 */
export function validateImageFiles<T extends UploadFileLike>(
  files: Iterable<T>,
  options: ImageUploadOptions = {},
): ImageUploadResult<T> {
  const maxCount = options.maxCount ?? 8;
  const existing = Math.max(0, options.existingCount ?? 0);
  const room = Math.max(0, maxCount - existing);
  const list = Array.from(files);
  const errors: string[] = [];
  const accepted: T[] = [];

  if (list.length > room) {
    errors.push(
      room === 0
        ? `Legfeljebb ${maxCount} kép tölthető fel, és már megvan a maximum.`
        : `Legfeljebb ${maxCount} kép tölthető fel összesen, most még ${room} fér el. A többi kimaradt.`,
    );
  }
  for (const file of list.slice(0, room)) {
    const error = validateImageFile(file, options);
    if (error) errors.push(error);
    else accepted.push(file);
  }
  return { accepted, errors };
}

export const DEFAULT_VIDEO_TYPES: readonly string[] = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/ogg',
];
export const VIDEO_ACCEPT = DEFAULT_VIDEO_TYPES.join(',');

/** Videó ellenőrzése (hirdetésvideó). Hibaüzenet vagy null. */
export function validateVideoFile(
  file: UploadFileLike,
  maxSizeBytes = 20 * MB,
): string | null {
  const label = file.name?.trim() ? `„${file.name.trim()}”` : 'A fájl';
  if (!file.size || file.size <= 0) return `${label} üres fájl, nem tölthető fel.`;
  if (!DEFAULT_VIDEO_TYPES.includes((file.type || '').toLowerCase())) {
    return `${label} nem támogatott videóformátum. Csak MP4, MOV, WebM vagy OGG videó tölthető fel.`;
  }
  if (file.size > maxSizeBytes) {
    return `${label} túl nagy (${formatMb(file.size)}). A videó legfeljebb ${formatMb(maxSizeBytes)} lehet.`;
  }
  return null;
}

export function videoExtension(file: UploadFileLike): string {
  const map: Record<string, string> = {
    'video/mp4': 'mp4',
    'video/quicktime': 'mov',
    'video/webm': 'webm',
    'video/ogg': 'ogv',
  };
  return map[file.type.toLowerCase()] ?? 'mp4';
}


export const VIDEO_MAX_BYTES = 20 * MB;
export const VIDEO_MAX_DURATION_SECONDS = 30;

/** Videóhossz metadata alapján; ha nem mérhető, világos hibával megáll. */
export async function validateVideoDuration(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.onloadedmetadata = () => resolve(video.duration);
      video.onerror = () => reject(new Error('metadata'));
      video.src = url;
    });
    if (!Number.isFinite(duration) || duration <= 0) {
      return 'A videó hossza nem mérhető ebben a böngészőben. Csak legfeljebb 30 másodperces MP4, MOV, WebM vagy OGG videó tölthető fel.';
    }
    if (duration > VIDEO_MAX_DURATION_SECONDS + 0.5) {
      return `A videó ${Math.ceil(duration)} másodperces. Legfeljebb 30 másodperces videó tölthető fel.`;
    }
    return null;
  } catch {
    return 'A videó hossza nem mérhető ebben a böngészőben. Csak legfeljebb 30 másodperces MP4, MOV, WebM vagy OGG videó tölthető fel.';
  } finally {
    URL.revokeObjectURL(url);
  }
}
