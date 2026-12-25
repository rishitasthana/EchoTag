/** Mirrors SAFE_MEDIA_EXTENSIONS in backend/app/core/storage.py. The server also checks file contents. */
const ACCEPTED_EXTENSIONS = [
  'mp3', 'wav', 'm4a', 'ogg', 'opus', 'flac', 'aac', 'webm', 'mp4', 'mkv', 'mov', 'avi', 'wma',
];

/** Mirrors MAX_UPLOAD_SIZE_MB in backend/app/core/config.py. No endpoint exposes this limit. */
export const MAX_UPLOAD_MB = 500;

/** File systems allow 255 bytes per name, and one character can take 4 bytes. */
const MAX_NAME_LENGTH = 60;

export interface AudioFile {
  uri: string;
  name: string;
  size: number;
}

function splitName(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return { stem: name, extension: '' };
  return { stem: name.slice(0, dot), extension: name.slice(dot + 1).toLowerCase() };
}

/** Returns a message explaining the problem, or null when the file can be uploaded. */
export function validateAudioFile({ name, size }: Pick<AudioFile, 'name' | 'size'>): string | null {
  if (!ACCEPTED_EXTENSIONS.includes(splitName(name).extension)) {
    return `"${name}" isn't a supported format. Use an audio file such as MP3, M4A or WAV, or a video such as MP4 or MOV.`;
  }
  if (size <= 0) return `"${name}" is empty or can't be read.`;
  if (size > MAX_UPLOAD_MB * 1024 * 1024) return `"${name}" is larger than the ${MAX_UPLOAD_MB} MB limit.`;
  return null;
}

/** Makes a name safe to use on disk and inside a multipart header, keeping non-English letters. */
export function toSafeFileName(name: string): string {
  const { stem, extension } = splitName(name);
  const cleaned = stem
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|%#]/g, '_')
    .trim();
  // Array.from splits by code point, so an emoji is never cut in half.
  const short = Array.from(cleaned).slice(0, MAX_NAME_LENGTH).join('');
  return `${short || 'recording'}.${extension}`;
}
