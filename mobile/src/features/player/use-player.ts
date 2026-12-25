import { useAudioPlayer, useAudioPlayerStatus, type AudioSource } from 'expo-audio';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';

import { preparePlayback } from '@/lib/audio-mode';

export const SKIP_SECONDS = 15;
export const RATES = [1, 1.25, 1.5, 1.75, 2, 0.75] as const;
/** How often the position updates. Sentences last seconds, so this is quick enough to look instant. */
const UPDATE_INTERVAL_MS = 250;
/** Players can stop a fraction of a second before the reported end. */
const END_MARGIN_SECONDS = 0.25;

/** What the controls need from a player. Audio and video each have their own. */
export interface Engine {
  isLoaded: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  error: string | null;
  currentTime: number;
  /** 0 until it's known. */
  duration: number;
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => Promise<void>;
  setRate: (rate: number) => void;
}

export interface PlaybackOptions {
  knownDuration?: number;
  /** Where to begin, in seconds. */
  startAt?: number;
  autoPlay?: boolean;
}

export type Playback = ReturnType<typeof usePlayback>;

export function useAudioEngine(source: AudioSource): Engine {
  const player = useAudioPlayer(source, { updateInterval: UPDATE_INTERVAL_MS });
  const status = useAudioPlayerStatus(player);
  // Zero tolerance: iOS may otherwise land on a nearby point that is quicker to reach.
  const seek = useCallback((seconds: number) => player.seekTo(seconds, 0, 0), [player]);

  useEffect(() => {
    preparePlayback().catch(() => {});
  }, []);

  return {
    isLoaded: status.isLoaded,
    isPlaying: status.playing,
    isBuffering: status.playing && status.isBuffering,
    error: status.error,
    currentTime: status.currentTime,
    duration: status.duration,
    play: () => player.play(),
    pause: () => player.pause(),
    seek,
    setRate: (rate) => player.setPlaybackRate(rate, 'high'),
  };
}

/** Everything the player screen does on top of an engine: resuming, skipping, speed and a steady slider. */
export function usePlayback(engine: Engine, { knownDuration = 0, startAt = 0, autoPlay = false }: PlaybackOptions = {}) {
  const { isLoaded, seek } = engine;
  /** Where a seek is heading, shown until the player gets there so the slider doesn't jump back. */
  const [seekTarget, setSeekTarget] = useState<number | null>(startAt > 0 ? startAt : null);
  const [rate, setRate] = useState<number>(RATES[0]);
  const hasStarted = useRef(false);

  const duration = engine.duration > 0 ? engine.duration : knownDuration;
  const position = seekTarget ?? engine.currentTime;

  const start = useEffectEvent(async () => {
    if (startAt > 0) {
      await seek(startAt).catch(() => {});
      setSeekTarget((current) => (current === startAt ? null : current));
    }
    if (autoPlay) engine.play();
  });
  useEffect(() => {
    if (!isLoaded || hasStarted.current) return;
    hasStarted.current = true;
    void start();
  }, [isLoaded]);

  const seekTo = useCallback(
    async (seconds: number) => {
      const target = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);
      setSeekTarget(target);
      try {
        await seek(target);
      } catch {
        // The player keeps its old position, which the screen shows again once the target is cleared.
      } finally {
        // A newer seek may have started while this one was running. Leave its target alone.
        setSeekTarget((current) => (current === target ? null : current));
      }
    },
    [seek, duration],
  );

  async function togglePlay() {
    if (engine.isPlaying) {
      engine.pause();
      return;
    }
    // At the end, playing does nothing until the position moves back.
    if (duration > 0 && position >= duration - END_MARGIN_SECONDS) await seekTo(0);
    engine.play();
  }

  function nextRate() {
    const next = RATES[(RATES.findIndex((option) => option === rate) + 1) % RATES.length];
    engine.setRate(next);
    setRate(next);
  }

  return {
    isReady: isLoaded,
    isPlaying: engine.isPlaying,
    isBuffering: engine.isBuffering,
    error: engine.error,
    position,
    duration,
    rate,
    seekTo,
    skip: (seconds: number) => seekTo(position + seconds),
    togglePlay,
    pause: engine.pause,
    nextRate,
  };
}

export function usePlayer(source: AudioSource, options?: PlaybackOptions): Playback {
  return usePlayback(useAudioEngine(source), options);
}
