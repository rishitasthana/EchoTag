import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { listJobs } from '@/api/jobs';
import type { JobSummary } from '@/api/types';

/** Loads the recordings each time the screen is opened, and again when the user pulls to refresh. */
export function useLibrary({ baseUrl, apiKey }: ApiCredentials) {
  /** null until the first successful load. */
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    // Only the newest request may update the screen.
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const loaded = await listJobs({ baseUrl, apiKey }, controller.signal);
      if (controller.signal.aborted) return;
      setJobs(loaded);
      setError(null);
    } catch (caught) {
      if (controller.signal.aborted) return;
      // Keep any recordings already on screen, and show the error above them.
      setError(errorMessage(caught));
    }
    setIsRefreshing(false);
  }, [baseUrl, apiKey]);

  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        controllerRef.current?.abort();
        setIsRefreshing(false);
      };
    }, [load]),
  );

  function refresh() {
    setIsRefreshing(true);
    void load();
  }

  return { jobs, error, isRefreshing, refresh };
}
