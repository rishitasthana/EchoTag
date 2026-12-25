import { useRouter } from 'expo-router';

import { Button } from '@/components/button';
import { ProgressBar } from '@/components/progress-bar';
import { Text } from '@/components/text';

import type { UploadState } from './use-upload';

interface UploadStatusProps {
  state: UploadState;
  onCancel: () => void;
  onReset: () => void;
  resetLabel: string;
}

/** The part of an upload that looks the same for a picked file and a recording: sending, then done. */
export function UploadStatus({ state, onCancel, onReset, resetLabel }: UploadStatusProps) {
  const router = useRouter();

  if (state.step === 'uploading') {
    return (
      <>
        <ProgressBar fraction={state.progress} label="Upload progress" />
        <Text variant="small" color="textMuted">
          {uploadCaption(state.progress)}
        </Text>
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </>
    );
  }

  if (state.step === 'done') {
    const { file, result } = state;
    return (
      <>
        <Text color="secondary" accessibilityLiveRegion="polite">
          {result.message}
        </Text>
        <Button
          label="View progress"
          onPress={() => router.push({ pathname: '/job/[id]', params: { id: result.job_id, name: file.name } })}
        />
        <Button label={resetLabel} variant="secondary" onPress={onReset} />
      </>
    );
  }

  return null;
}

function uploadCaption(progress: number): string {
  if (progress === 0) return 'Contacting the server…';
  if (progress >= 1) return 'Sent. The server is checking the file…';
  return `${Math.floor(progress * 100)}% sent. Keep the app open.`;
}
