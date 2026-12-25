import { useEffect, useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { searchRecordings, type SearchResult } from '@/api/library';

export const MIN_QUERY_LENGTH = 2;
/** Waits for a pause in typing, so each word doesn't cost several searches. */
const TYPING_PAUSE_MS = 400;

type Outcome = { query: string } & ({ results: SearchResult[] } | { error: string });

export function useSearch({ baseUrl, apiKey }: ApiCredentials, text: string) {
  const query = text.trim();
  const isSearchable = query.length >= MIN_QUERY_LENGTH;
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  useEffect(() => {
    if (!isSearchable) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      let next: Outcome;
      try {
        next = { query, results: await searchRecordings({ baseUrl, apiKey }, query, controller.signal) };
      } catch (error) {
        next = { query, error: errorMessage(error) };
      }
      if (!controller.signal.aborted) setOutcome(next);
    }, TYPING_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [baseUrl, apiKey, query, isSearchable]);

  // An outcome only counts for the words it was searched with.
  const current = isSearchable && outcome?.query === query ? outcome : null;
  return {
    results: current && 'results' in current ? current.results : null,
    error: current && 'error' in current ? current.error : null,
    isSearching: isSearchable && !current,
  };
}
