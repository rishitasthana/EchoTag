import { Button } from '@/components/button';
import { Choices } from '@/components/choices';
import { Dialog } from '@/components/dialog';
import { Text } from '@/components/text';

import { LENGTHS, LENS_FILTERS, NO_FILTER, type LibraryFilter } from './filter';

/** Not a possible topic, because topics are trimmed. */
const ALL_TOPICS = ' ';

interface FilterDialogProps {
  isOpen: boolean;
  filter: LibraryFilter;
  topics: string[];
  onChange: (filter: LibraryFilter) => void;
  onClose: () => void;
}

export function FilterDialog({ isOpen, filter, topics, onChange, onClose }: FilterDialogProps) {
  return (
    <Dialog isOpen={isOpen} title="Filter recordings" onClose={onClose}>
      <Text variant="small" bold>
        Lens
      </Text>
      <Choices label="Lens" options={LENS_FILTERS} value={filter.lens} onChange={(lens) => onChange({ ...filter, lens })} />
      <Text variant="small" bold>
        Length
      </Text>
      <Choices label="Length" options={LENGTHS} value={filter.length} onChange={(length) => onChange({ ...filter, length })} />
      {topics.length > 0 ? (
        <>
          <Text variant="small" bold>
            Topic
          </Text>
          <Choices
            label="Topic"
            options={[{ value: ALL_TOPICS, label: 'Any topic' }, ...topics.map((topic) => ({ value: topic, label: topic }))]}
            value={filter.topic ?? ALL_TOPICS}
            onChange={(topic) => onChange({ ...filter, topic: topic === ALL_TOPICS ? null : topic })}
          />
        </>
      ) : null}
      <Button label="Show recordings" onPress={onClose} />
      <Button label="Clear filters" variant="secondary" onPress={() => onChange(NO_FILTER)} />
    </Dialog>
  );
}
