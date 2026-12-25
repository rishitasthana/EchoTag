import type { Chapter, TranscriptSegment } from '@/api/types';

export type TranscriptRow =
  | { type: 'chapter'; start: number; title: string }
  /** `index` is the sentence's place in the transcript. `speaker` is only set where the speaker changes. */
  | { type: 'line'; start: number; text: string; index: number; speaker: string | null };

/** Seeking to 12.34s can land on 12.339s, which would highlight the line before the one tapped. */
const SEEK_TOLERANCE_SECONDS = 0.05;

interface Timed {
  start: number;
}

/**
 * Index of the last item that has started by `time`, or -1 before the first one. Items must be sorted
 * by start time. In a pause between two sentences this stays on the earlier one, so the highlight
 * doesn't flicker. Binary search needs about 12 steps for 4,000 sentences.
 */
export function findActiveIndex(items: readonly Timed[], time: number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (items[middle].start <= time + SEEK_TOLERANCE_SECONDS) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** One flat, time-ordered list, with each chapter heading above the first sentence that starts with or after it. */
export function buildRows(
  chapters: readonly Pick<Chapter, 'start' | 'title'>[],
  segments: readonly TranscriptSegment[],
): TranscriptRow[] {
  const headings = chapters.map(({ start, title }): TranscriptRow => ({ type: 'chapter', start, title }));
  const lines = segments.map(({ start, text, speaker }, index): TranscriptRow => {
    const isChange = index === 0 || segments[index - 1].speaker !== speaker;
    return { type: 'line', start, text, index, speaker: isChange && speaker ? speaker : null };
  });
  // Array sort is stable, so on a tie the heading stays above its first sentence.
  return [...headings, ...lines].sort((a, b) => a.start - b.start);
}

/** Like findActiveIndex, but skips headings: until a chapter's first sentence starts, the last one stays highlighted. */
export function findActiveLine(rows: readonly TranscriptRow[], time: number): number {
  let index = findActiveIndex(rows, time);
  while (index >= 0 && rows[index].type === 'chapter') index -= 1;
  return index;
}
