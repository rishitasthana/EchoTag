import type { ApiCredentials } from '@/api/client';
import { listJobs } from '@/api/jobs';
import { useApi } from '@/hooks/use-api';

export function useLibrary(credentials: ApiCredentials) {
  const { data: jobs, setData: setJobs, ...rest } = useApi(credentials, listJobs);
  return { jobs, setJobs, ...rest };
}
