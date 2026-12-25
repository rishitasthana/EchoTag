import { toMono } from './resample';

const pcm = (...samples: number[]) => new Int16Array(samples).buffer;
const samples = (data: ArrayBuffer) => [...new Int16Array(data)];

test('leaves sound alone when it already fits', () => {
  const data = pcm(1, 2, 3);
  expect(toMono(data, 1, 16_000, 16_000)).toBe(data);
});

test('lowers the rate and joins two channels', () => {
  expect(samples(toMono(pcm(3, 6, 9, 30, 30, 30), 1, 48_000, 16_000))).toEqual([6, 30]);
  expect(samples(toMono(pcm(10, 20, -10, -30), 2, 16_000, 16_000))).toEqual([15, -20]);
});

test('keeps the length right for rates that do not divide evenly, and for a lower rate', () => {
  const second = new Int16Array(44_100).fill(7).buffer;
  const lowered = samples(toMono(second, 1, 44_100, 16_000));
  expect(lowered).toHaveLength(16_000);
  expect(new Set(lowered)).toEqual(new Set([7]));
  expect(samples(toMono(pcm(1, 2), 1, 8_000, 16_000))).toEqual([1, 1, 2, 2]);
});
