import { useCallback, useState } from 'react';

import { createApiKey, listApiKeys, revokeApiKey, type ApiKey } from '@/api/settings';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { IconButton } from '@/components/icon-button';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { SwitchRow } from '@/components/switch-row';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { useConnection } from '@/features/connection/connection-context';
import { signedIn } from '@/features/connection/signed-in';
import { SecretCard } from '@/features/settings/secret-card';
import { useAction } from '@/hooks/use-action';
import { useResource } from '@/hooks/use-resource';
import { confirm } from '@/lib/confirm';
import { formatDate, parseServerDate } from '@/lib/format';

const DEFAULT_LIMIT = 60;
/** The server's own limit. */
const MAX_LIMIT = 600;

export default signedIn(function ApiKeysScreen({ credentials }) {
  const { disconnect } = useConnection();
  const { baseUrl, apiKey } = credentials;
  const keys = useResource(
    useCallback(
      async (signal: AbortSignal) => (await listApiKeys({ baseUrl, apiKey }, signal)).filter(({ revoked }) => !revoked),
      [baseUrl, apiKey],
    ),
  );
  const { isBusy, busyKey, error, run } = useAction();
  const [name, setName] = useState('');
  const [canWrite, setCanWrite] = useState(true);
  const [limitText, setLimitText] = useState(String(DEFAULT_LIMIT));
  const [created, setCreated] = useState<string | null>(null);

  const limit = /^\d+$/.test(limitText.trim()) ? Number(limitText) : 0;
  const isLimitValid = limit >= 1 && limit <= MAX_LIMIT;

  const create = () =>
    run(async () => {
      const rawKey = await createApiKey(credentials, {
        name: name.trim(),
        scopes: canWrite ? ['read', 'write'] : ['read'],
        rate_limit_per_min: limit,
      });
      setCreated(rawKey);
      setName('');
      keys.refresh();
    }, 'create');

  async function revoke({ key_id: id, name: keyName, key_prefix: prefix }: ApiKey) {
    // The server only shows the start of each key, which is enough to recognize the one in use.
    const isOwn = apiKey.startsWith(prefix);
    const agreed = await confirm(
      `Remove "${keyName}"?`,
      isOwn ? 'This app uses this key, so you will be signed out.' : 'Anything that uses this key stops working at once.',
      'Remove',
    );
    if (!agreed) return;
    await run(async () => {
      await revokeApiKey(credentials, id);
      if (isOwn) await disconnect();
      else keys.setData((current) => current?.filter((item) => item.key_id !== id) ?? null);
    }, id);
  }

  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="key" eyebrow="API access" title="API keys" description="Give other apps and scripts access to your recordings." />
      {created ? <SecretCard title="Your new API key" secret={created} onDone={() => setCreated(null)} /> : null}
      <Card>
        <Text variant="heading">New key</Text>
        <TextField label="Name" hint="What will use it, for example a script." value={name} onChangeText={setName} />
        <SwitchRow
          label="Can make changes"
          description="Off means it can only read."
          value={canWrite}
          onChange={setCanWrite}
        />
        <TextField
          label="Requests a minute"
          hint={`From 1 to ${MAX_LIMIT}.`}
          value={limitText}
          onChangeText={setLimitText}
          keyboardType="number-pad"
        />
        <ErrorMessage message={error} />
        <Button
          label="Create key"
          onPress={create}
          disabled={isBusy || name.trim() === '' || !isLimitValid}
          loading={busyKey === 'create'}
        />
      </Card>
      <ResourceView resource={keys}>
        {(items) =>
          items.map((key) => {
            const lastUsed = key.last_used_at ? parseServerDate(key.last_used_at) : null;
            return (
              <ListRow
                key={key.key_id}
                title={key.name}
                description={[
                  key.key_prefix,
                  key.scopes.includes('write') ? 'read and write' : 'read only',
                  `${key.rate_limit_per_min} a minute`,
                  lastUsed ? `last used ${formatDate(lastUsed)}` : 'never used',
                ].join(' · ')}
              >
                <IconButton
                  icon="delete"
                  label={`Remove ${key.name}`}
                  onPress={() => void revoke(key)}
                  disabled={isBusy}
                  loading={busyKey === key.key_id}
                />
              </ListRow>
            );
          })
        }
      </ResourceView>
    </Screen>
  );
});
