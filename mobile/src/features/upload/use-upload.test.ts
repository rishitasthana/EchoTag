import { act, renderHook } from '@testing-library/react-native';

import { getMe } from '@/api/client';
import { ApiError } from '@/api/errors';
import { uploadRecording } from '@/api/upload';

import { clearStagedFiles, findStagedFile, stageFile } from './file-staging';
import { DEFAULT_OPTIONS, toServerOptions } from './options';
import { useUpload } from './use-upload';

jest.mock('@/api/client', () => ({ getMe: jest.fn() }));
jest.mock('@/api/upload', () => ({ uploadRecording: jest.fn() }));
jest.mock('./file-staging', () => ({
  stageFile: jest.fn(),
  clearStagedFiles: jest.fn(),
  findStagedFile: jest.fn(),
}));

const credentials = { baseUrl: 'http://server', apiKey: 'etk_test' };
const options = toServerOptions(DEFAULT_OPTIONS);
const file = { uri: 'file:///talk.mp3', name: 'talk.mp3', size: 100 };

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(stageFile).mockResolvedValue(file);
  jest.mocked(getMe).mockResolvedValue({ user_id: 'u', email: 'e', name: 'n' });
});

test('uploads a recording, reports progress and cleans up', async () => {
  let finish = (_: { job_id: string; message: string }) => {};
  jest.mocked(uploadRecording).mockImplementation((_c, _uri, { onProgress }) => {
    onProgress(0.4);
    return new Promise((resolve) => (finish = resolve));
  });
  const { result } = await renderHook(() => useUpload(credentials));

  await act(() => result.current.select('file:///uuid.mp3', 'talk.mp3'));
  expect(result.current.state).toEqual({ step: 'ready', file, error: null });

  let started = Promise.resolve();
  await act(async () => {
    started = result.current.start(file, options);
  });
  expect(result.current.state).toEqual({ step: 'uploading', file, progress: 0.4 });

  await act(async () => {
    finish({ job_id: 'j1', message: 'Job queued for processing' });
    await started;
  });
  expect(result.current.state).toMatchObject({ step: 'done', result: { job_id: 'j1' } });
  expect(clearStagedFiles).toHaveBeenCalled();
});

test('does not send the file when the key is rejected, and keeps it for a retry', async () => {
  jest.mocked(getMe).mockRejectedValue(new ApiError('http', 'Key rejected', 401));
  const { result } = await renderHook(() => useUpload(credentials));

  await act(() => result.current.start(file, options));

  expect(uploadRecording).not.toHaveBeenCalled();
  expect(clearStagedFiles).not.toHaveBeenCalled();
  expect(result.current.state).toEqual({ step: 'ready', file, error: 'Key rejected' });
});

test('cancelling aborts the upload without showing an error', async () => {
  jest.mocked(uploadRecording).mockImplementation(
    (_c, _uri, { signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new ApiError('cancelled', 'Upload cancelled.')));
      }),
  );
  const { result } = await renderHook(() => useUpload(credentials));
  let started = Promise.resolve();
  await act(async () => {
    started = result.current.start(file, options);
  });

  await act(async () => {
    result.current.cancel();
    await started;
  });

  expect(result.current.state).toEqual({ step: 'ready', file, error: null });
});

test('rejects an unsupported file before upload', async () => {
  jest.mocked(stageFile).mockResolvedValue({ ...file, name: 'notes.pdf' });
  const { result } = await renderHook(() => useUpload(credentials));

  await act(() => result.current.select('file:///uuid.mp3', 'talk.mp3'));

  expect(result.current.state).toMatchObject({ step: 'idle', error: expect.stringContaining('supported format') });
});

test('offers a recording that was never uploaded', async () => {
  jest.mocked(findStagedFile).mockReturnValue(file);
  const { result } = await renderHook(() => useUpload(credentials));
  expect(result.current.state).toEqual({ step: 'ready', file, error: null });
  await act(async () => result.current.reset());
  expect(clearStagedFiles).toHaveBeenCalledWith('recording');
});
