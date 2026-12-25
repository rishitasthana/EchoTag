import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useRef, useState } from 'react';

import { getMe, type ApiCredentials } from '@/api/client';
import { ApiError, errorMessage } from '@/api/errors';
import type { UploadResponse } from '@/api/types';
import { uploadRecording } from '@/api/upload';

import { validateAudioFile, type AudioFile } from './audio-file';
import { clearStagedFiles, findStagedFile, stageFile, type StagingArea } from './file-staging';

export type UploadState =
  | { step: 'idle'; error: string | null }
  | { step: 'ready'; file: AudioFile; error: string | null }
  | { step: 'uploading'; file: AudioFile; progress: number }
  | { step: 'done'; file: AudioFile; result: UploadResponse };

const IDLE: UploadState = { step: 'idle', error: null };

function initialState(area: StagingArea): UploadState {
  if (area !== 'recording') return IDLE;
  try {
    const file = findStagedFile(area);
    return file ? { step: 'ready', file, error: null } : IDLE;
  } catch {
    return IDLE;
  }
}

export function useUpload(credentials: ApiCredentials, area: StagingArea = 'picked') {
  const [state, setState] = useState<UploadState>(() => initialState(area));
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  /** Takes over the file at `uri` and gets it ready to upload under `name`. */
  async function select(uri: string, name: string) {
    const file = await stageFile(uri, name, area);
    const problem = validateAudioFile(file);
    if (problem) {
      clearStagedFiles(area);
      setState({ step: 'idle', error: problem });
    } else {
      setState({ step: 'ready', file, error: null });
    }
  }

  async function pick() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['audio/*', 'application/ogg'] });
      if (picked.canceled) return;
      const [asset] = picked.assets;
      await select(asset.uri, asset.name);
    } catch {
      setState({ step: 'idle', error: "That file couldn't be opened. Try another one." });
    }
  }

  async function start(file: AudioFile) {
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    setState({ step: 'uploading', file, progress: 0 });
    try {
      // FastAPI only checks the key after receiving the whole body, so check it before sending.
      await getMe(credentials, signal);
      const result = await uploadRecording(credentials, file.uri, {
        signal,
        onProgress: (progress) => {
          if (!signal.aborted) setState({ step: 'uploading', file, progress });
        },
      });
      clearStagedFiles(area);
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
    clearStagedFiles(area);
    setState(IDLE);
  }

  return { state, select, pick, start, cancel, reset };
}
