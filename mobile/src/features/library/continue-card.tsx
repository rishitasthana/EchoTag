import { Pressable, StyleSheet, View } from 'react-native';

import type { JobSummary } from '@/api/types';
import { Icon } from '@/components/icon';
import { ProgressBar } from '@/components/progress-bar';
import { Text } from '@/components/text';
import { Waveform } from '@/components/waveform';
import { formatDuration } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

/** A recording the user started and didn't finish. */
export function ContinueCard({ job, onPress }: { job: JobSummary; onPress: () => void }) {
  const fraction = job.duration > 0 ? Math.min(1, job.playback_position / job.duration) : 0;
  const percent = `${Math.round(fraction * 100)}% complete`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Continue ${job.title}, ${percent}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceHigh }]}
    >
      <View style={styles.art}>
        <Waveform seed={job.filename} status="done" />
        <Text variant="mono" color="secondary" style={styles.time}>
          {formatDuration(job.playback_position)} / {formatDuration(job.duration)}
        </Text>
      </View>
      <Text bold numberOfLines={1}>
        {job.title}
      </Text>
      <ProgressBar fraction={fraction} label="How much you have played" />
      <View style={styles.row}>
        <Text variant="small" color="textMuted" style={styles.fill}>
          {percent}
        </Text>
        <Text variant="small" bold color="secondary">
          Resume
        </Text>
        <Icon name="play" size={16} color={colors.secondary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 256,
    gap: 10,
    padding: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.lg,
  },
  art: { height: 96 },
  time: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
    fontSize: 11,
    backgroundColor: 'rgba(14, 14, 14, 0.9)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  fill: { flex: 1 },
});
