import { RecordingPresets, type RecordingOptions } from 'expo-audio';

/**
 * AAC in an .m4a file, which the backend accepts and iPhones and Android phones can both play.
 * One channel at 64 kbps is plenty for speech, and keeps two hours to about 58 MB.
 */
export const RECORDING_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64_000,
};

/** Two hours, comfortably inside what the backend accepts (MAX_DURATION_S). */
export const MAX_RECORDING_SECONDS = 7_190;

const pad = (value: number) => String(value).padStart(2, '0');

/** "Recording 2026-12-26 09.05.m4a". The backend turns the file name into the title. */
export function recordingName(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `Recording ${day} ${pad(date.getHours())}.${pad(date.getMinutes())}.m4a`;
}
