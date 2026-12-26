import { useRouter } from 'expo-router';
import { useState } from 'react';

import { acceptInvite, createWorkspace, getInvite, inviteToken, listWorkspaces } from '@/api/workspaces';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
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

export default signedIn(function WorkspacesScreen({ credentials }) {
  const router = useRouter();
  const workspaces = useApi(credentials, listWorkspaces);
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const { isBusy, busyKey, error, run } = useAction();
  const token = inviteToken(link);

  const open = (id: string) => router.push({ pathname: '/tools/workspaces/[id]', params: { id } });

  const create = () =>
    run(async () => {
      const id = await createWorkspace(credentials, name.trim());
      setName('');
      open(id);
    }, 'create');

  const join = (invite: string) =>
    run(async () => {
      const { workspace_id: id, workspace_name: title, role, already_member: isMember } = await getInvite(credentials, invite);
      if (!isMember) {
        const agreed = await confirm(`Join ${title}?`, `You join as ${role}. Members will see your name and email address.`, 'Join');
        if (!agreed) return;
        await acceptInvite(credentials, invite);
      }
      setLink('');
      open(id);
    }, 'join');

  return (
    <Screen edges={['bottom']}>
      <PageHeader
        icon="meeting"
        eyebrow="Teams"
        title="Workspaces"
        description="Share recordings with a group. Viewers can watch, search and export, editors can also make changes."
      />
      <ResourceView resource={workspaces}>
        {(items) =>
          items.length === 0 ? (
            <Text color="textMuted">You are not in a workspace yet.</Text>
          ) : (
            items.map(({ workspace_id: id, name: title, role, members_count: members, recordings_count: recordings }) => (
              <ListRow
                key={id}
                icon="meeting"
                title={title}
                description={`${plural(members, 'member')} · ${plural(recordings, 'recording')} · ${role}`}
                onPress={() => open(id)}
              />
            ))
          )
        }
      </ResourceView>
      <ErrorMessage message={error} />
      <Card title="New workspace">
        <TextField label="Name" value={name} onChangeText={setName} placeholder="Design team" maxLength={80} />
        <Button label="Create" onPress={create} disabled={isBusy || name.trim() === ''} loading={busyKey === 'create'} />
      </Card>
      <Card title="Join with a link">
        <TextField
          label="Invite link"
          value={link}
          onChangeText={setLink}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          hint={link.trim() !== '' && !token ? "This isn't an invite link. It has /join/ in it." : undefined}
        />
        <Button
          label="Join"
          variant="secondary"
          onPress={() => token && void join(token)}
          disabled={isBusy || !token}
          loading={busyKey === 'join'}
        />
      </Card>
    </Screen>
  );
});
