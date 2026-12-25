import { File } from 'expo-file-system';

import { DEFAULT_OPTIONS, toServerOptions } from '@/features/upload/options';

import { uploadRecording } from './upload';

const mockUpload = jest.fn();
jest.mock('expo-file-system', () => ({
  UploadType: { MULTIPART: 1 },
  File: jest.fn(() => ({ upload: mockUpload })),
}));

const credentials = { baseUrl: 'http://10.0.0.2:8000', apiKey: 'etk_test' };
const send = (onProgress = jest.fn(), signal = new AbortController().signal) =>
  uploadRecording(credentials, 'file:///a.m4a', { options: toServerOptions(DEFAULT_OPTIONS), onProgress, signal });

beforeEach(() => mockUpload.mockReset());

test('sends the file to the upload endpoint with the key, and reports progress', async () => {
  const answer = { job_id: 'j1', status: 'queued', message: 'Queued' };
  mockUpload.mockImplementation(async (_url, options) => {
    options.onProgress({ bytesSent: 5, totalBytes: -1 });
    options.onProgress({ bytesSent: 5, totalBytes: 10 });
    return { status: 202, body: JSON.stringify(answer) };
  });
  const onProgress = jest.fn();
  await expect(send(onProgress)).resolves.toMatchObject({ job_id: 'j1' });
  expect(File).toHaveBeenCalledWith('file:///a.m4a');
  expect(mockUpload).toHaveBeenCalledWith(
    'http://10.0.0.2:8000/api/v1/upload',
    expect.objectContaining({ fieldName: 'file', headers: { 'X-API-Key': 'etk_test' } }),
  );
  expect(JSON.parse(mockUpload.mock.calls[0][1].parameters.options)).toMatchObject({ whisper_model: 'small' });
  expect(onProgress.mock.calls).toEqual([[0.5]]);
});

test("passes on the server's reason for refusing a file", async () => {
  mockUpload.mockResolvedValue({ status: 415, body: '{"detail":"Unsupported file"}' });
  await expect(send()).rejects.toMatchObject({ kind: 'http', status: 415, message: 'Unsupported file' });
});

test('tells a lost connection apart from a cancelled upload', async () => {
  mockUpload.mockRejectedValue(new Error('native failure'));
  await expect(send()).rejects.toMatchObject({ kind: 'network' });
  const controller = new AbortController();
  controller.abort();
  await expect(send(undefined, controller.signal)).rejects.toMatchObject({ kind: 'cancelled' });
});
