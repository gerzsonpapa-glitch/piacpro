// Admin napi összefoglaló és növekedési grafikon segédfüggvényei.
// Tiszta függvények, valós created_at adatokból számolnak.

export interface DayBucket {
  label: string;
  users: number;
  listings: number;
}

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** Ma és tegnap kezdete helyi időben, ISO formában lekérdezéshez. */
export function todayYesterdayBounds(now = new Date()): { todayStart: string; yesterdayStart: string } {
  const today = startOfDay(now);
  const yesterday = new Date(today.getTime() - 24 * 3600 * 1000);
  return { todayStart: today.toISOString(), yesterdayStart: yesterday.toISOString() };
}

/** Tegnaphoz viszonyított jelzés, például „+3 tegnaphoz képest”. */
export function deltaLabel(today: number | null, yesterday: number | null): string {
  if (today === null || yesterday === null) return 'nincs adat';
  const diff = today - yesterday;
  if (diff === 0) return 'ugyanannyi, mint tegnap';
  return diff > 0 ? `+${diff} tegnaphoz képest` : `${diff} tegnaphoz képest`;
}

/**
 * Növekedési sorozat: napi bontásban az utolsó `days` nap,
 * heti bontásban az utolsó 8 hét. Üres időszak 0 értékkel szerepel.
 */
export function growthSeries(
  userDates: string[],
  listingDates: string[],
  mode: 'daily' | 'weekly',
  now = new Date(),
): DayBucket[] {
  const buckets: DayBucket[] = [];
  if (mode === 'daily') {
    for (let i = 13; i >= 0; i -= 1) {
      const day = startOfDay(new Date(now.getTime() - i * 24 * 3600 * 1000));
      const next = day.getTime() + 24 * 3600 * 1000;
      const inDay = (iso: string) => {
        const t = new Date(iso).getTime();
        return t >= day.getTime() && t < next;
      };
      buckets.push({
        label: day.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' }),
        users: userDates.filter(inDay).length,
        listings: listingDates.filter(inDay).length,
      });
    }
  } else {
    for (let i = 7; i >= 0; i -= 1) {
      const weekStart = startOfDay(new Date(now.getTime() - (i * 7 + 6) * 24 * 3600 * 1000));
      const next = weekStart.getTime() + 7 * 24 * 3600 * 1000;
      const inWeek = (iso: string) => {
        const t = new Date(iso).getTime();
        return t >= weekStart.getTime() && t < next;
      };
      buckets.push({
        label: weekStart.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' }),
        users: userDates.filter(inWeek).length,
        listings: listingDates.filter(inWeek).length,
      });
    }
  }
  return buckets;
}

/** Kijelölés kapcsolása tömeges művelethez (új halmazt ad vissza). */
export function toggleSelection(selected: Set<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  listing_approved: 'Hirdetés jóváhagyva',
  listing_rejected: 'Hirdetés elutasítva',
  listing_hidden: 'Hirdetés elrejtve',
  listing_deleted: 'Hirdetés törölve',
  job_approved: 'Állás jóváhagyva',
  job_rejected: 'Állás elutasítva',
  job_deleted: 'Állás törölve',
  seeker_approved: 'Álláskereső jóváhagyva',
  seeker_rejected: 'Álláskereső elutasítva',
  seeker_deleted: 'Álláskereső törölve',
  report_resolved: 'Bejelentés lezárva',
  report_dismissed: 'Bejelentés elutasítva',
  producer_approved: 'Termelői kérelem jóváhagyva',
  producer_rejected: 'Termelői kérelem elutasítva',
  business_approved: 'Vállalkozói kérelem jóváhagyva',
  business_rejected: 'Vállalkozói kérelem elutasítva',
  user_banned: 'Felhasználó letiltva',
  user_unbanned: 'Tiltás feloldva',
  role_changed: 'Szerepkör módosítva',
  bug_report_status: 'Hibajelentés állapota módosítva',
  bug_report_deleted: 'Hibajelentés törölve',
  feedback_status: 'Visszajelzés/ötlet állapota módosítva',
  feedback_deleted: 'Visszajelzés/ötlet törölve',
  site_errors_resolved: 'Oldalhibák megoldva',
};
