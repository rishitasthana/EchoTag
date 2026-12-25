import { getJobStatus, listJobs, retryJob } from './jobs';

const credentials = { baseUrl: 'http://10.0.0.2:8000', apiKey: 'etk_test' };
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
const answer = (status: number, body: unknown) => ({ status, text: async () => JSON.stringify(body) }) as Response;

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

test('an empty list from a revoked key is reported as a rejected key', async () => {
  fetchMock.mockResolvedValueOnce(answer(200, { jobs: [] })).mockResolvedValueOnce(answer(401, { detail: 'Invalid' }));
  await expect(listJobs(credentials)).rejects.toMatchObject({ kind: 'http', status: 401 });
  expect(fetchMock.mock.calls[1][0]).toContain('/auth/me');
});

test('an empty list from a working key is an empty library', async () => {
  fetchMock
    .mockResolvedValueOnce(answer(200, { jobs: [] }))
    .mockResolvedValueOnce(answer(200, { user_id: 'u', email: 'e', name: 'n' }));
  await expect(listJobs(credentials)).resolves.toEqual([]);
});

test('retry is a POST to the job', async () => {
  fetchMock.mockResolvedValue(answer(200, { status: 'ok', message: 're-queued' }));
  await retryJob(credentials, 'j1');
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('http://10.0.0.2:8000/api/v1/jobs/j1/retry');
  expect(init.method).toBe('POST');
});

test('accepts a status this app has never seen', async () => {
  fetchMock.mockResolvedValue(answer(200, { job_id: 'j1', status: 'audio_analysis', error: null }));
  await expect(getJobStatus(credentials, 'j1')).resolves.toMatchObject({ status: 'audio_analysis' });
});
