import { LENSES, type Lens } from '@/api/recording';
import type { JobSummary } from '@/api/types';

/** The same lengths as the web app, in seconds. */
export const LENGTHS = [
  { value: 'any', label: 'Any length', min: 0, max: Infinity },
  { value: 'short', label: 'Under 15 min', min: 0, max: 900 },
  { value: 'medium', label: '15 to 45 min', min: 900, max: 2700 },
  { value: 'long', label: 'Over 45 min', min: 2700, max: Infinity },
] as const;

export const LENS_FILTERS = [{ value: 'any', label: 'All', icon: 'lens' }, ...LENSES] as const;

/** The choice for no topic. Not a possible topic, because topics are trimmed. */
const ALL_TOPICS = ' ';

export interface LibraryFilter {
  lens: Lens | 'any';
  length: (typeof LENGTHS)[number]['value'];
  /** A category or tag, or null for all of them. */
  topic: string | null;
}

export const NO_FILTER: LibraryFilter = { lens: 'any', length: 'any', topic: null };

export const isFiltering = ({ lens, length, topic }: LibraryFilter) => lens !== 'any' || length !== 'any' || topic !== null;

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

/** The lens pills, with how many recordings each one has. Leaves out lenses nothing uses. */
export function lensOptions(jobs: readonly JobSummary[]) {
  return LENS_FILTERS.map((option) => ({
    ...option,
    count: filterJobs(jobs, { ...NO_FILTER, lens: option.value }).length,
  })).filter(({ value, count }) => value === 'any' || count > 0);
}

/** The topic pills, with how many recordings each one has. */
export function topicOptions(jobs: readonly JobSummary[]) {
  return [
    { value: ALL_TOPICS, label: 'All topics', count: jobs.length },
    ...listTopics(jobs).map((topic) => ({
      value: topic,
      label: topic,
      count: filterJobs(jobs, { ...NO_FILTER, topic }).length,
    })),
  ];
}

export const topicToOption = (topic: string | null) => topic ?? ALL_TOPICS;
export const optionToTopic = (value: string) => (value === ALL_TOPICS ? null : value);

/** Recordings the user started listening to and hasn't finished. Uses the same limits as the web app. */
export function listUnfinished(jobs: readonly JobSummary[]): JobSummary[] {
  return jobs.filter(
    ({ status, playback_position: position, duration }) =>
      status === 'done' && position > 5 && (duration === 0 || position < duration - 2),
  );
}
