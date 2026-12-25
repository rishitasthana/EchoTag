import { createAppKey } from './auth';

const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>();
const reply = (status: number, body: unknown) => ({ status, text: async () => JSON.stringify(body) }) as Response;
const session = { access_token: 'jwt', csrf_token: 'csrf' };
const created = { raw_key: 'etk_new', api_key: { key_id: 'k1' } };

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

test('swaps a sign-in for an API key and closes the web session', async () => {
  fetchMock
    .mockResolvedValueOnce(reply(200, session))
    .mockResolvedValueOnce(reply(201, created))
    .mockResolvedValueOnce(reply(200, { status: 'ok' }));
  const signIn = { type: 'password', email: 'a@b.test', password: 'secret' } as const;
  await expect(createAppKey('http://server', signIn)).resolves.toEqual({ apiKey: 'etk_new', keyId: 'k1' });

  const calls = fetchMock.mock.calls.map(([url, init]) => ({ url, headers: init.headers }));
  expect(calls).toEqual([
    { url: 'http://server/api/v1/auth/login', headers: { 'Content-Type': 'application/json' } },
    {
      url: 'http://server/api/v1/api-keys',
      headers: { Authorization: 'Bearer jwt', 'Content-Type': 'application/json' },
    },
    { url: 'http://server/api/v1/auth/logout', headers: { 'X-CSRF-Token': 'csrf' } },
  ]);
});

test('still signs in when the web session cannot be closed', async () => {
  fetchMock
    .mockResolvedValueOnce(reply(200, session))
    .mockResolvedValueOnce(reply(201, created))
    .mockRejectedValueOnce(new Error('offline'));
  await expect(createAppKey('http://server', { type: 'google', idToken: 'token' })).resolves.toMatchObject({ keyId: 'k1' });
  expect(fetchMock.mock.calls[0][1].body).toBe('{"id_token":"token"}');
});

test('shows why the server refused a password, not a message about API keys', async () => {
  fetchMock.mockResolvedValueOnce(reply(401, { detail: 'Invalid email or password.' }));
  await expect(createAppKey('http://server', { type: 'password', email: 'a', password: 'b' })).rejects.toMatchObject({
    message: 'Invalid email or password.',
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
