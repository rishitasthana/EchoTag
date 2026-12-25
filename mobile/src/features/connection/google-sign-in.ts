import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';

import { ApiError } from '@/api/errors';

// Expo inlines this at build time, so it must be written exactly as process.env.EXPO_PUBLIC_…
const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() ?? '';

/** Expo Go doesn't contain Google's native code, so the library may only be loaded in the installed Android app. */
export const isGoogleAvailable = Platform.OS === 'android' && webClientId !== '' && !isRunningInExpoGo();

const loadLibrary = () => import('react-native-nitro-google-signin');

/** Shows Google's account picker. Returns null if the user closes it. */
export async function getGoogleIdToken(): Promise<string | null> {
  const { GoogleOneTapSignIn, isCancelledResponse, isErrorWithCode, isSuccessResponse, statusCodes } = await loadLibrary();
  try {
    GoogleOneTapSignIn.configure({ webClientId });
    await GoogleOneTapSignIn.checkPlayServices();
    const response = await GoogleOneTapSignIn.presentExplicitSignIn();
    if (isCancelledResponse(response)) return null;
    if (isSuccessResponse(response) && response.data.idToken) return response.data.idToken;
  } catch (error) {
    const code = isErrorWithCode(error) ? error.code : null;
    if (code === statusCodes.SIGN_IN_CANCELLED) return null;
    if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
      throw new ApiError('http', 'Google sign-in needs an up-to-date Google Play services on this phone.');
    }
    if (code === statusCodes.DEVELOPER_ERROR) {
      throw new ApiError('http', 'Google does not recognize this app yet. Check the client IDs in Google Cloud Console.');
    }
  }
  throw new ApiError('http', 'Google sign-in did not finish. Please try again.');
}

export async function signOutOfGoogle(): Promise<void> {
  if (!isGoogleAvailable) return;
  try {
    const { GoogleOneTapSignIn } = await loadLibrary();
    GoogleOneTapSignIn.configure({ webClientId });
    await GoogleOneTapSignIn.signOut();
  } catch {
    // The app's own key is what gives access. A leftover Google session doesn't.
  }
}
