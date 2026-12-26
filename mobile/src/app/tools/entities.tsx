import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import type { ApiCredentials } from '@/api/client';
import { listEntities, listMentions, type Entity } from '@/api/library';
import { Button } from '@/components/button';
import { Choices } from '@/components/choices';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { useApi } from '@/hooks/use-api';
import { useResource } from '@/hooks/use-resource';
import { plural } from '@/lib/format';

/** The kinds in backend/pipeline/entities.py. */
const TYPES = [
  { value: 'all', label: 'All' },
  { value: 'person', label: 'People' },
  { value: 'org', label: 'Organizations' },
  { value: 'place', label: 'Places' },
  { value: 'date', label: 'Dates' },
  { value: 'number', label: 'Numbers' },
] as const;

/** Keeps the list quick to draw. Searching finds the rest. */
const MAX_SHOWN = 100;

export default signedIn(function EntitiesScreen({ credentials }) {
  const entities = useApi(credentials, listEntities);
  const [type, setType] = useState<(typeof TYPES)[number]['value']>('all');
  const [text, setText] = useState('');
  const [selected, setSelected] = useState<Entity | null>(null);

  if (selected) return <Mentions credentials={credentials} entity={selected} onBack={() => setSelected(null)} />;

  const query = text.trim().toLowerCase();
  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="entities" eyebrow="Entities" title="People, places and dates" description="Everything mentioned in your recordings." />
      <TextField label="Find a name, place or date" value={text} onChangeText={setText} autoCorrect={false} />
      <Choices label="Kind" options={TYPES} value={type} onChange={setType} />
      <ResourceView resource={entities}>
        {(all) => {
          const matching = all.filter(
            (entity) => (type === 'all' || entity.type === type) && entity.value.toLowerCase().includes(query),
          );
          return (
            <>
              {matching.length === 0 ? <Text color="textMuted">Nothing found.</Text> : null}
              {matching.slice(0, MAX_SHOWN).map((entity) => (
                <ListRow
                  key={`${entity.type} ${entity.value}`}
                  title={entity.value}
                  description={`${plural(entity.count, 'mention')} in ${plural(entity.recordings_count, 'recording')}`}
                  onPress={() => setSelected(entity)}
                />
              ))}
              {matching.length > MAX_SHOWN ? (
                <Text variant="small" color="textMuted">
                  Showing the first {MAX_SHOWN} of {matching.length}. Search to find the others.
                </Text>
              ) : null}
            </>
          );
        }}
      </ResourceView>
    </Screen>
  );
});

interface MentionsProps {
  credentials: ApiCredentials;
  entity: Entity;
  onBack: () => void;
}

function Mentions({ credentials: { baseUrl, apiKey }, entity: { type, value }, onBack }: MentionsProps) {
  const router = useRouter();
  const mentions = useResource(
    useCallback((signal: AbortSignal) => listMentions({ baseUrl, apiKey }, type, value, signal), [baseUrl, apiKey, type, value]),
  );
  return (
    <Screen edges={['bottom']}>
      <Text variant="title">{value}</Text>
      <Button label="Back to the list" variant="secondary" onPress={onBack} />
      <ResourceView resource={mentions}>
        {(items) =>
          items.map((mention, index) => (
            <ListRow
              key={index}
              label={`${mention.time_formatted} · ${mention.recording_title}`}
              title={mention.chapter_title}
              description={mention.snippet}
              onPress={() =>
                router.push({
                  pathname: '/job/[id]',
                  params: { id: mention.job_id, name: mention.recording_title, t: mention.timestamp, view: 'transcript' },
                })
              }
            />
          ))
        }
      </ResourceView>
    </Screen>
  );
}
