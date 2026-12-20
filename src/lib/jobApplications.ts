export type JobApplicationStatus = 'applied' | 'viewed' | 'replied' | 'accepted' | 'rejected' | 'withdrawn';

export interface JobStats {
  applications_count?: number | null;
  successful_applicants_count?: number | null;
  job_rating_avg?: number | null;
  job_rating_count?: number | null;
}

export function jobSuccessLabel(job: JobStats): string | null {
  const n = job.successful_applicants_count ?? 0;
  if (!n || n < 1) return null;
  return n === 1 ? '1 embernek már sikerült' : `${n} embernek már sikerült`;
}

export function jobRatingLabel(job: JobStats): string | null {
  const count = job.job_rating_count ?? 0;
  const avg = job.job_rating_avg ?? 0;
  if (!count || count < 1 || !avg) return null;
  return `${Number(avg).toFixed(1).replace('.', ',')} (${count} elfogadott értékelés)`;
}

export function canReviewJob(applicationStatus: JobApplicationStatus | null | undefined, isOwnJob: boolean): boolean {
  if (isOwnJob || !applicationStatus) return false;
  return applicationStatus !== 'withdrawn';
}

/** Az átlagba csak elfogadott jelentkező értékelése számít igazán. */
export function reviewCountsInAverage(applicationStatus: JobApplicationStatus | null | undefined): boolean {
  return applicationStatus === 'accepted';
}

export const JOB_APPLICATION_STATUS_LABEL: Record<JobApplicationStatus, string> = {
  applied: 'Jelentkezés elküldve',
  viewed: 'A munkaadó megnézte',
  replied: 'A munkaadó válaszolt',
  accepted: 'Elfogadva – sikerült!',
  rejected: 'Nem téged választottak',
  withdrawn: 'Visszavonva',
};

export const JOB_SHIFT_OPTIONS = [
  { value: '', label: 'Nincs megadva' },
  { value: 'egy', label: 'Egy műszak' },
  { value: 'ketto', label: 'Két műszak' },
  { value: 'harom', label: 'Három műszak' },
  { value: 'ejszakai', label: 'Éjszakai műszak' },
  { value: 'hetvegi', label: 'Hétvégi munka' },
  { value: 'rugalmas', label: 'Rugalmas / beosztás szerint' },
] as const;

// DB értékkészlet (jobs_shift_check): egy/ketto/harom/ejszakai/hetvegi/
// rugalmas. A korábbi frontend egy_muszak/ket_muszak/harom_muszak értékei
// check-hibát adtak létrehozáskor és sosem találtak szűrőként; régi URL /
// piszkozat értékét ide normalizáljuk, hogy szerkesztéskor is jó menjen.
const LEGACY_JOB_SHIFT: Record<string, string> = {
  egy_muszak: 'egy', ket_muszak: 'ketto', harom_muszak: 'harom',
};

export function normalizeJobShift(shift?: string | null): string {
  if (!shift) return '';
  const value = LEGACY_JOB_SHIFT[shift] ?? shift;
  return JOB_SHIFT_OPTIONS.some((o) => o.value === value) ? value : '';
}

export function jobShiftLabel(shift?: string | null): string | null {
  const value = normalizeJobShift(shift);
  if (!value) return shift || null;
  return JOB_SHIFT_OPTIONS.find((o) => o.value === value)?.label ?? shift ?? null;
}

const SUSPICIOUS_JOB_PATTERNS: Array<[RegExp, string]> = [
  [/el[őo]refizet|el[őo]re\s+(utal|fizet)|regisztr[aá]ci[oó]s\s+d[ií]j|kauci[oó]t?\s+el[őo]re|befizet[eé]s\s+sz[uü]ks[eé]ges/i, 'előrefizetést kér'],
  [/kripto|crypto|bitcoin|aj[aá]nd[eé]kk[aá]rtya|gift\s*card/i, 'kriptót vagy ajándékkártyát említ'],
  [/csak\s+(telegram|whatsapp)|telegramon\s+[ií]rj|whatsappen\s+[ií]rj/i, 'csak külső üzenetküldőre terel'],
  [/garant[aá]lt\s+(napi\s+)?(bev[eé]tel|kereset)|munka\s+n[eé]lk[uü]l\s+keress/i, 'garantált keresetet ígér'],
];

/** Csaló állás jelzése kliensen is, amíg a szerveroldali szűrő élesedik. */
export function suspiciousJobReasons(text: string): string[] {
  const reasons: string[] = [];
  for (const [pattern, reason] of SUSPICIOUS_JOB_PATTERNS) {
    if (pattern.test(text || '')) reasons.push(reason);
  }
  return reasons;
}

export function jobExpiryLabel(expiresAt?: string | null, now = Date.now()): string {
  if (!expiresAt || Number.isNaN(Date.parse(expiresAt))) return 'Lejárat nincs megadva';
  const days = Math.ceil((Date.parse(expiresAt) - now) / 86400000);
  if (days < 0) return 'Lejárt';
  if (days === 0) return 'Ma lejár';
  if (days === 1) return 'Holnap lejár';
  return `${days} nap múlva lejár`;
}

export const JOB_EXPIRY_DAYS = 30;
export function jobExpiryFromNow(now = Date.now()): string {
  return new Date(now + JOB_EXPIRY_DAYS * 86400000).toISOString();
}

/**
 * Jelentkezés állapotátmenetei (DB guarddal egyezően):
 * a munkaadó döntése újrajelentkezéssel nem törölhető, elfogadott
 * jelentkezés zárolt, csak visszavont indítható újra.
 */
export function canEmployerTransition(
  from: JobApplicationStatus,
  to: JobApplicationStatus,
): boolean {
  if (from === to) return true;
  switch (from) {
    case 'applied': return ['viewed', 'replied', 'accepted', 'rejected'].includes(to);
    case 'viewed': return ['replied', 'accepted', 'rejected'].includes(to);
    case 'replied': return ['accepted', 'rejected'].includes(to);
    case 'rejected': return to === 'accepted';
    default: return false; // accepted / withdrawn zárolt a munkaadónak
  }
}

export function canApplicantTransition(
  from: JobApplicationStatus,
  to: JobApplicationStatus,
): boolean {
  if (from === 'accepted') return to === 'accepted';
  if (to === 'withdrawn') return true;
  if (from === 'withdrawn') return to === 'applied';
  return from === to && from === 'applied';
}
