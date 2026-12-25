/** Features that work across all recordings: search, entities, playlists, compare and vocabulary. */
import { request, SLOW_TIMEOUT_MS, type ApiCredentials } from './client';
import { array, nullable, number, object, string, type Infer } from './schema';
import { isOk } from './types';

const isSearchResults = object({
  results: array(
    object({
      job_id: string,
      title: string,
      recording_title: nullable(string),
      timestamp: number,
      time_formatted: string,
      chapter_title: nullable(string),
      snippet: string,
      type: string,
    }),
  ),
});
export type SearchResult = Infer<typeof isSearchResults>['results'][number];

export async function searchRecordings(
  credentials: ApiCredentials,
  query: string,
  signal: AbortSignal,
): Promise<SearchResult[]> {
  const path = `/search?q=${encodeURIComponent(query)}`;
  // The first search after a restart loads the language model, which can take a while.
  return (await request(credentials, path, { isValid: isSearchResults, signal, timeoutMs: SLOW_TIMEOUT_MS })).results;
}

const isEntity = object({ type: string, value: string, count: number, recordings_count: number });
export type Entity = Infer<typeof isEntity>;
const isEntityList = object({ entities: array(isEntity) });

export async function listEntities(credentials: ApiCredentials, signal: AbortSignal): Promise<Entity[]> {
  return (await request(credentials, '/entities', { isValid: isEntityList, signal, timeoutMs: SLOW_TIMEOUT_MS })).entities;
}

const isMentionList = object({
  mentions: array(
    object({
      job_id: string,
      recording_title: string,
      chapter_title: string,
      timestamp: number,
      time_formatted: string,
      snippet: string,
    }),
  ),
});
export type Mention = Infer<typeof isMentionList>['mentions'][number];

export async function listMentions(
  credentials: ApiCredentials,
  type: string,
  value: string,
  signal: AbortSignal,
): Promise<Mention[]> {
  const path = `/entities/${encodeURIComponent(type)}/${encodeURIComponent(value)}`;
  return (await request(credentials, path, { isValid: isMentionList, signal, timeoutMs: SLOW_TIMEOUT_MS })).mentions;
}

const isPlaylist = object({
  playlist_id: string,
  query: string,
  title: string,
  clips: array(
    object({
      job_id: string,
      recording_title: string,
      chapter_title: nullable(string),
      start: number,
      end: number,
    }),
  ),
});
export type Playlist = Infer<typeof isPlaylist>;
export type PlaylistClip = Playlist['clips'][number];
const isPlaylistList = object({ playlists: array(isPlaylist) });

function playlistPath(id: string): string {
  return `/playlists/${encodeURIComponent(id)}`;
}

export async function listPlaylists(credentials: ApiCredentials, signal: AbortSignal): Promise<Playlist[]> {
  return (await request(credentials, '/playlists', { isValid: isPlaylistList, signal })).playlists;
}

export function getPlaylist(credentials: ApiCredentials, id: string, signal: AbortSignal): Promise<Playlist> {
  return request(credentials, playlistPath(id), { isValid: isPlaylist, signal });
}

export function createPlaylist(credentials: ApiCredentials, query: string, title: string | null): Promise<Playlist> {
  return request(credentials, '/playlists', {
    method: 'POST',
    body: { query, title },
    isValid: isPlaylist,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

export async function deletePlaylist(credentials: ApiCredentials, id: string): Promise<void> {
  await request(credentials, playlistPath(id), { method: 'DELETE', isValid: isOk });
}

const isComparedRecording = object({ job_id: string, title: string, duration: number, chapters_count: number });
const isComparedChapter = object({ title: string, start: number, time_formatted: string });
const isComparison = object({
  a: isComparedRecording,
  b: isComparedRecording,
  shared_topics: array(string),
  unique_to_a: array(string),
  unique_to_b: array(string),
  aligned_chapters: array(object({ similarity: number, a_chapter: isComparedChapter, b_chapter: isComparedChapter })),
  diff_summary: string,
});
export type Comparison = Infer<typeof isComparison>;

export function compareRecordings(credentials: ApiCredentials, a: string, b: string): Promise<Comparison> {
  return request(credentials, '/compare', {
    method: 'POST',
    body: { a, b },
    isValid: isComparison,
    timeoutMs: SLOW_TIMEOUT_MS,
  });
}

const isTerm = object({ term_id: string, term: string });
export type VocabularyTerm = Infer<typeof isTerm>;
const isTermList = object({ terms: array(isTerm) });

export async function listVocabulary(credentials: ApiCredentials, signal: AbortSignal): Promise<VocabularyTerm[]> {
  return (await request(credentials, '/vocabulary', { isValid: isTermList, signal })).terms;
}

export function addTerm(credentials: ApiCredentials, term: string): Promise<VocabularyTerm> {
  return request(credentials, '/vocabulary', { method: 'POST', body: { term }, isValid: isTerm });
}

export async function deleteTerm(credentials: ApiCredentials, termId: string): Promise<void> {
  await request(credentials, `/vocabulary/${encodeURIComponent(termId)}`, { method: 'DELETE', isValid: isOk });
}
