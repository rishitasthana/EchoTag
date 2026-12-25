import type { Chapter, TranscriptSegment } from '@/api/types';

/**
 * The transcript positions that belong to a chapter, found the same way as `_infer_sentence_indices` in
 * backend/pipeline/chapter_editor.py, because the server refuses to split at a sentence outside the chapter.
 */
export function chapterSentences(
  { start, end, sentence_indices: known }: Pick<Chapter, 'start' | 'end' | 'sentence_indices'>,
  transcript: readonly TranscriptSegment[],
): number[] {
  const valid = (known ?? []).filter((index) => index >= 0 && index < transcript.length);
  if (valid.length > 0) return [...new Set(valid)].sort((a, b) => a - b);
  return transcript.flatMap((segment, index) => {
    const middle = (segment.start + segment.end) / 2;
    return middle >= start - 0.25 && middle <= end + 0.25 ? [index] : [];
  });
}
