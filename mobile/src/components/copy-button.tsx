import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';

import { Button } from './button';

export function CopyButton({ label = 'Copy', text }: { label?: string; text: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <Button
      icon={copied === text ? 'check' : 'copy'}
      label={copied === text ? 'Copied' : label}
      variant="secondary"
      onPress={() => {
        Clipboard.setStringAsync(text)
          .then(() => setCopied(text))
          .catch(() => {});
      }}
    />
  );
}
