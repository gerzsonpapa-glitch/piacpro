export type JobApplicationStatus = 'applied' | 'accepted' | 'rejected' | 'withdrawn';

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
  return `${Number(avg).toFixed(1).replace('.', ',')} (${count} értékelés)`;
}

export function canReviewJob(applicationStatus: JobApplicationStatus | null | undefined, isOwnJob: boolean): boolean {
  if (isOwnJob || !applicationStatus) return false;
  return applicationStatus === 'applied' || applicationStatus === 'accepted' || applicationStatus === 'rejected';
}

export const JOB_APPLICATION_STATUS_LABEL: Record<JobApplicationStatus, string> = {
  applied: 'Jelentkezés elküldve',
  accepted: 'Elfogadva – sikerült!',
  rejected: 'Nem téged választottak',
  withdrawn: 'Visszavonva',
};
