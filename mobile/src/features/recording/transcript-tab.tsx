import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { renameSpeaker, saveTranscript } from '@/api/recording';
import type { Chapter } from '@/api/types';
import { Button } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { ErrorMessage } from '@/components/error-message';
import { IconButton } from '@/components/icon-button';
import { ListRow } from '@/components/list-row';
import { PromptDialog } from '@/components/prompt-dialog';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';
import { buildRows, findActiveLine } from '@/features/player/timeline';
import { Transcript } from '@/features/player/transcript';
import { useAction } from '@/hooks/use-action';
import { spacing } from '@/theme';

import { RecogniseSpeakers } from './recognise-speakers';
import { listSpeakers } from './speakers';
import type { Recording } from './use-recording';

type Panel = 'search' | 'edit' | null;

interface TranscriptTabProps {
  recording: Recording;
  chapters: Chapter[];
  position: number;
  onSeek: (seconds: number) => void;
}

export function TranscriptTab({ recording, chapters, position, onSeek }: TranscriptTabProps) {
  const { details, canEdit } = recording;
  const { transcript } = details;
  const [panel, setPanel] = useState<Panel>(null);
  const [searchText, setSearchText] = useState('');
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [isNamingSpeakers, setIsNamingSpeakers] = useState(false);

  const query = panel === 'search' ? searchText.trim().toLowerCase() : '';
  const rows = useMemo(() => {
    const all = buildRows(chapters, transcript);
    return query ? all.filter((row) => row.type === 'line' && row.text.toLowerCase().includes(query)) : all;
  }, [chapters, transcript, query]);

  const toggle = (next: Panel) => setPanel((current) => (current === next ? null : next));
  // Following the audio would pull the list away from what the user is looking for or changing.
  const activeIndex = panel === null ? findActiveLine(rows, position) : -1;

  return (
    <View style={styles.fill}>
      <View style={styles.tools}>
        <IconButton
          icon="search"
          label={panel === 'search' ? 'Close search' : 'Search this transcript'}
          onPress={() => toggle('search')}
        />
        {canEdit ? (
          <>
            <IconButton
              icon="edit"
              label={panel === 'edit' ? 'Stop editing' : 'Edit the transcript'}
              onPress={() => toggle('edit')}
            />
            <IconButton icon="speakers" label="Name the speakers" onPress={() => setIsNamingSpeakers(true)} />
          </>
        ) : null}
      </View>
      {panel === 'search' ? (
        <View style={styles.panel}>
          <TextField label="Search this transcript" value={searchText} onChangeText={setSearchText} autoCapitalize="none" autoFocus />
          {query ? (
            <Text variant="small" color="textMuted" accessibilityLiveRegion="polite">
              {rows.length} matching sentences
            </Text>
          ) : null}
        </View>
      ) : null}
      {panel === 'edit' ? (
        <View style={styles.panel}>
          <Text>Tap a sentence to correct it.</Text>
          <Button label="Done" variant="secondary" onPress={() => setPanel(null)} />
        </View>
      ) : null}
      <Transcript
        // Starts from the top for each search.
        key={query}
        rows={rows}
        activeIndex={activeIndex}
        onSeek={onSeek}
        onEdit={panel === 'edit' ? setEditIndex : undefined}
        emptyMessage={query ? 'No sentence has those words.' : undefined}
      />
      {editIndex !== null ? (
        <SentenceDialog recording={recording} index={editIndex} onClose={() => setEditIndex(null)} />
      ) : null}
      {isNamingSpeakers ? <SpeakersDialog recording={recording} onClose={() => setIsNamingSpeakers(false)} /> : null}
    </View>
  );
}

interface DialogProps {
  recording: Recording;
  onClose: () => void;
}

function SentenceDialog({ recording, index, onClose }: DialogProps & { index: number }) {
  const { credentials, jobId, details, update } = recording;
  const sentence = details.transcript[index];
  const [text, setText] = useState(sentence.text);
  const [speaker, setSpeaker] = useState(sentence.speaker ?? '');
  const { isBusy, error, run } = useAction();

  async function save() {
    const changed = { ...sentence, text: text.trim(), speaker: speaker.trim() || sentence.speaker };
    const transcript = details.transcript.map((segment, position) => (position === index ? changed : segment));
    const worked = await run(async () => {
      await saveTranscript(credentials, jobId, transcript);
      update({ transcript });
    });
    if (worked) onClose();
  }

  return (
    <Dialog isOpen title="Correct this sentence" onClose={onClose}>
      <TextField label="Text" value={text} onChangeText={setText} multiline autoFocus />
      <TextField label="Speaker" hint="Only for this sentence." value={speaker} onChangeText={setSpeaker} />
      <ErrorMessage message={error} />
      <Button label="Save" onPress={save} loading={isBusy} disabled={text.trim() === ''} />
      <Button label="Cancel" variant="secondary" onPress={onClose} disabled={isBusy} />
    </Dialog>
  );
}

function SpeakersDialog({ recording, onClose }: DialogProps) {
  const { credentials, jobId, details, update } = recording;
  const [renaming, setRenaming] = useState<string | null>(null);
  const speakers = listSpeakers(details.transcript);

  if (renaming !== null) {
    return (
      <PromptDialog
        title={`Rename ${renaming}`}
        label="Name"
        initialValue={renaming}
        onSave={async (name) => {
          await renameSpeaker(credentials, jobId, renaming, name);
          update({
            transcript: details.transcript.map((segment) =>
              segment.speaker === renaming ? { ...segment, speaker: name } : segment,
            ),
          });
        }}
        onClose={() => setRenaming(null)}
      />
    );
  }

  return (
    <Dialog isOpen title="Speakers" onClose={onClose}>
      <Text color="textMuted">
        {speakers.length > 0 ? 'Choose a speaker to rename them everywhere.' : 'No speakers were found in this recording.'}
      </Text>
      {speakers.map((name) => (
        <ListRow key={name} title={name} onPress={() => setRenaming(name)} />
      ))}
      <RecogniseSpeakers recording={recording} />
      <Button label="Close" variant="secondary" onPress={onClose} />
    </Dialog>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tools: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: spacing.sm },
  panel: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.sm },
});
