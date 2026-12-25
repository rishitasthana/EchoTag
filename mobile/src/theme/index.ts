import { DarkTheme, DefaultTheme } from 'expo-router';
import { useColorScheme } from 'react-native';

/** Dark values come from frontend/tailwind.config.js. The web app has no light theme, so light is derived. */
const dark = {
  background: '#131313',
  surface: '#201f1f',
  surfaceHigh: '#2a2a2a',
  text: '#e5e2e1',
  textMuted: '#cdc3d6',
  outline: '#968d9f',
  outlineSoft: '#4b4453',
  primary: '#d6baff',
  onPrimary: '#430089',
  secondary: '#53e076',
  error: '#ffb4ab',
};

export type Colors = typeof dark;

const light: Colors = {
  background: '#fbf8fd',
  surface: '#ffffff',
  surfaceHigh: '#f1ebf6',
  text: '#1c1b1f',
  textMuted: '#5b5266',
  outline: '#7b7287',
  outlineSoft: '#d5cbdd',
  primary: '#763bca',
  onPrimary: '#ffffff',
  secondary: '#0a7a36',
  error: '#ba1a1a',
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
export const radius = { md: 12, lg: 16 };

/** The web app's fonts. Each weight is its own font file, so use these instead of `fontWeight`. */
export const fonts = {
  body: 'Manrope_400Regular',
  bodyBold: 'Manrope_700Bold',
  heading: 'PlusJakartaSans_700Bold',
  title: 'PlusJakartaSans_800ExtraBold',
};

export function useTheme() {
  const isDark = useColorScheme() !== 'light';
  return { isDark, colors: isDark ? dark : light };
}

/** Colors for the native headers and tab bars, which don't read `useTheme`. */
export function navigationTheme(isDark: boolean): typeof DefaultTheme {
  const base = isDark ? DarkTheme : DefaultTheme;
  const colors = isDark ? dark : light;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.outlineSoft,
    },
  };
}
