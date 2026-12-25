import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ApiCredentials } from '@/api/client';
import { MAX_LISTED_JOBS } from '@/api/jobs';
import type { JobSummary } from '@/api/types';
import { Brand } from '@/components/brand';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/error-message';
import { ListRow } from '@/components/list-row';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { countActive, filterJobs, listTopics, listUnfinished, NO_FILTER } from '@/features/library/filter';
import { FilterDialog } from '@/features/library/filter-dialog';
import { JobMenu } from '@/features/library/job-menu';
import { JobRow } from '@/features/library/job-row';
import { useLibrary } from '@/features/library/use-library';
import { formatDuration } from '@/lib/format';
import { spacing, useTheme } from '@/theme';

/** Enough to pick up where you left off without pushing the library off the screen. */
const MAX_CONTINUE = 3;

export default function LibraryRoute() {
  const { credentials } = useConnection();
  return credentials ? <LibraryScreen credentials={credentials} /> : null;
}

function LibraryScreen({ credentials }: { credentials: ApiCredentials }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { jobs, setJobs, error, isRefreshing, refresh } = useLibrary(credentials);
  const [filter, setFilter] = useState(NO_FILTER);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [menuJob, setMenuJob] = useState<JobSummary | null>(null);

  const shown = useMemo(() => filterJobs(jobs ?? [], filter), [jobs, filter]);
  const topics = useMemo(() => listTopics(jobs ?? []), [jobs]);
  const activeFilters = countActive(filter);
  const unfinished = activeFilters === 0 ? listUnfinished(jobs ?? []).slice(0, MAX_CONTINUE) : [];

  const open = (job: JobSummary) => router.push({ pathname: '/job/[id]', params: { id: job.job_id, name: job.title } });

  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        data={shown}
        keyExtractor={(job) => job.job_id}
        renderItem={({ item }) => <JobRow job={item} onPress={() => open(item)} onMenu={() => setMenuJob(item)} />}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={colors.surface}
          />
        }
        ListHeaderComponent={
          <View style={styles.section}>
            <Brand />
            <Text variant="title">Library</Text>
            {error ? (
              <>
                <ErrorMessage message={error} />
                <Button label="Try again" variant="secondary" onPress={refresh} loading={isRefreshing} />
              </>
            ) : null}
            {unfinished.length > 0 ? (
              <>
                <Text variant="heading">Continue</Text>
                {unfinished.map((job) => (
                  <ListRow
                    key={job.job_id}
                    title={job.title}
                    description={`${formatDuration(job.playback_position)} of ${formatDuration(job.duration)}`}
                    onPress={() => open(job)}
                  />
                ))}
                <Text variant="heading">All recordings</Text>
              </>
            ) : null}
            {jobs && jobs.length > 0 ? (
              <Button
                label={activeFilters > 0 ? `Filters on: ${activeFilters}` : 'Filter'}
                variant="secondary"
                onPress={() => setIsFilterOpen(true)}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          jobs && jobs.length > 0 ? (
            <View style={styles.section}>
              <Text color="textMuted">No recordings match these filters.</Text>
              <Button label="Clear filters" variant="secondary" onPress={() => setFilter(NO_FILTER)} />
            </View>
          ) : jobs ? (
            <View style={styles.section}>
              <Text variant="heading">No recordings yet</Text>
              <Text color="textMuted">Recordings you upload here or in the web app will show up in this list.</Text>
              <Button label="Upload a recording" onPress={() => router.navigate('/upload')} />
            </View>
          ) : error ? undefined : (
            <ActivityIndicator accessibilityLabel="Loading recordings" color={colors.primary} />
          )
        }
        ListFooterComponent={
          jobs && jobs.length >= MAX_LISTED_JOBS ? (
            <Text variant="small" color="textMuted" style={styles.footer}>
              Showing your newest {MAX_LISTED_JOBS} recordings.
            </Text>
          ) : undefined
        }
      />
      <FilterDialog
        isOpen={isFilterOpen}
        filter={filter}
        topics={topics}
        onChange={setFilter}
        onClose={() => setIsFilterOpen(false)}
      />
      {menuJob ? (
        <JobMenu
          credentials={credentials}
          job={menuJob}
          onClose={() => setMenuJob(null)}
          onRenamed={(title) =>
            setJobs((current) => current?.map((job) => (job.job_id === menuJob.job_id ? { ...job, title } : job)) ?? null)
          }
          onDeleted={() => {
            setJobs((current) => current?.filter((job) => job.job_id !== menuJob.job_id) ?? null);
            setMenuJob(null);
          }}
          onRetried={refresh}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  section: { gap: spacing.md },
  footer: { textAlign: 'center' },
});
