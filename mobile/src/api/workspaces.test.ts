import { inviteToken } from './workspaces';

test('finds the secret part of an invite link', () => {
  const token = 'WnS29XQAQMcUHQmh8j_nmbkUYKN0E8ph';
  expect(inviteToken(` http://192.168.1.5:5173/join/${token} `)).toBe(token);
  expect(inviteToken(`https://echotag.example/join/${token}/`)).toBe(token);
  expect(['', token, 'https://echotag.example/shared/abc', 'https://echotag.example/join/'].map(inviteToken)).toEqual([
    null,
    null,
    null,
    null,
  ]);
});
