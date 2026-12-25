import * as SecureStore from 'expo-secure-store';

const KEY = 'echotag.apiKey';
/** Only set when the app made the key itself, so signing out can revoke it. */
const KEY_ID = 'echotag.apiKeyId';

export const loadApiKey = () => SecureStore.getItemAsync(KEY);
export const loadApiKeyId = () => SecureStore.getItemAsync(KEY_ID);

export async function saveApiKey(apiKey: string, keyId: string | null): Promise<void> {
  if (keyId) await SecureStore.setItemAsync(KEY_ID, keyId);
  else await SecureStore.deleteItemAsync(KEY_ID);
  await SecureStore.setItemAsync(KEY, apiKey);
}

export async function deleteApiKey(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY);
  await SecureStore.deleteItemAsync(KEY_ID);
}
