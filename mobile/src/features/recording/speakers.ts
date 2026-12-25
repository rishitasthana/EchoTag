import type { TranscriptSegment } from '@/api/types';

/** Everyone who speaks, in the order they're first heard. */
export function listSpeakers(transcript: readonly TranscriptSegment[]): string[] {
  return [...new Set(transcript.flatMap(({ speaker }) => (speaker ? [speaker] : [])))];
}
