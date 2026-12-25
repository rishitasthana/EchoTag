import { FlashList } from '@shopify/flash-list';
import { memo } from 'react';
import { StyleSheet } from 'react-native';

import type { Chapter } from '@/api/types';
import { Text } from '@/components/text';
import { spacing } from '@/theme';

import { ChapterRow } from './rows';

interface ChaptersProps {
  chapters: Chapter[];
  activeIndex: number;
  onSeek: (seconds: number) => void;
}

export const Chapters = memo(function Chapters({ chapters, activeIndex, onSeek }: ChaptersProps) {
  return (
    <FlashList
      data={chapters}
      extraData={activeIndex}
      keyExtractor={(_chapter, index) => String(index)}
      renderItem={({ item, index }) => (
        <ChapterRow
          start={item.start}
          title={item.title}
          summary={item.summary}
          isActive={index === activeIndex}
          onSeek={onSeek}
        />
      )}
      contentContainerStyle={styles.content}
      ListEmptyComponent={<Text color="textMuted">This recording has no chapters.</Text>}
    />
  );
});

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
});
