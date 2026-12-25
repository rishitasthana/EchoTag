import * as SecureStore from 'expo-secure-store';

const STORAGE_KEY = 'echotag.apiKey';

export const loadApiKey = () => SecureStore.getItemAsync(STORAGE_KEY);
export const saveApiKey = (apiKey: string) => SecureStore.setItemAsync(STORAGE_KEY, apiKey);
export const deleteApiKey = () => SecureStore.deleteItemAsync(STORAGE_KEY);
