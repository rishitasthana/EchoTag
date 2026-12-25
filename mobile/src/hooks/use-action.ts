import { useState } from 'react';

import { errorMessage } from '@/api/errors';

/** Runs something the user asked for, and keeps track of whether it's busy or failed. */
export function useAction() {
  /** The `key` of the action that is running, so one row in a list can show it. */
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Resolves to true if the action worked. */
  async function run(action: () => Promise<void>, key = 'default'): Promise<boolean> {
    setBusyKey(key);
    setError(null);
    try {
      await action();
      return true;
    } catch (caught) {
      setError(errorMessage(caught));
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  return { isBusy: busyKey !== null, busyKey, error, setError, run };
}
