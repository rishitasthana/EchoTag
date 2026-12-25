/** Links to the web app's public page. It reads these parameters in frontend/src/pages/PlayerPage.jsx. */
export function shareLink(webUrl: string, token: string, { time = 0, redact = false } = {}): string {
  const params = [...(time >= 1 ? [`t=${Math.floor(time)}`] : []), ...(redact ? ['redact=true'] : [])];
  return `${webUrl}/shared/${encodeURIComponent(token)}${params.length > 0 ? `?${params.join('&')}` : ''}`;
}

export function clipLink(webUrl: string, token: string, { start, end }: { start: number; end: number }): string {
  return `${shareLink(webUrl, token)}?t=${start}&start=${start}&end=${end}`;
}
