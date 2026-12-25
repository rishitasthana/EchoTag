import { Pressable, StyleSheet, View } from 'react-native';

import type { JobSummary } from '@/api/types';
import { Text } from '@/components/text';
import { statusLabel } from '@/features/processing/job-stages';
import { formatDate, formatDuration, parseServerDate } from '@/lib/format';
import { radius, spacing, useTheme, type Colors } from '@/theme';

export function JobRow({ job, onPress }: { job: JobSummary; onPress: () => void }) {
  const { colors } = useTheme();
  const status = statusLabel(job.status);
  const info = describe(job);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[job.title, status, info].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? colors.surfaceHigh : colors.surface, borderColor: colors.outlineSoft },
      ]}
    >
      <Text numberOfLines={2} style={styles.title}>
        {job.title}
      </Text>
      <View style={styles.meta}>
        <Text variant="small" color={statusColor(job.status)} style={styles.status}>
          {status}
        </Text>
        <Text variant="small" color="textMuted" style={styles.info}>
          {info}
        </Text>
      </View>
    </Pressable>
  );
}

function statusColor(status: string): keyof Colors {
  if (status === 'done') return 'secondary';
  if (status === 'failed') return 'error';
  return 'primary';
}

function describe(job: JobSummary): string {
  const date = job.upload_time ? parseServerDate(job.upload_time) : null;
  const parts = [
    date ? formatDate(date) : null,
    job.duration > 0 ? formatDuration(job.duration) : null,
    job.status === 'done' ? `${job.chapters_count} ${job.chapters_count === 1 ? 'chapter' : 'chapters'}` : null,
  ];
  return parts.filter(Boolean).join(' · ');
}

const styles = StyleSheet.create({
  row: { minHeight: 72, borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
  title: { fontWeight: '700' },
  meta: { flexDirection: 'row', gap: spacing.sm },
  status: { fontWeight: '700' },
  info: { flexShrink: 1 },
});
