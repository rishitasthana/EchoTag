import { useState } from 'react';

import type { SignInRequest } from '@/api/auth';
import { apiUrl } from '@/api/config';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { useAction } from '@/hooks/use-action';

import { useConnection } from './connection-context';
import { getGoogleIdToken, isGoogleAvailable } from './google-sign-in';

const MODES = [
  { value: 'password', label: 'Sign in' },
  { value: 'signup', label: 'Create account' },
  { value: 'key', label: 'API key' },
] as const;
type Mode = (typeof MODES)[number]['value'];

/** The server's own minimum. */
const MIN_PASSWORD_LENGTH = 12;

export function SignInForm() {
  const { connect, signIn } = useConnection();
  const { busyKey, isBusy, error, setError, run } = useAction();
  const [mode, setMode] = useState<Mode>('password');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hasCode, setHasCode] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [apiKey, setApiKey] = useState('');

  const isReady = {
    password: email.trim() !== '' && password !== '',
    signup: name.trim() !== '' && email.trim() !== '' && password.length >= MIN_PASSWORD_LENGTH,
    key: apiKey.trim() !== '',
  }[mode];

  function submit() {
    if (mode === 'key') return run(() => connect(apiKey));
    const account = { email: email.trim(), password };
    const request: SignInRequest =
      mode === 'signup'
        ? { type: 'signup', name: name.trim(), ...account }
        : { type: 'password', ...account, totpCode: hasCode ? totpCode.trim() : undefined };
    return run(() => signIn(request));
  }

  function continueWithGoogle() {
    return run(async () => {
      const idToken = await getGoogleIdToken();
      if (idToken) await signIn({ type: 'google', idToken });
    }, 'google');
  }

  return (
    <>
      {isGoogleAvailable ? (
        <Button
          label="Continue with Google"
          variant="secondary"
          onPress={continueWithGoogle}
          disabled={isBusy || !apiUrl.ok}
          loading={busyKey === 'google'}
        />
      ) : null}
      <Choices
        segmented
        label="How to sign in"
        role="tab"
        options={MODES}
        value={mode}
        onChange={(next) => {
          setMode(next);
          setError(null);
        }}
      />
      <Card>
        {mode === 'key' ? (
          <TextField
            label="API key"
            icon="key"
            hint="In the EchoTag web app, open Settings and generate a key with read and write access."
            value={apiKey}
            onChangeText={setApiKey}
            placeholder="etk_…"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            secureTextEntry
          />
        ) : (
          <>
            {mode === 'signup' ? (
              <TextField label="Name" icon="account" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />
            ) : null}
            <TextField
              label="Email"
              icon="mail"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="username"
            />
            <TextField
              label="Password"
              icon="lock"
              hint={mode === 'signup' ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined}
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              textContentType={mode === 'signup' ? 'newPassword' : 'password'}
              secureTextEntry
            />
            {mode === 'password' && hasCode ? (
              <TextField
                label="Two-step code"
                icon="security"
                hint="From your authenticator app, or one of your recovery codes."
                value={totpCode}
                onChangeText={setTotpCode}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="one-time-code"
              />
            ) : null}
          </>
        )}
        <ErrorMessage message={apiUrl.ok ? error : apiUrl.message} />
        <Button
          icon="login"
          label={mode === 'key' ? 'Connect' : mode === 'signup' ? 'Create account' : 'Sign in'}
          onPress={submit}
          disabled={!apiUrl.ok || !isReady || isBusy}
          loading={busyKey === 'default'}
        />
        {mode === 'password' && !hasCode ? (
          <Button label="I use two-step codes" variant="secondary" onPress={() => setHasCode(true)} disabled={isBusy} />
        ) : null}
      </Card>
      <Text variant="small" color="textMuted">
        Server: {apiUrl.ok ? apiUrl.url : 'not set'}. The app keeps an access key in this phone&apos;s secure storage, never
        your password.
      </Text>
    </>
  );
}
