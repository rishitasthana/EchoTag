import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * False only while the app is in the background. iOS also reports "inactive" for a moment when
 * Control Center or the app switcher opens. The app is still visible then, so that counts as active.
 */
export function useIsAppActive(): boolean {
  const [isActive, setIsActive] = useState(AppState.currentState !== 'background');

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setIsActive(state !== 'background'));
    return () => subscription.remove();
  }, []);

  return isActive;
}
