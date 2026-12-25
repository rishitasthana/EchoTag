import { act, renderHook } from '@testing-library/react-native';
import { useAudioPlayer, useAudioPlayerStatus, type AudioPlayer, type AudioStatus } from 'expo-audio';

import { mediaSource } from '@/api/jobs';

import { usePlayer } from './use-player';

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
  useAudioPlayer: jest.fn(),
  useAudioPlayerStatus: jest.fn(),
}));

const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
const player = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(), setPlaybackRate: jest.fn() };
const setStatus = (status: Partial<AudioStatus>) =>
  jest.mocked(useAudioPlayerStatus).mockReturnValue({
    currentTime: 0, duration: 100, isLoaded: true, isBuffering: false, playing: false, error: null, ...status,
  } as AudioStatus);
const render = () => renderHook(() => usePlayer(mediaSource(credentials, 'j1'), { knownDuration: 90 }));

beforeEach(() => {
  jest.clearAllMocks();
  player.seekTo.mockResolvedValue(undefined);
  jest.mocked(useAudioPlayer).mockReturnValue(player as unknown as AudioPlayer);
});

test('streams from the media endpoint with the key in a header, not in the URL', async () => {
  setStatus({});
  await render();
  expect(jest.mocked(useAudioPlayer).mock.calls[0][0]).toEqual({
    uri: 'http://server/api/v1/media/j1',
    headers: { 'X-API-Key': 'etk_test' },
  });
});

test('skipping stays inside the recording', async () => {
  setStatus({ currentTime: 5 });
  const { result, rerender } = await render();
  await act(() => result.current.skip(-15));
  expect(player.seekTo).toHaveBeenLastCalledWith(0, 0, 0);
  setStatus({ currentTime: 95 });
  await rerender({});
  await act(() => result.current.skip(15));
  expect(player.seekTo).toHaveBeenLastCalledWith(100, 0, 0);
});

test('shows where a seek is heading until it lands, and quick skips add up', async () => {
  let land = () => {};
  player.seekTo.mockImplementation(() => new Promise<void>((resolve) => (land = resolve)));
  setStatus({ currentTime: 10 });
  const { result } = await render();
  await act(async () => void result.current.skip(15));
  const landFirst = land;
  expect(result.current.position).toBe(25);
  await act(async () => void result.current.skip(15));
  expect(player.seekTo).toHaveBeenLastCalledWith(40, 0, 0);
  await act(async () => landFirst());
  expect(result.current.position).toBe(40);
  await act(async () => land());
  expect(result.current.position).toBe(10);
});

test('plays, pauses, and starts over from the end', async () => {
  setStatus({ currentTime: 50 });
  const { result, rerender } = await render();
  await act(() => result.current.togglePlay());
  expect(player.play).toHaveBeenCalledTimes(1);
  expect(player.seekTo).not.toHaveBeenCalled();

  setStatus({ currentTime: 50, playing: true });
  await rerender({});
  await act(() => result.current.togglePlay());
  expect(player.pause).toHaveBeenCalledTimes(1);

  setStatus({ currentTime: 99.9 });
  await rerender({});
  await act(() => result.current.togglePlay());
  expect(player.seekTo).toHaveBeenLastCalledWith(0, 0, 0);
  expect(player.play).toHaveBeenCalledTimes(2);
});

test('cycles through the speeds and back to normal', async () => {
  setStatus({});
  const { result } = await render();
  const seen: number[] = [];
  for (let press = 0; press < 6; press += 1) {
    await act(async () => result.current.nextRate());
    seen.push(result.current.rate);
  }
  expect(seen).toEqual([1.25, 1.5, 1.75, 2, 0.75, 1]);
});

test('uses the length from the server until the audio has loaded', async () => {
  setStatus({ duration: 0, isLoaded: false });
  const { result } = await render();
  expect(result.current).toMatchObject({ duration: 90, isReady: false });
});

test('continues from where the user stopped, once the audio is loaded', async () => {
  setStatus({ isLoaded: false });
  const { result, rerender } = await renderHook(() => usePlayer(mediaSource(credentials, 'j1'), { startAt: 42, autoPlay: true }));
  expect(result.current.position).toBe(42);
  expect(player.seekTo).not.toHaveBeenCalled();

  setStatus({ isLoaded: true });
  await rerender({});
  expect(player.seekTo).toHaveBeenCalledWith(42, 0, 0);
  expect(player.play).toHaveBeenCalledTimes(1);
  setStatus({ isLoaded: true, currentTime: 43 });
  await rerender({});
  expect(player.seekTo).toHaveBeenCalledTimes(1);
  expect(result.current.position).toBe(43);
});
