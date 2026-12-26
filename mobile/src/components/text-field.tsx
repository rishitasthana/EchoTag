import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { colors, fonts, radius, spacing } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

interface TextFieldProps extends TextInputProps {
  label: string;
  hint?: string;
  icon?: IconName;
}

export function TextField({ label, hint, icon, multiline, style, ...rest }: TextFieldProps) {
  return (
    <View style={styles.field}>
      <Text variant="small" bold color="textMuted">
        {label}
      </Text>
      <View style={styles.box}>
        {icon ? <Icon name={icon} /> : null}
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={hint}
          placeholderTextColor={colors.outline}
          keyboardAppearance="dark"
          multiline={multiline}
          style={[styles.input, multiline && styles.multiline, style]}
          {...rest}
        />
      </View>
      {hint ? (
        <Text variant="small" color="textMuted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: 12,
    backgroundColor: colors.surfaceLowest,
    borderWidth: 1,
    borderColor: colors.surfaceHighest,
    borderRadius: radius.md,
  },
  input: { flex: 1, minHeight: 48, color: colors.text, fontFamily: fonts.body, fontSize: 15 },
  multiline: { minHeight: 96, paddingVertical: 12, textAlignVertical: 'top' },
});
