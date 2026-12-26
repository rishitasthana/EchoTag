import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

interface CardProps {
  icon?: IconName;
  title?: string;
  children?: ReactNode;
}

export function Card({ icon, title, children }: CardProps) {
  return (
    <View style={styles.card}>
      {title ? (
        <View style={styles.title}>
          {icon ? <Icon name={icon} color={colors.primary} /> : null}
          <Text variant="heading" style={styles.fill}>
            {title}
          </Text>
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.md,
  },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fill: { flex: 1 },
});
