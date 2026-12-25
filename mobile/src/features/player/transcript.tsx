import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { memo, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { spacing } from '@/theme';

import { HeadingRow, LineRow } from './rows';
import type { TranscriptRow } from './timeline';

interface TranscriptProps {
  rows: TranscriptRow[];
  activeIndex: number;
  onSeek: (seconds: number) => void;
  onEdit?: (index: number) => void;
  emptyMessage?: string;
}

/** Follows the audio until the user scrolls, then stays put until they tap a line or "Back to current line". */
export const Transcript = memo(function Transcript({
  rows,
  activeIndex,
  onSeek,
  onEdit,
  emptyMessage = 'No speech was found in this recording.',
}: TranscriptProps) {
  const listRef = useRef<FlashListRef<TranscriptRow>>(null);
  const [isFollowing, setIsFollowing] = useState(true);

  useEffect(() => {
    if (!isFollowing || activeIndex < 0) return;
    // Keeps the current line in the upper part of the screen, with what comes next below it.
    void listRef.current?.scrollToIndex({ index: activeIndex, animated: true, viewPosition: 0.3 });
  }, [activeIndex, isFollowing]);

  function handleSeek(seconds: number) {
    setIsFollowing(true);
    onSeek(seconds);
  }

  return (
    <View style={styles.fill}>
      <FlashList
        ref={listRef}
        data={rows}
        extraData={activeIndex}
        keyExtractor={(_row, index) => String(index)}
        getItemType={(row) => row.type}
        renderItem={({ item, index }) =>
          item.type === 'chapter' ? (
            <HeadingRow start={item.start} title={item.title} onSeek={handleSeek} />
          ) : (
            <LineRow
              start={item.start}
              text={item.text}
              speaker={item.speaker}
              index={item.index}
              isActive={index === activeIndex}
              onSeek={handleSeek}
              onEdit={onEdit}
            />
          )
        }
        // Only a finger triggers this. Our own scrolling doesn't.
        onScrollBeginDrag={() => setIsFollowing(false)}
        contentContainerStyle={styles.content}
        ListEmptyComponent={<Text color="textMuted">{emptyMessage}</Text>}
      />
      {!isFollowing && activeIndex >= 0 ? (
        <View style={styles.follow} pointerEvents="box-none">
          <Button label="Back to current line" onPress={() => setIsFollowing(true)} />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
  follow: { position: 'absolute', left: 0, right: 0, bottom: spacing.md, alignItems: 'center' },
});
