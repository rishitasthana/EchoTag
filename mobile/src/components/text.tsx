import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { fonts, useTheme, type Colors } from '@/theme';

const variants = {
  title: { fontFamily: fonts.title, fontSize: 28, lineHeight: 36, letterSpacing: -0.5 },
  heading: { fontFamily: fonts.heading, fontSize: 18, lineHeight: 26 },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24 },
  small: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
} satisfies Record<string, TextStyle>;

interface TextProps extends RNTextProps {
  variant?: keyof typeof variants;
  color?: keyof Colors;
  /** For body and small text. Titles and headings are always bold. */
  bold?: boolean;
}

export function Text({ variant = 'body', color = 'text', bold = false, style, ...rest }: TextProps) {
  const { colors } = useTheme();
  const isHeader = variant === 'title' || variant === 'heading';
  return (
    <RNText
      accessibilityRole={isHeader ? 'header' : undefined}
      style={[variants[variant], bold && !isHeader && styles.bold, { color: colors[color] }, style]}
      {...rest}
    />
  );
}

const styles = { bold: { fontFamily: fonts.bodyBold } } satisfies Record<string, TextStyle>;
