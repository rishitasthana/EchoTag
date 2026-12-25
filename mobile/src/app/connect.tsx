import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { apiUrl } from '@/api/config';
import { errorMessage } from '@/api/errors';
import { Brand } from '@/components/brand';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { fonts, radius, spacing, useTheme } from '@/theme';

export default function ConnectScreen() {
  const { connect } = useConnection();
  const { colors, isDark } = useTheme();
  const [apiKey, setApiKey] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState(apiUrl.ok ? null : apiUrl.message);

  async function handleConnect() {
    setIsConnecting(true);
    setError(null);
    try {
      await connect(apiKey);
    } catch (caught) {
      setError(errorMessage(caught));
      setIsConnecting(false);
    }
  }

  return (
    <Screen>
      <Brand />
      <Text variant="title">Connect to EchoTag</Text>
      <Text color="textMuted">
        In the EchoTag web app, open Settings and generate an API key with read and write access. Paste it here once.
      </Text>
      <Card>
        <Text variant="small" color="textMuted">
          Server: {apiUrl.ok ? apiUrl.url : 'not set'}
        </Text>
        <TextInput
          accessibilityLabel="API key"
          value={apiKey}
          onChangeText={setApiKey}
          placeholder="etk_…"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          secureTextEntry
          keyboardAppearance={isDark ? 'dark' : 'light'}
          style={[styles.input, { color: colors.text, borderColor: colors.outline, backgroundColor: colors.surfaceHigh }]}
        />
        <ErrorMessage message={error} />
        <Button
          label="Connect"
          onPress={handleConnect}
          disabled={!apiUrl.ok || apiKey.trim().length === 0}
          loading={isConnecting}
        />
      </Card>
      <Text variant="small" color="textMuted">
        The key is stored in this phone&apos;s secure storage. You can revoke it in the web app at any time.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { fontFamily: fonts.body, minHeight: 52, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, fontSize: 16 },
});
