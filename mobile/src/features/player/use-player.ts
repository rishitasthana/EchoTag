import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import { mediaSource } from '@/api/jobs';

export const SKIP_SECONDS = 15;
export const RATES = [1, 1.25, 1.5, 1.75, 2, 0.75] as const;
/** How often the position updates. Sentences last seconds, so this is quick enough to look instant. */
const UPDATE_INTERVAL_MS = 250;
/** Players can stop a fraction of a second before the reported end. */
const END_MARGIN_SECONDS = 0.25;

export function usePlayer(credentials: ApiCredentials, jobId: string, knownDuration: number) {
  const player = useAudioPlayer(mediaSource(credentials, jobId), { updateInterval: UPDATE_INTERVAL_MS });
  const status = useAudioPlayerStatus(player);
  /** Where a seek is heading, shown until the player gets there so the slider doesn't jump back. */
  const [seekTarget, setSeekTarget] = useState<number | null>(null);
  const [rate, setRate] = useState<number>(RATES[0]);

  useEffect(() => {
    // Lectures should be heard with the ring switch on silent, and shouldn't play over music.
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'doNotMix' }).catch(() => {});
  }, []);

  const duration = status.duration > 0 ? status.duration : knownDuration;
  const position = seekTarget ?? status.currentTime;

  const seekTo = useCallback(
    async (seconds: number) => {
      const target = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
      setSeekTarget(target);
      try {
        // Zero tolerance: iOS may otherwise land on a nearby point that is quicker to reach.
        await player.seekTo(target, 0, 0);
      } catch {
        // The player keeps its old position, which the screen shows again once the target is cleared.
      } finally {
        // A newer seek may have started while this one was running. Leave its target alone.
        setSeekTarget((current) => (current === target ? null : current));
      }
    },
    [player, duration],
  );

  async function togglePlay() {
    if (status.playing) {
      player.pause();
      return;
    }
    // At the end, playing does nothing until the position moves back.
    if (duration > 0 && position >= duration - END_MARGIN_SECONDS) await seekTo(0);
    player.play();
  }

  function nextRate() {
    const next = RATES[(RATES.findIndex((option) => option === rate) + 1) % RATES.length];
    player.setPlaybackRate(next, 'high');
    setRate(next);
  }

  return {
    isReady: status.isLoaded,
    isPlaying: status.playing,
    isBuffering: status.playing && status.isBuffering,
    error: status.error,
    position,
    duration,
    rate,
    seekTo,
    skip: (seconds: number) => seekTo(position + seconds),
    togglePlay,
    nextRate,
  };
}
