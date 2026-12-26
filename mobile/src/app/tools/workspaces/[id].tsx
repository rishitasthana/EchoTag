import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Share } from 'react-native';

import type { ApiCredentials } from '@/api/client';
import { webUrl } from '@/api/config';
import { createInvite, getWorkspace, type InviteRole } from '@/api/workspaces';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { ListRow } from '@/components/list-row';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useResource } from '@/hooks/use-resource';
import { formatDuration } from '@/lib/format';

export default signedIn(function WorkspaceRoute({ credentials }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <WorkspaceScreen key={id} credentials={credentials} id={id} />;
});

interface WorkspaceProps {
  credentials: ApiCredentials;
  id: string;
}

function WorkspaceScreen({ credentials: { baseUrl, apiKey }, id }: WorkspaceProps) {
  const router = useRouter();
  const workspace = useResource(
    useCallback((signal: AbortSignal) => getWorkspace({ baseUrl, apiKey }, id, signal), [baseUrl, apiKey, id]),
  );
  return (
    <Screen edges={['bottom']}>
      <ResourceView resource={workspace}>
        {({ name, role, members, recordings }) => (
          <>
            <Text variant="title">{name}</Text>
            <Button
              icon="search"
              label="Ask these recordings"
              onPress={() => router.push({ pathname: '/tools/ask', params: { workspace: id } })}
            />
            <Card icon="library" title="Recordings">
              {recordings.length === 0 ? (
                <Text color="textMuted">Nothing is shared here yet. Open a recording and use its Share tab.</Text>
              ) : null}
              {recordings.map((recording) => (
                <ListRow
                  key={recording.job_id}
                  title={recording.title}
                  description={`${recording.owner_name} · ${formatDuration(recording.duration)}`}
                  onPress={() =>
                    router.push({ pathname: '/job/[id]', params: { id: recording.job_id, name: recording.title } })
                  }
                />
              ))}
            </Card>
            <Card icon="meeting" title="Members">
              {members.map((member) => (
                <ListRow key={member.user_id} label={member.role} title={member.name} description={member.email} />
              ))}
              {role === 'owner' ? (
                <Text variant="small" color="textMuted">
                  Change roles and remove members in the web app.
                </Text>
              ) : null}
            </Card>
            {role === 'owner' && webUrl ? <InviteCard credentials={{ baseUrl, apiKey }} id={id} webUrl={webUrl} /> : null}
          </>
        )}
      </ResourceView>
    </Screen>
  );
}

const ROLES = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'editor', label: 'Editor' },
] as const;

function InviteCard({ credentials, id, webUrl: site }: WorkspaceProps & { webUrl: string }) {
  const [role, setRole] = useState<InviteRole>('viewer');
  const { isBusy, error, run } = useAction();

  const invite = () =>
    run(async () => {
      const token = await createInvite(credentials, id, role);
      await Share.share({ message: `${site}/join/${token}` });
    });

  return (
    <Card icon="add" title="Invite someone">
      <Text color="textMuted">The link works for one person, for 7 days.</Text>
      <Choices label="Role for the new member" options={ROLES} value={role} onChange={setRole} />
      <ErrorMessage message={error} />
      <Button icon="share" label="Send an invite link" onPress={invite} loading={isBusy} />
    </Card>
  );
}
