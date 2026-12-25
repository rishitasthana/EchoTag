import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { radius, spacing, useTheme } from '@/theme';

import { Text } from './text';

interface ListRowProps {
  title: string;
  /** Small text above the title, such as a time. */
  label?: string;
  description?: string;
  onPress?: () => void;
  /** Buttons at the end of the row. */
  children?: ReactNode;
}

export function ListRow({ title, label, description, onPress, children }: ListRowProps) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.outlineSoft }]}>
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => [styles.text, { opacity: pressed ? 0.6 : 1 }]}
      >
        {label ? (
          <Text variant="small" bold color="primary">
            {label}
          </Text>
        ) : null}
        <Text bold>{title}</Text>
        {description ? (
          <Text variant="small" color="textMuted">
            {description}
          </Text>
        ) : null}
      </Pressable>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: radius.lg },
  text: { flex: 1, minHeight: 56, padding: spacing.md, gap: spacing.xs, justifyContent: 'center' },
});
