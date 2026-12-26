import { useState } from 'react';
import { Share } from 'react-native';

import { webUrl } from '@/api/config';
import { downloadFile, downloadPdf } from '@/api/files';
import { PROVIDERS, sendToProvider, shareJob, stopSharing, type Provider } from '@/api/recording';
import { isRedaction } from '@/api/types';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { CopyButton } from '@/components/copy-button';
import { ErrorMessage } from '@/components/error-message';
import { SwitchRow } from '@/components/switch-row';
import { TabScroll } from '@/components/tab-scroll';
import { Text } from '@/components/text';
import { toSafeFileName } from '@/features/upload/audio-file';
import { useAction } from '@/hooks/use-action';
import { confirm } from '@/lib/confirm';

import { shareLink } from './share-links';
import type { Recording } from './use-recording';
import { useShareFile } from './use-share-file';
import { WorkspacesCard } from './workspaces-card';

/** Every export in backend/app/api/v1/exports.py. The PDF is made on the phone from the web page. */
const EXPORTS = [
  {
    group: 'Transcript and notes',
    files: [
      { path: 'html', extension: 'pdf', label: 'Report (PDF)' },
      { path: 'html', extension: 'html', label: 'Web page' },
      { path: 'md', extension: 'md', label: 'Notes (Markdown)' },
      { path: 'txt', extension: 'txt', label: 'Plain text' },
      { path: 'srt', extension: 'srt', label: 'Subtitles (SRT)' },
      { path: 'vtt', extension: 'vtt', label: 'Subtitles (VTT)' },
      { path: 'json', extension: 'json', label: 'All data (JSON)' },
    ],
  },
  {
    group: 'Study',
    files: [
      { path: 'docx', extension: 'docx', label: 'Report (Word)' },
      { path: 'pptx', extension: 'pptx', label: 'Slides (PowerPoint)' },
      { path: 'cards', extension: 'txt', label: 'Cue cards for Anki or Quizlet' },
    ],
  },
  {
    group: 'Meeting',
    files: [
      { path: 'meeting/docx', extension: 'docx', label: 'Minutes (Word)' },
      { path: 'meeting/md', extension: 'md', label: 'Minutes (Markdown)' },
    ],
  },
  {
    group: 'Podcast',
    files: [
      { path: 'podcast/md', extension: 'md', label: 'Show notes (Markdown)' },
      { path: 'podcast/chapters', extension: 'txt', label: 'Chapter list (text)' },
    ],
  },
] as const;

const PROVIDER_LABELS: Record<Provider, string> = { email: 'Email', slack: 'Slack', notion: 'Notion' };

interface ShareTabProps {
  recording: Recording;
  position: number;
  onClip: () => void;
}

export function ShareTab({ recording, position, onClip }: ShareTabProps) {
  return (
    <TabScroll>
      <PrivacyCard recording={recording} />
      {recording.isOwner ? <LinkCard recording={recording} position={position} /> : null}
      {recording.isOwner ? <WorkspacesCard recording={recording} /> : null}
      <Card icon="clip" title="Clip">
        <Text color="textMuted">Cut out a part of the recording, up to 10 minutes long.</Text>
        <Button icon="clip" label="Make a clip" onPress={onClip} />
      </Card>
      <ExportCards recording={recording} />
      {recording.isOwner ? <SendCard recording={recording} /> : null}
    </TabScroll>
  );
}

function PrivacyCard({ recording: { details, isRedacted, setRedacted } }: { recording: Recording }) {
  const { isBusy, error, run } = useAction();
  const counts = isRedacted && isRedaction(details.pii_redaction) ? details.pii_redaction.counts : null;
  return (
    <Card>
      <SwitchRow
        label="Hide personal details"
        description="Hides names, email addresses and phone numbers here, in files you export and in the link you share. Your recording isn't changed."
        value={isBusy ? !isRedacted : isRedacted}
        onChange={(on) => void run(() => setRedacted(on))}
        disabled={isBusy}
      />
      {counts ? (
        <Text variant="small" color="textMuted">
          Hidden: {counts.person} names, {counts.email} email addresses, {counts.phone} phone numbers. The audio still has
          them, so clips and shared links can still be heard in full.
        </Text>
      ) : null}
      <ErrorMessage message={error} />
    </Card>
  );
}

function LinkCard({ recording, position }: { recording: Recording; position: number }) {
  const { credentials, jobId, details, update, isRedacted } = recording;
  const { isBusy, error, run } = useAction();
  const token = details.share_token;

  async function stop() {
    const agreed = await confirm('Stop sharing?', 'The link stops working for everyone who has it.', 'Stop sharing');
    if (!agreed) return;
    await run(async () => {
      await stopSharing(credentials, jobId);
      update({ share_token: null });
    });
  }

  return (
    <Card icon="link" title="Link">
      <Text color="textMuted">
        {token
          ? 'Sharing is on. Anyone with the link can listen and read, but not change anything.'
          : 'Anyone with the link will be able to listen and read, without an account.'}
      </Text>
      <ErrorMessage message={error} />
      {!token ? (
        <Button
          icon="link"
          label="Create a link"
          onPress={() => void run(async () => update({ share_token: await shareJob(credentials, jobId) }))}
          loading={isBusy}
        />
      ) : (
        <>
          {webUrl ? (
            <LinkButtons webUrl={webUrl} token={token} position={position} redact={isRedacted} />
          ) : (
            <Text variant="small" color="textMuted">
              The app doesn&apos;t know the web app&apos;s address, so it can&apos;t show the link. Set EXPO_PUBLIC_WEB_URL and
              build the app again, or copy the link in the web app.
            </Text>
          )}
          <Button label="Stop sharing" variant="secondary" onPress={stop} loading={isBusy} />
        </>
      )}
    </Card>
  );
}

interface LinkButtonsProps {
  webUrl: string;
  token: string;
  position: number;
  redact: boolean;
}

function LinkButtons({ webUrl, token, position, redact }: LinkButtonsProps) {
  const link = shareLink(webUrl, token, { redact });
  return (
    <>
      <Button icon="share" label="Send link" onPress={() => void Share.share({ message: link }).catch(() => {})} />
      <CopyButton label="Copy link" text={link} />
      {position >= 1 ? (
        <CopyButton label="Copy link to this moment" text={shareLink(webUrl, token, { time: position, redact })} />
      ) : null}
    </>
  );
}

function ExportCards({ recording: { credentials, jobId, title, isRedacted } }: { recording: Recording }) {
  const { share, isBusy, busyKey, error } = useShareFile();
  /** Shows an error in the group it belongs to, next to the button that was pressed. */
  const [lastKey, setLastKey] = useState<string | null>(null);
  return EXPORTS.map(({ group, files }) => (
    <Card key={group} icon="download" title={group}>
      {files.some(({ path, extension }) => `${path}.${extension}` === lastKey) ? <ErrorMessage message={error} /> : null}
      {files.map(({ path, extension, label }) => {
        const key = `${path}.${extension}`;
        return (
          <Button
            key={key}
            label={label}
            variant="secondary"
            disabled={isBusy}
            loading={busyKey === key}
            onPress={() => {
              setLastKey(key);
              const url = `/export/${encodeURIComponent(jobId)}/${path}${isRedacted ? '?redact=true' : ''}`;
              const fileName = toSafeFileName(`${title}.${extension}`);
              const download = () =>
                extension === 'pdf' ? downloadPdf(credentials, url, fileName) : downloadFile(credentials, url, { fileName });
              void share(download, key);
            }}
          />
        );
      })}
    </Card>
  ));
}

function SendCard({ recording: { credentials, jobId, isRedacted } }: { recording: Recording }) {
  const { isBusy, busyKey, error, run } = useAction();
  const [sent, setSent] = useState<string | null>(null);

  async function send(provider: Provider) {
    setSent(null);
    const name = PROVIDER_LABELS[provider];
    const agreed = await confirm(`Send to ${name}?`, `This sends the full summary and notes to the ${name} set up in Integrations.`, 'Send');
    if (agreed) await run(async () => setSent(await sendToProvider(credentials, jobId, provider)), provider);
  }

  return (
    <Card icon="share" title="Send to another app">
      <Text color="textMuted">Set these up first in your account, under Integrations.</Text>
      {isRedacted ? (
        <Text variant="small" color="textMuted">
          This always sends the full version, so it&apos;s off while personal details are hidden.
        </Text>
      ) : null}
      {PROVIDERS.map((provider) => (
        <Button
          key={provider}
          label={PROVIDER_LABELS[provider]}
          variant="secondary"
          onPress={() => void send(provider)}
          disabled={isBusy || isRedacted}
          loading={busyKey === provider}
        />
      ))}
      <ErrorMessage message={error} />
      {sent ? (
        <Text color="secondary" accessibilityLiveRegion="polite">
          {sent}
        </Text>
      ) : null}
    </Card>
  );
}
