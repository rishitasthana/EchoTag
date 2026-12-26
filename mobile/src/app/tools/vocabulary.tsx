import { useState } from 'react';

import { addTerm, deleteTerm, listVocabulary } from '@/api/library';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { ErrorMessage } from '@/components/error-message';
import { IconButton } from '@/components/icon-button';
import { ListRow } from '@/components/list-row';
import { PageHeader } from '@/components/page-header';
import { ResourceView } from '@/components/resource-view';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { signedIn } from '@/features/connection/signed-in';
import { useAction } from '@/hooks/use-action';
import { useApi } from '@/hooks/use-api';

export default signedIn(function VocabularyScreen({ credentials }) {
  const vocabulary = useApi(credentials, listVocabulary);
  const { isBusy, busyKey, error, run } = useAction();
  const [text, setText] = useState('');

  const add = () =>
    run(async () => {
      const added = await addTerm(credentials, text.trim());
      // Adding a word that is already there returns the existing one.
      vocabulary.setData((terms) => [added, ...(terms ?? []).filter(({ term_id }) => term_id !== added.term_id)]);
      setText('');
    }, 'add');

  return (
    <Screen edges={['bottom']}>
      <PageHeader icon="vocabulary" eyebrow="Vocabulary" title="Your words" description="EchoTag listens for these names and words in every new recording." />
      <Card>
        <TextField label="New word or name" value={text} onChangeText={setText} autoCorrect={false} />
        <ErrorMessage message={error} />
        <Button label="Add" onPress={add} disabled={isBusy || text.trim() === ''} loading={busyKey === 'add'} />
      </Card>
      <ResourceView resource={vocabulary}>
        {(terms) =>
          terms.length === 0 ? (
            <Text color="textMuted">No words yet.</Text>
          ) : (
            terms.map(({ term_id: id, term }) => (
              <ListRow key={id} title={term}>
                <IconButton
                  icon="delete"
                  label={`Remove ${term}`}
                  disabled={isBusy}
                  loading={busyKey === id}
                  onPress={() =>
                    void run(async () => {
                      await deleteTerm(credentials, id);
                      vocabulary.setData((current) => current?.filter((item) => item.term_id !== id) ?? null);
                    }, id)
                  }
                />
              </ListRow>
            ))
          )
        }
      </ResourceView>
    </Screen>
  );
});
