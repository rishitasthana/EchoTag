import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { ApiCredentials } from '@/api/client';
import type { UploadResponse } from '@/api/types';
import { importFromUrl } from '@/api/upload';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { Icon } from '@/components/icon';
import { PageHeader } from '@/components/page-header';
import { ProgressBar } from '@/components/progress-bar';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { RecordPanel } from '@/features/recorder/record-panel';
import { MAX_UPLOAD_MB } from '@/features/upload/audio-file';
import { DEFAULT_OPTIONS, toServerOptions, type ServerOptions } from '@/features/upload/options';
import { OptionsCard } from '@/features/upload/options-card';
import { uploadCaption } from '@/features/upload/upload-status';
import { useUploadQueue, type QueuedUpload } from '@/features/upload/use-upload-queue';
import { useAction } from '@/hooks/use-action';
import { formatFileSize } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

const SOURCES = [
  { value: 'files', label: 'Files', icon: 'file' },
  { value: 'microphone', label: 'Microphone', icon: 'mic' },
  { value: 'link', label: 'Link', icon: 'link' },
] as const;
type Source = (typeof SOURCES)[number]['value'];

export default signedIn(function UploadScreen({ credentials }) {
  const [source, setSource] = useState<Source>('files');
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  /** While there is a recording to take care of, the other sources are out of the way. */
  const [isRecordingActive, setIsRecordingActive] = useState(false);

  // Switching only hides a source, so an upload or a download in one of them carries on.
  const show = (own: Source) => (source === own ? styles.source : styles.hidden);

  return (
    <Screen edges={[]}>
      <PageHeader
        icon="upload"
        eyebrow="New recording"
        title="Upload or record"
        description={`EchoTag transcribes audio and video and splits it into chapters. Up to ${MAX_UPLOAD_MB} MB and 4 hours each.`}
      />
      {isRecordingActive ? null : (
        <Choices segmented role="tab" label="Where the recording comes from" options={SOURCES} value={source} onChange={setSource} />
      )}
      <View style={show('files')}>
        <Files credentials={credentials} options={toServerOptions(options)} />
      </View>
      <View style={show('microphone')}>
        <RecordPanel credentials={credentials} onActiveChange={setIsRecordingActive} />
      </View>
      <View style={show('link')}>
        <LinkCard credentials={credentials} options={toServerOptions(options)} />
      </View>
      {source === 'microphone' ? null : <OptionsCard options={options} onChange={setOptions} />}
    </Screen>
  );
});

interface SourceProps {
  credentials: ApiCredentials;
  options: ServerOptions;
}

function Files({ credentials, options }: SourceProps) {
  const { items, error, isUploading, pick, start, remove, cancel } = useUploadQueue(credentials);
  const waiting = items.filter(({ step }) => step !== 'done').length;
  return (
    <>
      {items.map((item) => (
        <QueueItem key={item.file.uri} item={item} canRemove={!isUploading} onRemove={() => remove(item)} />
      ))}
      {items.length === 0 ? (
        <View style={styles.drop}>
          <View style={styles.dropIcon}>
            <Icon name="upload" size={32} color={colors.primary} />
          </View>
          <Text variant="heading">Choose audio or video</Text>
          <Text variant="small" color="textMuted" style={styles.centered}>
            You can pick several files at once.
          </Text>
          <ErrorMessage message={error} />
          <Button icon="folder" label="Choose files" onPress={() => void pick()} />
        </View>
      ) : (
        <>
          <ErrorMessage message={error} />
          {isUploading ? (
            <Button label="Cancel" variant="secondary" onPress={cancel} />
          ) : (
            <>
              {waiting > 0 ? (
                <Button
                  icon="upload"
                  label={waiting === 1 ? 'Upload' : `Upload ${waiting} files`}
                  onPress={() => void start(options)}
                />
              ) : null}
              <Button icon="add" label="Add more files" variant="secondary" onPress={() => void pick()} />
            </>
          )}
        </>
      )}
    </>
  );
}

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

function LinkCard({ credentials, options }: SourceProps) {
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
    <Card icon="link" title="Add from a link">
      <TextField
        label="Link"
        icon="link"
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
      <Button icon="download" label="Add recording" onPress={add} disabled={!/^https?:\/\/\S+$/i.test(url.trim())} loading={isBusy} />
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

const styles = StyleSheet.create({
  source: { gap: spacing.md },
  hidden: { display: 'none' },
  drop: {
    alignItems: 'center',
    gap: 12,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(214, 186, 255, 0.3)',
    borderRadius: radius.xl,
  },
  dropIcon: {
    width: 64,
    height: 64,
    borderRadius: radius.lg,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centered: { textAlign: 'center' },
});
