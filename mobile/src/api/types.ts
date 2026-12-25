/** Response shapes, mirrored from backend/app/api/v1/schemas.py. Only fields the app uses. */

export interface User {
  user_id: string;
  email: string;
  name: string;
}

export interface UploadResponse {
  job_id: string;
  message: string;
}

/** `status` stays a plain string: the backend adds statuses over time, and a new one must not break the app. */
export interface JobStatus {
  job_id: string;
  status: string;
  error: string | null;
}

/** One sentence. Times are in seconds. The backend keeps no timing for single words. */
export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
}

export interface Chapter {
  start: number;
  end: number;
  title: string;
  summary: string;
}

export interface JobDetails {
  job_id: string;
  filename: string;
  title: string | null;
  duration: number | null;
  status: string;
  error: string | null;
  failed_stage: string | null;
  transcript: TranscriptSegment[];
  chapters: Chapter[];
}

export interface JobSummary {
  job_id: string;
  title: string;
  status: string;
  duration: number;
  chapters_count: number;
  upload_time: string | null;
}

export interface JobList {
  jobs: JobSummary[];
}

export interface RetryResponse {
  status: string;
  message: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isUser(value: unknown): value is User {
  return (
    isRecord(value) &&
    typeof value.user_id === 'string' &&
    typeof value.email === 'string' &&
    typeof value.name === 'string'
  );
}

export function isUploadResponse(value: unknown): value is UploadResponse {
  return isRecord(value) && typeof value.job_id === 'string' && typeof value.message === 'string';
}

function isNullable(value: unknown, type: 'string' | 'number'): boolean {
  return value === null || typeof value === type;
}

export function isJobStatus(value: unknown): value is JobStatus {
  return (
    isRecord(value) &&
    typeof value.job_id === 'string' &&
    typeof value.status === 'string' &&
    isNullable(value.error, 'string')
  );
}

function hasTimes(value: Record<string, unknown>): boolean {
  return typeof value.start === 'number' && typeof value.end === 'number';
}

function isTranscriptSegment(value: unknown): value is TranscriptSegment {
  return isRecord(value) && hasTimes(value) && typeof value.text === 'string';
}

function isChapter(value: unknown): value is Chapter {
  return isRecord(value) && hasTimes(value) && typeof value.title === 'string' && typeof value.summary === 'string';
}

export function isJobDetails(value: unknown): value is JobDetails {
  return (
    isRecord(value) &&
    typeof value.job_id === 'string' &&
    typeof value.filename === 'string' &&
    isNullable(value.title, 'string') &&
    isNullable(value.duration, 'number') &&
    typeof value.status === 'string' &&
    isNullable(value.error, 'string') &&
    isNullable(value.failed_stage, 'string') &&
    Array.isArray(value.transcript) &&
    value.transcript.every(isTranscriptSegment) &&
    Array.isArray(value.chapters) &&
    value.chapters.every(isChapter)
  );
}

function isJobSummary(value: unknown): value is JobSummary {
  return (
    isRecord(value) &&
    typeof value.job_id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.status === 'string' &&
    typeof value.duration === 'number' &&
    typeof value.chapters_count === 'number' &&
    isNullable(value.upload_time, 'string')
  );
}

export function isJobList(value: unknown): value is JobList {
  return isRecord(value) && Array.isArray(value.jobs) && value.jobs.every(isJobSummary);
}

export function isRetryResponse(value: unknown): value is RetryResponse {
  return isRecord(value) && typeof value.status === 'string' && typeof value.message === 'string';
}
