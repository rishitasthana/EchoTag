import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { getMe } from '@/api/client';
import { updateName } from '@/api/settings';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Icon } from '@/components/icon';
import { IconButton } from '@/components/icon-button';
import { ListRow } from '@/components/list-row';
import { PromptDialog } from '@/components/prompt-dialog';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { signedIn } from '@/features/connection/signed-in';
import { setLastOpened } from '@/features/recording/last-opened';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';
import { confirm } from '@/lib/confirm';
import { colors, radius, spacing } from '@/theme';

const TOOLS = [
  { href: '/tools/ask', icon: 'search', title: 'Ask your library', description: 'One question, answered from all recordings' },
  { href: '/tools/workspaces', icon: 'meeting', title: 'Workspaces', description: 'Share recordings with a team' },
  { href: '/tools/live', icon: 'mic', title: 'Live captions', description: 'See words appear as people speak' },
  { href: '/tools/playlists', icon: 'playlist', title: 'Playlists', description: 'The best moments on one topic, from all recordings' },
  { href: '/tools/entities', icon: 'entities', title: 'People, places and dates', description: 'Everything mentioned in your recordings' },
  { href: '/tools/compare', icon: 'compare', title: 'Compare', description: 'See what two recordings share' },
  { href: '/tools/vocabulary', icon: 'vocabulary', title: 'Vocabulary', description: 'Names and words to spell correctly' },
] as const;

const SETTINGS = [
  { href: '/tools/feeds', icon: 'feed', title: 'Podcast feeds', description: 'Add new episodes automatically' },
  { href: '/tools/integrations', icon: 'link', title: 'Integrations', description: 'Email, Slack and Notion' },
  { href: '/tools/api-keys', icon: 'key', title: 'API keys', description: 'Access for other apps and scripts' },
  { href: '/tools/webhooks', icon: 'webhook', title: 'Webhooks', description: 'Tell another service when a recording is ready' },
  { href: '/tools/sessions', icon: 'security', title: 'Web sign-ins', description: 'Browsers signed in to your account' },
  { href: '/tools/monitoring', icon: 'length', title: 'Monitoring', description: 'Processing times, failures and server health' },
  { href: '/tools/evaluation', icon: 'analytics', title: 'Accuracy report', description: 'How well the server transcribes test recordings' },
] as const;

export default signedIn(function AccountScreen({ credentials }) {
  const router = useRouter();
  const { disconnect } = useConnection();
  const profile = useApi(credentials, getMe);
  const [isRenaming, setIsRenaming] = useState(false);
  const { isBusy, run } = useAction();

  async function signOut() {
    const agreed = await confirm('Sign out?', 'Your recordings stay on the server. You can sign in again at any time.', 'Sign out');
    if (!agreed) return;
    setLastOpened(null);
    await run(disconnect);
  }

  return (
    <Screen edges={['bottom']}>
      <Card>
        <ResourceView resource={profile}>
          {(user) => (
            <View style={styles.profile}>
              <View style={styles.avatar}>
                <Icon name="account" size={28} color={colors.primary} />
              </View>
              <View style={styles.fill}>
                <Text variant="heading">{user.name}</Text>
                <Text variant="small" color="textMuted">
                  {user.email}
                </Text>
              </View>
              <IconButton icon="edit" label="Change name" onPress={() => setIsRenaming(true)} />
            </View>
          )}
        </ResourceView>
      </Card>
      <Text variant="heading">Tools</Text>
      {TOOLS.map(({ href, ...row }) => (
        <ListRow key={href} {...row} onPress={() => router.push(href)} />
      ))}
      <Text variant="heading">Settings</Text>
      {SETTINGS.map(({ href, ...row }) => (
        <ListRow key={href} {...row} onPress={() => router.push(href)} />
      ))}
      <Button icon="logout" label="Sign out" variant="danger" onPress={() => void signOut()} loading={isBusy} />
      {isRenaming && profile.data ? (
        <PromptDialog
          title="Change name"
          label="Name"
          initialValue={profile.data.name}
          onSave={async (name) => profile.setData(await updateName(credentials, name))}
          onClose={() => setIsRenaming(false)}
        />
      ) : null}
    </Screen>
  );
});

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { flex: 1, gap: spacing.xs },
});
