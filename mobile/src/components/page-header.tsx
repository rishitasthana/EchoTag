import { StyleSheet, View } from 'react-native';

import { colors, radius, spacing } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

interface PageHeaderProps {
  icon: IconName;
  /** The short line above the title. */
  eyebrow: string;
  title: string;
  description: string;
}

export function PageHeader({ icon, eyebrow, title, description }: PageHeaderProps) {
  return (
    <View style={styles.header}>
      <View style={styles.eyebrow}>
        <Icon name={icon} size={16} color={colors.primary} />
        <Text variant="mono" color="primary" style={styles.caps}>
          {eyebrow}
        </Text>
      </View>
      <Text variant="title">{title}</Text>
      <Text color="textMuted">{description}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    borderWidth: 1,
    borderColor: 'rgba(214, 186, 255, 0.25)',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  caps: { textTransform: 'uppercase', letterSpacing: 0.6, fontSize: 11, flexShrink: 1 },
});
