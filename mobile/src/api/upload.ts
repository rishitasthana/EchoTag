import { File, UploadType, type UploadResult } from 'expo-file-system';

import type { ServerOptions } from '@/features/upload/options';

import { authHeaders, endpoint, request, type ApiCredentials } from './client';
import { ApiError, networkError, readResponse } from './errors';
import { isUploadResponse, type UploadResponse } from './types';

interface UploadOptions {
  options: ServerOptions;
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
}

/**
 * Streams a file from disk as multipart form data. The native layer reads it in chunks, so the
 * file is never loaded into JavaScript memory, and gives up if the connection stalls for 60s.
 */
export async function uploadRecording(
  { baseUrl, apiKey }: ApiCredentials,
  fileUri: string,
  { options, onProgress, signal }: UploadOptions,
): Promise<UploadResponse> {
  let result: UploadResult;
  try {
    result = await new File(fileUri).upload(endpoint(baseUrl, '/upload'), {
      uploadType: UploadType.MULTIPART,
      fieldName: 'file',
      parameters: { options: JSON.stringify(options) },
      headers: authHeaders(apiKey),
      signal,
      onProgress: ({ bytesSent, totalBytes }) => {
        if (totalBytes > 0) onProgress(Math.min(1, bytesSent / totalBytes));
      },
    });
  } catch {
    if (signal.aborted) throw new ApiError('cancelled', 'Upload cancelled.');
    throw networkError(baseUrl);
  }
  return readResponse(result.status, result.body, isUploadResponse);
}

/** The server only answers once it has downloaded the whole recording. */
const IMPORT_TIMEOUT_MS = 15 * 60_000;

/** Adds a recording from a link to YouTube, a podcast episode or an audio file. */
export function importFromUrl(credentials: ApiCredentials, url: string, options: ServerOptions): Promise<UploadResponse> {
  return request(credentials, '/import-url', {
    method: 'POST',
    body: { url, options },
    isValid: isUploadResponse,
    timeoutMs: IMPORT_TIMEOUT_MS,
  });
}
