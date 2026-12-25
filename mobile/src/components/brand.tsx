import { Image, StyleSheet, View } from 'react-native';

import { spacing } from '@/theme';

import { Text } from './text';

/** The logo and name, as in the web app's header. */
export function Brand() {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="EchoTag" style={styles.row}>
      <Image source={require('@/../assets/images/logo-mark.png')} resizeMode="contain" style={styles.logo} />
      <Text variant="heading" accessibilityRole="none">
        Echo<Text variant="heading" color="primary" accessibilityRole="none">Tag</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  logo: { width: 57, height: 36 },
});
