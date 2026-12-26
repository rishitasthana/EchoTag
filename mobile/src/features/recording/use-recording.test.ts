import { act, renderHook } from '@testing-library/react-native';

import { getRedactedDetails } from '@/api/jobs';
import { makeJobDetails } from '@/test/fixtures';

import { useRecording } from './use-recording';

jest.mock('@/api/jobs', () => ({ getRedactedDetails: jest.fn() }));

const credentials = { baseUrl: 'http://server', apiKey: 'key' };

test.each([
  ['owner', true, true],
  ['editor', false, true],
  ['viewer', false, false],
  // Servers from before workspaces don't send a role.
  [undefined, true, true],
])('role %s', async (access_role, isOwner, canEdit) => {
  const { result } = await renderHook(() => useRecording(credentials, 'j1', 'Talk', makeJobDetails({ access_role })));
  expect(result.current).toMatchObject({ isOwner, canEdit });
});

test('nothing can be edited while personal details are hidden', async () => {
  jest.mocked(getRedactedDetails).mockResolvedValue(makeJobDetails());
  const { result } = await renderHook(() => useRecording(credentials, 'j1', 'Talk', makeJobDetails()));
  await act(() => result.current.setRedacted(true));
  expect(result.current).toMatchObject({ isRedacted: true, isOwner: true, canEdit: false });
});
