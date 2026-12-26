import { useState } from 'react';

import { isMeetingItems, isPodcastItems, isStudyItems } from '@/api/lenses';
import { generateLens, LENSES, setLens, toLens, type Lens } from '@/api/recording';
import { isLensOutput } from '@/api/types';
import { Badge } from '@/components/badge';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { CopyButton } from '@/components/copy-button';
import { ErrorMessage } from '@/components/error-message';
import { TabScroll } from '@/components/tab-scroll';
import { Text } from '@/components/text';
import { useAction } from '@/hooks/use-action';

import { ActionItems } from './action-items';
import { StatTiles } from './stat-tiles';
import { StudyView } from './study-view';
import { SummaryCard } from './summary-card';
import { TimedText } from './timed-text';
import type { Recording } from './use-recording';

interface OverviewTabProps {
  recording: Recording;
  onSeek: (seconds: number) => void;
}

export function OverviewTab({ recording, onSeek }: OverviewTabProps) {
  const { credentials, jobId, details, update, canEdit } = recording;
  const [lens, setCurrentLens] = useState(() => toLens(details.lens));
  const suggested = toLens(details.suggested_lens);

  function changeLens(next: Lens) {
    setCurrentLens(next);
    update({ lens: next });
    // Only remembers the choice for next time, so a failure isn't worth a message.
    if (canEdit) setLens(credentials, jobId, next).catch(() => {});
  }

  const jobTasks = details.action_items.flatMap(({ task, text, ...rest }) => {
    const label = task || text;
    return label ? [{ ...rest, task: label }] : [];
  });

  return (
    <TabScroll>
      <Choices segmented label="Lens" role="tab" options={LENSES} value={lens} onChange={changeLens} />
      {suggested !== lens && suggested !== 'overview' ? (
        <Badge
          icon="bolt"
          tone="secondary"
          label={`Suggested for this recording: ${LENSES.find(({ value }) => value === suggested)?.label}`}
        />
      ) : null}
      {lens === 'overview' ? (
        <>
          <SummaryCard recording={recording} />
          <StatTiles details={details} tasks={jobTasks.length} />
          <ActionItems recording={recording} tasks={jobTasks} />
        </>
      ) : (
        <LensContent key={lens} lens={lens} recording={recording} onSeek={onSeek} />
      )}
    </TabScroll>
  );
}

const DESCRIPTIONS: Record<Exclude<Lens, 'overview'>, string> = {
  study: 'Simple explanations, notes, flashcards, a quiz and questions with answers.',
  meeting: 'Decisions, action items, follow-ups and minutes.',
  podcast: 'Show notes, a chapter list and the best quotes.',
};

interface LensContentProps extends OverviewTabProps {
  lens: Exclude<Lens, 'overview'>;
}

function LensContent({ lens, recording, onSeek }: LensContentProps) {
  const { credentials, jobId, details, update, isRedacted, canEdit } = recording;
  const { isBusy, error, run } = useAction();
  const stored = details.lens_outputs[lens];
  const output = isLensOutput(stored) ? stored : null;

  const generate = () =>
    run(async () => {
      const created = await generateLens(credentials, jobId, lens);
      update({ lens_outputs: { ...details.lens_outputs, [lens]: created } });
    });

  return (
    <>
      {output && !output.stale ? null : (
        <Card>
          <Text>
            {output ? 'The chapters changed after this was made, so it may be out of date.' : DESCRIPTIONS[lens]}
          </Text>
          <Button icon="bolt" label={output ? 'Update' : 'Create'} onPress={generate} loading={isBusy} disabled={!canEdit} />
          <Text variant="small" color="textMuted">
            {isRedacted
              ? 'Show personal details again to do this.'
              : canEdit
                ? 'This can take a few minutes for a long recording.'
                : 'You can only view this recording, so ask an editor to do this.'}
          </Text>
        </Card>
      )}
      <ErrorMessage message={error} />
      {output ? <LensItems lens={lens} items={output.items} recording={recording} onSeek={onSeek} /> : null}
      {output && !output.stale && canEdit ? (
        <Button label="Create again" variant="secondary" onPress={generate} loading={isBusy} />
      ) : null}
    </>
  );
}

interface LensItemsProps extends LensContentProps {
  items: Record<string, unknown>;
}

function LensItems({ lens, items, recording, onSeek }: LensItemsProps) {
  if (lens === 'study' && isStudyItems(items)) return <StudyView items={items} onSeek={onSeek} />;

  if (lens === 'meeting' && isMeetingItems(items)) {
    return (
      <>
        {items.decisions.length > 0 ? (
          <Card icon="check" title="Decisions">
            {items.decisions.map(({ id, start, decision }) => (
              <TimedText key={id} start={start} title={decision} onSeek={onSeek} />
            ))}
          </Card>
        ) : null}
        <ActionItems recording={recording} tasks={items.action_items} />
        {items.follow_ups.length > 0 ? (
          <Card icon="next" title="Follow-ups">
            {items.follow_ups.map(({ id, start, topic, details }) => (
              <TimedText key={id} start={start} title={topic} detail={details} onSeek={onSeek} />
            ))}
          </Card>
        ) : null}
        <Card icon="summary" title="Minutes">
          <Text selectable>{items.meeting_minutes}</Text>
          <CopyButton label="Copy minutes" text={items.meeting_minutes} />
        </Card>
      </>
    );
  }

  if (lens === 'podcast' && isPodcastItems(items)) {
    return (
      <>
        <Card icon="podcast" title="Show notes">
          <Text selectable>{items.show_notes}</Text>
          <CopyButton label="Copy show notes" text={items.show_notes} />
        </Card>
        <Card icon="chapters" title="Chapter list">
          <Text selectable>{items.chapter_list_text}</Text>
          <CopyButton label="Copy chapter list" text={items.chapter_list_text} />
        </Card>
        {items.quotable_moments.length > 0 ? (
          <Card icon="audio" title="Quotes">
            {items.quotable_moments.map(({ id, timestamp, quote, speaker }) => (
              <TimedText key={id} start={timestamp} title={`“${quote}”`} detail={speaker} onSeek={onSeek} />
            ))}
          </Card>
        ) : null}
      </>
    );
  }

  return <Text color="textMuted">This was saved in a form the app can&apos;t show. Create it again to see it here.</Text>;
}
