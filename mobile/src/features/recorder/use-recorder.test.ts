import { act, renderHook } from '@testing-library/react-native';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingStatus,
} from 'expo-audio';
import { AppState, type AppStateStatus } from 'react-native';

import { preparePlayback } from '@/lib/audio-mode';

import { recordingName } from './recording';
import { useRecorder } from './use-recorder';

jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: { extension: '.m4a' } },
  requestRecordingPermissionsAsync: jest.fn(),
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
  useAudioRecorder: jest.fn(),
  useAudioRecorderState: () => ({ durationMillis: 65_000 }),
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(() => Promise.resolve()),
  deactivateKeepAwake: jest.fn(() => Promise.resolve()),
}));

const recorder = {
  uri: 'file:///cache/random.m4a',
  isRecording: false,
  durationMillis: 0,
  prepareToRecordAsync: jest.fn(() => Promise.resolve()),
  record: jest.fn(() => {
    recorder.isRecording = true;
  }),
  pause: jest.fn(() => {
    recorder.isRecording = false;
  }),
  stop: jest.fn(() => Promise.resolve()),
  getStatus: () => ({ durationMillis: recorder.durationMillis }),
};
let emitStatus: (status: RecordingStatus) => void;
let changeAppState: (state: AppStateStatus) => void;
const onFinished = jest.fn(() => Promise.resolve());

function allowMicrophone(granted: boolean, canAskAgain = true) {
  jest
    .mocked(requestRecordingPermissionsAsync)
    .mockResolvedValue({ granted, canAskAgain } as Awaited<ReturnType<typeof requestRecordingPermissionsAsync>>);
}

async function startRecording() {
  const hook = await renderHook(() => useRecorder(onFinished));
  await act(async () => hook.result.current.start());
  return hook;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  recorder.isRecording = false;
  recorder.durationMillis = 0;
  jest.mocked(useAudioRecorder).mockImplementation((_options, listener) => {
    if (listener) emitStatus = listener;
    return recorder as unknown as ReturnType<typeof useAudioRecorder>;
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    changeAppState = listener as (state: AppStateStatus) => void;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  allowMicrophone(true);
});

afterEach(() => jest.useRealTimers());

test('records, pauses, resumes and hands over the finished file', async () => {
  const { result } = await startRecording();
  expect(result.current.phase).toBe('recording');
  expect(result.current.elapsedSeconds).toBe(65);

  await act(async () => result.current.pause());
  expect(result.current.phase).toBe('paused');
  await act(async () => result.current.resume());
  expect(result.current.phase).toBe('recording');

  await act(async () => result.current.stop());
  expect(onFinished).toHaveBeenCalledWith('file:///cache/random.m4a');
  expect(setAudioModeAsync).toHaveBeenLastCalledWith(expect.objectContaining({ allowsRecording: false }));
  expect(result.current.phase).toBe('idle');
});

test('says when the microphone is blocked, and does not record', async () => {
  allowMicrophone(false, false);
  const { result } = await startRecording();
  expect(result.current.denied).toEqual({ canAskAgain: false });
  expect(result.current.phase).toBe('idle');
  expect(recorder.record).not.toHaveBeenCalled();
});

test('opening another recording does not switch off the microphone mode', async () => {
  const { result } = await startRecording();
  jest.mocked(setAudioModeAsync).mockClear();
  await preparePlayback();
  expect(setAudioModeAsync).not.toHaveBeenCalled();
  await act(async () => result.current.stop());
});

test('pauses and explains when something else takes the microphone', async () => {
  const { result } = await startRecording();
  recorder.isRecording = false;
  await act(async () => jest.advanceTimersByTime(1_000));
  expect(result.current.phase).toBe('paused');
  expect(result.current.notice).toBe('interrupted');
});

test('says that the time in the background was not recorded', async () => {
  const { result } = await startRecording();
  await act(async () => changeAppState('background'));
  expect(result.current.notice).toBe('background');
});

test('stops and keeps the file at the 2-hour limit', async () => {
  const { result } = await startRecording();
  recorder.durationMillis = 7_190_000;
  await act(async () => jest.advanceTimersByTime(500));
  expect(recorder.stop).toHaveBeenCalledTimes(1);
  expect(onFinished).toHaveBeenCalledTimes(1);
  expect(result.current.notice).toBe('limit');
});

test('reports a recording that the system lost', async () => {
  const { result } = await startRecording();
  await act(async () => emitStatus({ id: '1', isFinished: true, hasError: true, error: 'reset', url: null }));
  expect(onFinished).not.toHaveBeenCalled();
  expect(result.current.error).toBe("The recording couldn't be saved.");
  expect(result.current.phase).toBe('idle');
});

test('names recordings by local date and time', () => {
  expect(recordingName(new Date(2026, 11, 6, 9, 5))).toBe('Recording 2026-12-06 09.05.m4a');
});
