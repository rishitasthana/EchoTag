import { useCallback, useEffect, useRef } from 'react';

import type { ApiCredentials } from '@/api/client';
import { savePosition } from '@/api/recording';

import type { Playback } from './use-player';

/** Seconds of the recording between saves while it plays. */
const SAVE_EVERY_SECONDS = 10;

/** Remembers on the server how far the user listened, so the app and the web app can both continue from there. */
export function useSavedPosition(
  { baseUrl, apiKey }: ApiCredentials,
  jobId: string,
  { position, isPlaying, isReady }: Pick<Playback, 'position' | 'isPlaying' | 'isReady'>,
) {
  const latest = useRef(position);
  const saved = useRef(position);

  const save = useCallback(() => {
    if (Math.abs(latest.current - saved.current) < 1) return;
    saved.current = latest.current;
    // Best effort: not worth interrupting listening for. The next save tries again.
    savePosition({ baseUrl, apiKey }, jobId, latest.current).catch(() => {});
  }, [baseUrl, apiKey, jobId]);

  useEffect(() => {
    if (!isReady) return;
    latest.current = position;
    if (Math.abs(position - saved.current) >= SAVE_EVERY_SECONDS) save();
  }, [isReady, position, save]);

  useEffect(() => {
    if (!isPlaying) save();
  }, [isPlaying, save]);

  // Also when the screen closes.
  useEffect(() => save, [save]);
}
