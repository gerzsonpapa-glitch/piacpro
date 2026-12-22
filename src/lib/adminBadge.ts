// Admin fejléc-jelvény: minden, amit a tulajdonosnak azonnal látnia kell,
// egyetlen összesített számban, bontással. Csak valós számlálókból áll össze:
// mai új regisztráció (fejlődés) + függő teendők + mai hibák.
export interface AdminBadgeSummary {
  todayRegistrations: number;
  pendingProducerApps: number;
  pendingBusinessApps: number;
  openReports: number;
  pendingModeration: number;
  pendingFeedback: number;
  todayAuthFailures: number;
  todaySiteErrors: number;
}

export const EMPTY_ADMIN_BADGE: AdminBadgeSummary = {
  todayRegistrations: 0,
  pendingProducerApps: 0,
  pendingBusinessApps: 0,
  openReports: 0,
  pendingModeration: 0,
  pendingFeedback: 0,
  todayAuthFailures: 0,
  todaySiteErrors: 0,
};

/** Nyitott bejelentés: élő státuszok (new/in_progress) és a régebbi pending. */
export const OPEN_REPORT_STATUSES = ['pending', 'new', 'in_progress'] as const;

export function isOpenReportStatus(status: string | null | undefined): boolean {
  return (OPEN_REPORT_STATUSES as readonly string[]).includes((status || '').toLowerCase());
}

export function adminBadgeTotal(summary: AdminBadgeSummary): number {
  return Object.values(summary).reduce((sum, value) => sum + Math.max(0, value || 0), 0);
}

/** Emberi bontás a jelvényhez (aria-label/title): csak a nem nulla tételek. */
export function adminBadgeBreakdown(summary: AdminBadgeSummary): string[] {
  const parts: string[] = [];
  if (summary.todayRegistrations > 0) parts.push(`${summary.todayRegistrations} új regisztráció ma`);
  if (summary.pendingProducerApps > 0) parts.push(`${summary.pendingProducerApps} termelői kérelem vár`);
  if (summary.pendingBusinessApps > 0) parts.push(`${summary.pendingBusinessApps} vállalkozói kérelem vár`);
  if (summary.openReports > 0) parts.push(`${summary.openReports} nyitott bejelentés`);
  if (summary.pendingModeration > 0) parts.push(`${summary.pendingModeration} moderálásra vár`);
  if (summary.pendingFeedback > 0) parts.push(`${summary.pendingFeedback} hiba/visszajelzés vár`);
  if (summary.todayAuthFailures > 0) parts.push(`${summary.todayAuthFailures} regisztrációs hiba ma`);
  if (summary.todaySiteErrors > 0) parts.push(`${summary.todaySiteErrors} oldalhiba ma`);
  return parts;
}
