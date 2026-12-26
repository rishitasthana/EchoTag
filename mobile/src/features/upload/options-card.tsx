import { useState } from 'react';

import { LENSES } from '@/api/recording';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { SwitchRow } from '@/components/switch-row';
import { Text } from '@/components/text';
import { TextField } from '@/components/text-field';

import { MODELS, type ProcessingOptions } from './options';

interface OptionsCardProps {
  options: ProcessingOptions;
  onChange: (options: ProcessingOptions) => void;
}

/** How the server should process a recording. Closed at first, because the usual settings suit most recordings. */
export function OptionsCard({ options, onChange }: OptionsCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const set = (change: Partial<ProcessingOptions>) => onChange({ ...options, ...change });

  if (!isOpen) return <Button icon="settings" label="Processing options" variant="secondary" onPress={() => setIsOpen(true)} />;

  return (
    <Card icon="settings" title="Processing options">
      <Text bold>Transcription</Text>
      <Choices label="Transcription" options={MODELS} value={options.model} onChange={(model) => set({ model })} />
      <Text variant="small" color="textMuted">
        More accurate takes longer, sometimes much longer.
      </Text>
      <Text bold>Lens</Text>
      <Choices label="Lens" options={LENSES} value={options.lens} onChange={(lens) => set({ lens })} />
      {options.lens !== 'overview' ? (
        <SwitchRow
          label="Create it right away"
          description="Otherwise you can create it later from the recording."
          value={options.createLensNow}
          onChange={(createLensNow) => set({ createLensNow })}
        />
      ) : null}
      <SwitchRow
        label="Translate to English"
        value={options.translateToEnglish}
        onChange={(translateToEnglish) => set({ translateToEnglish })}
      />
      <SwitchRow label="Tell speakers apart" value={options.speakers} onChange={(speakers) => set({ speakers })} />
      <SwitchRow
        label="Tell speakers apart by voice"
        description="More exact and slower. Needs extra setup on the server."
        value={options.voiceBasedSpeakers}
        onChange={(voiceBasedSpeakers) => set({ voiceBasedSpeakers })}
      />
      <SwitchRow label="Split into chapters" value={options.chapters} onChange={(chapters) => set({ chapters })} />
      <SwitchRow label="Count filler words" value={options.fillers} onChange={(fillers) => set({ fillers })} />
      <TextField
        label="Names and special words"
        hint="Separate them with commas. Words in your vocabulary are always included."
        value={options.terms}
        onChangeText={(terms) => set({ terms })}
        autoCorrect={false}
      />
      <Button label="Hide options" variant="secondary" onPress={() => setIsOpen(false)} />
    </Card>
  );
}
