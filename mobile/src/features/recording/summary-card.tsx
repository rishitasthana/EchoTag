import { useCallback, useState } from 'react';
import { ActivityIndicator } from 'react-native';

import type { ApiCredentials } from '@/api/client';
import { getSummary, SUMMARY_LENGTHS, type SummaryLength } from '@/api/recording';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { CopyButton } from '@/components/copy-button';
import { ErrorMessage } from '@/components/error-message';
import { Text } from '@/components/text';
import { useResource } from '@/hooks/use-resource';
import { useTheme } from '@/theme';

import type { Recording } from './use-recording';

const LENGTHS = [{ value: 'original', label: 'Original' }, ...SUMMARY_LENGTHS] as const;

/** The languages the server knows by name. */
const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'ja', label: 'Japanese' },
] as const;
type Language = (typeof LANGUAGES)[number]['value'];

interface Choice {
  length: SummaryLength;
  language: Language;
}

export function SummaryCard({ recording }: { recording: Recording }) {
  const { credentials, jobId, details, isRedacted } = recording;
  const sourceLanguage = details.language?.toLowerCase() || 'en';
  /** null shows the summary that was written when the recording was processed. */
  const [chosen, setChosen] = useState<Choice | null>(null);
  // The server only hides personal details in the original summary.
  const choice = isRedacted ? null : chosen;
  const language = chosen?.language ?? LANGUAGES.find(({ value }) => value === sourceLanguage)?.value ?? 'en';

  return (
    <Card>
      <Text variant="heading">Summary</Text>
      {isRedacted ? null : (
        <Choices
          label="Summary length"
          options={LENGTHS}
          value={choice?.length ?? 'original'}
          onChange={(length) => setChosen(length === 'original' ? null : { length, language })}
        />
      )}
      {choice ? (
        <>
          <Choices
            label="Summary language"
            options={LANGUAGES}
            value={choice.language}
            onChange={(next) => setChosen({ ...choice, language: next })}
          />
          {/* The key starts over for each choice, which also cancels the request for the previous one. */}
          <CustomSummary
            key={`${choice.length} ${choice.language}`}
            credentials={credentials}
            jobId={jobId}
            {...choice}
            isTranslation={choice.language !== sourceLanguage}
          />
        </>
      ) : details.summary ? (
        <SummaryText text={details.summary} />
      ) : (
        <Text color="textMuted">There is no overall summary. Choose a length to create one.</Text>
      )}
    </Card>
  );
}

interface CustomSummaryProps extends Choice {
  credentials: ApiCredentials;
  jobId: string;
  isTranslation: boolean;
}

function CustomSummary({ credentials: { baseUrl, apiKey }, jobId, length, language, isTranslation }: CustomSummaryProps) {
  const { colors } = useTheme();
  const load = useCallback(
    (signal: AbortSignal) => getSummary({ baseUrl, apiKey }, jobId, length, language, signal),
    [baseUrl, apiKey, jobId, length, language],
  );
  const { data: summary, error } = useResource(load);

  if (error) return <ErrorMessage message={error} />;
  if (!summary) return <ActivityIndicator accessibilityLabel="Writing the summary" color={colors.primary} />;
  return (
    <>
      {isTranslation && !summary.translated ? (
        <Text variant="small" color="textMuted">
          The server couldn&apos;t translate this, so it&apos;s in the original language. Translation needs an AI key on the
          server.
        </Text>
      ) : null}
      <SummaryText text={[summary.summary, ...summary.bullets.map((bullet) => `• ${bullet}`)].join('\n')} />
    </>
  );
}

function SummaryText({ text }: { text: string }) {
  return (
    <>
      <Text selectable>{text}</Text>
      <CopyButton text={text} />
    </>
  );
}
