import {
  requestRecordingPermissionsAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingStatus,
} from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { finishRecording, prepareRecording } from '@/lib/audio-mode';

import { MAX_RECORDING_SECONDS, RECORDING_OPTIONS } from './recording';

export type RecorderPhase = 'idle' | 'starting' | 'recording' | 'paused' | 'saving';

/** Something the user needs to know about the recording in progress. */
export type RecorderNotice = 'interrupted' | 'background' | 'limit';

const CHECK_INTERVAL_MS = 500;
const KEEP_AWAKE_TAG = 'recording';

/** `onFinished` receives the finished file, whether the user or the system ended the recording. */
export function useRecorder(onFinished: (uri: string) => Promise<void>) {
  const [phase, setPhase] = useState<RecorderPhase>('idle');
  const [notice, setNotice] = useState<RecorderNotice | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Set when microphone access was refused. iOS and Android may then only allow it from Settings. */
  const [denied, setDenied] = useState<{ canAskAgain: boolean } | null>(null);

  // expo-audio keeps the first listener it is given, so that listener reads the current one from here.
  const onStatusRef = useRef<(status: RecordingStatus) => void>(() => {});
  const recorder = useAudioRecorder(RECORDING_OPTIONS, (status) => onStatusRef.current(status));
  const { durationMillis } = useAudioRecorderState(recorder, 250);
  const isCapturing = phase === 'recording' || phase === 'paused';

  async function save(getUri: () => Promise<string | null>) {
    setPhase('saving');
    try {
      const uri = await getUri();
      await finishRecording().catch(() => {});
      if (!uri) throw new Error('The recorder returned no file');
      await onFinished(uri);
    } catch {
      setError("The recording couldn't be saved.");
    }
    setPhase('idle');
  }

  function stop() {
    return save(async () => {
      await recorder.stop();
      return recorder.uri;
    });
  }

  async function start() {
    setPhase('starting');
    setError(null);
    setNotice(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      setDenied(permission.granted ? null : { canAskAgain: permission.canAskAgain });
      if (!permission.granted) {
        setPhase('idle');
        return;
      }
      await prepareRecording();
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase('recording');
    } catch {
      await finishRecording().catch(() => {});
      setError("Recording couldn't start. Another app may be using the microphone.");
      setPhase('idle');
    }
  }

  function pause() {
    recorder.pause();
    setPhase('paused');
  }

  function resume() {
    try {
      recorder.record();
      setNotice(null);
      setPhase('recording');
    } catch {
      setError("Recording couldn't resume. You can still stop and keep what was recorded.");
    }
  }

  useEffect(() => {
    onStatusRef.current = (status) => {
      // Our own stop() also reports "finished". Only react when something else ended the recording.
      if (!status.isFinished || !isCapturing) return;
      setNotice('interrupted');
      void save(async () => (status.hasError ? null : status.url));
    };
  });

  useEffect(() => {
    if (phase !== 'recording') return;
    let silentChecks = 0;
    const timer = setInterval(() => {
      if (recorder.getStatus().durationMillis >= MAX_RECORDING_SECONDS * 1000) {
        clearInterval(timer);
        setNotice('limit');
        void stop();
        return;
      }
      // A call or alarm can take the microphone while the app still counts as recording. Two checks
      // in a row avoid a false alarm while the recorder starts up or returns from the background.
      const isSilent = AppState.currentState !== 'background' && !recorder.isRecording;
      silentChecks = isSilent ? silentChecks + 1 : 0;
      if (silentChecks >= 2) {
        recorder.pause();
        setNotice('interrupted');
        setPhase('paused');
      }
    }, CHECK_INTERVAL_MS);
    // expo-audio pauses recording in the background and resumes it on return, leaving a gap.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') setNotice('background');
    });
    // The screen locking would pause the recording too, so keep it on.
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      clearInterval(timer);
      subscription.remove();
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
    // `stop` only uses values that never change while a recording is in progress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, recorder]);

  useEffect(
    () => () => {
      finishRecording().catch(() => {});
    },
    [],
  );

  return {
    phase,
    notice,
    error,
    denied,
    elapsedSeconds: isCapturing ? durationMillis / 1000 : 0,
    start,
    pause,
    resume,
    stop,
  };
}
