import { request, send, type ApiCredentials } from './client';
import { ApiError } from './errors';
import { nullable, object, string } from './schema';
import { isOk } from './types';

/** The library, player and thumbnails can together make more calls than the default of 60 a minute. */
const APP_KEY_RATE_LIMIT = 300;

export type SignInRequest =
  | { type: 'password'; email: string; password: string; totpCode?: string }
  | { type: 'signup'; name: string; email: string; password: string }
  | { type: 'google'; idToken: string };

export interface AppKey {
  apiKey: string;
  keyId: string;
}

const isSession = object({ access_token: string, csrf_token: nullable(string) });
const isCreatedKey = object({ api_key: object({ key_id: string }), raw_key: string });

function sessionRequest(request: SignInRequest): { path: string; body: Record<string, unknown> } {
  switch (request.type) {
    case 'password':
      return {
        path: '/auth/login',
        body: { email: request.email, password: request.password, totp_code: request.totpCode || null },
      };
    case 'signup':
      return { path: '/auth/signup', body: { name: request.name, email: request.email, password: request.password } };
    case 'google':
      return { path: '/auth/google', body: { id_token: request.idToken } };
  }
}

/**
 * Signs in, then swaps the short web session for an API key of the app's own. The key lasts until it's
 * revoked, so the app stays signed in and every other request works the same as with a pasted key.
 */
export async function createAppKey(baseUrl: string, signIn: SignInRequest): Promise<AppKey> {
  const { path, body } = sessionRequest(signIn);
  let session;
  try {
    session = await send(baseUrl, {}, path, { method: 'POST', body, isValid: isSession });
  } catch (error) {
    // The usual 401 message is about API keys. Here the server's own text says what was wrong.
    if (error instanceof ApiError && error.status === 401) {
      throw new ApiError('http', error.detail ?? 'Sign-in failed. Check your details and try again.', 401, error.detail);
    }
    throw error;
  }
  const bearer = { Authorization: `Bearer ${session.access_token}` };
  const created = await send(baseUrl, bearer, '/api-keys', {
    method: 'POST',
    body: { name: 'EchoTag mobile app', scopes: ['read', 'write'], rate_limit_per_min: APP_KEY_RATE_LIMIT },
    isValid: isCreatedKey,
  });
  // The web session isn't needed any more. If this fails, it expires by itself within a week.
  if (session.csrf_token) {
    await send(baseUrl, { 'X-CSRF-Token': session.csrf_token }, '/auth/logout', { method: 'POST', isValid: isOk }).catch(
      () => {},
    );
  }
  return { apiKey: created.raw_key, keyId: created.api_key.key_id };
}

export async function revokeAppKey(credentials: ApiCredentials, keyId: string): Promise<void> {
  await request(credentials, `/api-keys/${encodeURIComponent(keyId)}`, { method: 'DELETE', isValid: isOk });
}
