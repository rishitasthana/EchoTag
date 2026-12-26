import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { getMonitoring, type Monitoring } from '@/api/monitoring';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { Icon, type IconName } from '@/components/icon';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ProgressBar } from '@/components/progress-bar';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { signedIn } from '@/features/connection/signed-in';
import { statusLabel } from '@/features/processing/job-stages';
import { useResource } from '@/hooks/use-resource';
import { formatAge, formatElapsed, parseServerDate, plural } from '@/lib/format';
import { colors, spacing, type Colors } from '@/theme';

const PERIODS = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
] as const;

/** The stages that backend/app/worker/tasks.py measures. */
const STAGES: Record<string, string> = {
  initialization: 'Starting',
  normalization: 'Preparing the audio',
  transcription: 'Transcribing',
  speaker_tagging: 'Recognising speakers',
  segmentation: 'Finding chapters',
  summarization: 'Summarising',
  audio_analysis: 'Finding pauses and fillers',
  highlight_generation: 'Making the highlight clip',
  lens_generation: 'Notes and thumbnails',
  persistence: 'Saving',
  interrupted: 'Interrupted',
};
const stageLabel = (stage: string | null) => (stage ? (STAGES[stage] ?? stage) : 'Unknown step');

/** Steps under this share of the time only make the list longer. */
const MIN_SHARE = 0.01;

const CHECKS: Record<string, { icon: IconName; color: keyof Colors; label: string }> = {
  ok: { icon: 'done', color: 'secondary', label: 'OK' },
  warning: { icon: 'bolt', color: 'primary', label: 'Warning' },
  down: { icon: 'stop', color: 'error', label: 'Down' },
  off: { icon: 'todo', color: 'textMuted', label: 'Not used' },
};

export default signedIn(function MonitoringScreen({ credentials: { baseUrl, apiKey } }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['value']>('7');
  const monitoring = useResource(
    useCallback((signal: AbortSignal) => getMonitoring({ baseUrl, apiKey }, Number(period), signal), [baseUrl, apiKey, period]),
  );
  return (
    <Screen edges={['bottom']}>
      <PageHeader
        icon="analytics"
        eyebrow="Monitoring"
        title="Processing"
        description="How long your recordings take, and what went wrong."
      />
      <Choices label="Period" options={PERIODS} value={period} onChange={setPeriod} />
      <ResourceView resource={monitoring}>{(data) => <Report data={data} />}</ResourceView>
    </Screen>
  );
});

function Report({ data: { totals, stages, failures, active, server } }: { data: Monitoring }) {
  const router = useRouter();
  const now = new Date();
  return (
    <>
      {totals.runs === 0 ? <Text color="textMuted">No recordings were processed in this period.</Text> : null}
      {totals.runs > 0 ? (
        <Card icon="check" title={`${plural(totals.done, 'recording')} processed`}>
          <Figure label="Succeeded" value={totals.success_rate === null ? '–' : `${Math.round(totals.success_rate * 100)}%`} />
          <Figure label="Failures" value={String(totals.failed)} />
          <Figure label="Typical time" value={totals.median_seconds === null ? '–' : formatElapsed(totals.median_seconds)} />
          <Figure label="Speed" value={totals.speed === null ? '–' : `${totals.speed.toFixed(1)}× real time`} />
        </Card>
      ) : null}
      {active.length > 0 ? (
        <Card icon="refresh" title="In progress">
          {active.map((job) => (
            <ListRow
              key={job.job_id}
              title={job.title ?? 'Recording'}
              description={`${statusLabel(job.status)}${job.progress === null ? '' : ` ${Math.round(job.progress * 100)}%`}`}
              onPress={() => router.push({ pathname: '/job/[id]', params: { id: job.job_id, name: job.title ?? undefined } })}
            />
          ))}
        </Card>
      ) : null}
      {stages.length > 0 ? (
        <Card icon="length" title="Where the time goes">
          {[...stages]
            .filter(({ share }) => share >= MIN_SHARE)
            .sort((a, b) => b.share - a.share)
            .map(({ stage, share, median_seconds: seconds }) => (
              <View key={stage} style={styles.group}>
                <Figure label={stageLabel(stage)} value={`${Math.round(share * 100)}% · ${formatElapsed(seconds)}`} />
                <ProgressBar fraction={share} label={`${stageLabel(stage)}: share of the time`} />
              </View>
            ))}
        </Card>
      ) : null}
      {failures.length > 0 ? (
        <Card icon="retry" title="Latest failures">
          {failures.map(({ job_id: id, title, stage, at }) => {
            const date = parseServerDate(at);
            return (
              <ListRow
                key={`${id} ${at}`}
                title={title ?? 'A deleted recording'}
                description={[stageLabel(stage), date && formatAge(date, now)].filter(Boolean).join(' · ')}
                onPress={title ? () => router.push({ pathname: '/job/[id]', params: { id, name: title } }) : undefined}
              />
            );
          })}
        </Card>
      ) : null}
      {server ? (
        <Card icon="settings" title="Server">
          <Figure label="Running for" value={formatElapsed(server.uptime_seconds)} />
          {server.checks.map(({ name, status, detail }) => {
            const look = CHECKS[status] ?? CHECKS.off;
            return (
              <View key={name} style={styles.row}>
                <Icon name={look.icon} color={colors[look.color]} />
                <View style={styles.fill}>
                  <Text bold>
                    {name}: {look.label}
                  </Text>
                  <Text variant="small" color="textMuted">
                    {detail}
                  </Text>
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}
    </>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} style={styles.row}>
      <Text color="textMuted" style={styles.fill}>
        {label}
      </Text>
      <Text bold>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fill: { flex: 1 },
  group: { gap: 6 },
});
