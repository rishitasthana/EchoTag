import { getMe, request } from './client';
import { parseApiUrl } from './config';

const credentials = { baseUrl: 'http://10.0.0.2:8000', apiKey: 'etk_test' };
const user = { user_id: 'u1', email: 'a@b.test', name: 'A', tier: 'Pro' };
const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();

function respond(status: number, body: string) {
  fetchMock.mockResolvedValue({ status, text: async () => body } as Response);
}

/** A server that never answers but, like the real fetch, rejects when aborted. */
function neverRespond() {
  fetchMock.mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        if (init.signal?.aborted) reject(new Error('aborted'));
      }),
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => jest.useRealTimers());

test('sends the API key header to the v1 endpoint', async () => {
  respond(200, JSON.stringify(user));
  await expect(getMe(credentials)).resolves.toMatchObject({ user_id: 'u1' });
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('http://10.0.0.2:8000/api/v1/auth/me');
  expect(init.headers).toEqual({ 'X-API-Key': 'etk_test' });
});

test.each([
  ['string detail', 403, '{"detail":"API key lacks required \'write\' scope."}', "API key lacks required 'write' scope."],
  ['validation list', 422, '{"detail":[{"loc":["body"],"msg":"Field required"},{"msg":"Bad value"}]}', 'Field required. Bad value'],
  ['plain-text crash', 500, 'Internal Server Error', 'The server had a problem (HTTP 500). Try again in a moment.'],
  ['proxy HTML page', 413, '<html>413</html>', 'This file is too large for the server.'],
  ['rejected key', 401, '{"detail":"Authentication token is missing"}', 'The server rejected this API key. It may be wrong or revoked.'],
])('shows a readable message for a %s', async (_name, status, body, message) => {
  respond(status, body);
  await expect(getMe(credentials)).rejects.toMatchObject({ kind: 'http', status, message });
});

test('sends a body as JSON', async () => {
  respond(200, JSON.stringify(user));
  const isValid = (value: unknown): value is object => typeof value === 'object';
  await request(credentials, '/things', { method: 'PUT', body: { title: 'New' }, isValid });
  expect(fetchMock.mock.calls[0][1]).toMatchObject({
    method: 'PUT',
    body: '{"title":"New"}',
    headers: { 'X-API-Key': 'etk_test', 'Content-Type': 'application/json' },
  });
});

test('rejects a successful response with an unexpected shape', async () => {
  respond(200, '{"hello":"world"}');
  await expect(getMe(credentials)).rejects.toMatchObject({ kind: 'invalid-response' });
});

test('reports an unreachable server', async () => {
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  await expect(getMe(credentials)).rejects.toMatchObject({ kind: 'network' });
});

test('times out when the server never answers', async () => {
  jest.useFakeTimers();
  neverRespond();
  const result = expect(getMe(credentials)).rejects.toMatchObject({ kind: 'timeout' });
  await jest.advanceTimersByTimeAsync(15_000);
  await result;
});

test('reports cancellation separately from a timeout', async () => {
  neverRespond();
  const controller = new AbortController();
  const result = expect(getMe(credentials, controller.signal)).rejects.toMatchObject({ kind: 'cancelled' });
  controller.abort();
  await result;
});

test('validates the API URL', () => {
  expect(parseApiUrl(' http://10.0.0.2:8000/ ')).toEqual({ ok: true, url: 'http://10.0.0.2:8000' });
  expect(parseApiUrl(undefined).ok).toBe(false);
  expect(parseApiUrl('10.0.0.2:8000').ok).toBe(false);
  expect(parseApiUrl('http://10.0.0.2:8000/api/v1').ok).toBe(false);
});
