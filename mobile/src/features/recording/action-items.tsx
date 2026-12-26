import { Pressable, StyleSheet, View } from 'react-native';

import { setActionItemDone } from '@/api/recording';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { useAction } from '@/hooks/use-action';
import { colors, radius } from '@/theme';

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
    <Card icon="checklist" title="Action items">
      <ErrorMessage message={error} />
      {tasks.map((task, index) => {
        const isDone = details.action_items[index]?.completed ?? task.completed ?? false;
        const about = [task.owner, task.due_date && `due ${task.due_date}`].filter(Boolean).join(', ');
        return (
          <CheckRow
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
    </Card>
  );
}

interface CheckRowProps {
  label: string;
  description?: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}

function CheckRow({ label, description, value, disabled, onChange }: CheckRowProps) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={[label, description].filter(Boolean).join(', ')}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Icon name={value ? 'done' : 'todo'} size={24} color={value ? colors.secondary : colors.outline} />
      <View style={styles.text}>
        <Text color={value ? 'textMuted' : 'text'} style={value && styles.done}>
          {label}
        </Text>
        {description ? (
          <Text variant="mono" color="primary">
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    backgroundColor: colors.surfaceLow,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.md,
  },
  text: { flex: 1, gap: 2 },
  done: { textDecorationLine: 'line-through' },
});
