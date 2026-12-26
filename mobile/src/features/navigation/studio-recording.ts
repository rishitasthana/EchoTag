import type { JobSummary } from '@/api/types';

/**
 * The recording the Studio button opens: the last one opened while it still exists, otherwise the newest finished
 * one, otherwise the newest one still processing. `jobs` is newest first.
 */
export function pickStudioRecording(jobs: JobSummary[], lastId: string | undefined): JobSummary | undefined {
  const usable = jobs.filter((job) => job.status !== 'failed');
  return usable.find((job) => job.job_id === lastId) ?? usable.find((job) => job.status === 'done') ?? usable[0];
}
