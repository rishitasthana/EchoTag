import { useCallback } from 'react';

import type { ApiCredentials } from '@/api/client';
import { listJobs } from '@/api/jobs';
import { useResource } from '@/hooks/use-resource';

export function useLibrary({ baseUrl, apiKey }: ApiCredentials) {
  const load = useCallback((signal: AbortSignal) => listJobs({ baseUrl, apiKey }, signal), [baseUrl, apiKey]);
  const { data: jobs, setData: setJobs, ...rest } = useResource(load);
  return { jobs, setJobs, ...rest };
}
