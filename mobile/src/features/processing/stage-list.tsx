import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Text } from '@/components/text';
import { spacing, colors } from '@/theme';

import { STAGES, stageIndex } from './job-stages';

interface StageListProps {
  status: string;
  /** Share of the recording transcribed so far, from 0 to 1. */
  progress?: number | null;
}

export function StageList({ status, progress }: StageListProps) {
  const current = stageIndex(status);

  return (
    <View style={styles.list}>
      {STAGES.map((stage, index) => {
        const isActive = index === current;
        const isDone = index < current;
        const state = isActive ? 'in progress' : isDone ? 'finished' : 'not started';
        return (
          <View key={stage.status} accessible accessibilityLabel={`${stage.label}, ${state}`} style={styles.row}>
            <View style={styles.marker}>
              {isActive ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <View
                  style={[
                    styles.dot,
                    { borderColor: isDone ? colors.secondary : colors.outline },
                    isDone && { backgroundColor: colors.secondary },
                  ]}
                />
              )}
            </View>
            <View style={styles.label}>
              <Text bold={isActive} color={isActive ? 'text' : 'textMuted'}>
                {stage.label}
                {isActive && progress != null ? ` ${Math.round(progress * 100)}%` : ''}
              </Text>
              {isActive ? (
                <Text variant="small" color="textMuted">
                  {stage.caption}
                </Text>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  row: { flexDirection: 'row', gap: spacing.md },
  marker: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2 },
  label: { flex: 1 },
});
