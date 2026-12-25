import { useEvent, useEventListener } from 'expo';
import { useVideoPlayer, type VideoPlayer, type VideoSource } from 'expo-video';
import { useCallback, useState } from 'react';

import type { Engine } from './use-player';

const UPDATE_INTERVAL_SECONDS = 0.25;

// expo-video is controlled by setting properties, which the linter doesn't allow on a value from a hook.
function movePlayer(player: VideoPlayer, seconds: number) {
  player.currentTime = seconds;
}
function setPlayerRate(player: VideoPlayer, rate: number) {
  player.playbackRate = rate;
}

export function useVideoEngine(source: VideoSource): { engine: Engine; player: VideoPlayer } {
  const player = useVideoPlayer(source, (created) => {
    created.timeUpdateEventInterval = UPDATE_INTERVAL_SECONDS;
  });
  const { status, error } = useEvent(player, 'statusChange', { status: player.status });
  const { isPlaying } = useEvent(player, 'playingChange', { isPlaying: player.playing });
  const [currentTime, setCurrentTime] = useState(0);
  // Once loaded, a video that is buffering again still has its position and length.
  const [duration, setDuration] = useState(0);
  useEventListener(player, 'timeUpdate', (event) => setCurrentTime(event.currentTime));
  useEventListener(player, 'sourceLoad', (event) => setDuration(event.duration));

  const seek = useCallback(
    async (seconds: number) => {
      movePlayer(player, seconds);
      setCurrentTime(seconds);
    },
    [player],
  );

  return {
    player,
    engine: {
      isLoaded: duration > 0 || status === 'readyToPlay',
      isPlaying,
      isBuffering: isPlaying && status === 'loading',
      error: error?.message ?? null,
      currentTime,
      duration,
      play: () => player.play(),
      pause: () => player.pause(),
      seek,
      setRate: (rate) => setPlayerRate(player, rate),
    },
  };
}
