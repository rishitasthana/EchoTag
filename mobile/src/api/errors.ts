export type ApiErrorKind = 'network' | 'timeout' | 'cancelled' | 'http' | 'invalid-response';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  /** The server's own explanation, when it sent one. */
  readonly detail: string | null;

  constructor(kind: ApiErrorKind, message: string, status: number | null = null, detail: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.detail = detail;
  }
}

export function networkError(baseUrl: string): ApiError {
  return new ApiError(
    'network',
    `Can't reach the EchoTag server at ${baseUrl}. Check that the backend is running and that this phone is on the same Wi-Fi.`,
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** FastAPI sends `detail` as a string, or as a list of `{loc, msg}` for validation errors. */
function readDetail(body: string): string | null {
  const parsed = parseJson(body);
  if (typeof parsed !== 'object' || parsed === null || !('detail' in parsed)) return null;
  const { detail } = parsed;
  if (typeof detail === 'string') return detail.trim() || null;
  if (!Array.isArray(detail)) return null;
  const messages = detail.flatMap((item: unknown) =>
    typeof item === 'object' && item !== null && 'msg' in item && typeof item.msg === 'string' ? [item.msg] : [],
  );
  return messages.length > 0 ? messages.join('. ') : null;
}

function fallbackMessage(status: number): string {
  if (status === 403) return "This API key doesn't have permission to do that.";
  if (status === 404) return 'Not found on the server.';
  if (status === 413) return 'This file is too large for the server.';
  if (status === 429) return 'Too many requests. Wait a minute and try again.';
  if (status >= 500) return `The server had a problem (HTTP ${status}). Try again in a moment.`;
  return `The server rejected the request (HTTP ${status}).`;
}

export function httpError(status: number, body: string): ApiError {
  const detail = readDetail(body);
  const message =
    status === 401
      ? 'The server rejected this API key. It may be wrong or revoked.'
      : (detail ?? fallbackMessage(status));
  return new ApiError('http', message, status, detail);
}

/** Turns a raw HTTP response into a checked value, or throws an ApiError. */
export function readResponse<T>(status: number, body: string, isValid: (value: unknown) => value is T): T {
  if (status < 200 || status >= 300) throw httpError(status, body);
  const parsed = parseJson(body);
  if (!isValid(parsed)) {
    throw new ApiError('invalid-response', 'The server sent a response this app does not understand.', status);
  }
  return parsed;
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.';
}
