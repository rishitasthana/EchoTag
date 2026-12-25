import { Text } from './text';

export function ErrorMessage({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Text variant="small" color="error" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {message}
    </Text>
  );
}
