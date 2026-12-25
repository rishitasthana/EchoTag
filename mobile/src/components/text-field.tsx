import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { fonts, radius, spacing, useTheme } from '@/theme';

import { Text } from './text';

interface TextFieldProps extends TextInputProps {
  label: string;
  hint?: string;
}

export function TextField({ label, hint, multiline, style, ...rest }: TextFieldProps) {
  const { colors, isDark } = useTheme();
  return (
    <View style={styles.field}>
      <Text variant="small" bold>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={colors.textMuted}
        keyboardAppearance={isDark ? 'dark' : 'light'}
        multiline={multiline}
        style={[
          styles.input,
          multiline && styles.multiline,
          { color: colors.text, borderColor: colors.outline, backgroundColor: colors.surfaceHigh },
          style,
        ]}
        {...rest}
      />
      {hint ? (
        <Text variant="small" color="textMuted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.xs },
  input: {
    fontFamily: fonts.body,
    fontSize: 16,
    minHeight: 52,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
  },
  multiline: { minHeight: 104, paddingVertical: spacing.md, textAlignVertical: 'top' },
});
