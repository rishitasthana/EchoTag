import { act, renderHook } from '@testing-library/react-native';

import { ApiError } from '@/api/errors';
import { searchRecordings } from '@/api/library';

import { useSearch } from './use-search';

jest.mock('@/api/library', () => ({ searchRecordings: jest.fn() }));

const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  jest.mocked(searchRecordings).mockResolvedValue([]);
});
afterEach(() => jest.useRealTimers());

test('searches once, after typing stops', async () => {
  const { result, rerender } = await renderHook(({ text }: { text: string }) => useSearch(credentials, text), {
    initialProps: { text: 'a' },
  });
  await wait(1_000);
  expect(searchRecordings).not.toHaveBeenCalled();
  expect(result.current.isSearching).toBe(false);

  await rerender({ text: 'au' });
  await wait(100);
  await rerender({ text: 'audio ' });
  expect(result.current.isSearching).toBe(true);
  await wait(400);
  expect(jest.mocked(searchRecordings).mock.calls.map(([, query]) => query)).toEqual(['audio']);
  expect(result.current).toEqual({ results: [], error: null, isSearching: false });
});

test('shows an error, and drops it when the words change', async () => {
  jest.mocked(searchRecordings).mockRejectedValueOnce(new ApiError('network', 'offline'));
  const { result, rerender } = await renderHook(({ text }: { text: string }) => useSearch(credentials, text), {
    initialProps: { text: 'audio' },
  });
  await wait(400);
  expect(result.current).toMatchObject({ results: null, error: 'offline' });
  await rerender({ text: 'video' });
  expect(result.current).toMatchObject({ error: null, isSearching: true });
});
