import { act, renderHook } from '@testing-library/react-native';

import { ApiError } from '@/api/errors';
import { listJobs } from '@/api/jobs';
import type { JobSummary } from '@/api/types';

import { useLibrary } from './use-library';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('@/api/jobs', () => ({ listJobs: jest.fn() }));

const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
const job: JobSummary = { job_id: 'j1', title: 'Talk', status: 'done', duration: 60, chapters_count: 2, upload_time: null };

beforeEach(() => jest.resetAllMocks());

test('loads recordings when the screen opens', async () => {
  jest.mocked(listJobs).mockResolvedValue([job]);
  const { result } = await renderHook(() => useLibrary(credentials));
  expect(result.current).toMatchObject({ jobs: [job], error: null, isRefreshing: false });
});

test('a failed first load is an error, not an empty library', async () => {
  jest.mocked(listJobs).mockRejectedValue(new ApiError('network', 'offline'));
  const { result } = await renderHook(() => useLibrary(credentials));
  expect(result.current).toMatchObject({ jobs: null, error: 'offline' });
});

test('a failed refresh keeps the recordings, and the next one clears the error', async () => {
  jest.mocked(listJobs).mockResolvedValueOnce([job]).mockRejectedValueOnce(new ApiError('network', 'offline')).mockResolvedValue([]);
  const { result } = await renderHook(() => useLibrary(credentials));
  await act(async () => result.current.refresh());
  expect(result.current).toMatchObject({ jobs: [job], error: 'offline', isRefreshing: false });
  await act(async () => result.current.refresh());
  expect(result.current).toMatchObject({ jobs: [], error: null });
});
