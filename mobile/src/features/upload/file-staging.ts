import { Directory, File, Paths } from 'expo-file-system';

import { toSafeFileName, type AudioFile } from './audio-file';

const stagingRoot = () => new Directory(Paths.cache, 'pending-uploads');

/** Deletes any file left over from an earlier selection or an interrupted upload. */
export function clearStagedFiles(): void {
  const root = stagingRoot();
  if (root.exists) root.delete();
}

/**
 * Gives the picked file its real name back. The document picker caches it under a random name,
 * and the native uploader sends whatever the on-disk name is, which the backend uses as the title.
 */
export async function stageFile(uri: string, name: string): Promise<AudioFile> {
  clearStagedFiles();
  const root = stagingRoot();
  root.create({ intermediates: true });
  const destination = new File(root, toSafeFileName(name));
  await new File(uri).move(destination);
  return { uri: destination.uri, name, size: destination.size };
}
