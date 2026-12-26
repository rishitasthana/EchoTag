import { StyleSheet, View } from 'react-native';

import type { JobDetails } from '@/api/types';
import { Icon, type IconName } from '@/components/icon';
import { Text } from '@/components/text';
import { formatDuration } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

import { listSpeakers } from './speakers';

/** The four numbers at the top of a recording's overview. */
export function StatTiles({ details, tasks }: { details: JobDetails; tasks: number }) {
  return (
    <View style={styles.grid}>
      <Tile icon="chapters" label="Chapters" value={String(details.chapters.length)} />
      <Tile icon="speakers" label="Speakers" value={String(listSpeakers(details.transcript).length)} />
      <Tile icon="checklist" label="Action items" value={String(tasks)} />
      <Tile icon="length" label="Length" value={formatDuration(details.duration ?? 0)} />
    </View>
  );
}

function Tile({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.tile}>
      <View style={styles.row}>
        <Icon name={icon} size={16} color={colors.primary} />
        <Text variant="small" color="textMuted">
          {label}
        </Text>
      </View>
      <Text variant="title" accessibilityRole="none">
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    gap: spacing.xs,
    padding: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.lg,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
