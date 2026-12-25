import { endpoint, request, type ApiCredentials } from './client';
import { number, object, optional, string, type Infer } from './schema';

const isStreamToken = object({ stream_token: string });

/**
 * The address of the live caption socket, with a token that works once and only for a short time.
 * The API key itself never goes in an address, because servers write those to their logs.
 */
export async function getLiveUrl(credentials: ApiCredentials): Promise<string> {
  const { stream_token: token } = await request(credentials, '/auth/stream-token', {
    method: 'POST',
    body: { scope: 'ws_live' },
    isValid: isStreamToken,
  });
  // http becomes ws, and https becomes wss.
  const url = endpoint(credentials.baseUrl, '/ws/live').replace(/^http/i, 'ws');
  return `${url}?stream_token=${encodeURIComponent(token)}`;
}

const isLiveEvent = object({
  type: string,
  text: optional(string),
  job_id: optional(string),
  sample_rate: optional(number),
  detail: optional(string),
});
export type LiveEvent = Infer<typeof isLiveEvent>;

/** Messages the app doesn't understand are left out. */
export function parseLiveEvent(data: unknown): LiveEvent | null {
  if (typeof data !== 'string') return null;
  try {
    const event: unknown = JSON.parse(data);
    return isLiveEvent(event) ? event : null;
  } catch {
    return null;
  }
}
