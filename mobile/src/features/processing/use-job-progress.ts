import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { getJobDetails, getJobStatus, retryJob } from '@/api/jobs';
import type { JobDetails, JobStatus } from '@/api/types';
import { useIsAppActive } from '@/lib/use-is-app-active';

import { isFinished } from './job-stages';
import { pollJob } from './poll-job';

interface Problem {
  message: string;
  /** True when polling has stopped and only the user can restart it. */
  stopped: boolean;
}

/** Follows one job while its screen is open and the app is in the foreground. */
export function useJobProgress({ baseUrl, apiKey }: ApiCredentials, jobId: string) {
  const isFocused = useIsFocused();
  const isAppActive = useIsAppActive();
  const isWatching = isFocused && isAppActive;

  const [job, setJob] = useState<JobStatus | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [details, setDetails] = useState<JobDetails | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  // Changing this restarts the polling effect, which checks the server straight away.
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isWatching) return;
    return pollJob(
      (signal) => getJobStatus({ baseUrl, apiKey }, jobId, signal),
      (event) => {
        if (event.type === 'status') {
          setJob(event.job);
          setProblem(null);
        } else {
          setProblem({ message: event.message, stopped: event.type === 'stopped' });
        }
      },
    );
  }, [baseUrl, apiKey, jobId, isWatching, attempt]);

  // The status endpoint has no title, length or failed stage, so read those once the job finishes.
  const finishedStatus = job && isFinished(job.status) ? job.status : null;
  useEffect(() => {
    if (!finishedStatus || !isWatching) return;
    const controller = new AbortController();
    getJobDetails({ baseUrl, apiKey }, jobId, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setDetails(loaded);
      })
      // These are extras. The screen already shows the status and error without them.
      .catch(() => {});
    return () => controller.abort();
  }, [baseUrl, apiKey, jobId, finishedStatus, isWatching]);

  function checkNow() {
    setProblem(null);
    setAttempt((current) => current + 1);
  }

  async function retry() {
    setIsRetrying(true);
    setRetryError(null);
    try {
      await retryJob({ baseUrl, apiKey }, jobId);
      // The server has just set this status. The next poll confirms it.
      setJob({ job_id: jobId, status: 'queued', error: null });
      setDetails(null);
      checkNow();
    } catch (error) {
      setRetryError(errorMessage(error));
    } finally {
      setIsRetrying(false);
    }
  }

  return {
    job,
    problem,
    // Details can briefly belong to an earlier run of the same job.
    details: details?.status === job?.status ? details : null,
    isRetrying,
    retryError,
    retry,
    checkNow,
  };
}
