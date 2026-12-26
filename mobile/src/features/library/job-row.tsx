import { Pressable, StyleSheet, View } from 'react-native';

import type { JobSummary } from '@/api/types';
import { Badge } from '@/components/badge';
import { IconButton } from '@/components/icon-button';
import { Text } from '@/components/text';
import { Waveform } from '@/components/waveform';
import { statusLabel } from '@/features/processing/job-stages';
import { formatAge, formatDuration, parseServerDate, plural } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

export function JobRow({ job, onPress, onMenu }: { job: JobSummary; onPress: () => void; onMenu: () => void }) {
  const isFailed = job.status === 'failed';
  const isDone = job.status === 'done';
  const date = job.upload_time ? parseServerDate(job.upload_time) : null;
  const added = date ? `Added ${formatAge(date)}` : null;
  const status = isDone ? `Ready • ${plural(job.chapters_count, 'chapter')}` : statusLabel(job.status);
  const length = job.duration > 0 ? formatDuration(job.duration) : null;
  return (
    <View style={[styles.row, isFailed ? styles.failed : isDone ? null : styles.working]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[job.title, status, length, added].filter(Boolean).join(', ')}
        onPress={onPress}
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.6 : 1 }]}
      >
        <View style={styles.thumbnail}>
          <Waveform seed={job.job_id} status={job.status} />
          {length ? (
            <Text variant="mono" maxFontSizeMultiplier={1} style={styles.length}>
              {length}
            </Text>
          ) : null}
        </View>
        <View style={styles.text}>
          <Text bold numberOfLines={2}>
            {job.title}
          </Text>
          {added ? (
            <Text variant="small" color="textMuted">
              {added}
            </Text>
          ) : null}
          <View style={styles.badges}>
            <Badge label={status} tone={isFailed ? 'error' : isDone ? 'secondary' : 'primary'} />
            <Badge
              icon={job.media_type === 'video' ? 'video' : 'audio'}
              label={job.media_type === 'video' ? 'Video' : 'Audio'}
            />
            {isDone && job.language ? <Badge label={job.language.toUpperCase()} tone="primary" /> : null}
          </View>
          {isFailed && job.error ? (
            <Text variant="small" color="error" numberOfLines={2}>
              {job.error}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <IconButton icon="menu" label={`Options for ${job.title}`} onPress={onMenu} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.lg,
  },
  working: { borderColor: 'rgba(214, 186, 255, 0.4)' },
  failed: { backgroundColor: colors.errorSurface, borderColor: 'rgba(255, 84, 73, 0.4)' },
  main: { flex: 1, flexDirection: 'row', padding: 12, paddingRight: 0, gap: 12 },
  thumbnail: { width: 60, height: 60 },
  length: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    paddingHorizontal: 4,
    borderRadius: 4,
    overflow: 'hidden',
    fontSize: 10,
    lineHeight: 14,
    backgroundColor: 'rgba(14, 14, 14, 0.9)',
  },
  text: { flex: 1, gap: spacing.xs },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
