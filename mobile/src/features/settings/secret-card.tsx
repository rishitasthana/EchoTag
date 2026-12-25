import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { CopyButton } from '@/components/copy-button';
import { Text } from '@/components/text';

/** For keys and secrets that the server only shows once. */
export function SecretCard({ title, secret, onDone }: { title: string; secret: string; onDone: () => void }) {
  return (
    <Card>
      <Text variant="heading" accessibilityLiveRegion="polite">
        {title}
      </Text>
      <Text selectable>{secret}</Text>
      <Text variant="small" color="textMuted">
        Copy it now and keep it somewhere safe. It can&apos;t be shown again.
      </Text>
      <CopyButton text={secret} />
      <Button label="I've saved it" variant="secondary" onPress={onDone} />
    </Card>
  );
}
