import { Pressable, StyleSheet, View } from 'react-native';

import type { JobSummary } from '@/api/types';
import { IconButton } from '@/components/icon-button';
import { Text } from '@/components/text';
import { statusLabel } from '@/features/processing/job-stages';
import { formatDate, formatDuration, parseServerDate } from '@/lib/format';
import { radius, spacing, useTheme, type Colors } from '@/theme';

export function JobRow({ job, onPress, onMenu }: { job: JobSummary; onPress: () => void; onMenu: () => void }) {
  const { colors } = useTheme();
  const status = statusLabel(job.status);
  const info = describe(job);
  return (
    <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.outlineSoft }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[job.title, status, info].filter(Boolean).join(', ')}
        onPress={onPress}
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Text bold numberOfLines={2}>
          {job.title}
        </Text>
        <View style={styles.meta}>
          <Text variant="small" bold color={statusColor(job.status)}>
            {status}
          </Text>
          <Text variant="small" color="textMuted" style={styles.info}>
            {info}
          </Text>
        </View>
      </Pressable>
      <IconButton icon={{ ios: 'ellipsis', android: 'more_vert' }} label={`Options for ${job.title}`} onPress={onMenu} />
    </View>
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
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.lg },
  main: { flex: 1, minHeight: 72, padding: spacing.md, paddingRight: 0, gap: spacing.xs },
  meta: { flexDirection: 'row', gap: spacing.sm },
  info: { flexShrink: 1 },
});
