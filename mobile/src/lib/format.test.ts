import { failureTitle, statusLabel } from '@/features/processing/job-stages';

import { formatDuration, formatElapsed, parseServerDate, parseDuration } from './format';

test('formats durations', () => {
  expect([0, 59.6, 75, 3675].map(formatDuration)).toEqual(['0:00', '0:59', '1:15', '1:01:15']);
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

test('reads times the way they are shown', () => {
  expect(['1:15', '1:01:15', ' 90 ', '0:00'].map(parseDuration)).toEqual([75, 3675, 90, 0]);
  expect(['', '1:', 'abc', '-5', '1:2:3:4'].map(parseDuration)).toEqual([null, null, null, null, null]);
});

test('says how long something took', () => {
  expect([0.2, 59.7, 75, 3675, 200_000].map(formatElapsed)).toEqual(['under 1 s', '1 min 0 s', '1 min 15 s', '1 h 1 min', '2 days']);
});
