import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, type ScrollViewInstance } from 'react-native';

import { radius, spacing, useTheme } from '@/theme';

import { Text } from './text';

interface ChoicesProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
  /** `tab` when the choice changes what's shown below, `radio` when it's a setting. */
  role?: 'tab' | 'radio';
}

/** A row of pills that scrolls sideways when it doesn't fit. */
export function Choices<T extends string>({ label, options, value, onChange, role = 'radio' }: ChoicesProps<T>) {
  const { colors } = useTheme();
  const scrollRef = useRef<ScrollViewInstance>(null);
  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole={role === 'tab' ? 'tablist' : 'radiogroup'}
      accessibilityLabel={label}
      style={styles.scroll}
      contentContainerStyle={styles.row}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole={role}
            accessibilityState={role === 'tab' ? { selected: isSelected } : { checked: isSelected }}
            onPress={() => onChange(option.value)}
            // Runs when the row first appears, so a choice further along isn't hidden.
            onLayout={({ nativeEvent: { layout } }) => {
              if (isSelected) scrollRef.current?.scrollTo({ x: Math.max(0, layout.x - spacing.xl), animated: false });
            }}
            style={({ pressed }) => [
              styles.pill,
              { backgroundColor: isSelected ? colors.primary : colors.surfaceHigh, opacity: pressed ? 0.8 : 1 },
            ]}
          >
            <Text variant="small" bold color={isSelected ? 'onPrimary' : 'text'}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: spacing.sm },
  pill: { minHeight: 44, borderRadius: radius.lg, paddingHorizontal: spacing.md, justifyContent: 'center' },
});
