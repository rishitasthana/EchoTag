import { Pressable, StyleSheet } from 'react-native';

import { Text } from '@/components/text';
import { formatDuration } from '@/lib/format';
import { spacing } from '@/theme';

interface TimedTextProps {
  start: number;
  title: string;
  detail?: string | null;
  onSeek: (seconds: number) => void;
}

/** Something that was said at a moment in the recording. Tapping it plays from there. */
export function TimedText({ start, title, detail, onSeek }: TimedTextProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={`Plays from ${formatDuration(start)}`}
      onPress={() => onSeek(start)}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Text variant="small" bold color="primary">
        {formatDuration(start)}
      </Text>
      <Text bold={Boolean(detail)}>{title}</Text>
      {detail ? <Text color="textMuted">{detail}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 48, gap: spacing.xs, justifyContent: 'center' },
});
