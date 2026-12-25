import { memo } from 'react';
import { Image, Pressable, StyleSheet, View, type ImageSourcePropType } from 'react-native';

import type { Chapter } from '@/api/types';
import { IconButton } from '@/components/icon-button';
import { Text } from '@/components/text';
import { formatDuration } from '@/lib/format';
import { radius, spacing, useTheme } from '@/theme';

/** Rows are memoized with simple props, so a change of sentence redraws only the two rows involved. */
interface RowProps {
  start: number;
  isActive: boolean;
  onSeek: (seconds: number) => void;
}

interface LineRowProps extends RowProps {
  text: string;
  speaker: string | null;
  index: number;
  /** When set, tapping opens the sentence for editing instead of playing it. */
  onEdit?: (index: number) => void;
}

export const LineRow = memo(function LineRow({ start, text, speaker, index, isActive, onSeek, onEdit }: LineRowProps) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={onEdit ? 'Edits this sentence' : `Plays from ${formatDuration(start)}`}
      accessibilityState={{ selected: isActive }}
      onPress={() => (onEdit ? onEdit(index) : onSeek(start))}
      style={({ pressed }) => [
        styles.line,
        { borderColor: isActive ? colors.primary : 'transparent' },
        (isActive || pressed) && { backgroundColor: colors.surfaceHigh },
      ]}
    >
      <Text variant="small" color="textMuted" style={styles.time}>
        {formatDuration(start)}
      </Text>
      <View style={styles.fill}>
        {speaker ? (
          <Text variant="small" bold color="primary">
            {speaker}
          </Text>
        ) : null}
        <Text color={isActive ? 'text' : 'textMuted'}>{text}</Text>
      </View>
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
  chapter: Chapter;
  /** Only for videos: a picture from the start of the chapter. */
  thumbnail: ImageSourcePropType | null;
  onMenu?: (chapter: Chapter) => void;
}

export const ChapterRow = memo(function ChapterRow({ start, chapter, thumbnail, isActive, onSeek, onMenu }: ChapterRowProps) {
  const { colors } = useTheme();
  const { title, summary, entities } = chapter;
  return (
    <View
      style={[
        styles.chapter,
        { borderColor: isActive ? colors.primary : colors.outlineSoft },
        { backgroundColor: isActive ? colors.surfaceHigh : colors.surface },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityHint={`Plays from ${formatDuration(start)}`}
        accessibilityState={{ selected: isActive }}
        onPress={() => onSeek(start)}
        style={({ pressed }) => [styles.chapterText, { opacity: pressed ? 0.6 : 1 }]}
      >
        {thumbnail ? <Image source={thumbnail} accessible={false} style={styles.thumbnail} /> : null}
        <Text variant="small" bold color="primary">
          {formatDuration(start)}
        </Text>
        <Text bold>{title}</Text>
        {summary ? (
          <Text variant="small" color="textMuted">
            {summary}
          </Text>
        ) : null}
        {entities && entities.length > 0 ? (
          <Text variant="small" color="secondary">
            {[...new Set(entities.map(({ value }) => value))].join(' · ')}
          </Text>
        ) : null}
      </Pressable>
      {onMenu ? (
        <IconButton icon={{ ios: 'ellipsis', android: 'more_vert' }} label={`Options for ${title}`} onPress={() => onMenu(chapter)} />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  line: {
    minHeight: 48,
    flexDirection: 'row',
    gap: spacing.sm,
    borderLeftWidth: 3,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  time: { minWidth: 44, lineHeight: 24, fontVariant: ['tabular-nums'] },
  heading: { minHeight: 48, justifyContent: 'flex-end', paddingTop: spacing.lg, paddingBottom: spacing.sm },
  chapter: { flexDirection: 'row', borderWidth: 1, borderRadius: radius.lg, marginBottom: spacing.md },
  chapterText: { flex: 1, padding: spacing.md, gap: spacing.xs },
  thumbnail: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, marginBottom: spacing.xs },
  fill: { flex: 1 },
});
