import { FlashList } from '@shopify/flash-list';
import { memo } from 'react';
import { StyleSheet, type ImageSourcePropType } from 'react-native';

import type { Chapter } from '@/api/types';
import { Text } from '@/components/text';
import { spacing } from '@/theme';

import { ChapterRow } from './rows';

interface ChaptersProps {
  chapters: Chapter[];
  activeIndex: number;
  onSeek: (seconds: number) => void;
  onMenu?: (chapter: Chapter) => void;
  thumbnailFor: (chapter: Chapter) => ImageSourcePropType | null;
}

export const Chapters = memo(function Chapters({ chapters, activeIndex, onSeek, onMenu, thumbnailFor }: ChaptersProps) {
  return (
    <FlashList
      data={chapters}
      extraData={activeIndex}
      keyExtractor={(chapter, index) => chapter.chapter_id ?? String(index)}
      renderItem={({ item, index }) => (
        <ChapterRow
          start={item.start}
          chapter={item}
          thumbnail={thumbnailFor(item)}
          isActive={index === activeIndex}
          onSeek={onSeek}
          onMenu={onMenu}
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
