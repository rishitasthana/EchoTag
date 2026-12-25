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
