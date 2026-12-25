import { setAudioModeAsync } from 'expo-audio';

/**
 * The phone has one audio mode for the whole app. On iOS, switching it to plain playback stops any
 * recording in progress, so opening a finished recording must not do that while the recorder is in use.
 */
let isRecorderInUse = false;

export async function prepareRecording(): Promise<void> {
  isRecorderInUse = true;
  try {
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'doNotMix' });
  } catch (error) {
    isRecorderInUse = false;
    throw error;
  }
}

/** Without this, iOS keeps playing in the quieter mode it uses for recording. */
export async function finishRecording(): Promise<void> {
  isRecorderInUse = false;
  await preparePlayback();
}

/** Audio should be heard with the ring switch on silent, and shouldn't play over music. */
export async function preparePlayback(): Promise<void> {
  if (isRecorderInUse) return;
  await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, interruptionMode: 'doNotMix' });
}
