import { randomUUID } from 'expo-crypto';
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

/** Deletes every waiting file in this area. */
export function clearStagedFiles(area: StagingArea): void {
  const root = stagingRoot(area);
  if (root.exists) root.delete();
}

/**
 * Gives a file a readable name. The document picker and the recorder both save under a random one,
 * and the native uploader sends whatever the on-disk name is, which the backend uses as the title.
 */
export async function stageFile(uri: string, name: string, area: StagingArea): Promise<AudioFile> {
  let folder = stagingRoot(area);
  if (area === 'recording') clearStagedFiles(area);
  // Several files can be picked at once, and two of them can have the same name.
  else folder = new Directory(folder, randomUUID());
  folder.create({ intermediates: true });
  const destination = new File(folder, toSafeFileName(name));
  await new File(uri).move(destination);
  return { uri: destination.uri, name, size: destination.size };
}

export function deleteStagedFile({ uri }: AudioFile): void {
  const file = new File(uri);
  if (file.exists) file.delete();
}

/** A file still waiting to be uploaded, for example because the app was closed first. */
export function findStagedFile(area: StagingArea): AudioFile | null {
  const root = stagingRoot(area);
  if (!root.exists) return null;
  const file = root.list().find((entry) => entry instanceof File);
  return file ? { uri: file.uri, name: file.name, size: file.size } : null;
}
