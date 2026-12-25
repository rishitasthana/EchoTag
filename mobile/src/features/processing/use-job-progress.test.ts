import { act, renderHook } from '@testing-library/react-native';
import { useIsFocused } from 'expo-router';
import { AppState, type AppStateStatus } from 'react-native';

import { ApiError } from '@/api/errors';
import { getJobDetails, getJobStatus, retryJob } from '@/api/jobs';

import { POLL_INTERVAL_MS } from './poll-job';
import { useJobProgress } from './use-job-progress';

jest.mock('expo-router', () => ({ useIsFocused: jest.fn() }));
jest.mock('@/api/jobs', () => ({ getJobDetails: jest.fn(), getJobStatus: jest.fn(), retryJob: jest.fn() }));

const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
const status = (value: string, error: string | null = null) => ({ job_id: 'j1', status: value, error });
const failedDetails = {
  job_id: 'j1', filename: 'talk.mp3', title: null, duration: null,
  status: 'failed', error: 'boom', failed_stage: 'transcription', transcript: [], chapters: [],
};

let changeAppState: (state: AppStateStatus) => void = () => {};
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  jest.mocked(useIsFocused).mockReturnValue(true);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    changeAppState = listener;
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  jest.mocked(getJobStatus).mockResolvedValue(status('transcribing'));
  jest.mocked(getJobDetails).mockResolvedValue(failedDetails);
});
afterEach(() => jest.useRealTimers());

test('pauses in the background and checks at once when the app returns', async () => {
  const { result } = await renderHook(() => useJobProgress(credentials, 'j1'));
  await wait(0);
  expect(result.current.job?.status).toBe('transcribing');

  await act(async () => changeAppState('background'));
  await wait(POLL_INTERVAL_MS * 10);
  expect(getJobStatus).toHaveBeenCalledTimes(1);

  await act(async () => changeAppState('active'));
  await wait(0);
  expect(getJobStatus).toHaveBeenCalledTimes(2);
});

test('stops when the screen loses focus, and when it closes', async () => {
  const { rerender, unmount } = await renderHook(() => useJobProgress(credentials, 'j1'));
  await wait(0);
  jest.mocked(useIsFocused).mockReturnValue(false);
  await rerender({});
  await wait(POLL_INTERVAL_MS * 5);
  expect(getJobStatus).toHaveBeenCalledTimes(1);

  jest.mocked(useIsFocused).mockReturnValue(true);
  await rerender({});
  await wait(0);
  expect(getJobStatus).toHaveBeenCalledTimes(2);
  await unmount();
  await wait(POLL_INTERVAL_MS * 5);
  expect(getJobStatus).toHaveBeenCalledTimes(2);
});

test('keeps the last status during a network loss', async () => {
  const { result } = await renderHook(() => useJobProgress(credentials, 'j1'));
  await wait(0);
  jest.mocked(getJobStatus).mockRejectedValueOnce(new ApiError('network', 'offline'));
  await wait(POLL_INTERVAL_MS);
  expect(result.current.job?.status).toBe('transcribing');
  expect(result.current.problem).toEqual({ message: 'offline', stopped: false });
  await wait(POLL_INTERVAL_MS);
  expect(result.current.problem).toBeNull();
});

test('shows the failed stage, then follows the job again after a retry', async () => {
  jest.mocked(getJobStatus).mockResolvedValueOnce(status('failed', 'boom'));
  jest.mocked(retryJob).mockResolvedValue({ status: 'ok', message: 're-queued' });
  const { result } = await renderHook(() => useJobProgress(credentials, 'j1'));
  await wait(0);
  expect(result.current.details?.failed_stage).toBe('transcription');

  await act(() => result.current.retry());
  await wait(0);
  expect(result.current.job?.status).toBe('transcribing');
  expect(result.current.details).toBeNull();
  await wait(POLL_INTERVAL_MS);
  expect(getJobStatus).toHaveBeenCalledTimes(3);
});

test('a refused retry shows why and leaves the job failed', async () => {
  jest.mocked(getJobStatus).mockResolvedValue(status('failed', 'boom'));
  jest.mocked(retryJob).mockRejectedValue(new ApiError('http', 'read-only key', 403));
  const { result } = await renderHook(() => useJobProgress(credentials, 'j1'));
  await wait(0);
  await act(() => result.current.retry());
  expect(result.current).toMatchObject({ retryError: 'read-only key', isRetrying: false, job: { status: 'failed' } });
});

test('a finished job whose transcript fails to load can be loaded again', async () => {
  const done = { ...failedDetails, status: 'done', error: null, failed_stage: null };
  jest.mocked(getJobStatus).mockResolvedValue(status('done'));
  jest.mocked(getJobDetails).mockRejectedValueOnce(new ApiError('timeout', 'slow')).mockResolvedValue(done);
  const { result } = await renderHook(() => useJobProgress(credentials, 'j1'));
  await wait(0);
  expect(result.current).toMatchObject({ details: null, detailsError: 'slow' });
  await act(async () => result.current.checkNow());
  await wait(0);
  expect(result.current).toMatchObject({ details: done, detailsError: null });
});
