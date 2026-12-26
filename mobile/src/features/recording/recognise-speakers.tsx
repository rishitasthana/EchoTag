import { useEffect, useRef, useState } from 'react';

import { getJobDetails } from '@/api/jobs';
import { detectSpeakers, getSpeakerDetection } from '@/api/recording';
import type { SpeakerDetection } from '@/api/types';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/error-message';
import { ProgressBar } from '@/components/progress-bar';
import { Text } from '@/components/text';
import { useAction } from '@/hooks/use-action';
import { confirm } from '@/lib/confirm';

import type { Recording } from './use-recording';

const POLL_MS = 1500;

const toDetection = (status: string): SpeakerDetection => ({ status, progress: null, error: null });

/** Labels who said what by comparing voices, and follows the work until it is finished. */
export function RecogniseSpeakers({ recording }: { recording: Recording }) {
  const { credentials, jobId, details, update } = recording;
  const { baseUrl, apiKey } = credentials;
  const [detection, setDetection] = useState<SpeakerDetection>(details.speaker_detection ?? toDetection('idle'));
  const { isBusy, error, run } = useAction();
  const isRunning = detection.status === 'running';
  const updateRef = useRef(update);
  useEffect(() => {
    updateRef.current = update;
  });

  useEffect(() => {
    if (!isRunning) return;
    const controller = new AbortController();
    const access = { baseUrl, apiKey };
    const timer = setInterval(async () => {
      try {
        const next = await getSpeakerDetection(access, jobId, controller.signal);
        if (next.status === 'done') {
          const { transcript, diarization_notice } = await getJobDetails(access, jobId, controller.signal);
          if (controller.signal.aborted) return;
          updateRef.current({ transcript, diarization_notice, speaker_detection: next });
        }
        if (!controller.signal.aborted) setDetection(next);
      } catch {
        // The connection may be gone for a moment: the next check tries again.
      }
    }, POLL_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [isRunning, baseUrl, apiKey, jobId]);

  async function start() {
    const agreed = await confirm('Recognise the speakers?', 'Names you gave to speakers in this recording are replaced.', 'Recognise');
    if (!agreed) return;
    await run(async () => {
      await detectSpeakers(credentials, jobId);
      update({ speaker_detection: toDetection('running') });
      setDetection(toDetection('running'));
    });
  }

  if (isRunning) {
    return (
      <>
        <Text color="textMuted">Comparing the voices. You can close this.</Text>
        <ProgressBar fraction={detection.progress ?? 0} label="Recognising speakers" />
      </>
    );
  }
  return (
    <>
      <ErrorMessage message={error ?? (detection.status === 'failed' ? (detection.error ?? 'The speakers could not be recognised.') : null)} />
      <Button icon="speakers" label="Recognise by voice" onPress={start} loading={isBusy} />
    </>
  );
}
