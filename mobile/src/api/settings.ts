/** Account settings: API keys, webhooks, podcast feeds, connected apps, sessions and the accuracy report. */
import { request, SLOW_TIMEOUT_MS, type ApiCredentials } from './client';
import { array, boolean, nullable, number, object, optional, string, type Infer } from './schema';
import { isOk, isUser, type User } from './types';

const id = encodeURIComponent;

async function remove(credentials: ApiCredentials, path: string): Promise<void> {
  await request(credentials, path, { method: 'DELETE', isValid: isOk });
}

export function updateName(credentials: ApiCredentials, name: string): Promise<User> {
  return request(credentials, '/auth/me', { method: 'PUT', body: { name }, isValid: isUser });
}

// API keys

const isApiKey = object({
  key_id: string,
  name: string,
  key_prefix: string,
  scopes: array(string),
  rate_limit_per_min: number,
  last_used_at: nullable(string),
  revoked: boolean,
});
export type ApiKey = Infer<typeof isApiKey>;
const isApiKeyList = object({ api_keys: array(isApiKey) });
const isCreatedKey = object({ raw_key: string });

export async function listApiKeys(credentials: ApiCredentials, signal: AbortSignal): Promise<ApiKey[]> {
  return (await request(credentials, '/api-keys', { isValid: isApiKeyList, signal })).api_keys;
}

/** Returns the key itself, which the server only ever shows this once. */
export async function createApiKey(
  credentials: ApiCredentials,
  key: { name: string; scopes: ('read' | 'write')[]; rate_limit_per_min: number },
): Promise<string> {
  return (await request(credentials, '/api-keys', { method: 'POST', body: key, isValid: isCreatedKey })).raw_key;
}

export const revokeApiKey = (credentials: ApiCredentials, keyId: string) => remove(credentials, `/api-keys/${id(keyId)}`);

// Webhooks

const isWebhook = object({ webhook_id: string, url: string, events: array(string) });
export type Webhook = Infer<typeof isWebhook>;
const isWebhookList = object({ webhooks: array(isWebhook) });
const isCreatedWebhook = object({ signing_secret: string });
const isDelivery = object({
  delivery_id: string,
  event: string,
  status: string,
  http_status: nullable(number),
  error: nullable(string),
  created_at: nullable(string),
});
export type Delivery = Infer<typeof isDelivery>;
const isDeliveryList = object({ deliveries: array(isDelivery) });

export async function listWebhooks(credentials: ApiCredentials, signal: AbortSignal): Promise<Webhook[]> {
  return (await request(credentials, '/webhooks', { isValid: isWebhookList, signal })).webhooks;
}

/** Returns the signing secret, which the server only ever shows this once. */
export async function createWebhook(
  credentials: ApiCredentials,
  webhook: { url: string; events: string[] },
): Promise<string> {
  const created = await request(credentials, '/webhooks', { method: 'POST', body: webhook, isValid: isCreatedWebhook });
  return created.signing_secret;
}

export const deleteWebhook = (credentials: ApiCredentials, webhookId: string) =>
  remove(credentials, `/webhooks/${id(webhookId)}`);

export function testWebhook(credentials: ApiCredentials, webhookId: string): Promise<Delivery> {
  return request(credentials, `/webhooks/${id(webhookId)}/test`, {
    method: 'POST',
    isValid: isDelivery,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

export async function listDeliveries(credentials: ApiCredentials, webhookId: string): Promise<Delivery[]> {
  return (await request(credentials, `/webhooks/${id(webhookId)}/deliveries`, { isValid: isDeliveryList })).deliveries;
}

// Podcast feeds

const isFeed = object({
  sub_id: string,
  feed_url: string,
  title: string,
  output_lens: string,
  last_checked_at: nullable(string),
  last_error: nullable(string),
  ingested_count: number,
});
export type Feed = Infer<typeof isFeed>;
const isFeedList = object({ subscriptions: array(isFeed), watch_dir_enabled: boolean });
export type FeedList = Infer<typeof isFeedList>;
const isFeedCheck = object({ ingested: array(isOk), skipped: number, error: nullable(string) });
export type FeedCheck = Infer<typeof isFeedCheck>;

export function listFeeds(credentials: ApiCredentials, signal: AbortSignal): Promise<FeedList> {
  return request(credentials, '/subscriptions', { isValid: isFeedList, signal });
}

export function addFeed(
  credentials: ApiCredentials,
  feed: { feed_url: string; title: string | null; output_lens: string; auto_generate_lens: boolean },
): Promise<Feed> {
  return request(credentials, '/subscriptions', {
    method: 'POST',
    body: feed,
    isValid: isFeed,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

export const deleteFeed = (credentials: ApiCredentials, feedId: string) =>
  remove(credentials, `/subscriptions/${id(feedId)}`);

/** Looks for new episodes and downloads them, so this can take minutes. */
export function checkFeed(credentials: ApiCredentials, feedId: string): Promise<FeedCheck> {
  return request(credentials, `/subscriptions/${id(feedId)}/check`, {
    method: 'POST',
    isValid: isFeedCheck,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

// Connected apps

/** The server never sends saved secrets back, only a masked version. */
const isIntegrations = object({
  email_enabled: boolean,
  email_to: string,
  smtp_configured: boolean,
  slack_enabled: boolean,
  has_slack_webhook: boolean,
  slack_webhook_masked: string,
  notion_enabled: boolean,
  notion_parent_page_id: string,
  has_notion_token: boolean,
  notion_token_masked: string,
});
export type Integrations = Infer<typeof isIntegrations>;

/** Only what's included changes. */
export interface IntegrationsUpdate {
  email_enabled?: boolean;
  email_to?: string;
  slack_enabled?: boolean;
  slack_webhook_url?: string;
  clear_slack_webhook?: boolean;
  notion_enabled?: boolean;
  notion_parent_page_id?: string;
  notion_token?: string;
  clear_notion_token?: boolean;
}

export function getIntegrations(credentials: ApiCredentials, signal: AbortSignal): Promise<Integrations> {
  return request(credentials, '/integrations', { isValid: isIntegrations, signal });
}

export function updateIntegrations(credentials: ApiCredentials, update: IntegrationsUpdate): Promise<Integrations> {
  return request(credentials, '/integrations', { method: 'PUT', body: { ...update }, isValid: isIntegrations });
}

const isTestResult = object({ status: string, detail: optional(string) });

export async function testIntegration(credentials: ApiCredentials, provider: string): Promise<string> {
  const result = await request(credentials, `/integrations/test/${id(provider)}`, {
    method: 'POST',
    isValid: isTestResult,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
  return result.detail ?? 'Test sent.';
}

// Web sessions

const isSession = object({
  session_id: string,
  last_used_at: string,
  user_agent: string,
  ip_address: string,
});
export type Session = Infer<typeof isSession>;
const isSessionList = object({ sessions: array(isSession) });

export async function listSessions(credentials: ApiCredentials, signal: AbortSignal): Promise<Session[]> {
  return (await request(credentials, '/auth/sessions', { isValid: isSessionList, signal })).sessions;
}

export const endSession = (credentials: ApiCredentials, sessionId: string) =>
  remove(credentials, `/auth/sessions/${id(sessionId)}`);

export async function endAllSessions(credentials: ApiCredentials): Promise<void> {
  await request(credentials, '/auth/logout-all', { method: 'POST', isValid: isOk });
}

// Accuracy report

const isEvaluation = object({
  available: boolean,
  instructions: optional(string),
  command: optional(string),
  results: nullable(
    object({
      benchmark_name: string,
      generated_at: string,
      wer: number,
      pk: number,
      windowdiff: number,
      cases: array(object({ id: string, title: string, wer: number, ref_words: number })),
    }),
  ),
});
export type Evaluation = Infer<typeof isEvaluation>;

export function getEvaluation(credentials: ApiCredentials, signal: AbortSignal): Promise<Evaluation> {
  return request(credentials, '/evaluation', { isValid: isEvaluation, signal });
}
