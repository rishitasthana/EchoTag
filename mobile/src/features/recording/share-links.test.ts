import { clipLink, shareLink } from './share-links';

test('builds the links the web app understands', () => {
  expect(shareLink('http://web', 'abc')).toBe('http://web/shared/abc');
  expect(shareLink('http://web', 'abc', { time: 75.9, redact: true })).toBe('http://web/shared/abc?t=75&redact=true');
  expect(clipLink('http://web', 'abc', { start: 5, end: 20 })).toBe('http://web/shared/abc?t=5&start=5&end=20');
});
