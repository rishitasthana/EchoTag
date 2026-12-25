import { StyleSheet } from 'react-native';

import { setActionItemDone } from '@/api/recording';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { SwitchRow } from '@/components/switch-row';
import { Text } from '@/components/text';
import { useAction } from '@/hooks/use-action';

import type { Recording } from './use-recording';

interface Task {
  task: string;
  owner?: string | null;
  due_date?: string | null;
  completed?: boolean | null;
}

/**
 * The server keeps what is done in the recording's own list, by position. `tasks` can come from the
 * meeting lens instead, whose items are in the same order the web app counts them in.
 */
export function ActionItems({ recording, tasks }: { recording: Recording; tasks: Task[] }) {
  const { credentials, jobId, details, update, isRedacted } = recording;
  const { busyKey, isBusy, error, run } = useAction();
  if (tasks.length === 0) return null;

  return (
    <Card>
      <Text variant="heading">Action items</Text>
      <ErrorMessage message={error} />
      {tasks.map((task, index) => {
        const isDone = details.action_items[index]?.completed ?? task.completed ?? false;
        const about = [task.owner, task.due_date && `due ${task.due_date}`].filter(Boolean).join(', ');
        return (
          <SwitchRow
            key={index}
            label={task.task}
            description={about || undefined}
            // Moves at once, and goes back by itself if saving fails.
            value={busyKey === String(index) ? !isDone : isDone}
            disabled={isBusy || isRedacted}
            onChange={(done) =>
              void run(async () => {
                update({ action_items: await setActionItemDone(credentials, jobId, index, done) });
              }, String(index))
            }
          />
        );
      })}
      <Text variant="small" color="textMuted" style={styles.note}>
        Switch an item on when it&apos;s done.
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({ note: { textAlign: 'right' } });
