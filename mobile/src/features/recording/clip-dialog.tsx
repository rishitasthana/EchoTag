import { useState } from 'react';

import { webUrl } from '@/api/config';
import { downloadClip, MAX_CLIP_SECONDS } from '@/api/recording';
import { Button } from '@/components/button';
import { Choices } from '@/components/choices';
import { CopyButton } from '@/components/copy-button';
import { Dialog } from '@/components/dialog';
import { ErrorMessage } from '@/components/error-message';
import { TextField } from '@/components/text-field';
import { formatDuration, parseDuration } from '@/lib/format';

import { clipLink } from './share-links';
import type { Recording } from './use-recording';
import { useShareFile } from './use-share-file';

const FORMATS = [
  { value: 'audio', label: 'Audio' },
  { value: 'video', label: 'Video' },
] as const;

interface ClipDialogProps {
  recording: Recording;
  /** What the times start as, in seconds. */
  start: number;
  end: number;
  onClose: () => void;
}

export function ClipDialog({ recording, start, end, onClose }: ClipDialogProps) {
  const { credentials, jobId, details } = recording;
  const isVideo = details.media_type === 'video';
  const [startText, setStartText] = useState(formatDuration(start));
  const [endText, setEndText] = useState(formatDuration(Math.min(end, start + MAX_CLIP_SECONDS)));
  const [format, setFormat] = useState<'audio' | 'video'>(isVideo ? 'video' : 'audio');
  const { share, isBusy, error } = useShareFile();

  const from = parseDuration(startText);
  const to = parseDuration(endText);
  const problem = checkClip(from, to);
  const clip = from !== null && to !== null && !problem ? { start: from, end: to } : null;

  return (
    <Dialog isOpen title="Make a clip" onClose={onClose}>
      <TextField label="From" value={startText} onChangeText={setStartText} keyboardType="numbers-and-punctuation" />
      <TextField
        label="To"
        hint={`Times look like 1:15. A clip can be up to ${MAX_CLIP_SECONDS / 60} minutes.`}
        value={endText}
        onChangeText={setEndText}
        keyboardType="numbers-and-punctuation"
      />
      {isVideo ? <Choices label="Clip type" options={FORMATS} value={format} onChange={setFormat} /> : null}
      <ErrorMessage message={problem ?? error} />
      <Button
        label="Save or share clip"
        onPress={() => {
          if (clip) void share(() => downloadClip(credentials, jobId, { ...clip, format }));
        }}
        disabled={!clip}
        loading={isBusy}
      />
      {clip && webUrl && details.share_token ? (
        <CopyButton label="Copy link to this clip" text={clipLink(webUrl, details.share_token, clip)} />
      ) : null}
      <Button label="Close" variant="secondary" onPress={onClose} />
    </Dialog>
  );
}

function checkClip(start: number | null, end: number | null): string | null {
  if (start === null || end === null) return 'Write both times like 1:15 or 1:02:30.';
  if (end <= start) return 'The clip has to end after it starts.';
  if (end - start > MAX_CLIP_SECONDS) return `A clip can be up to ${MAX_CLIP_SECONDS / 60} minutes long.`;
  return null;
}
