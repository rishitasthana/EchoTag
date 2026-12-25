import { useRouter } from 'expo-router';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ApiCredentials } from '@/api/client';
import { MAX_LISTED_JOBS } from '@/api/jobs';
import { Brand } from '@/components/brand';
import { Button } from '@/components/button';
import { ErrorMessage } from '@/components/error-message';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { JobRow } from '@/features/library/job-row';
import { useLibrary } from '@/features/library/use-library';
import { spacing, useTheme } from '@/theme';

export default function LibraryRoute() {
  const { credentials } = useConnection();
  return credentials ? <LibraryScreen credentials={credentials} /> : null;
}

function LibraryScreen({ credentials }: { credentials: ApiCredentials }) {
  const router = useRouter();
  const { colors } = useTheme();
  const { jobs, error, isRefreshing, refresh } = useLibrary(credentials);

  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <FlatList
        data={jobs ?? []}
        keyExtractor={(job) => job.job_id}
        renderItem={({ item }) => (
          <JobRow
            job={item}
            onPress={() => router.push({ pathname: '/job/[id]', params: { id: item.job_id, name: item.title } })}
          />
        )}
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
            <Brand />
            <Text variant="title">Library</Text>
            {error ? (
              <>
                <ErrorMessage message={error} />
                <Button label="Try again" variant="secondary" onPress={refresh} loading={isRefreshing} />
              </>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          jobs ? (
            <View style={styles.empty}>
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  header: { gap: spacing.md },
  empty: { gap: spacing.md },
  footer: { textAlign: 'center' },
});
