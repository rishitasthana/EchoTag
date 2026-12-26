import { useState } from 'react';

import { LENSES, type Lens } from '@/api/recording';
import { addFeed, checkFeed, deleteFeed, listFeeds, type Feed } from '@/api/settings';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { SwitchRow } from '@/components/switch-row';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';
import { confirm } from '@/lib/confirm';
import { formatDate, parseServerDate, plural } from '@/lib/format';

export default signedIn(function FeedsScreen({ credentials }) {
  const feeds = useApi(credentials, listFeeds);
  const { isBusy, busyKey, error, run } = useAction();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [lens, setLens] = useState<Lens>('podcast');
  const [createNow, setCreateNow] = useState(true);
  const [checked, setChecked] = useState<{ id: string; message: string } | null>(null);

  const add = () =>
    run(async () => {
      await addFeed(credentials, {
        feed_url: url.trim(),
        title: title.trim() || null,
        output_lens: lens,
        auto_generate_lens: createNow,
      });
      setUrl('');
      setTitle('');
      feeds.refresh();
    }, 'add');

  const check = (id: string) =>
    run(async () => {
      setChecked(null);
      const result = await checkFeed(credentials, id);
      const message = result.error ?? `${plural(result.ingested.length, 'new episode')} added, ${result.skipped} skipped.`;
      setChecked({ id, message });
      feeds.refresh();
    }, `check ${id}`);

  async function remove({ sub_id: id, title: name }: Feed) {
    const agreed = await confirm(`Stop following "${name}"?`, 'Episodes already added stay in your library.', 'Stop following');
    if (!agreed) return;
    await run(async () => {
      await deleteFeed(credentials, id);
      feeds.refresh();
    }, `delete ${id}`);
  }

  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="feed" eyebrow="Podcast RSS" title="Podcast feeds" description="Follow a podcast and new episodes are added automatically." />
      <Card>
        <Text variant="heading">Follow a podcast</Text>
        <TextField
          label="Feed address"
          hint="The podcast's RSS link."
          value={url}
          onChangeText={setUrl}
          placeholder="https://…"
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TextField label="Name (optional)" value={title} onChangeText={setTitle} />
        <Text variant="small" bold>
          Lens for new episodes
        </Text>
        <Choices label="Lens for new episodes" options={LENSES} value={lens} onChange={setLens} />
        <SwitchRow label="Create the lens for each episode" value={createNow} onChange={setCreateNow} />
        <ErrorMessage message={error} />
        <Button label="Follow" onPress={add} disabled={isBusy || url.trim() === ''} loading={busyKey === 'add'} />
      </Card>
      <ResourceView resource={feeds}>
        {({ subscriptions, watch_dir_enabled: watchesFolder }) => (
          <>
            {subscriptions.map((feed) => {
              const id = feed.sub_id;
              const lastChecked = feed.last_checked_at ? parseServerDate(feed.last_checked_at) : null;
              return (
                <Card key={id}>
                  <Text variant="heading">{feed.title}</Text>
                  <Text variant="small" color="textMuted">
                    {plural(feed.ingested_count, 'episode')} added
                    {lastChecked ? `, last checked ${formatDate(lastChecked)}` : ', not checked yet'}
                  </Text>
                  <ErrorMessage message={feed.last_error} />
                  {checked?.id === id ? <Text accessibilityLiveRegion="polite">{checked.message}</Text> : null}
                  <Button
                    label="Check for new episodes"
                    variant="secondary"
                    onPress={() => void check(id)}
                    disabled={isBusy}
                    loading={busyKey === `check ${id}`}
                  />
                  <Button
                    label="Stop following"
                    variant="secondary"
                    onPress={() => void remove(feed)}
                    disabled={isBusy}
                    loading={busyKey === `delete ${id}`}
                  />
                </Card>
              );
            })}
            {watchesFolder ? (
              <Text variant="small" color="textMuted">
                The server also adds recordings that are put in its watched folder.
              </Text>
            ) : null}
          </>
        )}
      </ResourceView>
    </Screen>
  );
});
