import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

interface ListRowProps {
  title: string;
  icon?: IconName;
  /** Small text above the title, such as a time. */
  label?: string;
  description?: string;
  onPress?: () => void;
  /** Buttons at the end of the row. */
  children?: ReactNode;
}

export function ListRow({ title, icon, label, description, onPress, children }: ListRowProps) {
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole={onPress ? 'button' : undefined}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => [styles.main, { opacity: pressed ? 0.6 : 1 }]}
      >
        {icon ? (
          <View style={styles.icon}>
            <Icon name={icon} color={colors.primary} />
          </View>
        ) : null}
        <View style={styles.text}>
          {label ? (
            <Text variant="mono" color="secondary">
              {label}
            </Text>
          ) : null}
          <Text bold>{title}</Text>
          {description ? (
            <Text variant="small" color="textMuted">
              {description}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {children}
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
  main: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: 12 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { flex: 1, gap: 2 },
});
