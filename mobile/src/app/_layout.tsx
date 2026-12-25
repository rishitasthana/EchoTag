import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { ConnectionProvider, useConnection } from '@/features/connection/connection-context';
import { useTheme } from '@/theme';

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

  useEffect(() => {
    if (!isLoading) void SplashScreen.hideAsync();
  }, [isLoading]);

  if (isLoading) return null;

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={credentials !== null}>
          <Stack.Screen name="index" />
        </Stack.Protected>
        <Stack.Protected guard={credentials === null}>
          <Stack.Screen name="connect" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
