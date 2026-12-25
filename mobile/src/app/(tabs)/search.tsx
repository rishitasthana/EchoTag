import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ApiCredentials } from '@/api/client';
import { ErrorMessage } from '@/components/error-message';
import { ListRow } from '@/components/list-row';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { useConnection } from '@/features/connection/connection-context';
import { useSearch } from '@/features/search/use-search';
import { spacing, useTheme } from '@/theme';

export default function SearchRoute() {
  const { credentials } = useConnection();
  return credentials ? <SearchScreen credentials={credentials} /> : null;
}

function SearchScreen({ credentials }: { credentials: ApiCredentials }) {
  const router = useRouter();
  const { colors } = useTheme();
  const [text, setText] = useState('');
  const { results, error, isSearching } = useSearch(credentials, text);

  return (
    <SafeAreaView edges={['top']} style={[styles.fill, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Text variant="title">Search</Text>
        <TextField
          label="Search what was said in your recordings"
          value={text}
          onChangeText={setText}
          placeholder="A topic, a name or a phrase"
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
        <ErrorMessage message={error} />
      </View>
      <FlatList
        data={results ?? []}
        keyExtractor={(_result, index) => String(index)}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const recording = item.recording_title ?? item.title;
          return (
            <ListRow
              label={`${item.time_formatted} · ${recording}`}
              title={item.chapter_title ?? recording}
              description={item.snippet}
              onPress={() =>
                router.push({
                  pathname: '/job/[id]',
                  params: { id: item.job_id, name: recording, t: item.timestamp, view: 'transcript' },
                })
              }
            />
          );
        }}
        contentContainerStyle={styles.content}
        ListEmptyComponent={
          isSearching ? (
            <ActivityIndicator accessibilityLabel="Searching" color={colors.primary} />
          ) : results ? (
            <Text color="textMuted">Nothing in your recordings matches that.</Text>
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { padding: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
});
