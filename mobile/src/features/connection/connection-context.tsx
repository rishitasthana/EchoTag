import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import { getMe, type ApiCredentials } from '@/api/client';
import { apiUrl } from '@/api/config';
import { ApiError } from '@/api/errors';
import { deleteApiKey, loadApiKey, saveApiKey } from '@/lib/api-key-storage';

interface Connection {
  isLoading: boolean;
  credentials: ApiCredentials | null;
  connect: (apiKey: string) => Promise<void>;
  disconnect: () => Promise<void>;
}

const ConnectionContext = createContext<Connection | null>(null);

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [apiKey, setApiKey] = useState<string | null>(null);

  useEffect(() => {
    loadApiKey()
      .then(setApiKey)
      // An unreadable key (for example after restoring a backup) just means connecting again.
      .catch(() => setApiKey(null))
      .finally(() => setIsLoading(false));
  }, []);

  async function connect(rawKey: string) {
    if (!apiUrl.ok) throw new ApiError('network', apiUrl.message);
    const key = rawKey.trim();
    if (!key.startsWith('etk_')) {
      throw new ApiError('http', 'EchoTag API keys start with "etk_". Copy the full key from the web app.');
    }
    await getMe({ baseUrl: apiUrl.url, apiKey: key });
    await saveApiKey(key);
    setApiKey(key);
  }

  async function disconnect() {
    await deleteApiKey();
    setApiKey(null);
  }

  const credentials = apiUrl.ok && apiKey ? { baseUrl: apiUrl.url, apiKey } : null;
  return <ConnectionContext value={{ isLoading, credentials, connect, disconnect }}>{children}</ConnectionContext>;
}

export function useConnection(): Connection {
  const connection = use(ConnectionContext);
  if (!connection) throw new Error('useConnection must be used inside ConnectionProvider');
  return connection;
}
