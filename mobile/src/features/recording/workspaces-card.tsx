import { listWorkspaces, shareWithWorkspace, unshareFromWorkspace } from '@/api/workspaces';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { ResourceView } from '@/components/resource-view';
import { SwitchRow } from '@/components/switch-row';
import { Text } from '@/components/text';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';

import type { Recording } from './use-recording';

/** Puts the recording in the user's workspaces. Only its owner can do that. */
export function WorkspacesCard({ recording }: { recording: Recording }) {
  const { credentials, jobId, details, update } = recording;
  const workspaces = useApi(credentials, listWorkspaces);
  const { isBusy, busyKey, error, run } = useAction();
  const sharedWith = details.workspace_ids ?? [];

  const change = (id: string, isShared: boolean) =>
    run(async () => {
      if (isShared) await shareWithWorkspace(credentials, id, jobId);
      else await unshareFromWorkspace(credentials, id, jobId);
      update({ workspace_ids: isShared ? [...sharedWith, id] : sharedWith.filter((other) => other !== id) });
    }, id);

  return (
    <Card icon="meeting" title="Workspaces">
      <ErrorMessage message={error} />
      <ResourceView resource={workspaces}>
        {(all) => {
          const usable = all.filter(({ role }) => role !== 'viewer');
          if (usable.length === 0) {
            return <Text color="textMuted">Create a workspace in your account to share this with a team.</Text>;
          }
          return usable.map(({ workspace_id: id, name }) => {
            const isShared = sharedWith.includes(id);
            return (
              <SwitchRow
                key={id}
                label={name}
                // Moves at once, and goes back by itself if saving fails.
                value={busyKey === id ? !isShared : isShared}
                onChange={(on) => void change(id, on)}
                disabled={isBusy}
              />
            );
          });
        }}
      </ResourceView>
    </Card>
  );
}
