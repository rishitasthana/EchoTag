import { chapterSentences } from './chapter-sentences';

const transcript = [0, 10, 20, 30].map((start) => ({ start, end: start + 10, text: 'Text.', speaker: null }));

test('uses the positions the server saved', () => {
  expect(chapterSentences({ start: 0, end: 5, sentence_indices: [2, 1, 2, 99] }, transcript)).toEqual([1, 2]);
});

test('otherwise goes by the middle of each sentence', () => {
  expect(chapterSentences({ start: 10, end: 30, sentence_indices: null }, transcript)).toEqual([1, 2]);
});
