import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

const TONES = {
  primary: { background: colors.primarySoft, text: 'primary' },
  secondary: { background: colors.secondarySoft, text: 'secondary' },
  error: { background: colors.errorSoft, text: 'error' },
  neutral: { background: colors.surfaceHighest, text: 'textMuted' },
} as const;

interface BadgeProps {
  label: string;
  icon?: IconName;
  tone?: keyof typeof TONES;
}

/** A small label, such as a status. */
export function Badge({ label, icon, tone = 'neutral' }: BadgeProps) {
  const { background, text } = TONES[tone];
  return (
    <View style={[styles.badge, { backgroundColor: background }]}>
      {icon ? <Icon name={icon} size={13} color={colors[text]} /> : null}
      <Text variant="label" color={text} numberOfLines={1} style={styles.text}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    borderRadius: radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: '100%',
  },
  text: { flexShrink: 1 },
});
