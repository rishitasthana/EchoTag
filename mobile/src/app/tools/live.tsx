import { useRouter } from 'expo-router';
import { useState } from 'react';

import { LENSES, type Lens } from '@/api/recording';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { PageHeader } from '@/components/page-header';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { useLiveCaptions } from '@/features/live/use-live-captions';
import { confirm } from '@/lib/confirm';
import { formatDuration } from '@/lib/format';

export default signedIn(function LiveScreen({ credentials }) {
  const router = useRouter();
  const { phase, lines, partial, seconds, error, savedJobId, start, stop } = useLiveCaptions(credentials);
  const [title, setTitle] = useState('');
  const [lens, setLens] = useState<Lens>('overview');

  async function discard() {
    if (await confirm('Discard this recording?', "It can't be recovered.", 'Discard')) stop(false);
  }

  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="mic" eyebrow="Live studio" title="Live captions" description="See words appear as people speak." />
      {phase === 'idle' ? (
        <Card>
          <Text color="textMuted">
            Shows words as they&apos;re spoken, then saves the sound as a normal recording. It needs a steady connection: if
            the connection drops, the recording is lost. For anything important, use the
            microphone under Upload instead.
          </Text>
          <TextField label="Title (optional)" value={title} onChangeText={setTitle} />
          <Text variant="small" bold>
            Lens
          </Text>
          <Choices label="Lens" options={LENSES} value={lens} onChange={setLens} />
          <ErrorMessage message={error} />
          {savedJobId ? (
            <>
              <Text color="secondary" accessibilityLiveRegion="polite">
                Saved. The full transcript is being made.
              </Text>
              <Button
                label="View progress"
                onPress={() => router.push({ pathname: '/job/[id]', params: { id: savedJobId, name: title.trim() || undefined } })}
              />
            </>
          ) : null}
          <Button
            icon="mic"
            label={savedJobId ? 'Start another' : 'Start'}
            variant={savedJobId ? 'secondary' : 'primary'}
            onPress={() => void start({ title, lens })}
          />
        </Card>
      ) : (
        <Card>
          <Text variant="heading" color={phase === 'live' ? 'error' : 'text'} accessibilityLiveRegion="polite">
            {phase === 'live' ? `Live ${formatDuration(seconds)}` : phase === 'saving' ? 'Saving…' : 'Connecting…'}
          </Text>
          <ErrorMessage message={error} />
          <Button icon="stop" label="Stop and save" onPress={() => stop(true)} disabled={phase !== 'live'} loading={phase === 'saving'} />
          <Button
            label={phase === 'connecting' ? 'Cancel' : 'Discard'}
            variant="secondary"
            onPress={phase === 'connecting' ? () => stop(false) : () => void discard()}
            disabled={phase === 'saving'}
          />
        </Card>
      )}
      {phase === 'live' && lines.length === 0 && !partial ? <Text color="textMuted">Start speaking…</Text> : null}
      {partial ? <Text color="textMuted">{partial}</Text> : null}
      {/* Newest first, so there's no need to scroll while listening. */}
      {lines.map((_line, index) => {
        const position = lines.length - 1 - index;
        return (
          <Text key={position} selectable>
            {lines[position]}
          </Text>
        );
      })}
    </Screen>
  );
});
