import { act, renderHook } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';

import { getMe } from '@/api/client';
import { ApiError } from '@/api/errors';
import { uploadRecording } from '@/api/upload';

import { deleteStagedFile, stageFile } from './file-staging';
import { DEFAULT_OPTIONS, toServerOptions } from './options';
import { useUploadQueue } from './use-upload-queue';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('@/api/client', () => ({ getMe: jest.fn() }));
jest.mock('@/api/upload', () => ({ uploadRecording: jest.fn() }));
jest.mock('./file-staging', () => ({ stageFile: jest.fn(), clearStagedFiles: jest.fn(), deleteStagedFile: jest.fn() }));

const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
const options = toServerOptions(DEFAULT_OPTIONS);
const steps = (items: { step: string }[]) => items.map(({ step }) => step);

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(stageFile).mockImplementation(async (uri, name) => ({ uri: `staged/${uri}`, name, size: 100 }));
  jest.mocked(getMe).mockResolvedValue({ user_id: 'u', email: 'e', name: 'n' });
  jest.mocked(uploadRecording).mockImplementation(async (_c, uri) => ({ job_id: uri, message: 'Queued' }));
});

async function renderWith(...names: string[]) {
  jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({
    canceled: false,
    assets: names.map((name) => ({ uri: name, name, lastModified: 0 })),
  });
  const hook = await renderHook(() => useUploadQueue(credentials));
  await act(() => hook.result.current.pick());
  return hook;
}

test('keeps the good files and explains the bad one', async () => {
  const { result } = await renderWith('a.mp3', 'notes.pdf', 'b.mp4');
  expect(result.current.items.map(({ file }) => file.name)).toEqual(['a.mp3', 'b.mp4']);
  expect(result.current.error).toContain('notes.pdf');
});

test('one failure does not stop the rest, and only the failed file is sent again', async () => {
  const { result } = await renderWith('a.mp3', 'b.mp3');
  jest.mocked(uploadRecording).mockRejectedValueOnce(new ApiError('network', 'offline'));
  await act(() => result.current.start(options));
  expect(result.current.items).toMatchObject([{ step: 'waiting', error: 'offline' }, { step: 'done' }]);
  expect(jest.mocked(deleteStagedFile).mock.calls).toEqual([[expect.objectContaining({ name: 'b.mp3' })]]);

  await act(() => result.current.start(options));
  expect(steps(result.current.items)).toEqual(['done', 'done']);
  expect(uploadRecording).toHaveBeenCalledTimes(3);
});

test('cancelling stops this file and the ones after it, without an error', async () => {
  const { result } = await renderWith('a.mp3', 'b.mp3');
  jest.mocked(uploadRecording).mockImplementation(
    (_c, _uri, { signal }) =>
      new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new ApiError('cancelled', 'x')))),
  );
  let started = Promise.resolve();
  await act(async () => {
    started = result.current.start(options);
  });
  await act(async () => {
    result.current.cancel();
    await started;
  });
  expect(result.current).toMatchObject({ isUploading: false, error: null });
  expect(result.current.items).toMatchObject([{ step: 'waiting', error: null }, { step: 'waiting', error: null }]);
  expect(uploadRecording).toHaveBeenCalledTimes(1);
});

test('sends nothing when the key is rejected', async () => {
  const { result } = await renderWith('a.mp3');
  jest.mocked(getMe).mockRejectedValue(new ApiError('http', 'Key rejected', 401));
  await act(() => result.current.start(options));
  expect(uploadRecording).not.toHaveBeenCalled();
  expect(result.current).toMatchObject({ error: 'Key rejected', isUploading: false });
});
