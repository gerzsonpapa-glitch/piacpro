export type AdminFeedbackSource = 'feedback' | 'bug_report';

export interface AdminFeedbackItem {
  source: AdminFeedbackSource;
  id: string;
  category: string;
  title: string;
  message: string;
  status: string;
  createdAt: string;
  senderId: string | null;
  senderName: string;
  page: string | null;
  votes?: number | null;
  mergedIntoId?: string | null;
}

export interface AdminFeedbackGroup {
  key: string;
  item: AdminFeedbackItem;
  items: AdminFeedbackItem[];
  count: number;
  firstAt: string;
  lastAt: string;
}

/**
 * Jelvénybe számító admin teendő: csak a még nem látott visszajelzés/hiba.
 * „Átnézve” (reviewed) = Láttam, „folyamatban/tervezve” = kézben van:
 * egyik sem tartja fent a jelvényt, így tételenként csökken a szám.
 */
export const OPEN_ADMIN_FEEDBACK_STATUSES = ['new', 'pending', 'open'] as const;

export function isBugFeedback(category: string | null | undefined, type?: string | null): boolean {
  return [category, type].some((v) => (v || '').toLowerCase() === 'bug');
}

/** Csak az új, még nem kezelt bejegyzés számít teendőnek a jelvényen. */
export function isPendingAdminFeedback(status: string | null | undefined): boolean {
  return (OPEN_ADMIN_FEEDBACK_STATUSES as readonly string[]).includes((status || '').toLowerCase());
}

export function canonicalAdminFeedbackStatus(status: string | null | undefined): string {
  const value = (status || '').toLowerCase();
  if (['new', 'pending', 'open'].includes(value)) return 'pending';
  if (['reviewed', 'reviewing', 'in_progress', 'planned'].includes(value)) return 'progress';
  if (['done', 'resolved'].includes(value)) return 'done';
  if (['rejected', 'closed', 'duplicate'].includes(value)) return 'closed';
  return value || 'pending';
}

export function adminFeedbackFirstName(
  fullName: string | null | undefined,
  username?: string | null,
): string {
  const clean = (fullName || '').trim().replace(/\s+/g, ' ');
  if (clean) {
    const parts = clean.split(' ');
    // Magyar névsorrend: Vörös Gergely -> Gergely.
    return parts.length > 1 ? parts[parts.length - 1] : parts[0];
  }
  return (username || '').trim() || 'Vendég';
}

export function normalizeAdminFeedbackText(value: string | null | undefined): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Azonos küldőtől érkező, azonos szövegű és azonos állapotú teszt- vagy
 * ismételt bejegyzéseket egy admin sorba csoportosít. Adatot nem töröl:
 * a csoport minden eredeti bejegyzést megőriz, állapotváltáskor mindegyik
 * ugyanazt az állapotot kapja.
 */
export function groupAdminFeedback(items: AdminFeedbackItem[]): AdminFeedbackGroup[] {
  const groups = new Map<string, AdminFeedbackItem[]>();
  for (const item of items) {
    const sender = item.senderId || normalizeAdminFeedbackText(item.senderName);
    const key = [
      canonicalAdminFeedbackStatus(item.status),
      sender,
      normalizeAdminFeedbackText(item.title),
      normalizeAdminFeedbackText(item.message),
    ].join('|');
    const existing = groups.get(key);
    if (existing) existing.push(item);
    else groups.set(key, [item]);
  }
  return [...groups.entries()]
    .map(([key, grouped]) => {
      const sorted = [...grouped].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
      return {
        key,
        item: sorted[0],
        items: sorted,
        count: sorted.length,
        firstAt: sorted[sorted.length - 1].createdAt,
        lastAt: sorted[0].createdAt,
      };
    })
    .sort((a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime());
}

export function pendingAdminFeedbackGroupCount(groups: AdminFeedbackGroup[]): number {
  return groups.filter((group) => isPendingAdminFeedback(group.item.status)).length;
}
