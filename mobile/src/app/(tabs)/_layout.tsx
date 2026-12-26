import { Tabs } from 'expo-router/js-tabs';

import { AppHeader } from '@/features/navigation/app-header';
import { BottomBar } from '@/features/navigation/bottom-bar';
import { colors } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={({ state, navigateToTab }) => (
        <BottomBar current={state.routes[state.index]?.name} onNavigate={(name) => {
            const route = state.routes.find((candidate) => candidate.name === name);
            if (route) navigateToTab(route.key);
          }} />
      )}
      screenOptions={{
        header: ({ options }) => <AppHeader section={options.title ?? ''} />,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="explore" options={{ title: 'Library' }} />
      <Tabs.Screen name="upload" options={{ title: 'Upload' }} />
    </Tabs>
  );
}
