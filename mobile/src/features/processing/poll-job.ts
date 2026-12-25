import { ApiError, errorMessage } from '@/api/errors';
import type { JobStatus } from '@/api/types';

import { isFinished } from './job-stages';

export const POLL_INTERVAL_MS = 3_000;
export const MAX_RETRY_DELAY_MS = 30_000;

export type PollEvent =
  | { type: 'status'; job: JobStatus }
  /** A temporary problem. Polling continues. */
  | { type: 'interrupted'; message: string }
  /** A problem that trying again won't fix, such as a rejected key. Polling has stopped. */
  | { type: 'stopped'; message: string };

function isTemporary(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.kind === 'network' || error.kind === 'timeout') return true;
  return error.status !== null && (error.status === 429 || error.status >= 500);
}

/** 3s after the first failure, then 6s, 12s, 24s, and 30s from there on. */
export function retryDelay(failures: number): number {
  return Math.min(MAX_RETRY_DELAY_MS, POLL_INTERVAL_MS * 2 ** (failures - 1));
}

/**
 * Asks for a job's status until it finishes. Each request is scheduled only after the previous one
 * has ended, so a slow server never gets overlapping requests. Returns a function that stops
 * polling and cancels any request in progress. No events are sent after that.
 */
export function pollJob(
  fetchStatus: (signal: AbortSignal) => Promise<JobStatus>,
  onEvent: (event: PollEvent) => void,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;

  async function check() {
    let delay = POLL_INTERVAL_MS;
    try {
      const job = await fetchStatus(signal);
      if (signal.aborted) return;
      failures = 0;
      onEvent({ type: 'status', job });
      if (isFinished(job.status)) return;
    } catch (error) {
      if (signal.aborted) return;
      if (!isTemporary(error)) {
        onEvent({ type: 'stopped', message: errorMessage(error) });
        return;
      }
      failures += 1;
      delay = retryDelay(failures);
      onEvent({ type: 'interrupted', message: errorMessage(error) });
    }
    timer = setTimeout(check, delay);
  }

  void check();
  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
