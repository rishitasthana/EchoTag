import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { colors, fonts, type Colors } from '@/theme';

const variants = {
  title: { fontFamily: fonts.title, fontSize: 24, lineHeight: 32, letterSpacing: -0.4 },
  heading: { fontFamily: fonts.heading, fontSize: 17, lineHeight: 24, letterSpacing: -0.2 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 23 },
  small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  /** For badges and other very short text. */
  label: { fontFamily: fonts.bodyBold, fontSize: 11, lineHeight: 15, letterSpacing: 0.2 },
  /** For times, counts and the small line above a title. */
  mono: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 17 },
} satisfies Record<string, TextStyle>;

interface TextProps extends RNTextProps {
  variant?: keyof typeof variants;
  color?: keyof Colors;
  /** For body and small text. Titles and headings are always bold. */
  bold?: boolean;
}

export function Text({ variant = 'body', color = 'text', bold = false, style, ...rest }: TextProps) {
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
