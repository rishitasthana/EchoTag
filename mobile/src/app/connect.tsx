import { Image, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Text } from '@/components/text';
import { SignInForm } from '@/features/connection/sign-in-form';
import { colors, radius, spacing } from '@/theme';

export default function ConnectScreen() {
  return (
    <Screen>
      <View style={styles.brand}>
        <View style={styles.tile}>
          <Image source={require('@/../assets/images/logo-mark.png')} accessible={false} resizeMode="contain" style={styles.logo} />
        </View>
        <Text variant="title" style={styles.name}>
          Echo
          <Text variant="title" color="primaryStrong" accessibilityRole="none" style={styles.name}>
            Tag
          </Text>
        </Text>
        <Text variant="mono" color="textMuted" style={styles.caption}>
          Audio intelligence platform
        </Text>
      </View>
      <SignInForm />
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: 'center', gap: spacing.xs, paddingTop: spacing.lg },
  tile: {
    width: 84,
    height: 84,
    marginBottom: spacing.sm,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    boxShadow: '0 0 40px rgba(171, 115, 255, 0.35)',
  },
  logo: { width: 64, height: 42 },
  name: { fontSize: 30, lineHeight: 38 },
  caption: { fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' },
});
