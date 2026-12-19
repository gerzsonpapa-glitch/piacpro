/** Álláskereső profil segédfüggvények: készségek, adatvédelem, kezdés. */

export const SEEKER_SKILL_OPTIONS = [
  'Targoncavezető', 'Raktáros', 'Jogosítvány (B)', 'Saját autó',
  'Angol nyelv', 'Német nyelv', 'Számítógépes ismeret', 'Pénztárgép',
  'Hegesztés', 'Villanyszerelés', 'Vízvezeték-szerelés', 'Asztalosmunka',
  'Festés', 'Burkolás', 'Főzés', 'Takarítás', 'Gondozás', 'Értékesítés',
] as const;

export function parseTagList(value: string, maxItems = 12, maxLength = 60): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value.split(/[,\n;]/)) {
    const tag = raw.replace(/\s+/g, ' ').trim().slice(0, maxLength);
    const key = tag.toLocaleLowerCase('hu-HU');
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= maxItems) break;
  }
  return tags;
}

export function mergeTags(...lists: Array<string[] | null | undefined>): string[] {
  return parseTagList(lists.flatMap((list) => list || []).join(','), 20);
}

/** Nyilvánosan csak keresztnév: magyar névsorrendben az utolsó tag. */
export function seekerFirstName(fullName?: string | null): string {
  const parts = (fullName || '').trim().split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : 'Álláskereső';
}

/** Nyilvánosan csak település, megye/pontos cím nélkül. */
export function seekerSettlement(location?: string | null): string {
  return (location || '').split(',')[0]?.trim() || '';
}

export function seekerAvailabilityLabel(
  immediate?: boolean | null,
  availableFrom?: string | null,
): string | null {
  if (immediate) return 'Azonnal tud kezdeni';
  if (!availableFrom) return null;
  const date = new Date(`${availableFrom}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return `Kezdés: ${date.toLocaleDateString('hu-HU')}`;
}

export function seekerExpiryReminderDue(
  expiresAt?: string | null,
  now = Date.now(),
): boolean {
  if (!expiresAt) return false;
  const expiry = Date.parse(expiresAt);
  return Number.isFinite(expiry) && expiry > now && expiry - now <= 3 * 86400000;
}

export function seekerSkillBadges(ad: {
  skill_tags?: string[] | null;
  languages?: string[] | null;
  certificates?: string[] | null;
  has_driving_licence?: boolean | null;
  has_own_car?: boolean | null;
}): string[] {
  return mergeTags(
    ad.skill_tags,
    ad.has_driving_licence ? ['Jogosítvány'] : [],
    ad.has_own_car ? ['Saját autó'] : [],
    (ad.languages || []).map((language) => `${language} nyelv`),
    (ad.certificates || []).map((certificate) => `Bizonyítvány: ${certificate}`),
  );
}
