import { buildRows, findActiveIndex, findActiveLine } from './timeline';

const at = (...starts: number[]) => starts.map((start) => ({ start }));
const line = (start: number) => ({ start, end: start + 1, text: `line ${start}`, speaker: null });
const chapter = (start: number) => ({ start, end: start + 10, title: `chapter ${start}`, summary: '' });

test('finds the last item that has started', () => {
  const items = at(1, 4, 9);
  expect([0, 1, 3.9, 4, 8, 9, 500].map((time) => findActiveIndex(items, time))).toEqual([-1, 0, 0, 1, 1, 2, 2]);
  expect(findActiveIndex([], 5)).toBe(-1);
});

test('forgives a seek that lands a hair early', () => {
  expect(findActiveIndex(at(1, 12.34), 12.339)).toBe(1);
});

test('agrees with a plain search on a long, uneven list', () => {
  const items = at(...Array.from({ length: 2_001 }, (_, index) => index * 2 + (index % 3)));
  for (let time = 0; time < 4_100; time += 7.3) {
    expect(findActiveIndex(items, time)).toBe(items.findLastIndex((item) => item.start <= time + 0.05));
  }
});

test('puts each heading above its first sentence, including on a tie', () => {
  const rows = buildRows([chapter(0), chapter(5)], [line(0), line(3), line(5), line(8)]);
  expect(rows.map((row) => `${row.type} ${row.start}`)).toEqual(['chapter 0', 'line 0', 'line 3', 'chapter 5', 'line 5', 'line 8']);
});

test('never highlights a heading', () => {
  const rows = buildRows([chapter(0), chapter(4)], [line(1), line(5)]);
  expect(findActiveLine(rows, 0.5)).toBe(-1);
  expect(findActiveLine(rows, 4.5)).toBe(1);
  expect(findActiveLine(rows, 5)).toBe(3);
});

test('names the speaker only where it changes', () => {
  const said = (start: number, speaker: string) => ({ ...line(start), speaker });
  const rows = buildRows([], [said(0, 'Asha'), said(1, 'Asha'), said(2, 'Ravi')]);
  expect(rows).toMatchObject([
    { index: 0, speaker: 'Asha' },
    { index: 1, speaker: null },
    { index: 2, speaker: 'Ravi' },
  ]);
});
