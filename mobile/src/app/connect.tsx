import { Brand } from '@/components/brand';
import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { SignInForm } from '@/features/connection/sign-in-form';

export default function ConnectScreen() {
  return (
    <Screen>
      <Brand />
      <Text variant="title">Welcome to EchoTag</Text>
      <SignInForm />
    </Screen>
  );
}
