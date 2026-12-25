import { Manrope_400Regular } from '@expo-google-fonts/manrope/400Regular';
import { Manrope_700Bold } from '@expo-google-fonts/manrope/700Bold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { useFonts } from 'expo-font';
import { Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { ConnectionProvider, useConnection } from '@/features/connection/connection-context';
import { fonts, navigationTheme, useTheme } from '@/theme';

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
  const { colors, isDark } = useTheme();
  const [fontsLoaded, fontError] = useFonts({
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
    // Native headers and tab bars take their light or dark look from this theme, not from the system setting.
    <ThemeProvider value={navigationTheme(isDark)}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.background },
          headerBackTitle: 'Back',
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.heading },
          headerShadowVisible: false,
        }}
      >
        <Stack.Protected guard={credentials !== null}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="job/[id]" options={{ title: 'Recording' }} />
          <Stack.Screen name="tools/live" options={{ title: 'Live captions' }} />
          <Stack.Screen name="tools/playlists/index" options={{ title: 'Playlists' }} />
          <Stack.Screen name="tools/playlists/[id]" options={{ title: 'Playlist' }} />
          <Stack.Screen name="tools/entities" options={{ title: 'People, places and dates' }} />
          <Stack.Screen name="tools/compare" options={{ title: 'Compare' }} />
          <Stack.Screen name="tools/vocabulary" options={{ title: 'Vocabulary' }} />
          <Stack.Screen name="tools/feeds" options={{ title: 'Podcast feeds' }} />
          <Stack.Screen name="tools/integrations" options={{ title: 'Integrations' }} />
          <Stack.Screen name="tools/api-keys" options={{ title: 'API keys' }} />
          <Stack.Screen name="tools/webhooks" options={{ title: 'Webhooks' }} />
          <Stack.Screen name="tools/sessions" options={{ title: 'Web sign-ins' }} />
          <Stack.Screen name="tools/evaluation" options={{ title: 'Accuracy report' }} />
        </Stack.Protected>
        <Stack.Protected guard={credentials === null}>
          <Stack.Screen name="connect" options={{ headerShown: false }} />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}
