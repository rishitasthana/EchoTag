import { useState } from 'react';

import { askQuestion, type Answer } from '@/api/recording';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { TabScroll } from '@/components/tab-scroll';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { useAction } from '@/hooks/use-action';

import { listSpeakers } from './speakers';
import { TimedText } from './timed-text';
import type { Recording } from './use-recording';

/** Not a possible speaker, because names are trimmed. */
const EVERYONE = ' ';

interface AskTabProps {
  recording: Recording;
  onSeek: (seconds: number) => void;
}

export function AskTab({ recording, onSeek }: AskTabProps) {
  const { credentials, jobId, details, isRedacted } = recording;
  const { isBusy, error, run } = useAction();
  const [question, setQuestion] = useState('');
  const [speaker, setSpeaker] = useState(EVERYONE);
  /** Newest first. The server doesn't keep these, so they last as long as the screen. */
  const [answers, setAnswers] = useState<(Answer & { question: string })[]>([]);
  const speakers = listSpeakers(details.transcript);

  if (isRedacted) {
    return (
      <TabScroll>
        <Text color="textMuted">Answers use the full recording. Show personal details again to ask questions.</Text>
      </TabScroll>
    );
  }

  const ask = () =>
    run(async () => {
      const asked = question.trim();
      const answer = await askQuestion(credentials, jobId, asked, speaker === EVERYONE ? null : speaker);
      setAnswers((current) => [{ ...answer, question: asked }, ...current]);
      setQuestion('');
    });

  return (
    <TabScroll>
      <Card>
        <TextField
          label="Ask about this recording"
          value={question}
          onChangeText={setQuestion}
          placeholder="What was decided about the deadline?"
          multiline
        />
        {speakers.length > 1 ? (
          <Choices
            label="Whose words to search"
            options={[{ value: EVERYONE, label: 'Everyone' }, ...speakers.map((name) => ({ value: name, label: name }))]}
            value={speaker}
            onChange={setSpeaker}
          />
        ) : null}
        <ErrorMessage message={error} />
        <Button icon="search" label="Ask" onPress={ask} loading={isBusy} disabled={question.trim() === ''} />
      </Card>
      {answers.map((answer, index) => (
        <Card key={answers.length - index}>
          <Text bold>{answer.question}</Text>
          <Text selectable accessibilityLiveRegion={index === 0 ? 'polite' : 'none'}>
            {answer.answer}
          </Text>
          {answer.citations.map((citation, line) => (
            <TimedText key={line} start={citation.start} title={citation.snippet} detail={citation.speaker} onSeek={onSeek} />
          ))}
        </Card>
      ))}
    </TabScroll>
  );
}
