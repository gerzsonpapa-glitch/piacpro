/** Hirdetésfeladás automatikus piszkozata.
 * Személyes elérhetőséget (telefon/e-mail) és kép-base64-et nem tárolunk:
 * csak a hirdetés szövege, beállításai és a már feltöltött képek URL-je.
 */
export interface ListingDraft {
  savedAt: string;
  listingType: string;
  title: string;
  description: string;
  price: string;
  categoryId: string;
  condition: string;
  locationCounty: string;
  locationCity: string;
  imageUrls: string[];
  videoUrl: string;
  negotiable: boolean;
  selectedDelivery: string[];
  aiShortText: string;
}

export const MAX_LISTING_IMAGES = 5;

const keyFor = (userId: string) => `piacpro-listing-draft:${userId}`;
const MAX_AGE_MS = 30 * 86400000;

export function draftHasContent(d: ListingDraft | null | undefined): boolean {
  if (!d) return false;
  return Boolean(d.title.trim() || d.description.trim() || d.price.trim()
    || d.imageUrls.length > 0 || d.aiShortText.trim());
}

export function saveLocalDraft(userId: string, draft: ListingDraft): void {
  try {
    if (!draftHasContent(draft)) return;
    localStorage.setItem(keyFor(userId), JSON.stringify(draft));
  } catch { /* tárhely megtelt / privát mód: a feladás ettől nem törik el */ }
}

export function loadLocalDraft(userId: string): ListingDraft | null {
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ListingDraft;
    if (!parsed.savedAt || Date.now() - new Date(parsed.savedAt).getTime() > MAX_AGE_MS) {
      clearLocalDraft(userId);
      return null;
    }
    return draftHasContent(parsed) ? parsed : null;
  } catch { return null; }
}

export function clearLocalDraft(userId: string): void {
  try { localStorage.removeItem(keyFor(userId)); } catch { /* nincs teendő */ }
}

/** Szerverpiszkozat hasznos terhe: elérhetőség nélkül. */
export function draftPayload(draft: ListingDraft): Record<string, unknown> {
  const { savedAt: _savedAt, ...rest } = draft;
  return { ...rest, imageUrls: draft.imageUrls.slice(0, MAX_LISTING_IMAGES) };
}

export function draftFromPayload(payload: unknown, updatedAt: string): ListingDraft | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Partial<ListingDraft>;
  const draft: ListingDraft = {
    savedAt: updatedAt,
    listingType: typeof p.listingType === 'string' ? p.listingType : 'regular',
    title: typeof p.title === 'string' ? p.title.slice(0, 100) : '',
    description: typeof p.description === 'string' ? p.description.slice(0, 5000) : '',
    price: typeof p.price === 'string' ? p.price : '',
    categoryId: typeof p.categoryId === 'string' ? p.categoryId : '',
    condition: typeof p.condition === 'string' ? p.condition : 'used',
    locationCounty: typeof p.locationCounty === 'string' ? p.locationCounty : '',
    locationCity: typeof p.locationCity === 'string' ? p.locationCity : '',
    imageUrls: Array.isArray(p.imageUrls) ? p.imageUrls.filter((u): u is string => typeof u === 'string').slice(0, MAX_LISTING_IMAGES) : [],
    videoUrl: typeof p.videoUrl === 'string' ? p.videoUrl : '',
    negotiable: p.negotiable === true,
    selectedDelivery: Array.isArray(p.selectedDelivery) ? p.selectedDelivery.filter((u): u is string => typeof u === 'string') : ['personal'],
    aiShortText: typeof p.aiShortText === 'string' ? p.aiShortText.slice(0, 300) : '',
  };
  return draftHasContent(draft) ? draft : null;
}
