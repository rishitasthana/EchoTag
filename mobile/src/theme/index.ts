/** From frontend/tailwind.config.js. Like the web app, the app is always dark. */
export const colors = {
  background: '#131313',
  /** Behind the header, the bottom bar and text fields. */
  surfaceLowest: '#0e0e0e',
  /** Boxes inside a card. */
  surfaceLow: '#1c1b1b',
  surface: '#201f1f',
  surfaceHigh: '#2a2a2a',
  surfaceHighest: '#353534',
  text: '#e5e2e1',
  textMuted: '#cdc3d6',
  outline: '#968d9f',
  /** Lines around cards. The web app draws them just as faintly. */
  outlineSoft: 'rgba(75, 68, 83, 0.45)',
  primary: '#d6baff',
  onPrimary: '#430089',
  primaryStrong: '#ab73ff',
  primarySoft: 'rgba(214, 186, 255, 0.14)',
  secondary: '#53e076',
  onSecondary: '#003914',
  secondarySoft: 'rgba(83, 224, 118, 0.14)',
  tertiary: '#68d3ff',
  error: '#ffb4ab',
  errorSoft: 'rgba(255, 84, 73, 0.16)',
  errorSurface: '#201114',
};
export type Colors = typeof colors;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 };
export const radius = { sm: 6, md: 8, lg: 12, xl: 16, full: 999 };

/** The web app's fonts. Each weight is its own font file, so use these instead of `fontWeight`. */
export const fonts = {
  body: 'Manrope_400Regular',
  bodyBold: 'Manrope_700Bold',
  heading: 'PlusJakartaSans_700Bold',
  title: 'PlusJakartaSans_800ExtraBold',
  mono: 'JetBrainsMono_500Medium',
};
