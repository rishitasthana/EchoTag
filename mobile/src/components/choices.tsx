import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, type ScrollViewInstance } from 'react-native';

import { colors, radius, spacing } from '@/theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

/** The look of the chosen option. The web app uses a different one for each level of choices. */
const TONES = {
  primary: { background: colors.primary, text: 'onPrimary' },
  secondary: { background: colors.secondary, text: 'onSecondary' },
  light: { background: colors.text, text: 'background' },
} as const;

interface ChoicesProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string; icon?: IconName; count?: number }[];
  value: T | null;
  onChange: (value: T) => void;
  /** `tab` when the choice changes what's shown below, `radio` when it's a setting. */
  role?: 'tab' | 'radio';
  tone?: keyof typeof TONES;
  /** One bar that holds all the options, instead of separate pills. */
  segmented?: boolean;
}

/** A row of options that scrolls sideways when it doesn't fit. */
export function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
  role = 'radio',
  tone = 'primary',
  segmented = false,
}: ChoicesProps<T>) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const selected = TONES[tone];
  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole={role === 'tab' ? 'tablist' : 'radiogroup'}
      accessibilityLabel={label}
      style={[styles.scroll, segmented && styles.bar]}
      contentContainerStyle={segmented ? styles.segments : styles.pills}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        const color = isSelected ? selected.text : 'textMuted';
        return (
          <Pressable
            key={option.value}
            accessibilityRole={role}
            accessibilityState={role === 'tab' ? { selected: isSelected } : { checked: isSelected }}
            onPress={() => onChange(option.value)}
            hitSlop={{ top: 4, bottom: 4 }}
            // Runs when the row first appears, so a choice further along isn't hidden.
            onLayout={({ nativeEvent: { layout } }) => {
              if (isSelected) scrollRef.current?.scrollTo({ x: Math.max(0, layout.x - spacing.xl), animated: false });
            }}
            style={({ pressed }) => [
              styles.option,
              segmented ? styles.segment : styles.pill,
              isSelected && { backgroundColor: selected.background },
              { opacity: pressed ? 0.8 : 1 },
            ]}
          >
            {option.icon ? <Icon name={option.icon} size={16} color={colors[color]} /> : null}
            <Text variant="small" bold color={color}>
              {option.label}
            </Text>
            {option.count === undefined ? null : (
              <Text variant="mono" color={color}>
                {option.count}
              </Text>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  bar: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.outlineSoft, borderRadius: radius.lg },
  pills: { gap: spacing.sm },
  segments: { flexGrow: 1, padding: 4, gap: 4 },
  option: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  pill: { borderRadius: radius.full, backgroundColor: colors.surfaceHigh },
  segment: { flexGrow: 1, borderRadius: radius.md },
});
