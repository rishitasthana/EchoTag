import { useRouter } from 'expo-router';
import { useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import type { UploadResponse } from '@/api/types';
import { importFromUrl } from '@/api/upload';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { ProgressBar } from '@/components/progress-bar';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { MAX_UPLOAD_MB } from '@/features/upload/audio-file';
import { DEFAULT_OPTIONS, toServerOptions, type ServerOptions } from '@/features/upload/options';
import { OptionsCard } from '@/features/upload/options-card';
import { uploadCaption } from '@/features/upload/upload-status';
import { useUploadQueue, type QueuedUpload } from '@/features/upload/use-upload-queue';
import { useAction } from '@/hooks/use-action';
import { formatFileSize } from '@/lib/format';

export default signedIn(function UploadScreen({ credentials }) {
  const { items, error, isUploading, pick, start, remove, cancel } = useUploadQueue(credentials);
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const waiting = items.filter(({ step }) => step !== 'done').length;

  return (
    <Screen edges={['top']}>
      <Text variant="title">Upload recordings</Text>
      <Text color="textMuted">
        EchoTag transcribes audio and video and splits it into chapters. Up to {MAX_UPLOAD_MB} MB and 2 hours each.
      </Text>

      {items.map((item) => (
        <QueueItem key={item.file.uri} item={item} canRemove={!isUploading} onRemove={() => remove(item)} />
      ))}
      <ErrorMessage message={error} />
      {isUploading ? (
        <Button label="Cancel" variant="secondary" onPress={cancel} />
      ) : (
        <>
          {waiting > 0 ? (
            <Button
              label={waiting === 1 ? 'Upload' : `Upload ${waiting} files`}
              onPress={() => void start(toServerOptions(options))}
            />
          ) : null}
          <Button
            label={items.length > 0 ? 'Add more files' : 'Choose files'}
            variant={waiting > 0 ? 'secondary' : 'primary'}
            onPress={() => void pick()}
          />
        </>
      )}

      <LinkCard credentials={credentials} options={toServerOptions(options)} />
      <OptionsCard options={options} onChange={setOptions} />
    </Screen>
  );
});

function QueueItem({ item, canRemove, onRemove }: { item: QueuedUpload; canRemove: boolean; onRemove: () => void }) {
  const { file } = item;
  return (
    <Card>
      <Text variant="heading" numberOfLines={2}>
        {file.name}
      </Text>
      <Text variant="small" color="textMuted">
        {formatFileSize(file.size)}
      </Text>
      {item.step === 'uploading' ? (
        <>
          <ProgressBar fraction={item.progress} label="Upload progress" />
          <Text variant="small" color="textMuted">
            {uploadCaption(item.progress)}
          </Text>
        </>
      ) : null}
      {item.step === 'waiting' ? <ErrorMessage message={item.error} /> : null}
      {item.step === 'done' ? <Added result={item.result} name={file.name} /> : null}
      {item.step !== 'uploading' && canRemove ? (
        <Button label={item.step === 'done' ? 'Clear' : 'Remove'} variant="secondary" onPress={onRemove} />
      ) : null}
    </Card>
  );
}

function LinkCard({ credentials, options }: { credentials: ApiCredentials; options: ServerOptions }) {
  const { isBusy, error, run } = useAction();
  const [url, setUrl] = useState('');
  const [added, setAdded] = useState<UploadResponse | null>(null);

  const add = () =>
    run(async () => {
      setAdded(null);
      setAdded(await importFromUrl(credentials, url.trim(), options));
      setUrl('');
    });

  return (
    <Card>
      <Text variant="heading">Add from a link</Text>
      <TextField
        label="Link"
        hint="YouTube, a podcast episode, or a link to an audio file."
        value={url}
        onChangeText={setUrl}
        placeholder="https://…"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <ErrorMessage message={error} />
      {isBusy ? (
        <Text variant="small" color="textMuted">
          The server is downloading it, which can take a few minutes. Keep the app open.
        </Text>
      ) : null}
      {added ? <Added result={added} /> : null}
      <Button label="Add recording" onPress={add} disabled={!/^https?:\/\/\S+$/i.test(url.trim())} loading={isBusy} />
    </Card>
  );
}

function Added({ result, name }: { result: UploadResponse; name?: string }) {
  const router = useRouter();
  return (
    <>
      <Text color="secondary" accessibilityLiveRegion="polite">
        {result.message}
      </Text>
      <Button
        label="View progress"
        onPress={() => router.push({ pathname: '/job/[id]', params: { id: result.job_id, name } })}
      />
    </>
  );
}
