import { authHeaders, endpoint, getMe, request, SLOW_TIMEOUT_MS, type ApiCredentials } from './client';
import {
  isJobDetails,
  isJobList,
  isJobStatus,
  isRetryResponse,
  type JobDetails,
  type JobStatus,
  type JobSummary,
  type RetryResponse,
} from './types';

/** The endpoint has a limit but no paging, so this is the most the library can show. */
export const MAX_LISTED_JOBS = 100;

function jobPath(prefix: string, jobId: string): string {
  return `${prefix}/${encodeURIComponent(jobId)}`;
}

export function getJobStatus(credentials: ApiCredentials, jobId: string, signal?: AbortSignal): Promise<JobStatus> {
  return request(credentials, jobPath('/status', jobId), { isValid: isJobStatus, signal });
}

/** Returns the full transcript too, so call it once per job rather than polling it. */
export function getJobDetails(credentials: ApiCredentials, jobId: string, signal?: AbortSignal): Promise<JobDetails> {
  return request(credentials, jobPath('/results', jobId), { isValid: isJobDetails, signal });
}

/** The same recording with email addresses, phone numbers and names hidden. The stored copy isn't changed. */
export function getRedactedDetails(credentials: ApiCredentials, jobId: string): Promise<JobDetails> {
  return request(credentials, `${jobPath('/results', jobId)}?redact=true`, { isValid: isJobDetails, timeoutMs: SLOW_TIMEOUT_MS });
}

export function retryJob(credentials: ApiCredentials, jobId: string, signal?: AbortSignal): Promise<RetryResponse> {
  return request(credentials, `${jobPath('/jobs', jobId)}/retry`, { method: 'POST', isValid: isRetryResponse, signal });
}

/** The original recording, for the audio player. The server supports Range requests, so seeking works. */
export function mediaSource({ baseUrl, apiKey }: ApiCredentials, jobId: string) {
  return { uri: endpoint(baseUrl, jobPath('/media', jobId)), headers: authHeaders(apiKey) };
}

/** Newest first. */
export async function listJobs(credentials: ApiCredentials, signal?: AbortSignal): Promise<JobSummary[]> {
  const { jobs } = await request(credentials, `/jobs?limit=${MAX_LISTED_JOBS}`, { isValid: isJobList, signal });
  // This endpoint answers a revoked key with an empty list, so check the key before showing "no recordings".
  if (jobs.length === 0) await getMe(credentials, signal);
  return jobs;
}
