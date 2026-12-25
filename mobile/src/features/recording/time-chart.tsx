import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { formatDuration } from '@/lib/format';
import { spacing, useTheme, type Colors } from '@/theme';

const CHART_HEIGHT = 96;
const MIN_FRACTION = 0.06;

interface Bar {
  start: number;
  /** From 0 to 1. */
  height: number;
  /** What the bar means, for screen readers. */
  label: string;
  color?: keyof Colors;
}

/** One bar for each part of the recording, from start to end. Tapping a bar plays from there. */
export function TimeChart({ bars, onSeek }: { bars: Bar[]; onSeek: (seconds: number) => void }) {
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chart}>
      {bars.map(({ start, height, label, color = 'primary' }) => (
        <Pressable
          key={start}
          accessibilityRole="button"
          accessibilityLabel={`${formatDuration(start)}, ${label}`}
          onPress={() => onSeek(start)}
          style={styles.column}
        >
          <View
            style={[
              styles.bar,
              {
                height: CHART_HEIGHT * Math.min(1, Math.max(MIN_FRACTION, height)),
                backgroundColor: colors[color],
              },
            ]}
          />
          <Text variant="small" color="textMuted" maxFontSizeMultiplier={1.2}>
            {formatDuration(start)}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  chart: { alignItems: 'flex-end', gap: spacing.xs },
  column: { width: 48, minHeight: CHART_HEIGHT + 24, alignItems: 'center', justifyContent: 'flex-end', gap: spacing.xs },
  bar: { width: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
});
