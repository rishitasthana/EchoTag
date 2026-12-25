import { requestRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { ApiCredentials } from '@/api/client';
import { errorMessage } from '@/api/errors';
import { getLiveUrl, parseLiveEvent } from '@/api/live';
import type { Lens } from '@/api/recording';
import { finishRecording, prepareRecording } from '@/lib/audio-mode';

import { toMono } from './resample';

/** What the server expects unless its first message says otherwise. */
const DEFAULT_SAMPLE_RATE = 16_000;
const KEEP_AWAKE_TAG = 'live';
/** The server's own codes for refusing a connection. */
const CLOSE_REASONS: Record<number, string> = {
  4401: "The server didn't accept this sign-in. Your API key may be read-only.",
  4429: 'Live captions are already running somewhere else on your account.',
};

export type LivePhase = 'idle' | 'connecting' | 'live' | 'saving';

export interface LiveSettings {
  title: string;
  lens: Lens;
}

export function useLiveCaptions(credentials: ApiCredentials) {
  const [phase, setPhase] = useState<LivePhase>('idle');
  const [lines, setLines] = useState<string[]>([]);
  /** The sentence being spoken. The server may still change it. */
  const [partial, setPartial] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [savedJobId, setSavedJobId] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const sampleRateRef = useRef(DEFAULT_SAMPLE_RATE);
  /** Changes with each start and each leave, so an old start can tell that it's no longer wanted. */
  const attemptRef = useRef(0);

  const { stream } = useAudioStream({
    sampleRate: DEFAULT_SAMPLE_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer: ({ data, sampleRate, channels, timestamp }) => {
      const socket = socketRef.current;
      if (socket?.readyState !== WebSocket.OPEN) return;
      socket.send(toMono(data, channels, sampleRate, sampleRateRef.current));
      setSeconds(Math.floor(timestamp));
    },
  });

  function releaseMicrophone() {
    try {
      stream.stop();
    } catch {
      // It wasn't running.
    }
    finishRecording().catch(() => {});
  }

  /** Ends the connection without waiting for anything more from the server. */
  function end(message: string | null) {
    const socket = socketRef.current;
    socketRef.current = null;
    socket?.close();
    releaseMicrophone();
    setPartial('');
    setPhase('idle');
    setError(message);
  }

  function connect(url: string, { title, lens }: LiveSettings) {
    const socket = new WebSocket(url);
    socketRef.current = socket;
    socket.onmessage = ({ data }: { data?: unknown }) => {
      if (socketRef.current !== socket) return;
      const event = parseLiveEvent(data);
      switch (event?.type) {
        case 'ready':
          sampleRateRef.current = event.sample_rate ?? DEFAULT_SAMPLE_RATE;
          socket.send(JSON.stringify({ type: 'config', output_lens: lens, title: title.trim() || 'Live Capture' }));
          stream.start().then(
            () => setPhase((current) => (current === 'connecting' ? 'live' : current)),
            () => end("The microphone couldn't start. Another app may be using it."),
          );
          break;
        case 'partial':
          setPartial(event.text ?? '');
          break;
        case 'final':
          setPartial('');
          setLines((current) => (event.text ? [...current, event.text] : current));
          break;
        case 'warning':
          setError(event.detail ?? null);
          break;
        case 'limit_reached':
          releaseMicrophone();
          setPhase('saving');
          break;
        case 'saved':
          setSavedJobId(event.job_id ?? null);
          end(null);
          break;
        case 'stopped':
          end(null);
          break;
      }
    };
    socket.onclose = ({ code }: { code?: number }) => {
      // After a normal end, this socket is no longer the current one.
      if (socketRef.current !== socket) return;
      end(CLOSE_REASONS[code ?? 0] ?? 'The connection to the server was lost, so this recording was not saved.');
    };
  }

  async function start(settings: LiveSettings) {
    attemptRef.current += 1;
    const attempt = attemptRef.current;
    const isCurrent = () => attemptRef.current === attempt;
    setPhase('connecting');
    setError(null);
    setLines([]);
    setPartial('');
    setSeconds(0);
    setSavedJobId(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!isCurrent()) return;
      if (!permission.granted) {
        end("EchoTag needs the microphone for this. Allow it in your phone's settings and try again.");
        return;
      }
      await prepareRecording();
      const url = await getLiveUrl(credentials);
      if (isCurrent()) connect(url, settings);
    } catch (caught) {
      if (isCurrent()) end(errorMessage(caught));
    }
  }

  /** The server saves what it heard as a normal recording, or throws it away. */
  function stop(save: boolean) {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) {
      attemptRef.current += 1;
      end(null);
      return;
    }
    releaseMicrophone();
    setPhase('saving');
    socket.send(JSON.stringify({ type: 'stop', save }));
  }

  const isLive = phase === 'live';
  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  });
  useEffect(() => {
    if (!isLive) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    // The phone stops the microphone in the background, so keep what there is.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') stopRef.current(true);
    });
    return () => {
      subscription.remove();
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [isLive]);

  // Leaving the screen saves too: closing the connection without asking would lose the recording.
  useEffect(
    () => () => {
      attemptRef.current += 1;
      const socket = socketRef.current;
      socketRef.current = null;
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'stop', save: true }));
      else socket?.close();
      finishRecording().catch(() => {});
    },
    [],
  );

  return { phase, lines, partial, seconds, error, savedJobId, start, stop };
}
