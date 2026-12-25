import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';

import type { ApiCredentials } from '@/api/client';
import { getPlaylist } from '@/api/library';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { signedIn } from '@/features/connection/signed-in';
import { PlaylistPlayer } from '@/features/playlists/playlist-player';
import { useResource } from '@/hooks/use-resource';

export default signedIn(function PlaylistRoute({ credentials }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PlaylistScreen key={id} credentials={credentials} id={id} />;
});

function PlaylistScreen({ credentials, id }: { credentials: ApiCredentials; id: string }) {
  const { baseUrl, apiKey } = credentials;
  const playlist = useResource(
    useCallback((signal: AbortSignal) => getPlaylist({ baseUrl, apiKey }, id, signal), [baseUrl, apiKey, id]),
  );
  if (playlist.data) return <PlaylistPlayer credentials={credentials} playlist={playlist.data} />;
  return (
    <Screen edges={['bottom']}>
      <ResourceView resource={playlist}>{() => null}</ResourceView>
    </Screen>
  );
}
