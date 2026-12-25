import { useEffect, useRef, useState } from 'react';

import { getMe, type ApiCredentials } from '@/api/client';
import { ApiError, errorMessage } from '@/api/errors';
import type { UploadResponse } from '@/api/types';
import { uploadRecording } from '@/api/upload';

import { validateAudioFile, type AudioFile } from './audio-file';
import { clearStagedFiles, findStagedFile, stageFile } from './file-staging';
import type { ServerOptions } from './options';

export type UploadState =
  | { step: 'idle'; error: string | null }
  | { step: 'ready'; file: AudioFile; error: string | null }
  | { step: 'uploading'; file: AudioFile; progress: number }
  | { step: 'done'; file: AudioFile; result: UploadResponse };

const IDLE: UploadState = { step: 'idle', error: null };

function initialState(): UploadState {
  try {
    const file = findStagedFile('recording');
    return file ? { step: 'ready', file, error: null } : IDLE;
  } catch {
    return IDLE;
  }
}

/** Uploads what was just recorded. It stays on the phone until the server has it, even if the app is closed. */
export function useUpload(credentials: ApiCredentials) {
  const [state, setState] = useState<UploadState>(initialState);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  /** Takes over the file at `uri` and gets it ready to upload under `name`. */
  async function select(uri: string, name: string) {
    const file = await stageFile(uri, name, 'recording');
    const problem = validateAudioFile(file);
    if (problem) {
      clearStagedFiles('recording');
      setState({ step: 'idle', error: problem });
    } else {
      setState({ step: 'ready', file, error: null });
    }
  }

  async function start(file: AudioFile, options: ServerOptions) {
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    setState({ step: 'uploading', file, progress: 0 });
    try {
      // FastAPI only checks the key after receiving the whole body, so check it before sending.
      await getMe(credentials, signal);
      const result = await uploadRecording(credentials, file.uri, {
        options,
        signal,
        onProgress: (progress) => {
          if (!signal.aborted) setState({ step: 'uploading', file, progress });
        },
      });
      clearStagedFiles('recording');
      setState({ step: 'done', file, result });
    } catch (error) {
      const cancelled = error instanceof ApiError && error.kind === 'cancelled';
      setState({ step: 'ready', file, error: cancelled ? null : errorMessage(error) });
    }
  }

  function cancel() {
    controllerRef.current?.abort();
  }

  function reset() {
    clearStagedFiles('recording');
    setState(IDLE);
  }

  return { state, select, start, cancel, reset };
}
