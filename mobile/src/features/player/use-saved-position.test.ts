import { renderHook } from '@testing-library/react-native';

import { savePosition } from '@/api/recording';

import { useSavedPosition } from './use-saved-position';

jest.mock('@/api/recording', () => ({ savePosition: jest.fn(() => Promise.resolve()) }));

const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
const savedPositions = () => jest.mocked(savePosition).mock.calls.map(([, , position]) => position);
type Props = { position: number; isPlaying: boolean };
const render = (initialProps: Props) =>
  renderHook((props: Props) => useSavedPosition(credentials, 'j1', { isReady: true, ...props }), { initialProps });

beforeEach(() => jest.clearAllMocks());

test('saves now and then while playing, on pause and on leaving', async () => {
  const { rerender, unmount } = await render({ position: 30, isPlaying: true });
  await rerender({ position: 35, isPlaying: true });
  expect(savedPositions()).toEqual([]);
  await rerender({ position: 40, isPlaying: true });
  await rerender({ position: 44, isPlaying: true });
  expect(savedPositions()).toEqual([40]);
  await rerender({ position: 44, isPlaying: false });
  expect(savedPositions()).toEqual([40, 44]);
  await rerender({ position: 47, isPlaying: true });
  await unmount();
  expect(savedPositions()).toEqual([40, 44, 47]);
});

test('opening and closing a recording saves nothing', async () => {
  const { unmount } = await render({ position: 30, isPlaying: false });
  await unmount();
  expect(savedPositions()).toEqual([]);
});
