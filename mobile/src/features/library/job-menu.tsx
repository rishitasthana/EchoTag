import { useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import { retryJob } from '@/api/jobs';
import { deleteJob, renameJob } from '@/api/recording';
import { Button } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { ErrorMessage } from '@/components/error-message';
import { PromptDialog } from '@/components/prompt-dialog';
import { useAction } from '@/hooks/use-action';
import { confirm } from '@/lib/confirm';

interface JobMenuProps {
  credentials: ApiCredentials;
  job: { job_id: string; title: string; status: string };
  onClose: () => void;
  onRenamed: (title: string) => void;
  onDeleted: () => void;
  onRetried?: () => void;
}

export function JobMenu({ credentials, job, onClose, onRenamed, onDeleted, onRetried }: JobMenuProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const { busyKey, isBusy, error, run } = useAction();

  if (isRenaming) {
    return (
      <PromptDialog
        title="Rename recording"
        label="Title"
        initialValue={job.title}
        onSave={async (title) => {
          await renameJob(credentials, job.job_id, title);
          onRenamed(title);
        }}
        onClose={onClose}
      />
    );
  }

  async function retry() {
    const worked = await run(async () => {
      await retryJob(credentials, job.job_id);
    }, 'retry');
    if (!worked) return;
    onRetried?.();
    onClose();
  }

  async function remove() {
    const agreed = await confirm(
      `Delete "${job.title}"?`,
      'This deletes the recording, its transcript and everything made from it, here and in the web app. It cannot be undone.',
      'Delete',
    );
    if (agreed && (await run(() => deleteJob(credentials, job.job_id), 'delete'))) onDeleted();
  }

  return (
    <Dialog isOpen title={job.title} onClose={onClose}>
      <ErrorMessage message={error} />
      <Button icon="edit" label="Rename" onPress={() => setIsRenaming(true)} disabled={isBusy} />
      {job.status === 'failed' && onRetried ? (
        <Button icon="retry" label="Process again" variant="secondary" onPress={retry} disabled={isBusy} loading={busyKey === 'retry'} />
      ) : null}
      <Button icon="delete" label="Delete" variant="danger" onPress={remove} disabled={isBusy} loading={busyKey === 'delete'} />
      <Button label="Cancel" variant="secondary" onPress={onClose} disabled={isBusy} />
    </Dialog>
  );
}
