import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { errorMessage } from '@/api/errors';

/**
 * Loads data each time the screen is opened, and again when the user pulls to refresh.
 * Wrap `load` in useCallback: a new function counts as something new to load.
 */
export function useResource<T>(load: (signal: AbortSignal) => Promise<T>) {
  /** null until the first successful load. */
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    // Only the newest request may update the screen.
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const loaded = await load(controller.signal);
      if (controller.signal.aborted) return;
      setData(loaded);
      setError(null);
    } catch (caught) {
      if (controller.signal.aborted) return;
      // Keep anything already on screen, and show the error with it.
      setError(errorMessage(caught));
    }
    setIsRefreshing(false);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void reload();
      return () => {
        controllerRef.current?.abort();
        setIsRefreshing(false);
      };
    }, [reload]),
  );

  function refresh() {
    setIsRefreshing(true);
    void reload();
  }

  return { data, setData, error, isRefreshing, refresh };
}
