import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { formatDuration } from '@/lib/format';
import { radius, spacing, useTheme } from '@/theme';

/** Rows are memoized with simple props, so a change of sentence redraws only the two rows involved. */
interface RowProps {
  start: number;
  isActive: boolean;
  onSeek: (seconds: number) => void;
}

export const LineRow = memo(function LineRow({ start, text, isActive, onSeek }: RowProps & { text: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={`Plays from ${formatDuration(start)}`}
      accessibilityState={{ selected: isActive }}
      onPress={() => onSeek(start)}
      style={({ pressed }) => [
        styles.line,
        { borderColor: isActive ? colors.primary : 'transparent' },
        (isActive || pressed) && { backgroundColor: colors.surfaceHigh },
      ]}
    >
      <Text variant="small" color="textMuted" style={styles.time}>
        {formatDuration(start)}
      </Text>
      <Text color={isActive ? 'text' : 'textMuted'} style={styles.text}>
        {text}
      </Text>
    </Pressable>
  );
});

export const HeadingRow = memo(function HeadingRow({ start, title, onSeek }: Omit<RowProps, 'isActive'> & { title: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Chapter: ${title}`}
      accessibilityHint={`Plays from ${formatDuration(start)}`}
      onPress={() => onSeek(start)}
      style={styles.heading}
    >
      <Text variant="heading">{title}</Text>
    </Pressable>
  );
});

interface ChapterRowProps extends RowProps {
  title: string;
  summary: string;
}

export const ChapterRow = memo(function ChapterRow({ start, title, summary, isActive, onSeek }: ChapterRowProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={`Plays from ${formatDuration(start)}`}
      accessibilityState={{ selected: isActive }}
      onPress={() => onSeek(start)}
      style={({ pressed }) => [
        styles.chapter,
        { borderColor: isActive ? colors.primary : colors.outlineSoft },
        { backgroundColor: isActive || pressed ? colors.surfaceHigh : colors.surface },
      ]}
    >
      <View style={styles.chapterTitle}>
        <Text style={styles.bold}>{title}</Text>
        <Text variant="small" color="textMuted" style={styles.time}>
          {formatDuration(start)}
        </Text>
      </View>
      {summary ? (
        <Text variant="small" color="textMuted">
          {summary}
        </Text>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  line: {
    minHeight: 44,
    flexDirection: 'row',
    gap: spacing.sm,
    borderLeftWidth: 3,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  time: { minWidth: 44, lineHeight: 24, fontVariant: ['tabular-nums'] },
  text: { flex: 1 },
  heading: { minHeight: 44, justifyContent: 'flex-end', paddingTop: spacing.lg, paddingBottom: spacing.sm },
  chapter: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs, marginBottom: spacing.md },
  chapterTitle: { flexDirection: 'row', gap: spacing.md, justifyContent: 'space-between' },
  bold: { flex: 1, fontWeight: '700' },
});
