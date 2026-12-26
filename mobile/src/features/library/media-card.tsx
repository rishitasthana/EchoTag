import { Pressable, StyleSheet, View } from 'react-native';

import { LENSES } from '@/api/recording';
import type { JobSummary } from '@/api/types';
import { Badge } from '@/components/badge';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { Waveform } from '@/components/waveform';
import { formatDuration, plural } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

/** A finished recording in Explore. */
export function MediaCard({ job, onPress }: { job: JobSummary; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceHigh }]}
    >
      <View style={styles.thumbnail}>
        <Waveform seed={job.job_id} status={job.status} />
        <View style={styles.play}>
          <Icon name="play" size={20} color={colors.onSecondary} />
        </View>
      </View>
      <View style={styles.text}>
        <View style={styles.badges}>
          <Badge label={job.category ?? (job.media_type === 'video' ? 'Video' : 'Audio')} tone="primary" />
          <Badge label={LENSES.find(({ value }) => value === job.lens)?.label ?? 'Overview'} tone="secondary" />
          <Text variant="mono" color="textMuted">
            {formatDuration(job.duration)}
          </Text>
        </View>
        <Text variant="heading" accessibilityRole="none" numberOfLines={2}>
          {job.title}
        </Text>
        <Text variant="small" color="textMuted" numberOfLines={2}>
          {job.summary || plural(job.chapters_count, 'chapter')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.lg,
  },
  thumbnail: { width: 80, height: 80 },
  play: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: spacing.xs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
});
