import type { ApiCredentials } from '@/api/client';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { MAX_UPLOAD_MB } from '@/features/upload/audio-file';
import { UploadStatus } from '@/features/upload/upload-status';
import { useUpload } from '@/features/upload/use-upload';
import { formatFileSize } from '@/lib/format';

export default function UploadRoute() {
  const { credentials } = useConnection();
  return credentials ? <UploadScreen credentials={credentials} /> : null;
}

function UploadScreen({ credentials }: { credentials: ApiCredentials }) {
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

        <UploadStatus state={state} onCancel={cancel} onReset={reset} resetLabel="Upload another" />
      </Card>

      <Button label="Disconnect" variant="secondary" onPress={disconnect} disabled={state.step === 'uploading'} />
    </Screen>
  );
}
