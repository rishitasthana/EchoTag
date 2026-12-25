import { fillersPerMinute, pauseStats, speakerStats, topWords } from './analytics';

const line = (start: number, end: number, speaker: string | null, text: string) => ({ start, end, speaker, text });

test('counts talk time, words, turns and speed for each speaker', () => {
  const transcript = [line(0, 20, 'Asha', 'One two three.'), line(20, 30, 'Asha', 'Four.'), line(30, 60, 'Ravi', "It's five")];
  expect(speakerStats(transcript, 60)).toEqual([
    { name: 'Asha', seconds: 30, percent: 50, words: 4, turns: 1, wordsPerMinute: 8 },
    { name: 'Ravi', seconds: 30, percent: 50, words: 3, turns: 1, wordsPerMinute: 6 },
  ]);
});

test('finds the most used longer words, in any language', () => {
  const transcript = [line(0, 1, null, 'The Scheduler picks. the scheduler'), line(1, 2, null, 'विज्ञान विज्ञान विज्ञान')];
  expect(topWords(transcript).slice(0, 2)).toEqual([
    { word: 'विज्ञान', count: 3 },
    { word: 'scheduler', count: 2 },
  ]);
});

test('an empty recording gives zeros, not errors', () => {
  expect(speakerStats([], 0)).toEqual([]);
  expect(pauseStats([], 0)).toEqual({ count: 0, seconds: 0, percent: 0 });
  expect(fillersPerMinute(3, 0)).toBe(0);
  expect(pauseStats([{ start: 2, end: 8 }], 60)).toEqual({ count: 1, seconds: 6, percent: 10 });
});
