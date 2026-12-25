import { useRouter } from 'expo-router';
import { useState } from 'react';

import { getMe } from '@/api/client';
import { updateName } from '@/api/settings';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ListRow } from '@/components/list-row';
import { PromptDialog } from '@/components/prompt-dialog';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';
import { confirm } from '@/lib/confirm';

const TOOLS = [
  { href: '/tools/live', title: 'Live captions', description: 'See words appear as people speak' },
  { href: '/tools/playlists', title: 'Playlists', description: 'The best moments on one topic, from all recordings' },
  { href: '/tools/entities', title: 'People, places and dates', description: 'Everything mentioned in your recordings' },
  { href: '/tools/compare', title: 'Compare', description: 'See what two recordings share' },
  { href: '/tools/vocabulary', title: 'Vocabulary', description: 'Names and words to spell correctly' },
] as const;

const SETTINGS = [
  { href: '/tools/feeds', title: 'Podcast feeds', description: 'Add new episodes automatically' },
  { href: '/tools/integrations', title: 'Integrations', description: 'Email, Slack and Notion' },
  { href: '/tools/api-keys', title: 'API keys', description: 'Access for other apps and scripts' },
  { href: '/tools/webhooks', title: 'Webhooks', description: 'Tell another service when a recording is ready' },
  { href: '/tools/sessions', title: 'Web sign-ins', description: 'Browsers signed in to your account' },
  { href: '/tools/evaluation', title: 'Accuracy report', description: 'How well the server transcribes test recordings' },
] as const;

export default signedIn(function MoreScreen({ credentials }) {
  const router = useRouter();
  const { disconnect } = useConnection();
  const profile = useApi(credentials, getMe);
  const [isRenaming, setIsRenaming] = useState(false);
  const { isBusy, run } = useAction();

  async function signOut() {
    const agreed = await confirm('Sign out?', 'Your recordings stay on the server. You can sign in again at any time.', 'Sign out');
    if (agreed) await run(disconnect);
  }

  return (
    <Screen edges={['top']}>
      <Text variant="title">More</Text>
      <Card>
        <ResourceView resource={profile}>
          {(user) => (
            <>
              <Text variant="heading">{user.name}</Text>
              <Text color="textMuted">{user.email}</Text>
              <Button label="Change name" variant="secondary" onPress={() => setIsRenaming(true)} />
            </>
          )}
        </ResourceView>
        <Button label="Sign out" variant="secondary" onPress={() => void signOut()} loading={isBusy} />
      </Card>
      <Text variant="heading">Tools</Text>
      {TOOLS.map(({ href, ...row }) => (
        <ListRow key={href} {...row} onPress={() => router.push(href)} />
      ))}
      <Text variant="heading">Settings</Text>
      {SETTINGS.map(({ href, ...row }) => (
        <ListRow key={href} {...row} onPress={() => router.push(href)} />
      ))}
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
