import { toSafeFileName, validateAudioFile } from './audio-file';

const MB = 1024 * 1024;

test('accepts supported files up to exactly 500 MB', () => {
  expect(validateAudioFile({ name: 'Lecture.MP3', size: 500 * MB })).toBeNull();
});

test.each([
  ['notes.pdf', 10, "isn't a supported format"],
  ['no-extension', 10, "isn't a supported format"],
  ['.mp3', 10, "isn't a supported format"],
  ['empty.mp3', 0, 'is empty'],
  ['huge.wav', 500 * MB + 1, 'larger than the 500 MB limit'],
])('rejects %s (%d bytes)', (name, size, reason) => {
  expect(validateAudioFile({ name, size })).toContain(reason);
});

test('keeps readable names, including non-English ones', () => {
  expect(toSafeFileName('Week 1. Intro.m4a')).toBe('Week 1. Intro.m4a');
  expect(toSafeFileName('व्याख्यान.M4A')).toBe('व्याख्यान.m4a');
});

test('removes characters that break file paths or multipart headers', () => {
  expect(toSafeFileName('a/b"c\r\nd:e.mp3')).toBe('a_b_c__d_e.mp3');
});

test('fits the 255-byte file name limit without splitting an emoji', () => {
  const safe = toSafeFileName(`${'🎧'.repeat(300)}.mp3`);
  expect(new TextEncoder().encode(safe).length).toBeLessThanOrEqual(255);
  expect(safe).not.toContain('\ufffd');
});
