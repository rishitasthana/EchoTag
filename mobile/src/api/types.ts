/** Response shapes, mirrored from backend/app/api/v1/schemas.py. Only fields the app uses. */
import { array, boolean, isRecord, nullable, number, object, optional, string, type Guard, type Infer } from './schema';

/** For requests where success is all that matters. */
export const isOk: Guard<Record<string, unknown>> = isRecord;

export const isUser = object({ user_id: string, email: string, name: string });
export type User = Infer<typeof isUser>;

export const isUploadResponse = object({ job_id: string, message: string });
export type UploadResponse = Infer<typeof isUploadResponse>;

/** `status` stays a plain string: the backend adds statuses over time, and a new one must not break the app. */
export const isJobStatus = object({
  job_id: string,
  status: string,
  error: nullable(string),
  progress: optional(number),
});
export type JobStatus = Omit<Infer<typeof isJobStatus>, 'progress'> & {
  /** Share of the recording transcribed so far, from 0 to 1. Only sent while transcribing. */
  progress?: number | null;
};

/** One sentence. Times are in seconds. The backend keeps no timing for single words. */
export const isTranscriptSegment = object({ start: number, end: number, text: string, speaker: optional(string) });
export type TranscriptSegment = Infer<typeof isTranscriptSegment>;

const isChapter = object({
  chapter_id: optional(string),
  start: number,
  end: number,
  title: string,
  summary: string,
  sentence_indices: optional(array(number)),
  entities: optional(array(object({ type: string, value: string }))),
});
export type Chapter = Infer<typeof isChapter>;
export const isChapters = array(isChapter);

/** Older recordings call the text `text`, newer ones `task`. */
export const isActionItem = object({
  task: optional(string),
  text: optional(string),
  owner: optional(string),
  completed: optional(boolean),
});
export type ActionItem = Infer<typeof isActionItem>;

/** One part of the recording and how much is said in it, from 0 to 100. */
const isDensityWindow = object({ start: number, end: number, score: number });
export const isDensitySeries = object({ windows: optional(array(isDensityWindow)), peak: optional(isDensityWindow) });

/** How the speech sounds, from -1 (negative) to 1 (positive). */
/** How much personal information was hidden, when the redacted version was asked for. */
export const isRedaction = object({ counts: object({ email: number, phone: number, person: number }) });

export const isSentimentTimeline = object({
  timeline: optional(array(object({ start: number, avg_score: number, label: string }))),
  per_speaker: optional(array(object({ speaker: string, avg_score: number, label: string }))),
});

/** A lens is one way of looking at a recording. `items` differs per lens, so each view checks its own (see lenses.ts). */
export const isLensOutput = object({ generated_by: string, stale: optional(boolean), items: isRecord });
export type LensOutput = Infer<typeof isLensOutput>;

/** The work of telling speakers apart by voice. `status` is idle, running, done or failed. */
export const isSpeakerDetection = object({ status: string, progress: optional(number), error: optional(string) });
export type SpeakerDetection = Infer<typeof isSpeakerDetection>;

export const isJobDetails = object({
  job_id: string,
  filename: string,
  title: nullable(string),
  summary: nullable(string),
  duration: nullable(number),
  status: string,
  error: nullable(string),
  failed_stage: nullable(string),
  media_type: nullable(string),
  language: nullable(string),
  diarization_notice: nullable(string),
  playback_position: number,
  share_token: nullable(string),
  transcript: array(isTranscriptSegment),
  chapters: isChapters,
  action_items: array(isActionItem),
  lens: string,
  suggested_lens: string,
  // The backend stores these three as free-form data. Their own screens check them, so a surprise in
  // one never stops the recording from opening.
  lens_outputs: isRecord,
  vocabulary_used: array(string),
  density_series: isRecord,
  sentiment_timeline: isRecord,
  filler_timestamps: array(number),
  dead_air_timestamps: array(object({ start: number, end: number })),
  pii_redaction: optional(isRecord),
  // Missing on servers from before workspaces, where every recording is the user's own.
  access_role: optional(string),
  workspace_ids: optional(array(string)),
  speaker_detection: optional(isSpeakerDetection),
});
export type JobDetails = Infer<typeof isJobDetails>;

const isJobSummary = object({
  job_id: string,
  filename: string,
  title: string,
  summary: nullable(string),
  media_type: nullable(string),
  language: nullable(string),
  error: nullable(string),
  category: nullable(string),
  tags: array(string),
  lens: string,
  playback_position: number,
  status: string,
  duration: number,
  chapters_count: number,
  upload_time: nullable(string),
});
export type JobSummary = Infer<typeof isJobSummary>;

export const isJobList = object({ jobs: array(isJobSummary) });

export const isRetryResponse = object({ status: string, message: string });
export type RetryResponse = Infer<typeof isRetryResponse>;
