import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { useTheme, type Colors } from '@/theme';

const variants = {
  title: { fontSize: 28, lineHeight: 36, fontWeight: '800', letterSpacing: -0.5 },
  heading: { fontSize: 18, lineHeight: 26, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 24 },
  small: { fontSize: 14, lineHeight: 20 },
} satisfies Record<string, TextStyle>;

interface TextProps extends RNTextProps {
  variant?: keyof typeof variants;
  color?: keyof Colors;
}

export function Text({ variant = 'body', color = 'text', style, ...rest }: TextProps) {
  const { colors } = useTheme();
  const isHeader = variant === 'title' || variant === 'heading';
  return (
    <RNText
      accessibilityRole={isHeader ? 'header' : undefined}
      style={[variants[variant], { color: colors[color] }, style]}
      {...rest}
    />
  );
}
