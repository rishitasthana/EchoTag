/** Everything that reads or changes one finished recording. */
import { authHeaders, endpoint, request, SLOW_TIMEOUT_MS, type ApiCredentials } from './client';
import { downloadFile } from './files';
import { array, boolean, isRecord, number, object, optional, string, type Infer } from './schema';
import {
  isActionItem,
  isChapters,
  isLensOutput,
  isOk,
  isSpeakerDetection,
  type ActionItem,
  type LensOutput,
  type SpeakerDetection,
  type TranscriptSegment,
} from './types';

export const LENSES = [
  { value: 'overview', label: 'Overview', icon: 'overview' },
  { value: 'study', label: 'Study', icon: 'study' },
  { value: 'meeting', label: 'Meeting', icon: 'meeting' },
  { value: 'podcast', label: 'Podcast', icon: 'podcast' },
] as const;
export type Lens = (typeof LENSES)[number]['value'];

export function toLens(value: string): Lens {
  return LENSES.find((lens) => lens.value === value)?.value ?? 'overview';
}

function jobPath(jobId: string, rest = ''): string {
  return `/jobs/${encodeURIComponent(jobId)}${rest}`;
}

export async function deleteJob(credentials: ApiCredentials, jobId: string): Promise<void> {
  await request(credentials, jobPath(jobId), { method: 'DELETE', isValid: isOk });
}

export async function renameJob(credentials: ApiCredentials, jobId: string, title: string): Promise<void> {
  await request(credentials, jobPath(jobId, '/title'), { method: 'PUT', body: { title }, isValid: isOk });
}

export async function savePosition(credentials: ApiCredentials, jobId: string, position: number): Promise<void> {
  await request(credentials, jobPath(jobId, '/progress'), { method: 'PUT', body: { position }, isValid: isOk });
}

export async function setActionItemDone(
  credentials: ApiCredentials,
  jobId: string,
  index: number,
  done: boolean,
): Promise<ActionItem[]> {
  const isValid = object({ action_items: array(isActionItem) });
  const response = await request(credentials, jobPath(jobId, `/action-items/${index}`), {
    method: 'PUT',
    body: { done },
    isValid,
  });
  return response.action_items;
}

// Sharing

export async function shareJob(credentials: ApiCredentials, jobId: string): Promise<string> {
  const isValid = object({ share_token: string });
  return (await request(credentials, jobPath(jobId, '/share'), { method: 'POST', isValid })).share_token;
}

export async function stopSharing(credentials: ApiCredentials, jobId: string): Promise<void> {
  await request(credentials, jobPath(jobId, '/share'), { method: 'DELETE', isValid: isOk });
}

// Lenses and summaries

export async function setLens(credentials: ApiCredentials, jobId: string, lens: Lens): Promise<void> {
  await request(credentials, jobPath(jobId, '/lens'), { method: 'PUT', body: { lens }, isValid: isOk });
}

export function generateLens(credentials: ApiCredentials, jobId: string, lens: Lens): Promise<LensOutput> {
  return request(credentials, jobPath(jobId, `/lens/${lens}/generate`), {
    method: 'POST',
    isValid: isLensOutput,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

export const SUMMARY_LENGTHS = [
  { value: 'tldr', label: 'Short' },
  { value: 'bullets', label: 'Bullets' },
  { value: 'detailed', label: 'Detailed' },
] as const;
export type SummaryLength = (typeof SUMMARY_LENGTHS)[number]['value'];

const isSummary = object({ summary: string, bullets: array(string), translated: boolean });
export type Summary = Infer<typeof isSummary>;

export function getSummary(
  credentials: ApiCredentials,
  jobId: string,
  length: SummaryLength,
  lang: string,
  signal: AbortSignal,
): Promise<Summary> {
  return request(credentials, jobPath(jobId, `/summary?length=${length}&lang=${encodeURIComponent(lang)}`), {
    isValid: isSummary,
    signal,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

// Questions

const isAnswer = object({
  answer: string,
  confidence: number,
  citations: array(object({ start: number, time_formatted: string, speaker: optional(string), snippet: string })),
});
export type Answer = Infer<typeof isAnswer>;

export function askQuestion(
  credentials: ApiCredentials,
  jobId: string,
  question: string,
  speaker: string | null,
): Promise<Answer> {
  return request(credentials, jobPath(jobId, '/ask'), {
    method: 'POST',
    body: { question, speaker },
    isValid: isAnswer,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

// Speakers by voice

export async function detectSpeakers(credentials: ApiCredentials, jobId: string): Promise<void> {
  await request(credentials, jobPath(jobId, '/speakers/detect'), { method: 'POST', body: {}, isValid: isRecord });
}

export function getSpeakerDetection(credentials: ApiCredentials, jobId: string, signal: AbortSignal): Promise<SpeakerDetection> {
  return request(credentials, jobPath(jobId, '/speakers/detect'), { isValid: isSpeakerDetection, signal });
}

// Editing

export type ChapterEdit =
  | { action: 'rename'; chapter_id: string; title: string }
  | { action: 'merge_next'; chapter_id: string }
  | { action: 'split'; chapter_id: string; sentence_index: number };

const isChapterEditResult = object({ chapters: isChapters, lens_outputs: isRecord, density_series: isRecord });
export type ChapterEditResult = Infer<typeof isChapterEditResult>;

/** Merging and splitting also write new summaries, which takes the server a while. */
export function editChapters(credentials: ApiCredentials, jobId: string, edit: ChapterEdit): Promise<ChapterEditResult> {
  return request(credentials, jobPath(jobId, '/chapters'), {
    method: 'PUT',
    body: { ...edit },
    isValid: isChapterEditResult,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

/** The server replaces the whole transcript, so always send every sentence. */
export async function saveTranscript(
  credentials: ApiCredentials,
  jobId: string,
  transcript: TranscriptSegment[],
): Promise<void> {
  const body = { transcript: transcript.map(({ start, end, text, speaker }) => ({ start, end, text, speaker })) };
  await request(credentials, jobPath(jobId, '/transcript'), { method: 'PUT', body, isValid: isOk });
}

export async function renameSpeaker(
  credentials: ApiCredentials,
  jobId: string,
  oldName: string,
  newName: string,
): Promise<void> {
  await request(credentials, jobPath(jobId, '/speakers'), {
    method: 'PUT',
    body: { old_speaker: oldName, new_speaker: newName },
    isValid: isOk,
  });
}

// Related chapters

const isRelatedChapters = object({
  related: array(
    object({
      job_id: string,
      recording_title: string,
      chapter_id: string,
      chapter_title: string,
      timestamp: number,
      time_formatted: string,
      score: number,
    }),
  ),
});
export type RelatedChapter = Infer<typeof isRelatedChapters>['related'][number];

export async function getRelatedChapters(
  credentials: ApiCredentials,
  jobId: string,
  chapterId: string,
): Promise<RelatedChapter[]> {
  const path = jobPath(jobId, `/chapters/${encodeURIComponent(chapterId)}/related`);
  return (await request(credentials, path, { isValid: isRelatedChapters, timeoutMs: SLOW_TIMEOUT_MS })).related;
}

export function thumbnailSource({ baseUrl, apiKey }: ApiCredentials, jobId: string, chapterId: string) {
  const path = jobPath(jobId, `/chapters/${encodeURIComponent(chapterId)}/thumbnail`);
  return { uri: endpoint(baseUrl, path), headers: authHeaders(apiKey) };
}

// Files and other apps

/** The server's limit, MAX_CLIP_DURATION_S in backend/app/core/config.py. */
export const MAX_CLIP_SECONDS = 600;

export function downloadClip(
  credentials: ApiCredentials,
  jobId: string,
  clip: { start: number; end: number; format: 'audio' | 'video' },
): Promise<string> {
  const extension = clip.format === 'video' ? 'mp4' : 'mp3';
  const fileName = `clip-${Math.floor(clip.start)}s-${Math.floor(clip.end)}s.${extension}`;
  return downloadFile(credentials, jobPath(jobId, '/clips'), { fileName, body: { ...clip } });
}

export const PROVIDERS = ['email', 'slack', 'notion'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const isProviderResult = object({ status: string, detail: optional(string) });

export async function sendToProvider(credentials: ApiCredentials, jobId: string, provider: Provider): Promise<string> {
  const result = await request(credentials, jobPath(jobId, `/integrations/${provider}`), {
    method: 'POST',
    isValid: isProviderResult,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
  return result.detail ?? 'Sent.';
}
