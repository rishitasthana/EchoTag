import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium';
import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { ConnectionProvider, useConnection } from '@/features/connection/connection-context';
import { colors, fonts } from '@/theme';

/** Colors for the native headers, which don't use our own components. */
const navigationTheme: typeof DarkTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.primary,
    background: colors.background,
    card: colors.surfaceLowest,
    text: colors.text,
    border: colors.outlineSoft,
  },
};

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <ConnectionProvider>
      <RootNavigator />
    </ConnectionProvider>
  );
}

function RootNavigator() {
  const { isLoading, credentials } = useConnection();
  const [fontsLoaded, fontError] = useFonts({
    JetBrainsMono_500Medium,
    Manrope_400Regular,
    Manrope_700Bold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  // Without its fonts the app is still usable in the system font, so a failure doesn't block it.
  const isReady = !isLoading && (fontsLoaded || fontError !== null);

  useEffect(() => {
    if (isReady) void SplashScreen.hideAsync();
  }, [isReady]);

  if (!isReady) return null;

  return (
    // Native headers take their look from this theme, not from the system setting.
    <ThemeProvider value={navigationTheme}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: colors.surfaceLowest },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.heading, fontSize: 17 },
          headerShadowVisible: false,
        }}
      >
        <Stack.Protected guard={credentials !== null}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="account" options={{ title: 'Account' }} />
          <Stack.Screen name="job/[id]" options={{ title: 'Studio' }} />
          {/* Each of these has its own title at the top of the page. */}
          <Stack.Screen name="tools/live" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/ask" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/workspaces" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/workspaces/[id]" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/playlists" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/playlists/[id]" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/entities" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/compare" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/vocabulary" options={{ title: 'Tools' }} />
          <Stack.Screen name="tools/feeds" options={{ title: 'Settings' }} />
          <Stack.Screen name="tools/integrations" options={{ title: 'Settings' }} />
          <Stack.Screen name="tools/api-keys" options={{ title: 'Settings' }} />
          <Stack.Screen name="tools/webhooks" options={{ title: 'Settings' }} />
          <Stack.Screen name="tools/sessions" options={{ title: 'Settings' }} />
          <Stack.Screen name="tools/monitoring" options={{ title: 'Settings' }} />
          <Stack.Screen name="tools/evaluation" options={{ title: 'Settings' }} />
        </Stack.Protected>
        <Stack.Protected guard={credentials === null}>
          <Stack.Screen name="connect" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}
