import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ApiCredentials } from '@/api/client';
import { mediaSource } from '@/api/jobs';
import type { JobDetails } from '@/api/types';
import { Text } from '@/components/text';
import { radius, spacing, useTheme } from '@/theme';

import { Chapters } from './chapters';
import { Controls } from './controls';
import { buildRows, findActiveIndex, findActiveLine } from './timeline';
import { Transcript } from './transcript';
import { usePlayer } from './use-player';

const VIEWS = ['Transcript', 'Chapters'] as const;

interface PlayerProps {
  credentials: ApiCredentials;
  jobId: string;
  title: string;
  details: JobDetails;
}

export function Player({ credentials, jobId, title, details }: PlayerProps) {
  const { colors } = useTheme();
  const [view, setView] = useState<(typeof VIEWS)[number]>('Transcript');
  const player = usePlayer(mediaSource(credentials, jobId), details.duration ?? 0);
  const { seekTo, position } = player;

  const chapters = useMemo(() => [...details.chapters].sort((a, b) => a.start - b.start), [details.chapters]);
  const rows = useMemo(() => buildRows(chapters, details.transcript), [chapters, details.transcript]);

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.surface }]}>
      <View style={[styles.fill, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text variant="heading" numberOfLines={2}>
            {title}
          </Text>
          <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: colors.surfaceHigh }]}>
            {VIEWS.map((name) => {
              const isSelected = name === view;
              return (
                <Pressable
                  key={name}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setView(name)}
                  style={[styles.tab, isSelected && { backgroundColor: colors.primary }]}
                >
                  <Text variant="small" color={isSelected ? 'onPrimary' : 'text'} style={styles.tabLabel}>
                    {name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {view === 'Transcript' ? (
          <Transcript rows={rows} activeIndex={findActiveLine(rows, position)} onSeek={seekTo} />
        ) : (
          <Chapters chapters={chapters} activeIndex={findActiveIndex(chapters, position)} onSeek={seekTo} />
        )}
      </View>
      <Controls player={player} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm, gap: spacing.md },
  tabs: { flexDirection: 'row', borderRadius: radius.md, padding: spacing.xs },
  tab: { flex: 1, minHeight: 44, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontWeight: '700' },
});
