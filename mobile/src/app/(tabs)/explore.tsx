import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';

import type { SearchResult } from '@/api/library';
import type { JobSummary } from '@/api/types';
import { Badge } from '@/components/badge';
import { Button } from '@/components/button';
import { Choices } from '@/components/choices';
import { ErrorMessage } from '@/components/error-message';
import { Icon } from '@/components/icon';
import { ListRow } from '@/components/list-row';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { filterJobs, LENGTHS, NO_FILTER, optionToTopic, topicOptions, topicToOption } from '@/features/library/filter';
import { MediaCard } from '@/features/library/media-card';
import { useLibrary } from '@/features/library/use-library';
import { useSearch } from '@/features/search/use-search';
import { colors, spacing } from '@/theme';

type Row = { job: JobSummary } | { result: SearchResult };

export default signedIn(function ExploreScreen({ credentials }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const { results, error, isSearching } = useSearch(credentials, text);
  const library = useLibrary(credentials);
  const [filter, setFilter] = useState(NO_FILTER);

  const ready = useMemo(() => (library.jobs ?? []).filter(({ status }) => status === 'done'), [library.jobs]);
  const topics = useMemo(() => topicOptions(ready), [ready]);
  const shown = useMemo(() => filterJobs(ready, filter), [ready, filter]);
  const isSearch = results !== null || isSearching || error !== null;

  const open = (job: JobSummary) => router.push({ pathname: '/job/[id]', params: { id: job.job_id, name: job.title } });

  const header = (
    <View style={styles.header}>
      <Badge icon="search" label="Search by meaning" tone="primary" />
      <Text variant="title">Explore your library</Text>
      <TextField
        label="Search what was said in your recordings"
        icon="search"
        value={text}
        onChangeText={setText}
        placeholder="A topic, a name or a phrase"
        autoCapitalize="none"
        returnKeyType="search"
        clearButtonMode="while-editing"
      />
      <ErrorMessage message={error} />
      {isSearch ? null : (
        <>
          <Choices
            label="Length"
            tone="secondary"
            options={LENGTHS}
            value={filter.length}
            onChange={(length) => setFilter({ ...filter, length })}
          />
          {topics.length > 1 ? (
            <Choices
              label="Topic"
              options={topics}
              value={topicToOption(filter.topic)}
              onChange={(value) => setFilter({ ...filter, topic: optionToTopic(value) })}
            />
          ) : null}
          <ErrorMessage message={library.error} />
          {library.error ? (
            <Button label="Try again" variant="secondary" onPress={library.refresh} loading={library.isRefreshing} />
          ) : null}
          <View style={styles.title}>
            <Icon name="library" color={colors.secondary} />
            <Text variant="heading">Your analyzed media ({shown.length})</Text>
          </View>
        </>
      )}
    </View>
  );

  // One list for both, because a second one would replace the search field and close the keyboard.
  return (
    <FlatList<Row>
      data={isSearch ? (results ?? []).map((result) => ({ result })) : shown.map((job) => ({ job }))}
      keyExtractor={(row, index) => ('job' in row ? row.job.job_id : String(index))}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.content}
      ListHeaderComponent={header}
      renderItem={({ item }) =>
        'job' in item ? <MediaCard job={item.job} onPress={() => open(item.job)} /> : <ResultRow result={item.result} />
      }
      ListEmptyComponent={
        isSearching || (!isSearch && !library.jobs && !library.error) ? (
          <ActivityIndicator accessibilityLabel={isSearching ? 'Searching' : 'Loading recordings'} color={colors.primary} />
        ) : results ? (
          <Text color="textMuted">Nothing in your recordings matches that.</Text>
        ) : !isSearch && library.jobs ? (
          <Text color="textMuted">
            {ready.length > 0 ? 'No recordings match these filters.' : 'Finished recordings will show up here.'}
          </Text>
        ) : undefined
      }
    />
  );
});

function ResultRow({ result }: { result: SearchResult }) {
  const router = useRouter();
  const recording = result.recording_title ?? result.title;
  return (
    <ListRow
      label={`${result.time_formatted} · ${recording}`}
      title={result.chapter_title ?? recording}
      description={result.snippet}
      onPress={() =>
        router.push({
          pathname: '/job/[id]',
          params: { id: result.job_id, name: recording, t: result.timestamp, view: 'transcript' },
        })
      }
    />
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.md, paddingBottom: spacing.xl, gap: 12 },
  header: { gap: spacing.md, paddingBottom: spacing.xs },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
