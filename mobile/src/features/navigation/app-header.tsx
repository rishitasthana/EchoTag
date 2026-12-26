import { useRouter } from 'expo-router';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { colors, radius, spacing } from '@/theme';

/** The web app's top bar: the logo, where you are, and the way to your account. */
export function AppHeader({ section }: { section: string }) {
  const router = useRouter();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: top }]}>
      <Image source={require('@/../assets/images/logo-mark.png')} accessible={false} resizeMode="contain" style={styles.logo} />
      <View accessible accessibilityRole="header" accessibilityLabel={`EchoTag, ${section}`} style={styles.fill}>
        <Text variant="heading" accessibilityRole="none">
          Echo
          <Text variant="heading" color="primaryStrong" accessibilityRole="none">
            Tag
          </Text>
        </Text>
        <Text variant="mono" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={1.3} style={styles.caption}>
          Audio intelligence • {section}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Account, tools and settings"
        hitSlop={spacing.sm}
        onPress={() => router.push('/account')}
        style={({ pressed }) => [styles.avatar, { opacity: pressed ? 0.6 : 1 }]}
      >
        <Icon name="account" color={colors.primary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.md,
    paddingBottom: 1,
    backgroundColor: colors.surfaceLowest,
    borderBottomWidth: 1,
    borderColor: colors.outlineSoft,
  },
  logo: { width: 50, height: 32 },
  fill: { flex: 1, minHeight: 60, justifyContent: 'center' },
  caption: { fontSize: 9, lineHeight: 13, letterSpacing: 0.8, textTransform: 'uppercase' },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(214, 186, 255, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
