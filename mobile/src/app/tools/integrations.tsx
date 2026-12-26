import { useState, type ReactNode } from 'react';

import type { ApiCredentials } from '@/api/client';
import type { Provider } from '@/api/recording';
import {
  getIntegrations,
  testIntegration,
  updateIntegrations,
  type Integrations,
  type IntegrationsUpdate,
} from '@/api/settings';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { SwitchRow } from '@/components/switch-row';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';

export default signedIn(function IntegrationsScreen({ credentials }) {
  const integrations = useApi(credentials, getIntegrations);
  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="link" eyebrow="Integrations" title="Connect other apps" description="Send finished notes to other apps. Each recording has the buttons under Share." />
      <ResourceView resource={integrations}>
        {(settings) => {
          const props = { credentials, settings, onSaved: integrations.setData };
          return (
            <>
              <EmailCard {...props} />
              <SlackCard {...props} />
              <NotionCard {...props} />
            </>
          );
        }}
      </ResourceView>
    </Screen>
  );
});

interface SettingsProps {
  credentials: ApiCredentials;
  settings: Integrations;
  onSaved: (settings: Integrations) => void;
}

interface ProviderCardProps extends SettingsProps {
  title: string;
  provider: Provider;
  /** What Save sends. */
  update: IntegrationsUpdate;
  onSaveDone?: () => void;
  /** Whether there is enough saved to send a test. */
  canTest: boolean;
  children: ReactNode;
}

function ProviderCard({
  credentials,
  title,
  provider,
  update,
  canTest,
  onSaved,
  onSaveDone,
  children,
}: ProviderCardProps) {
  const { isBusy, busyKey, error, run } = useAction();
  const [message, setMessage] = useState<string | null>(null);

  const save = () =>
    run(async () => {
      setMessage(null);
      onSaved(await updateIntegrations(credentials, update));
      onSaveDone?.();
      setMessage('Saved.');
    }, 'save');
  const test = () =>
    run(async () => {
      setMessage(null);
      setMessage(await testIntegration(credentials, provider));
    }, 'test');

  return (
    <Card>
      <Text variant="heading">{title}</Text>
      {children}
      <ErrorMessage message={error} />
      {message ? (
        <Text color="secondary" accessibilityLiveRegion="polite">
          {message}
        </Text>
      ) : null}
      <Button label="Save" onPress={save} disabled={isBusy} loading={busyKey === 'save'} />
      {canTest ? (
        <Button label="Send a test" variant="secondary" onPress={test} disabled={isBusy} loading={busyKey === 'test'} />
      ) : null}
    </Card>
  );
}

function EmailCard({ settings, ...props }: SettingsProps) {
  const [isOn, setIsOn] = useState(settings.email_enabled);
  const [address, setAddress] = useState(settings.email_to);
  return (
    <ProviderCard
      {...props}
      settings={settings}
      title="Email"
      provider="email"
      update={{ email_enabled: isOn, email_to: address.trim() }}
      canTest={settings.email_enabled && settings.smtp_configured}
    >
      {settings.smtp_configured ? null : (
        <Text variant="small" color="textMuted">
          The server can&apos;t send email yet. Its SMTP settings have to be filled in first.
        </Text>
      )}
      <SwitchRow label="Use email" value={isOn} onChange={setIsOn} />
      <TextField
        label="Send to"
        value={address}
        onChangeText={setAddress}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
      />
    </ProviderCard>
  );
}

function SlackCard({ settings, ...props }: SettingsProps) {
  const [isOn, setIsOn] = useState(settings.slack_enabled);
  const [webhook, setWebhook] = useState('');
  return (
    <ProviderCard
      {...props}
      settings={settings}
      title="Slack"
      provider="slack"
      update={{ slack_enabled: isOn, ...(webhook.trim() ? { slack_webhook_url: webhook.trim() } : {}) }}
      onSaveDone={() => setWebhook('')}
      canTest={settings.slack_enabled && settings.has_slack_webhook}
    >
      <SwitchRow label="Use Slack" value={isOn} onChange={setIsOn} />
      <TextField
        label="Slack webhook address"
        hint={settings.has_slack_webhook ? `Saved: ${settings.slack_webhook_masked}. Leave empty to keep it.` : undefined}
        value={webhook}
        onChangeText={setWebhook}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      {settings.has_slack_webhook ? (
        <ForgetButton {...props} label="Remove the saved address" update={{ clear_slack_webhook: true, slack_enabled: false }} onForgotten={() => setIsOn(false)} />
      ) : null}
    </ProviderCard>
  );
}

function NotionCard({ settings, ...props }: SettingsProps) {
  const [isOn, setIsOn] = useState(settings.notion_enabled);
  const [pageId, setPageId] = useState(settings.notion_parent_page_id);
  const [token, setToken] = useState('');
  return (
    <ProviderCard
      {...props}
      settings={settings}
      title="Notion"
      provider="notion"
      update={{
        notion_enabled: isOn,
        notion_parent_page_id: pageId.trim(),
        ...(token.trim() ? { notion_token: token.trim() } : {}),
      }}
      onSaveDone={() => setToken('')}
      canTest={settings.notion_enabled && settings.has_notion_token}
    >
      <SwitchRow label="Use Notion" value={isOn} onChange={setIsOn} />
      <TextField label="Parent page ID" value={pageId} onChangeText={setPageId} autoCapitalize="none" autoCorrect={false} />
      <TextField
        label="Notion token"
        hint={settings.has_notion_token ? `Saved: ${settings.notion_token_masked}. Leave empty to keep it.` : undefined}
        value={token}
        onChangeText={setToken}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      {settings.has_notion_token ? (
        <ForgetButton {...props} label="Remove the saved token" update={{ clear_notion_token: true, notion_enabled: false }} onForgotten={() => setIsOn(false)} />
      ) : null}
    </ProviderCard>
  );
}

interface ForgetButtonProps extends Omit<SettingsProps, 'settings'> {
  label: string;
  update: IntegrationsUpdate;
  onForgotten: () => void;
}

function ForgetButton({ credentials, label, update, onSaved, onForgotten }: ForgetButtonProps) {
  const { isBusy, error, run } = useAction();
  return (
    <>
      <ErrorMessage message={error} />
      <Button
        label={label}
        variant="secondary"
        loading={isBusy}
        onPress={() =>
          void run(async () => {
            onSaved(await updateIntegrations(credentials, update));
            onForgotten();
          })
        }
      />
    </>
  );
}
