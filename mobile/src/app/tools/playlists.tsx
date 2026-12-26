import { useRouter } from 'expo-router';
import { useState } from 'react';

import { createPlaylist, deletePlaylist, listPlaylists, type Playlist } from '@/api/library';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { IconButton } from '@/components/icon-button';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';
import { confirm } from '@/lib/confirm';
import { plural } from '@/lib/format';

export default signedIn(function PlaylistsScreen({ credentials }) {
  const router = useRouter();
  const playlists = useApi(credentials, listPlaylists);
  const { isBusy, busyKey, error, run } = useAction();
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');

  const open = (id: string) => router.push({ pathname: '/tools/playlists/[id]', params: { id } });

  const create = () =>
    run(async () => {
      const created = await createPlaylist(credentials, query.trim(), title.trim() || null);
      setQuery('');
      setTitle('');
      open(created.playlist_id);
    }, 'create');

  async function remove({ playlist_id: id, title: name }: Playlist) {
    const agreed = await confirm(`Delete "${name}"?`, 'The recordings it uses are not deleted.', 'Delete');
    if (!agreed) return;
    await run(async () => {
      await deletePlaylist(credentials, id);
      playlists.setData((items) => items?.filter(({ playlist_id }) => playlist_id !== id) ?? null);
    }, id);
  }

  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="playlist" eyebrow="Playlists" title="Topic playlists" description="The best moments on one topic, from all your recordings." />
      <Card>
        <Text variant="heading">New playlist</Text>
        <TextField
          label="Topic"
          hint="EchoTag finds the moments that talk about it in all your recordings."
          value={query}
          onChangeText={setQuery}
        />
        <TextField label="Name (optional)" value={title} onChangeText={setTitle} />
        <ErrorMessage message={error} />
        <Button label="Create" onPress={create} disabled={isBusy || query.trim() === ''} loading={busyKey === 'create'} />
      </Card>
      <ResourceView resource={playlists}>
        {(items) =>
          items.map((playlist) => (
            <ListRow
              key={playlist.playlist_id}
              title={playlist.title}
              description={`${plural(playlist.clips.length, 'clip')} about ${playlist.query}`}
              onPress={() => open(playlist.playlist_id)}
            >
              <IconButton
                icon="delete"
                label={`Delete ${playlist.title}`}
                onPress={() => void remove(playlist)}
                disabled={isBusy}
                loading={busyKey === playlist.playlist_id}
              />
            </ListRow>
          ))
        }
      </ResourceView>
    </Screen>
  );
});
