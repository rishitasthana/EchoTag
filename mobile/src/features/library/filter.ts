import { LENSES, type Lens } from '@/api/recording';
import type { JobSummary } from '@/api/types';

/** The same lengths as the web app, in seconds. */
export const LENGTHS = [
  { value: 'any', label: 'Any length', min: 0, max: Infinity },
  { value: 'short', label: 'Under 15 min', min: 0, max: 900 },
  { value: 'medium', label: '15 to 45 min', min: 900, max: 2700 },
  { value: 'long', label: 'Over 45 min', min: 2700, max: Infinity },
] as const;

export const LENS_FILTERS = [{ value: 'any', label: 'Any lens' }, ...LENSES] as const;

export interface LibraryFilter {
  lens: Lens | 'any';
  length: (typeof LENGTHS)[number]['value'];
  /** A category or tag, or null for all of them. */
  topic: string | null;
}

export const NO_FILTER: LibraryFilter = { lens: 'any', length: 'any', topic: null };

export function countActive({ lens, length, topic }: LibraryFilter): number {
  return Number(lens !== 'any') + Number(length !== 'any') + Number(topic !== null);
}

function topicsOf(job: JobSummary): string[] {
  return [job.category, ...job.tags].flatMap((topic) => (topic?.trim() ? [topic.trim()] : []));
}

/** Every topic in the library once, ignoring upper and lower case, in alphabetical order. */
export function listTopics(jobs: readonly JobSummary[]): string[] {
  const byKey = new Map(jobs.flatMap(topicsOf).map((topic) => [topic.toLowerCase(), topic]));
  return [...byKey.values()].sort((a, b) => a.localeCompare(b));
}

export function filterJobs(jobs: readonly JobSummary[], { lens, length, topic }: LibraryFilter): JobSummary[] {
  const { min, max } = LENGTHS.find((option) => option.value === length) ?? LENGTHS[0];
  return jobs.filter(
    (job) =>
      (lens === 'any' || job.lens === lens) &&
      job.duration >= min &&
      job.duration <= max &&
      (topic === null || topicsOf(job).some((own) => own.toLowerCase() === topic.toLowerCase())),
  );
}

/** Recordings the user started listening to and hasn't finished. Uses the same limits as the web app. */
export function listUnfinished(jobs: readonly JobSummary[]): JobSummary[] {
  return jobs.filter(
    ({ status, playback_position: position, duration }) =>
      status === 'done' && position > 5 && (duration === 0 || position < duration - 2),
  );
}
