import { failureTitle, statusLabel } from '@/features/processing/job-stages';

import { formatDuration, parseServerDate } from './format';

test('formats durations', () => {
  expect([0, 59.6, 75, 3675].map(formatDuration)).toEqual(['0:00', '1:00', '1:15', '1:01:15']);
});

test('reads server times without a zone as UTC', () => {
  const expected = Date.UTC(2026, 11, 25, 20, 0, 0);
  expect(parseServerDate('2026-12-25T20:00:00')?.getTime()).toBe(expected);
  expect(parseServerDate('2026-12-25T20:00:00Z')?.getTime()).toBe(expected);
  expect(parseServerDate('2026-12-26T01:30:00+05:30')?.getTime()).toBe(expected);
  expect(parseServerDate('nonsense')).toBeNull();
});

test('labels known and unknown stages', () => {
  expect(statusLabel('segmenting')).toBe('Finding chapters');
  expect(statusLabel('audio_analysis')).toBe('Audio analysis');
  expect(failureTitle('transcription')).toBe('Processing failed while transcribing');
  expect(failureTitle('persistence')).toBe('Processing failed at: Persistence');
  expect(failureTitle(null)).toBe('Processing failed');
});
