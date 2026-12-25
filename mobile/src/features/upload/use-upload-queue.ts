import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useRef, useState } from 'react';

import { getMe, type ApiCredentials } from '@/api/client';
import { errorMessage } from '@/api/errors';
import type { UploadResponse } from '@/api/types';
import { uploadRecording } from '@/api/upload';

import { validateAudioFile, type AudioFile } from './audio-file';
import { clearStagedFiles, deleteStagedFile, stageFile } from './file-staging';
import type { ServerOptions } from './options';

export type QueuedUpload = { file: AudioFile } & (
  | { step: 'waiting'; error: string | null }
  | { step: 'uploading'; progress: number }
  | { step: 'done'; result: UploadResponse }
);

/** Uploads picked files one after another, so a slow connection isn't shared and one failure doesn't stop the rest. */
export function useUploadQueue(credentials: ApiCredentials) {
  const [items, setItems] = useState<QueuedUpload[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      // Left behind if the app closed before these were uploaded. The originals are still where they were picked.
      clearStagedFiles('picked');
    } catch {
      // Only costs some space until the system clears the cache.
    }
    return () => controllerRef.current?.abort();
  }, []);

  // Each picked file has its own copy, so the address identifies it.
  const replace = (next: QueuedUpload) =>
    setItems((current) => current.map((item) => (item.file.uri === next.file.uri ? next : item)));

  async function pick() {
    setError(null);
    const problems: string[] = [];
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['audio/*', 'video/*', 'application/ogg'],
        multiple: true,
      });
      for (const asset of picked.assets ?? []) {
        const file = await stageFile(asset.uri, asset.name, 'picked');
        const problem = validateAudioFile(file);
        if (problem) {
          deleteStagedFile(file);
          problems.push(problem);
        } else {
          setItems((current) => [...current, { file, step: 'waiting', error: null }]);
        }
      }
    } catch {
      problems.push("A file couldn't be opened. Try another one.");
    }
    if (problems.length > 0) setError(problems.join('\n'));
  }

  async function start(options: ServerOptions) {
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    setIsUploading(true);
    setError(null);
    try {
      // FastAPI only checks the key after receiving the whole body, so check it before sending.
      await getMe(credentials, signal);
      for (const { file, step } of items) {
        if (step === 'done') continue;
        if (signal.aborted) break;
        replace({ file, step: 'uploading', progress: 0 });
        try {
          const result = await uploadRecording(credentials, file.uri, {
            options,
            signal,
            onProgress: (progress) => {
              if (!signal.aborted) replace({ file, step: 'uploading', progress });
            },
          });
          replace({ file, step: 'done', result });
          deleteStagedFile(file);
        } catch (caught) {
          replace({ file, step: 'waiting', error: signal.aborted ? null : errorMessage(caught) });
        }
      }
    } catch (caught) {
      if (!signal.aborted) setError(errorMessage(caught));
    }
    setIsUploading(false);
  }

  function remove({ file }: QueuedUpload) {
    deleteStagedFile(file);
    setItems((current) => current.filter((item) => item.file.uri !== file.uri));
  }

  return { items, error, isUploading, pick, start, remove, cancel: () => controllerRef.current?.abort() };
}
