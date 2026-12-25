import { Directory, File, Paths } from 'expo-file-system';

import { toSafeFileName, type AudioFile } from './audio-file';

/**
 * Picked files and recordings are kept apart, so choosing a file never deletes a recording that hasn't
 * been uploaded. A recording is the only copy, so it goes in a folder the system doesn't clear.
 */
export type StagingArea = 'picked' | 'recording';

function stagingRoot(area: StagingArea): Directory {
  return area === 'recording'
    ? new Directory(Paths.document, 'pending-recording')
    : new Directory(Paths.cache, 'pending-uploads');
}

/** Deletes any file left over from an earlier selection or an interrupted upload. */
export function clearStagedFiles(area: StagingArea): void {
  const root = stagingRoot(area);
  if (root.exists) root.delete();
}

/**
 * Gives a file a readable name. The document picker and the recorder both save under a random one,
 * and the native uploader sends whatever the on-disk name is, which the backend uses as the title.
 */
export async function stageFile(uri: string, name: string, area: StagingArea): Promise<AudioFile> {
  clearStagedFiles(area);
  const root = stagingRoot(area);
  root.create({ intermediates: true });
  const destination = new File(root, toSafeFileName(name));
  await new File(uri).move(destination);
  return { uri: destination.uri, name, size: destination.size };
}

/** A file still waiting to be uploaded, for example because the app was closed first. */
export function findStagedFile(area: StagingArea): AudioFile | null {
  const root = stagingRoot(area);
  if (!root.exists) return null;
  const file = root.list().find((entry) => entry instanceof File);
  return file ? { uri: file.uri, name: file.name, size: file.size } : null;
}
