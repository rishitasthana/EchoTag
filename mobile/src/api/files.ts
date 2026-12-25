import { File, Paths } from 'expo-file-system';
import { fetch } from 'expo/fetch';

import { authHeaders, endpoint, SLOW_TIMEOUT_MS, type ApiCredentials } from './client';
import { ApiError, httpError, networkError } from './errors';

interface DownloadOptions {
  /** Name for the saved file, already safe to use on disk. */
  fileName: string;
  /** Sends this as JSON in a POST request instead of a plain GET. */
  body?: Record<string, unknown>;
}

/** Saves a file the server creates, such as an export or a clip, in the phone's cache. Returns its address. */
export async function downloadFile(
  { baseUrl, apiKey }: ApiCredentials,
  path: string,
  { fileName, body }: DownloadOptions,
): Promise<string> {
  let response;
  let bytes: Uint8Array;
  try {
    response = await fetch(endpoint(baseUrl, path), {
      method: body ? 'POST' : 'GET',
      headers: body ? { ...authHeaders(apiKey), 'Content-Type': 'application/json' } : authHeaders(apiKey),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(SLOW_TIMEOUT_MS),
    });
    if (!response.ok) throw httpError(response.status, await response.text());
    bytes = await response.bytes();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw networkError(baseUrl);
  }
  const file = new File(Paths.cache, fileName);
  file.create({ overwrite: true });
  file.write(bytes);
  return file.uri;
}
