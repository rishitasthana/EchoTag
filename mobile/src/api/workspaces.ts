/** Workspaces: groups of people who share recordings, each with a role. */
import { request, SLOW_TIMEOUT_MS, type ApiCredentials } from './client';
import { array, boolean, number, object, optional, string, type Infer } from './schema';
import { isOk } from './types';

const isSummary = object({ workspace_id: string, name: string, role: string, members_count: number, recordings_count: number });
const isSummaryList = object({ workspaces: array(isSummary) });
export type WorkspaceSummary = Infer<typeof isSummary>;

const isWorkspace = object({
  workspace_id: string,
  name: string,
  role: string,
  members: array(object({ user_id: string, name: string, email: string, role: string })),
  recordings: array(
    object({ job_id: string, title: string, status: string, duration: number, upload_time: optional(string), owner_name: string }),
  ),
});
export type Workspace = Infer<typeof isWorkspace>;

const path = (id: string, rest = '') => `/workspaces/${encodeURIComponent(id)}${rest}`;

export async function listWorkspaces(credentials: ApiCredentials, signal?: AbortSignal): Promise<WorkspaceSummary[]> {
  return (await request(credentials, '/workspaces', { isValid: isSummaryList, signal })).workspaces;
}

export function getWorkspace(credentials: ApiCredentials, id: string, signal?: AbortSignal): Promise<Workspace> {
  return request(credentials, path(id), { isValid: isWorkspace, signal });
}

export async function createWorkspace(credentials: ApiCredentials, name: string): Promise<string> {
  return (await request(credentials, '/workspaces', { method: 'POST', body: { name }, isValid: isSummary })).workspace_id;
}

export type InviteRole = 'viewer' | 'editor';

/** Resolves to the secret part of the link, which the server never shows again. */
export async function createInvite(credentials: ApiCredentials, id: string, role: InviteRole): Promise<string> {
  const isValid = object({ token: string });
  return (await request(credentials, path(id, '/invites'), { method: 'POST', body: { role }, isValid })).token;
}

const isInvite = object({ workspace_id: string, workspace_name: string, role: string, already_member: boolean });
export type Invite = Infer<typeof isInvite>;

const invitePath = (token: string) => `/workspace-invites/${encodeURIComponent(token)}`;

export function getInvite(credentials: ApiCredentials, token: string): Promise<Invite> {
  return request(credentials, invitePath(token), { isValid: isInvite });
}

export async function acceptInvite(credentials: ApiCredentials, token: string): Promise<void> {
  await request(credentials, `${invitePath(token)}/accept`, { method: 'POST', isValid: isSummary });
}

/** The secret part of an invite link, or null when the text isn't one. */
export function inviteToken(link: string): string | null {
  return /\/join\/([\w-]{16,})\/?$/.exec(link.trim())?.[1] ?? null;
}

export async function shareWithWorkspace(credentials: ApiCredentials, id: string, jobId: string): Promise<void> {
  await request(credentials, path(id, `/recordings/${encodeURIComponent(jobId)}`), { method: 'PUT', isValid: isOk });
}

export async function unshareFromWorkspace(credentials: ApiCredentials, id: string, jobId: string): Promise<void> {
  await request(credentials, path(id, `/recordings/${encodeURIComponent(jobId)}`), { method: 'DELETE', isValid: isOk });
}

const isLibraryAnswer = object({
  answer: string,
  engine: string,
  recordings_searched: number,
  citations: array(
    object({
      number,
      job_id: string,
      recording_title: string,
      speaker: optional(string),
      start: number,
      time_formatted: string,
      snippet: string,
    }),
  ),
});
export type LibraryAnswer = Infer<typeof isLibraryAnswer>;

/** Answers from every recording the user can see, or only from those in one workspace. */
export function askLibrary(credentials: ApiCredentials, question: string, workspaceId: string | null): Promise<LibraryAnswer> {
  return request(credentials, '/ask', {
    method: 'POST',
    body: { question, workspace_id: workspaceId },
    isValid: isLibraryAnswer,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}
