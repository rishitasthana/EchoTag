import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { colors, radius } from '@/theme';

import { Icon, type IconName } from './icon';

interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  /** Draws a round background. */
  filled?: boolean;
  tint?: string;
}

export function IconButton({
  icon,
  label,
  onPress,
  disabled = false,
  loading = false,
  filled = false,
  tint = colors.textMuted,
}: IconButtonProps) {
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [styles.button, filled && styles.filled, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      {loading ? <ActivityIndicator color={colors.primary} /> : <Icon name={icon} size={22} color={tint} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  filled: { borderRadius: radius.full, backgroundColor: colors.surfaceHigh },
});
