import { useRouter } from 'expo-router';
import { useState } from 'react';

import { listJobs } from '@/api/jobs';
import { compareRecordings, type Comparison } from '@/api/library';
import type { JobSummary } from '@/api/types';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Dialog } from '@/components/dialog';
import { ErrorMessage } from '@/components/error-message';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';

type Side = 'a' | 'b';

export default signedIn(function CompareScreen({ credentials }) {
  const library = useApi(credentials, listJobs);
  const { isBusy, error, run } = useAction();
  const [picked, setPicked] = useState<Partial<Record<Side, JobSummary>>>({});
  const [choosing, setChoosing] = useState<Side | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);
  const { a, b } = picked;

  function choose(job: JobSummary) {
    if (choosing) setPicked({ ...picked, [choosing]: job });
    setChoosing(null);
    setResult(null);
  }

  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="compare" eyebrow="Compare" title="Compare recordings" description="See what two recordings share and where they differ." />
      <ResourceView resource={library}>
        {(jobs) => {
          const ready = jobs.filter(({ status }) => status === 'done');
          if (ready.length < 2) return <Text color="textMuted">You need two finished recordings to compare.</Text>;
          const other = choosing === 'a' ? b : a;
          return (
            <>
              <ListRow label="First recording" title={a?.title ?? 'Choose'} onPress={() => setChoosing('a')} />
              <ListRow label="Second recording" title={b?.title ?? 'Choose'} onPress={() => setChoosing('b')} />
              <Button
                label="Compare"
                disabled={!a || !b}
                loading={isBusy}
                onPress={() => {
                  if (a && b) void run(async () => setResult(await compareRecordings(credentials, a.job_id, b.job_id)));
                }}
              />
              <Dialog isOpen={choosing !== null} title="Choose a recording" onClose={() => setChoosing(null)}>
                {ready
                  .filter(({ job_id }) => job_id !== other?.job_id)
                  .map((job) => (
                    <ListRow key={job.job_id} title={job.title} onPress={() => choose(job)} />
                  ))}
              </Dialog>
            </>
          );
        }}
      </ResourceView>
      <ErrorMessage message={error} />
      {result ? <Result result={result} /> : null}
    </Screen>
  );
});

function Result({ result }: { result: Comparison }) {
  const router = useRouter();
  const { a, b, aligned_chapters: pairs } = result;
  return (
    <>
      <Card>
        <Text variant="heading">Summary</Text>
        <Text>{result.diff_summary}</Text>
      </Card>
      <Topics title="In both" topics={result.shared_topics} />
      <Topics title={`Only in ${a.title}`} topics={result.unique_to_a} />
      <Topics title={`Only in ${b.title}`} topics={result.unique_to_b} />
      {pairs.length > 0 ? <Text variant="heading">Matching chapters</Text> : null}
      {pairs.map(({ similarity, a_chapter, b_chapter }, index) => (
        <Card key={index}>
          <Text variant="small" color="textMuted">
            {Math.round(similarity * 100)}% similar
          </Text>
          {[
            { recording: a, chapter: a_chapter },
            { recording: b, chapter: b_chapter },
          ].map(({ recording, chapter }) => (
            <ListRow
              key={recording.job_id}
              label={`${chapter.time_formatted} · ${recording.title}`}
              title={chapter.title}
              onPress={() =>
                router.push({
                  pathname: '/job/[id]',
                  params: { id: recording.job_id, name: recording.title, t: chapter.start, view: 'chapters' },
                })
              }
            />
          ))}
        </Card>
      ))}
    </>
  );
}

function Topics({ title, topics }: { title: string; topics: string[] }) {
  return (
    <Card>
      <Text variant="heading">{title}</Text>
      <Text color={topics.length > 0 ? 'text' : 'textMuted'}>{topics.length > 0 ? topics.join(', ') : 'Nothing found.'}</Text>
    </Card>
  );
}
