import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert, Linking } from 'react-native';

import { useUpload, type UploadState } from '@/features/upload/use-upload';

import { RecordPanel } from './record-panel';
import { useRecorder } from './use-recorder';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('expo-audio', () => ({ RecordingPresets: { HIGH_QUALITY: {} } }));
jest.mock('@/features/upload/use-upload', () => ({ useUpload: jest.fn() }));
jest.mock('./use-recorder', () => ({ useRecorder: jest.fn() }));
jest.mock('@/features/player/use-player', () => ({ usePlayer: () => ({}) }));
jest.mock('@/features/player/controls', () => ({ Controls: () => null }));

const file = { uri: 'file:///r.m4a', name: 'Recording 2026-12-26 09.05.m4a', size: 1_000 };
const onActiveChange = jest.fn();
const upload = { select: jest.fn(), start: jest.fn(), cancel: jest.fn(), reset: jest.fn() };
const recorder: ReturnType<typeof useRecorder> = {
  phase: 'idle',
  notice: null,
  error: null,
  denied: null,
  elapsedSeconds: 0,
  start: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  stop: jest.fn(),
};

async function show(state: UploadState, changes: Partial<typeof recorder> = {}) {
  jest.mocked(useUpload).mockReturnValue({ ...upload, state } as ReturnType<typeof useUpload>);
  jest.mocked(useRecorder).mockReturnValue({ ...recorder, ...changes });
  await render(<RecordPanel credentials={{ baseUrl: 'http://pc:8000', apiKey: 'test' }} onActiveChange={onActiveChange} />);
}

const press = (label: string) => act(async () => fireEvent.press(screen.getByText(label)));

beforeEach(() => jest.clearAllMocks());

test('shows the elapsed time with pause and stop while recording', async () => {
  await show({ step: 'idle', error: null }, { phase: 'recording', elapsedSeconds: 65 });
  expect(screen.getByText('1:05')).toBeTruthy();
  expect(onActiveChange).toHaveBeenLastCalledWith(true);
  await press('Pause');
  await press('Stop');
  expect(recorder.pause).toHaveBeenCalledTimes(1);
  expect(recorder.stop).toHaveBeenCalledTimes(1);
});

test('sends the user to Settings when the microphone is blocked', async () => {
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  await show({ step: 'idle', error: null }, { denied: { canAskAgain: false } });
  expect(screen.getByText('Microphone access is off')).toBeTruthy();
  await press('Open Settings');
  expect(openSettings).toHaveBeenCalledTimes(1);
});

test('uploads a finished recording, and asks before discarding it', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await show({ step: 'ready', file, error: null });
  await press('Upload');
  expect(upload.start).toHaveBeenCalledWith(file, expect.objectContaining({ task: 'transcribe' }));

  await press('Discard');
  expect(upload.reset).not.toHaveBeenCalled();
  alert.mock.calls[0][2]?.find((button) => button.text === 'Discard')?.onPress?.();
  expect(upload.reset).toHaveBeenCalledTimes(1);
});
