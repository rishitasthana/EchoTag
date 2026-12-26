import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { askLibrary, listWorkspaces, type LibraryAnswer } from '@/api/workspaces';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';
import { plural } from '@/lib/format';

const EVERYTHING = 'all';

export default signedIn(function AskScreen({ credentials }) {
  const router = useRouter();
  const { workspace } = useLocalSearchParams<{ workspace?: string }>();
  // Without the list, questions still work across everything.
  const workspaces = useApi(credentials, listWorkspaces);
  const [where, setWhere] = useState(workspace ?? EVERYTHING);
  const [question, setQuestion] = useState('');
  /** Newest first. The server doesn't keep these, so they last as long as the screen. */
  const [answers, setAnswers] = useState<(LibraryAnswer & { question: string })[]>([]);
  const { isBusy, error, run } = useAction();

  const ask = () =>
    run(async () => {
      const asked = question.trim();
      const answer = await askLibrary(credentials, asked, where === EVERYTHING ? null : where);
      setAnswers((current) => [{ ...answer, question: asked }, ...current]);
      setQuestion('');
    });

  return (
    <Screen edges={['bottom']}>
      <PageHeader
        icon="search"
        eyebrow="Ask your library"
        title="Ask all your recordings"
        description="The answer links to the exact moment in each recording it comes from."
      />
      <Card>
        <TextField
          label="Your question"
          value={question}
          onChangeText={setQuestion}
          placeholder="What did we decide about the launch date?"
          maxLength={500}
          multiline
        />
        {workspaces.data && workspaces.data.length > 0 ? (
          <Choices
            label="Where to look"
            options={[
              { value: EVERYTHING, label: 'Everything' },
              ...workspaces.data.map((item) => ({ value: item.workspace_id, label: item.name })),
            ]}
            value={where}
            onChange={setWhere}
          />
        ) : null}
        <ErrorMessage message={error} />
        <Button icon="search" label="Ask" onPress={ask} loading={isBusy} disabled={question.trim().length < 3} />
      </Card>
      {answers.map((answer, index) => {
        // Without a writing model the server's answer is only the quotes, which are listed below anyway.
        const isOnlyQuotes = answer.engine === 'local' && answer.citations.length > 0;
        return (
          <Card key={answers.length - index}>
            <Text bold>{answer.question}</Text>
            <Text selectable accessibilityLiveRegion={index === 0 ? 'polite' : 'none'}>
              {isOnlyQuotes ? 'These moments match your question best.' : answer.answer}
            </Text>
            {answer.citations.map((citation) => (
              <ListRow
                key={citation.number}
                label={`${citation.number} · ${citation.time_formatted}`}
                title={`“${citation.snippet}”`}
                description={[citation.speaker, citation.recording_title].filter(Boolean).join(' · ')}
                onPress={() =>
                  router.push({
                    pathname: '/job/[id]',
                    params: { id: citation.job_id, name: citation.recording_title, t: citation.start, view: 'transcript' },
                  })
                }
              />
            ))}
            <Text variant="small" color="textMuted">
              {plural(answer.recordings_searched, 'recording')} searched
            </Text>
          </Card>
        );
      })}
    </Screen>
  );
});
