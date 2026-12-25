import { act, renderHook } from '@testing-library/react-native';
import { requestRecordingPermissionsAsync, useAudioStream, type AudioStreamOptions } from 'expo-audio';

import { getLiveUrl } from '@/api/live';

import { useLiveCaptions } from './use-live-captions';

jest.mock('expo-audio', () => ({ requestRecordingPermissionsAsync: jest.fn(), useAudioStream: jest.fn() }));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => {}),
  deactivateKeepAwake: jest.fn(async () => {}),
}));
jest.mock('@/lib/audio-mode', () => ({ prepareRecording: jest.fn(async () => {}), finishRecording: jest.fn(async () => {}) }));
jest.mock('@/api/live', () => ({ ...jest.requireActual('@/api/live'), getLiveUrl: jest.fn() }));

class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket;
  readyState = 1;
  sent: unknown[] = [];
  onmessage: (event: { data: string }) => void = () => {};
  onclose: (event: { code: number }) => void = () => {};
  constructor(readonly url: string) {
    FakeSocket.last = this;
  }
  send(data: unknown) {
    this.sent.push(typeof data === 'string' ? JSON.parse(data) : data);
  }
  close() {
    this.readyState = 3;
  }
}

const stream = { start: jest.fn(async () => {}), stop: jest.fn() };
const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
let microphone: NonNullable<AudioStreamOptions['onBuffer']>;
const receive = (event: object) => act(async () => FakeSocket.last.onmessage({ data: JSON.stringify(event) }));

beforeEach(() => {
  jest.clearAllMocks();
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  jest.mocked(getLiveUrl).mockResolvedValue('ws://server/live');
  jest.mocked(requestRecordingPermissionsAsync).mockResolvedValue({ granted: true } as never);
  jest.mocked(useAudioStream).mockImplementation((options) => {
    microphone = options?.onBuffer ?? microphone;
    return { stream, isStreaming: false } as never;
  });
});

async function goLive() {
  const hook = await renderHook(() => useLiveCaptions(credentials));
  await act(() => hook.result.current.start({ title: ' Standup ', lens: 'meeting' }));
  await receive({ type: 'ready', sample_rate: 16_000 });
  return hook;
}

test('sends sound at the rate the server wants, shows captions and saves', async () => {
  const { result } = await goLive();
  expect(result.current.phase).toBe('live');
  await act(async () => microphone({ data: new Int16Array(480).buffer, sampleRate: 48_000, channels: 1, timestamp: 3.2 }));
  expect(FakeSocket.last.sent[0]).toEqual({ type: 'config', output_lens: 'meeting', title: 'Standup' });
  expect((FakeSocket.last.sent[1] as ArrayBuffer).byteLength).toBe(320);

  await receive({ type: 'partial', text: 'Hel' });
  expect(result.current).toMatchObject({ partial: 'Hel', lines: [], seconds: 3 });
  await receive({ type: 'final', text: 'Hello.' });
  expect(result.current).toMatchObject({ partial: '', lines: ['Hello.'] });

  await act(async () => result.current.stop(true));
  expect(FakeSocket.last.sent.at(-1)).toEqual({ type: 'stop', save: true });
  expect(result.current.phase).toBe('saving');
  await receive({ type: 'saved', job_id: 'j9', duration: 3 });
  expect(result.current).toMatchObject({ phase: 'idle', savedJobId: 'j9', error: null });
});

test('says so when the connection is lost or refused', async () => {
  const { result } = await goLive();
  await act(async () => FakeSocket.last.onclose({ code: 1006 }));
  expect(result.current).toMatchObject({ phase: 'idle', error: expect.stringContaining('not saved') });
  expect(stream.stop).toHaveBeenCalled();

  await act(() => result.current.start({ title: '', lens: 'overview' }));
  await act(async () => FakeSocket.last.onclose({ code: 4429 }));
  expect(result.current.error).toContain('already running');
});

test('leaving the screen saves what was heard', async () => {
  const { unmount } = await goLive();
  await unmount();
  expect(FakeSocket.last.sent.at(-1)).toEqual({ type: 'stop', save: true });
});

test('does not connect without the microphone', async () => {
  jest.mocked(requestRecordingPermissionsAsync).mockResolvedValue({ granted: false } as never);
  const { result } = await renderHook(() => useLiveCaptions(credentials));
  await act(() => result.current.start({ title: '', lens: 'overview' }));
  expect(getLiveUrl).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ phase: 'idle', error: expect.stringContaining('microphone') });
});
