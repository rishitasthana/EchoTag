import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { colors, radius, spacing } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

/** Green for the main action on a screen, grey for the rest, as in the web app. */
const VARIANTS = {
  primary: { background: colors.secondary, text: 'onSecondary' },
  secondary: { background: colors.surfaceHighest, text: 'text' },
  danger: { background: colors.errorSoft, text: 'error' },
} as const;

interface ButtonProps {
  label: string;
  onPress: () => void;
  icon?: IconName;
  variant?: keyof typeof VARIANTS;
  /** As wide as its text, instead of the whole row. */
  compact?: boolean;
  disabled?: boolean;
  loading?: boolean;
}

export function Button({
  label,
  onPress,
  icon,
  variant = 'primary',
  compact = false,
  disabled = false,
  loading = false,
}: ButtonProps) {
  const { background, text } = VARIANTS[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        compact && styles.compact,
        { backgroundColor: background, opacity: inactive ? 0.5 : pressed ? 0.8 : 1 },
        variant === 'primary' && !inactive && styles.glow,
      ]}
    >
      {loading ? <ActivityIndicator color={colors[text]} /> : icon ? <Icon name={icon} color={colors[text]} /> : null}
      <Text variant={compact ? 'small' : 'body'} color={text} bold style={styles.label}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compact: { alignSelf: 'flex-start', paddingHorizontal: spacing.md },
  glow: { boxShadow: '0 0 18px rgba(83, 224, 118, 0.3)' },
  label: { textAlign: 'center', flexShrink: 1 },
});
