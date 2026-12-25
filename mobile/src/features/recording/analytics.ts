import type { JobDetails, TranscriptSegment } from '@/api/types';

const TOP_WORDS = 8;
/** Leaves out most short filler words, such as "the" and "and". */
const MIN_WORD_LENGTH = 4;

export interface SpeakerStats {
  name: string;
  seconds: number;
  /** Of the whole recording, from 0 to 100. */
  percent: number;
  words: number;
  turns: number;
  wordsPerMinute: number;
}

/** Letters, digits and accents in any language, so Hindi or Japanese recordings count too. */
function wordsIn(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{M}\p{N}_]+/gu) ?? [];
}

function percentOf(part: number, whole: number): number {
  return whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0;
}

export function speakerStats(transcript: readonly TranscriptSegment[], duration: number): SpeakerStats[] {
  const byName = new Map<string, { seconds: number; words: number; turns: number }>();
  let previous: string | null = null;
  for (const { start, end, text, speaker } of transcript) {
    const name = speaker || 'Speaker 1';
    const stats = byName.get(name) ?? { seconds: 0, words: 0, turns: 0 };
    stats.seconds += Math.max(0, end - start);
    stats.words += wordsIn(text).length;
    if (name !== previous) stats.turns += 1;
    byName.set(name, stats);
    previous = name;
  }
  return [...byName].map(([name, stats]) => ({
    ...stats,
    name,
    percent: percentOf(stats.seconds, duration),
    wordsPerMinute: stats.seconds > 0 ? Math.round(stats.words / (stats.seconds / 60)) : 0,
  }));
}

export function topWords(transcript: readonly TranscriptSegment[]): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { text } of transcript) {
    for (const word of wordsIn(text)) {
      if (Array.from(word).length >= MIN_WORD_LENGTH) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, TOP_WORDS);
}

export function pauseStats(pauses: JobDetails['dead_air_timestamps'], duration: number) {
  const seconds = pauses.reduce((total, { start, end }) => total + Math.max(0, end - start), 0);
  return { count: pauses.length, seconds: Math.round(seconds), percent: percentOf(seconds, duration) };
}

export function fillersPerMinute(count: number, duration: number): number {
  return duration > 0 ? Math.round((count / (duration / 60)) * 10) / 10 : 0;
}
