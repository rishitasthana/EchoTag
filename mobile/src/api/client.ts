import { ApiError, networkError, readResponse } from './errors';
import { isUser, type User } from './types';

export const DEFAULT_TIMEOUT_MS = 15_000;
/** For answers the server has to generate first, such as summaries and quizzes. */
export const SLOW_TIMEOUT_MS = 5 * 60_000;

export interface ApiCredentials {
  baseUrl: string;
  apiKey: string;
}

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: Record<string, unknown>;
  isValid: (value: unknown) => value is T;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl}/api/v1${path}`;
}

export function authHeaders(apiKey: string): Record<string, string> {
  return { 'X-API-Key': apiKey };
}

export function request<T>({ baseUrl, apiKey }: ApiCredentials, path: string, options: RequestOptions<T>): Promise<T> {
  return send(baseUrl, authHeaders(apiKey), path, options);
}

/** Like `request`, for calls that don't use the API key, such as signing in. */
export async function send<T>(
  baseUrl: string,
  authorization: Record<string, string>,
  path: string,
  { method = 'GET', body, isValid, signal, timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions<T>,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', onAbort);

  let status: number;
  let text: string;
  try {
    const response = await fetch(endpoint(baseUrl, path), {
      method,
      headers: body ? { ...authorization, 'Content-Type': 'application/json' } : authorization,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    status = response.status;
    // Read the body inside the try so the timeout also covers a stalled download.
    text = await response.text();
  } catch {
    if (signal?.aborted) throw new ApiError('cancelled', 'Cancelled.');
    if (timedOut) {
      throw new ApiError('timeout', `The server at ${baseUrl} took too long to answer. Please try again.`);
    }
    throw networkError(baseUrl);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
  return readResponse(status, text, isValid);
}

export function getMe(credentials: ApiCredentials, signal?: AbortSignal): Promise<User> {
  return request(credentials, '/auth/me', { isValid: isUser, signal });
}
