import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator } from 'react-native';

import type { ApiCredentials } from '@/api/client';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { failureTitle, isFinished, stageIndex, statusLabel } from '@/features/processing/job-stages';
import { StageList } from '@/features/processing/stage-list';
import { useJobProgress } from '@/features/processing/use-job-progress';
import { RecordingView, toTab } from '@/features/recording/recording-view';
import { colors } from '@/theme';

export default function JobRoute() {
  const { credentials } = useConnection();
  const { id, name, t, view } = useLocalSearchParams<{ id: string; name?: string; t?: string; view?: string }>();
  // The key gives each job its own state, so one recording never shows another's progress.
  return credentials ? <JobScreen key={id} credentials={credentials} jobId={id} name={name} time={t} view={view} /> : null;
}

interface JobScreenProps {
  credentials: ApiCredentials;
  jobId: string;
  name?: string;
  /** Seconds to start from, and the tab to open. Set when coming from a search result. */
  time?: string;
  view?: string;
}

function JobScreen({ credentials, jobId, name, time, view }: JobScreenProps) {
  const { job, problem, details, detailsError, isRetrying, retryError, retry, checkNow } = useJobProgress(credentials, jobId);
  const heading = details?.title || name || details?.filename || 'Recording';

  if (job?.status === 'done' && details) {
    const startAt = Number.parseFloat(time ?? '');
    return (
      <RecordingView
        credentials={credentials}
        jobId={jobId}
        fallbackTitle={heading}
        details={details}
        initialView={toTab(view)}
        startAt={Number.isFinite(startAt) ? startAt : null}
      />
    );
  }

  return (
    <Screen edges={['bottom']}>
      <Text variant="title" numberOfLines={3}>
        {heading}
      </Text>

      {!job && !problem ? <ActivityIndicator accessibilityLabel="Loading status" color={colors.primary} /> : null}

      {job && !isFinished(job.status) ? (
        <Card>
          <Text variant="heading" accessibilityLiveRegion="polite">
            {statusLabel(job.status)}
          </Text>
          {stageIndex(job.status) >= 0 ? <StageList status={job.status} progress={job.progress} /> : <ActivityIndicator color={colors.primary} />}
          <Text variant="small" color="textMuted">
            You can leave this screen. The server keeps working, and the recording stays in your library. Long recordings can take an hour or more.
          </Text>
        </Card>
      ) : null}

      {job?.status === 'done' ? (
        <Card>
          <Text variant="heading" color="secondary" accessibilityLiveRegion="polite">
            Ready
          </Text>
          {detailsError ? (
            <>
              <ErrorMessage message={detailsError} />
              <Button label="Load transcript" onPress={checkNow} />
            </>
          ) : (
            <ActivityIndicator accessibilityLabel="Loading transcript" color={colors.primary} />
          )}
        </Card>
      ) : null}

      {job?.status === 'failed' ? (
        <Card>
          <Text variant="heading" color="error" accessibilityLiveRegion="polite">
            {failureTitle(details?.failed_stage ?? null)}
          </Text>
          {job.error ? (
            <Text variant="small" color="textMuted" selectable>
              {job.error}
            </Text>
          ) : null}
          <ErrorMessage message={retryError} />
          <Button label="Process again" onPress={retry} loading={isRetrying} />
        </Card>
      ) : null}

      {problem ? (
        <Card>
          <Text variant="heading">{problem.stopped ? "Can't show this recording" : 'Connection problem'}</Text>
          <ErrorMessage message={problem.message} />
          {problem.stopped ? null : (
            <Text variant="small" color="textMuted">
              {job ? 'Showing the last known status. ' : ''}Trying again automatically.
            </Text>
          )}
          <Button label="Try now" variant="secondary" onPress={checkNow} />
        </Card>
      ) : null}
    </Screen>
  );
}
