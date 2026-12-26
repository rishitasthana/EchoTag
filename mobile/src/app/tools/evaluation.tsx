import { getEvaluation } from '@/api/settings';
import { Card } from '@/components/card';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { signedIn } from '@/features/connection/signed-in';
import { useApi } from '@/hooks/use-api';
import { formatDate, parseServerDate } from '@/lib/format';

const percent = (fraction: number) => `${(fraction * 100).toFixed(1)}%`;

export default signedIn(function EvaluationScreen({ credentials }) {
  const evaluation = useApi(credentials, getEvaluation);
  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="analytics" eyebrow="Evaluation" title="Accuracy report" description="How well the server transcribes test recordings." />
      <ResourceView resource={evaluation}>
        {({ results, instructions, command }) => {
          if (!results) {
            return (
              <Card>
                <Text variant="heading">Not measured yet</Text>
                <Text color="textMuted">{instructions}</Text>
                {command ? <Text selectable>{command}</Text> : null}
              </Card>
            );
          }
          const date = parseServerDate(results.generated_at);
          return (
            <>
              <Text color="textMuted">
                {results.benchmark_name}
                {date ? `, ${formatDate(date)}` : ''}. Lower is better for all of these.
              </Text>
              <ListRow title={percent(results.wer)} description="Words transcribed wrongly (WER)" />
              <ListRow title={results.pk.toFixed(3)} description="Chapter breaks in the wrong place (Pk)" />
              <ListRow title={results.windowdiff.toFixed(3)} description="Too many or too few chapter breaks (WindowDiff)" />
              <Text variant="heading">Test recordings</Text>
              {results.cases.map((item) => (
                <ListRow key={item.id} title={item.title} description={`${percent(item.wer)} wrong of ${item.ref_words} words`} />
              ))}
            </>
          );
        }}
      </ResourceView>
    </Screen>
  );
});
