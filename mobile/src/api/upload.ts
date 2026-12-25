import { File, UploadType, type UploadResult } from 'expo-file-system';

import { authHeaders, endpoint, type ApiCredentials } from './client';
import { ApiError, networkError, readResponse } from './errors';
import { isUploadResponse, type UploadResponse } from './types';

interface UploadOptions {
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
  { onProgress, signal }: UploadOptions,
): Promise<UploadResponse> {
  let result: UploadResult;
  try {
    result = await new File(fileUri).upload(endpoint(baseUrl, '/upload'), {
      uploadType: UploadType.MULTIPART,
      fieldName: 'file',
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
