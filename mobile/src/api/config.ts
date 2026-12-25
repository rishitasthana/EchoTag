export type ApiUrlResult = { ok: true; url: string } | { ok: false; message: string };

export function parseApiUrl(raw: string | undefined): ApiUrlResult {
  const value = raw?.trim().replace(/\/+$/, '') ?? '';
  if (!value) {
    return { ok: false, message: 'EXPO_PUBLIC_API_URL is not set. Copy .env.example to .env.local and restart Expo.' };
  }
  if (!/^https?:\/\/[^/\s]+$/i.test(value)) {
    return {
      ok: false,
      message: `EXPO_PUBLIC_API_URL should look like http://192.168.1.10:8000, but it is "${value}".`,
    };
  }
  return { ok: true, url: value };
}

// Expo inlines this at build time, so it must be written exactly as process.env.EXPO_PUBLIC_…
export const apiUrl = parseApiUrl(process.env.EXPO_PUBLIC_API_URL);

/**
 * Address of the EchoTag web app, only used in share links. The API doesn't know where the web app
 * is, so without this setting the app can turn sharing on and off but can't show a full link.
 */
const webOrigin = parseApiUrl(process.env.EXPO_PUBLIC_WEB_URL);
export const webUrl = webOrigin.ok ? webOrigin.url : null;
