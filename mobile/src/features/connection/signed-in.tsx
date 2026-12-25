import type { ComponentType } from 'react';

import type { ApiCredentials } from '@/api/client';

import { useConnection } from './connection-context';

/** Gives a screen its credentials. While signing out there are none for a moment, and it shows nothing. */
export function signedIn(Screen: ComponentType<{ credentials: ApiCredentials }>) {
  return function SignedInScreen() {
    const { credentials } = useConnection();
    return credentials ? <Screen credentials={credentials} /> : null;
  };
}
