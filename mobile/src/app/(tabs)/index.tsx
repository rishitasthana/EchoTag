import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { getMe } from '@/api/client';
import { MAX_LISTED_JOBS } from '@/api/jobs';
import type { JobSummary } from '@/api/types';
import { Badge } from '@/components/badge';
import { Button } from '@/components/button';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { Icon } from '@/components/icon';
import { IconButton } from '@/components/icon-button';
import { Text } from '@/components/text';
import { signedIn } from '@/features/connection/signed-in';
import { ContinueCard } from '@/features/library/continue-card';
import {
  filterJobs,
  isFiltering,
  lensOptions,
  listUnfinished,
  NO_FILTER,
  optionToTopic,
  topicOptions,
  topicToOption,
} from '@/features/library/filter';
import { JobMenu } from '@/features/library/job-menu';
import { JobRow } from '@/features/library/job-row';
import { useLibrary } from '@/features/library/use-library';
import { useApi } from '@/hooks/use-api';
import { plural } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

export default signedIn(function HomeScreen({ credentials }) {
  const router = useRouter();
  const { jobs, setJobs, error, isRefreshing, refresh } = useLibrary(credentials);
  const profile = useApi(credentials, getMe);
  const [filter, setFilter] = useState(NO_FILTER);
  const [menuJob, setMenuJob] = useState<JobSummary | null>(null);

  const shown = useMemo(() => filterJobs(jobs ?? [], filter), [jobs, filter]);
  const lenses = useMemo(() => lensOptions(jobs ?? []), [jobs]);
  const topics = useMemo(() => topicOptions(jobs ?? []), [jobs]);
  const unfinished = isFiltering(filter) ? [] : listUnfinished(jobs ?? []);
  const hasJobs = jobs !== null && jobs.length > 0;

  const open = (job: JobSummary) => router.push({ pathname: '/job/[id]', params: { id: job.job_id, name: job.title } });

  return (
    <>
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
          <View style={styles.header}>
            <View style={styles.row}>
              <View style={styles.fill}>
                <Text variant="title">{greeting(new Date(), profile.data?.name)}</Text>
                {jobs ? (
                  <View style={styles.status}>
                    <View style={styles.dot} />
                    <Text variant="small" color="textMuted">
                      Media library • {plural(jobs.length, 'recording')}
                    </Text>
                  </View>
                ) : null}
              </View>
              <IconButton icon="retry" label="Refresh" filled onPress={refresh} loading={isRefreshing} />
            </View>
            {error ? (
              <>
                <ErrorMessage message={error} />
                <Button label="Try again" variant="secondary" onPress={refresh} loading={isRefreshing} />
              </>
            ) : null}
            {hasJobs ? (
              <>
                <Choices label="Lens" options={lenses} value={filter.lens} onChange={(lens) => setFilter({ ...filter, lens })} />
                {topics.length > 1 ? (
                  <Choices
                    label="Topic"
                    tone="light"
                    options={topics}
                    value={topicToOption(filter.topic)}
                    onChange={(value) => setFilter({ ...filter, topic: optionToTopic(value) })}
                  />
                ) : null}
              </>
            ) : null}

            <View style={styles.hero}>
              <Badge icon="audio" label="Audio and video intelligence" tone="primary" />
              <Text variant="title">Turn recordings into structured, searchable knowledge.</Text>
              <Text variant="small" color="textMuted">
                Get transcripts, chapters and answers, and see every recording as an overview, study notes, meeting minutes
                or a podcast.
              </Text>
              <View style={styles.actions}>
                <Button compact icon="upload" label="Upload video or audio" onPress={() => router.navigate('/upload')} />
                <Button compact variant="secondary" label="Search library" onPress={() => router.navigate('/explore')} />
              </View>
            </View>

            {unfinished.length > 0 ? (
              <View style={styles.section}>
                <View style={styles.sectionTitle}>
                  <Text variant="heading">Continue</Text>
                  <Badge label="In progress" tone="secondary" />
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cards}>
                  {unfinished.map((job) => (
                    <ContinueCard key={job.job_id} job={job} onPress={() => open(job)} />
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <Text variant="heading">Your recordings and media</Text>
          </View>
        }
        ListEmptyComponent={
          hasJobs ? (
            <View style={styles.empty}>
              <Text color="textMuted">No recordings match these filters.</Text>
              <Button compact label="Clear filters" variant="secondary" onPress={() => setFilter(NO_FILTER)} />
            </View>
          ) : jobs ? (
            <View style={styles.empty}>
              <Icon name="library" size={38} color={colors.primary} />
              <Text bold>No recordings yet</Text>
              <Text variant="small" color="textMuted" style={styles.centered}>
                Recordings you upload here or in the web app will show up in this list.
              </Text>
            </View>
          ) : error ? undefined : (
            <ActivityIndicator accessibilityLabel="Loading recordings" color={colors.primary} />
          )
        }
        ListFooterComponent={
          jobs && jobs.length >= MAX_LISTED_JOBS ? (
            <Text variant="small" color="textMuted" style={styles.centered}>
              Showing your newest {MAX_LISTED_JOBS} recordings.
            </Text>
          ) : undefined
        }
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
    </>
  );
});

function greeting(now: Date, name: string | undefined): string {
  const hour = now.getHours();
  const words = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = name?.trim().split(/\s+/)[0];
  return firstName ? `${words}, ${firstName}` : words;
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: 10 },
  header: { gap: spacing.md, paddingBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fill: { flex: 1 },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.secondary },
  hero: {
    gap: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    experimental_backgroundImage: 'linear-gradient(135deg, #2a2a2a, #241f2c 50%, #1c1b1b)',
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: spacing.xs },
  section: { gap: 10 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cards: { gap: 12 },
  empty: {
    alignItems: 'center',
    gap: 10,
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.outlineSoft,
    borderRadius: radius.lg,
  },
  centered: { textAlign: 'center' },
});
