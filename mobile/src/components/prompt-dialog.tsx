import { useState } from 'react';

import { useAction } from '@/hooks/use-action';

import { Button } from './button';
import { Dialog } from './dialog';
import { ErrorMessage } from './error-message';
import { TextField } from './text-field';

interface PromptDialogProps {
  title: string;
  label: string;
  initialValue: string;
  multiline?: boolean;
  /** Closes the dialog when it succeeds. An error stays on screen with the text, so nothing typed is lost. */
  onSave: (value: string) => Promise<void>;
  onClose: () => void;
}

/** Asks for one piece of text. Render it only while it's open, so it always starts from `initialValue`. */
export function PromptDialog({ title, label, initialValue, multiline, onSave, onClose }: PromptDialogProps) {
  const [value, setValue] = useState(initialValue);
  const { isBusy, error, run } = useAction();
  const trimmed = value.trim();

  async function save() {
    if (await run(() => onSave(trimmed))) onClose();
  }

  return (
    <Dialog isOpen title={title} onClose={onClose}>
      <TextField label={label} value={value} onChangeText={setValue} multiline={multiline} autoFocus />
      <ErrorMessage message={error} />
      <Button label="Save" onPress={save} loading={isBusy} disabled={trimmed === '' || trimmed === initialValue} />
      <Button label="Cancel" variant="secondary" onPress={onClose} disabled={isBusy} />
    </Dialog>
  );
}
