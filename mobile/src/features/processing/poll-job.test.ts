import { ApiError } from '@/api/errors';
import type { JobStatus } from '@/api/types';

import { MAX_RETRY_DELAY_MS, POLL_INTERVAL_MS, pollJob, retryDelay, type PollEvent } from './poll-job';

const fetchStatus = jest.fn<Promise<JobStatus>, [AbortSignal]>();
let events: PollEvent[] = [];
const onEvent = (event: PollEvent) => events.push(event);
const job = (status: string): JobStatus => ({ job_id: 'j1', status, error: null });
const offline = new ApiError('network', 'offline');

beforeEach(() => {
  jest.useFakeTimers();
  fetchStatus.mockReset();
  events = [];
});
afterEach(() => jest.useRealTimers());

test.each(['done', 'failed'])('checks at once, then every interval, and stops at "%s"', async (last) => {
  fetchStatus.mockResolvedValueOnce(job('queued')).mockResolvedValueOnce(job('transcribing')).mockResolvedValue(job(last));
  pollJob(fetchStatus, onEvent);
  await jest.advanceTimersByTimeAsync(0);
  expect(fetchStatus).toHaveBeenCalledTimes(1);

  await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 10);

  expect(fetchStatus).toHaveBeenCalledTimes(3);
  expect(events.map((event) => event.type === 'status' && event.job.status)).toEqual(['queued', 'transcribing', last]);
});

test('never overlaps requests when the server is slow', async () => {
  fetchStatus.mockReturnValue(new Promise(() => {}));
  pollJob(fetchStatus, onEvent);
  await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
  expect(fetchStatus).toHaveBeenCalledTimes(1);
});

test('waits longer after each network failure, and returns to normal once the server answers', async () => {
  fetchStatus.mockRejectedValueOnce(offline).mockRejectedValueOnce(offline).mockResolvedValue(job('transcribing'));
  pollJob(fetchStatus, onEvent);
  await jest.advanceTimersByTimeAsync(0);
  await jest.advanceTimersByTimeAsync(3_000);
  expect(fetchStatus).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(5_999);
  expect(fetchStatus).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(1);
  expect(events.map((event) => event.type)).toEqual(['interrupted', 'interrupted', 'status']);
  await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(fetchStatus).toHaveBeenCalledTimes(4);
});

test('caps the delay between retries', () => {
  expect([1, 2, 3, 4, 5, 50].map(retryDelay)).toEqual([3_000, 6_000, 12_000, 24_000, MAX_RETRY_DELAY_MS, MAX_RETRY_DELAY_MS]);
});

test.each([429, 500, 503])('keeps trying after HTTP %i', async (status) => {
  fetchStatus.mockRejectedValueOnce(new ApiError('http', 'busy', status)).mockResolvedValue(job('done'));
  pollJob(fetchStatus, onEvent);
  await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS);
  expect(events.map((event) => event.type)).toEqual(['interrupted', 'status']);
});

test.each([401, 403, 404])('stops after HTTP %i', async (status) => {
  fetchStatus.mockRejectedValue(new ApiError('http', 'no', status));
  pollJob(fetchStatus, onEvent);
  await jest.advanceTimersByTimeAsync(MAX_RETRY_DELAY_MS * 2);
  expect(fetchStatus).toHaveBeenCalledTimes(1);
  expect(events).toEqual([{ type: 'stopped', message: 'no' }]);
});

test('stopping cancels the request in progress and the next one', async () => {
  let answer = (_: JobStatus) => {};
  fetchStatus.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const stop = pollJob(fetchStatus, onEvent);
  stop();
  expect(fetchStatus.mock.calls[0][0].aborted).toBe(true);
  answer(job('transcribing'));
  await jest.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5);
  expect(events).toEqual([]);
  expect(fetchStatus).toHaveBeenCalledTimes(1);
});
