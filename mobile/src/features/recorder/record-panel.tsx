import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, View } from 'react-native';

import type { ApiCredentials } from '@/api/client';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { Controls } from '@/features/player/controls';
import { usePlayer } from '@/features/player/use-player';
import type { AudioFile } from '@/features/upload/audio-file';
import { DEFAULT_OPTIONS, toServerOptions } from '@/features/upload/options';
import { OptionsCard } from '@/features/upload/options-card';
import { UploadStatus } from '@/features/upload/upload-status';
import { useUpload } from '@/features/upload/use-upload';
import { formatDuration, formatFileSize } from '@/lib/format';
import { colors, radius } from '@/theme';

import { recordingName } from './recording';
import { useRecorder, type RecorderNotice, type RecorderPhase } from './use-recorder';

const PHASE_LABELS: Record<RecorderPhase, string> = {
  idle: 'Ready to record',
  starting: 'Starting…',
  recording: 'Recording',
  paused: 'Paused',
  saving: 'Saving…',
};

const NOTICES: Record<RecorderNotice, string> = {
  interrupted: 'Something else, such as a call, interrupted the recording. Everything before that is safe.',
  background: 'Recording paused while the app was in the background, so that part is missing.',
  limit: 'Recording stopped because it reached the 2-hour limit.',
};

interface RecordPanelProps {
  credentials: ApiCredentials;
  /** Called with true from the first sound until the recording is uploaded or discarded. */
  onActiveChange: (isActive: boolean) => void;
}

export function RecordPanel({ credentials, onActiveChange }: RecordPanelProps) {
  const { state, select, start, cancel, reset } = useUpload(credentials);
  const recorder = useRecorder((uri) => select(uri, recordingName(new Date())));
  const router = useRouter();
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const { phase, notice, denied } = recorder;
  const isCapturing = phase === 'recording' || phase === 'paused';
  const isActive = phase !== 'idle' || state.step === 'ready' || state.step === 'uploading';

  useEffect(() => onActiveChange(isActive), [isActive, onActiveChange]);

  function confirmDiscard() {
    Alert.alert('Discard this recording?', "It hasn't been uploaded, so it can't be recovered.", [
      { text: 'Keep', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: reset },
    ]);
  }

  return (
    <>
      {notice && (isCapturing || state.step === 'ready') ? (
        <Card>
          <Text accessibilityLiveRegion="polite">{NOTICES[notice]}</Text>
        </Card>
      ) : null}

      {state.step === 'idle' ? (
        <>
          {denied ? (
            <Card>
              <Text variant="heading">Microphone access is off</Text>
              <Text color="textMuted">
                {denied.canAskAgain
                  ? 'EchoTag needs the microphone to record. Tap Start recording and choose Allow.'
                  : 'EchoTag needs the microphone to record. Turn it on in Settings, then come back and tap Start recording.'}
              </Text>
              {denied.canAskAgain ? null : (
                <Button label="Open Settings" variant="secondary" onPress={() => void Linking.openSettings()} />
              )}
            </Card>
          ) : null}

          <Card>
            <View style={[styles.mic, phase === 'recording' && styles.live]}>
              <Icon name="mic" size={32} color={phase === 'recording' ? colors.error : colors.primary} />
            </View>
            <Text
              color={phase === 'recording' ? 'error' : 'textMuted'}
              accessibilityLiveRegion="polite"
              style={styles.centered}
            >
              {PHASE_LABELS[phase]}
            </Text>
            <Text
              variant="title"
              accessibilityRole="timer"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.centered, styles.timer]}
            >
              {formatDuration(recorder.elapsedSeconds)}
            </Text>
            <ErrorMessage message={recorder.error ?? state.error} />
            {isCapturing ? (
              <>
                {phase === 'recording' ? (
                  <Button icon="pause" label="Pause" variant="secondary" onPress={recorder.pause} />
                ) : (
                  <Button icon="play" label="Resume" variant="secondary" onPress={recorder.resume} />
                )}
                <Button icon="stop" label="Stop" onPress={() => void recorder.stop()} />
              </>
            ) : (
              <Button icon="mic" label="Start recording" onPress={() => void recorder.start()} loading={phase !== 'idle'} />
            )}
          </Card>

          <Text variant="small" color="textMuted">
            Keep EchoTag open while recording. The screen stays on, but locking the phone or switching apps pauses the
            recording until you come back. Up to 2 hours.
          </Text>
          {isCapturing ? null : (
            <Button label="Use live captions instead" variant="secondary" onPress={() => router.push('/tools/live')} />
          )}
        </>
      ) : (
        <Card>
          <Text variant="heading" numberOfLines={2}>
            {state.file.name}
          </Text>
          <Text variant="small" color="textMuted">
            {formatFileSize(state.file.size)}
          </Text>
          {state.step === 'ready' ? (
            <>
              <Preview file={state.file} />
              <OptionsCard options={options} onChange={setOptions} />
              <ErrorMessage message={state.error} />
              <Button
                icon="upload"
                label={state.error ? 'Try again' : 'Upload'}
                onPress={() => void start(state.file, toServerOptions(options))}
              />
              <Button icon="delete" label="Discard" variant="danger" onPress={confirmDiscard} />
            </>
          ) : (
            <UploadStatus state={state} onCancel={cancel} onReset={reset} resetLabel="Record another" />
          )}
        </Card>
      )}
    </>
  );
}

function Preview({ file }: { file: AudioFile }) {
  const player = usePlayer({ uri: file.uri });
  return <Controls player={player} />;
}

const styles = StyleSheet.create({
  mic: {
    alignSelf: 'center',
    width: 72,
    height: 72,
    borderRadius: radius.lg,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  live: { backgroundColor: colors.errorSoft },
  centered: { textAlign: 'center' },
  timer: { fontSize: 48, lineHeight: 60, fontVariant: ['tabular-nums'] },
});
