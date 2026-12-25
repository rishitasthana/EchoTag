import { useCallback } from 'react';

import type { ApiCredentials } from '@/api/client';

import { useResource } from './use-resource';

/** `useResource` for an API function that only needs the credentials. `load` must not be made anew on each render. */
export function useApi<T>(
  { baseUrl, apiKey }: ApiCredentials,
  load: (credentials: ApiCredentials, signal: AbortSignal) => Promise<T>,
) {
  return useResource(useCallback((signal: AbortSignal) => load({ baseUrl, apiKey }, signal), [baseUrl, apiKey, load]));
}
