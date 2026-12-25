import { useRouter } from 'expo-router';

import type { ApiCredentials } from '@/api/client';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { ProgressBar } from '@/components/progress-bar';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { MAX_UPLOAD_MB } from '@/features/upload/audio-file';
import { useUpload } from '@/features/upload/use-upload';
import { formatFileSize } from '@/lib/format';

export default function UploadRoute() {
  const { credentials } = useConnection();
  return credentials ? <UploadScreen credentials={credentials} /> : null;
}

function UploadScreen({ credentials }: { credentials: ApiCredentials }) {
  const router = useRouter();
  const { disconnect } = useConnection();
  const { state, pick, start, cancel, reset } = useUpload(credentials);

  return (
    <Screen edges={['top']}>
      <Text variant="title">Upload a recording</Text>
      <Text color="textMuted">
        EchoTag transcribes it and splits it into chapters. Up to {MAX_UPLOAD_MB} MB and 2 hours.
      </Text>

      <Card>
        {state.step === 'idle' ? (
          <>
            <ErrorMessage message={state.error} />
            <Button label="Choose audio file" onPress={pick} />
          </>
        ) : (
          <>
            <Text variant="heading" numberOfLines={2}>
              {state.file.name}
            </Text>
            <Text variant="small" color="textMuted">
              {formatFileSize(state.file.size)}
            </Text>
          </>
        )}

        {state.step === 'ready' ? (
          <>
            <ErrorMessage message={state.error} />
            <Button label={state.error ? 'Try again' : 'Upload'} onPress={() => start(state.file)} />
            <Button label="Choose another file" variant="secondary" onPress={pick} />
          </>
        ) : null}

        {state.step === 'uploading' ? (
          <>
            <ProgressBar fraction={state.progress} label="Upload progress" />
            <Text variant="small" color="textMuted">
              {uploadCaption(state.progress)}
            </Text>
            <Button label="Cancel" variant="secondary" onPress={cancel} />
          </>
        ) : null}

        {state.step === 'done' ? (
          <>
            <Text color="secondary" accessibilityLiveRegion="polite">
              {state.result.message}
            </Text>
            <Button
              label="View progress"
              onPress={() =>
                router.push({ pathname: '/job/[id]', params: { id: state.result.job_id, name: state.file.name } })
              }
            />
            <Button label="Upload another" variant="secondary" onPress={reset} />
          </>
        ) : null}
      </Card>

      <Button label="Disconnect" variant="secondary" onPress={disconnect} disabled={state.step === 'uploading'} />
    </Screen>
  );
}

function uploadCaption(progress: number): string {
  if (progress === 0) return 'Contacting the server…';
  if (progress >= 1) return 'Sent. The server is checking the file…';
  return `${Math.floor(progress * 100)}% sent. Keep the app open.`;
}
