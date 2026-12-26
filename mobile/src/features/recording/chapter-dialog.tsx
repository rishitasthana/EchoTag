import { useRouter } from 'expo-router';
import { useState } from 'react';

import { editChapters, getRelatedChapters, type ChapterEdit, type RelatedChapter } from '@/api/recording';
import type { Chapter } from '@/api/types';
import { Button } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { ErrorMessage } from '@/components/error-message';
import { ListRow } from '@/components/list-row';
import { PromptDialog } from '@/components/prompt-dialog';
import { Text } from '@/components/text';
import { useAction } from '@/hooks/use-action';
import { confirm } from '@/lib/confirm';

import { chapterSentences } from './chapter-sentences';
import type { Recording } from './use-recording';

interface ChapterDialogProps {
  recording: Recording;
  chapter: Chapter;
  isLast: boolean;
  onClip: () => void;
  onClose: () => void;
}

export function ChapterDialog({ recording, chapter, isLast, onClip, onClose }: ChapterDialogProps) {
  const { credentials, jobId, details, update, isRedacted, canEdit } = recording;
  const router = useRouter();
  const { isBusy, busyKey, error, run } = useAction();
  const [step, setStep] = useState<'menu' | 'rename' | 'split'>('menu');
  const [related, setRelated] = useState<RelatedChapter[] | null>(null);
  const chapterId = chapter.chapter_id;

  async function edit(change: ChapterEdit) {
    const { chapters, lens_outputs, density_series } = await editChapters(credentials, jobId, change);
    update({ chapters, lens_outputs, density_series });
  }

  if (step === 'rename' && chapterId) {
    return (
      <PromptDialog
        title="Rename chapter"
        label="Chapter title"
        initialValue={chapter.title}
        onSave={(title) => edit({ action: 'rename', chapter_id: chapterId, title })}
        onClose={onClose}
      />
    );
  }

  if (step === 'split' && chapterId) {
    // The first sentence can't start the second half: the first half would be empty.
    const sentences = chapterSentences(chapter, details.transcript).slice(1);
    return (
      <Dialog isOpen title="Where does the new chapter start?" onClose={onClose}>
        <ErrorMessage message={error} />
        {isBusy ? <Text color="textMuted">Splitting and writing new summaries…</Text> : null}
        {sentences.length === 0 ? <Text color="textMuted">This chapter has only one sentence.</Text> : null}
        {sentences.map((index) => (
          <ListRow
            key={index}
            title={details.transcript[index].text}
            onPress={
              isBusy
                ? undefined
                : async () => {
                    if (await run(() => edit({ action: 'split', chapter_id: chapterId, sentence_index: index }))) onClose();
                  }
            }
          />
        ))}
        <Button label="Cancel" variant="secondary" onPress={onClose} disabled={isBusy} />
      </Dialog>
    );
  }

  async function merge(id: string) {
    const agreed = await confirm('Merge with the next chapter?', 'The two become one chapter with a new summary.', 'Merge');
    if (agreed && (await run(() => edit({ action: 'merge_next', chapter_id: id }), 'merge'))) onClose();
  }

  return (
    <Dialog isOpen title={chapter.title} onClose={onClose}>
      <ErrorMessage message={error} />
      <Button label="Make a clip" onPress={onClip} disabled={isBusy} />
      {chapterId && !isRedacted ? (
        <>
          <Button
            label="Find related chapters"
            variant="secondary"
            onPress={() => void run(async () => setRelated(await getRelatedChapters(credentials, jobId, chapterId)), 'related')}
            disabled={isBusy}
            loading={busyKey === 'related'}
          />
          {related?.length === 0 ? <Text color="textMuted">Nothing similar in your other recordings.</Text> : null}
          {related?.map((match) => (
            <ListRow
              key={`${match.job_id} ${match.chapter_id}`}
              label={`${match.time_formatted} · ${Math.round(match.score * 100)}% similar`}
              title={match.chapter_title}
              description={match.recording_title}
              onPress={() => {
                onClose();
                router.push({
                  pathname: '/job/[id]',
                  params: { id: match.job_id, name: match.recording_title, t: match.timestamp, view: 'chapters' },
                });
              }}
            />
          ))}
        </>
      ) : null}
      {chapterId && canEdit ? (
        <>
          <Button label="Rename" variant="secondary" onPress={() => setStep('rename')} disabled={isBusy} />
          <Button label="Split" variant="secondary" onPress={() => setStep('split')} disabled={isBusy} />
          {isLast ? null : (
            <Button
              label="Merge with next"
              variant="secondary"
              onPress={() => void merge(chapterId)}
              disabled={isBusy}
              loading={busyKey === 'merge'}
            />
          )}
        </>
      ) : null}
      <Button label="Close" variant="secondary" onPress={onClose} disabled={isBusy} />
    </Dialog>
  );
}
