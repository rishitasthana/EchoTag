import { useState } from 'react';

import {
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  testWebhook,
  type Delivery,
  type Webhook,
} from '@/api/settings';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Dialog } from '@/components/dialog';
import { ErrorMessage } from '@/components/error-message';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { SwitchRow } from '@/components/switch-row';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import type { ApiCredentials } from '@/api/client';
import { signedIn } from '@/features/connection/signed-in';
import { SecretCard } from '@/features/settings/secret-card';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';
import { confirm } from '@/lib/confirm';

export default signedIn(function WebhooksScreen({ credentials }) {
  const webhooks = useApi(credentials, listWebhooks);
  const { isBusy, error, run } = useAction();
  const [url, setUrl] = useState('');
  const [onCompleted, setOnCompleted] = useState(true);
  const [onFailed, setOnFailed] = useState(true);
  const [secret, setSecret] = useState<string | null>(null);
  const [selected, setSelected] = useState<Webhook | null>(null);

  const create = () =>
    run(async () => {
      const events = [...(onCompleted ? ['job.completed'] : []), ...(onFailed ? ['job.failed'] : [])];
      setSecret(await createWebhook(credentials, { url: url.trim(), events }));
      setUrl('');
      webhooks.refresh();
    });

  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="webhook" eyebrow="Webhooks" title="Webhooks" description="EchoTag can send a message to a web address of yours when a recording is ready or fails." />
      {secret ? <SecretCard title="Signing secret" secret={secret} onDone={() => setSecret(null)} /> : null}
      <Card>
        <Text variant="heading">New webhook</Text>
        <TextField
          label="Address"
          value={url}
          onChangeText={setUrl}
          placeholder="https://…"
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <SwitchRow label="When a recording is ready" value={onCompleted} onChange={setOnCompleted} />
        <SwitchRow label="When processing fails" value={onFailed} onChange={setOnFailed} />
        <ErrorMessage message={error} />
        <Button label="Add webhook" onPress={create} disabled={url.trim() === '' || !(onCompleted || onFailed)} loading={isBusy} />
      </Card>
      <ResourceView resource={webhooks}>
        {(items) =>
          items.map((webhook) => (
            <ListRow
              key={webhook.webhook_id}
              title={webhook.url}
              description={webhook.events.join(', ')}
              onPress={() => setSelected(webhook)}
            />
          ))
        }
      </ResourceView>
      {selected ? (
        <WebhookDialog
          credentials={credentials}
          webhook={selected}
          onClose={() => setSelected(null)}
          onDeleted={() => {
            webhooks.setData((items) => items?.filter(({ webhook_id }) => webhook_id !== selected.webhook_id) ?? null);
            setSelected(null);
          }}
        />
      ) : null}
    </Screen>
  );
});

interface WebhookDialogProps {
  credentials: ApiCredentials;
  webhook: Webhook;
  onClose: () => void;
  onDeleted: () => void;
}

function WebhookDialog({ credentials, webhook: { webhook_id: id, url }, onClose, onDeleted }: WebhookDialogProps) {
  const { isBusy, busyKey, error, run } = useAction();
  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);

  async function remove() {
    const agreed = await confirm('Delete this webhook?', 'It stops getting messages.', 'Delete');
    if (agreed && (await run(() => deleteWebhook(credentials, id), 'delete'))) onDeleted();
  }

  return (
    <Dialog isOpen title={url} onClose={onClose}>
      <ErrorMessage message={error} />
      <Button
        label="Send a test"
        disabled={isBusy}
        loading={busyKey === 'test'}
        onPress={() =>
          void run(async () => {
            const sent = await testWebhook(credentials, id);
            setDeliveries((current) => [sent, ...(current ?? [])]);
          }, 'test')
        }
      />
      <Button
        label="Show recent messages"
        variant="secondary"
        disabled={isBusy}
        loading={busyKey === 'list'}
        onPress={() => void run(async () => setDeliveries(await listDeliveries(credentials, id)), 'list')}
      />
      {deliveries?.length === 0 ? <Text color="textMuted">Nothing has been sent yet.</Text> : null}
      {deliveries?.map((delivery) => (
        <ListRow
          key={delivery.delivery_id}
          title={`${delivery.event || 'test'}: ${delivery.status}`}
          description={[delivery.http_status && `HTTP ${delivery.http_status}`, delivery.error].filter(Boolean).join(' · ') || undefined}
        />
      ))}
      <Button label="Delete" variant="secondary" onPress={() => void remove()} disabled={isBusy} loading={busyKey === 'delete'} />
      <Button label="Close" variant="secondary" onPress={onClose} />
    </Dialog>
  );
}
