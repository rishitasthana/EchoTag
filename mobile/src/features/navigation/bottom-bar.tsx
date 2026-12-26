import { useRouter } from 'expo-router';
import { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { listJobs } from '@/api/jobs';
import { Icon, type IconName } from '@/components/icon';
import { Text } from '@/components/text';
import { useConnection } from '@/features/connection/connection-context';
import { getLastOpened } from '@/features/recording/last-opened';
import { colors, radius } from '@/theme';

import { pickStudioRecording } from './studio-recording';

interface BottomBarProps {
  /** The open tab's route. */
  current: string | undefined;
  onNavigate: (route: string) => void;
}

/** The web app's bottom bar. Studio isn't a tab: it opens a recording, as on the web. */
export function BottomBar({ current, onNavigate }: BottomBarProps) {
  const router = useRouter();
  const { bottom } = useSafeAreaInsets();

  const { credentials } = useConnection();
  const isOpening = useRef(false);

  async function openStudio() {
    if (!credentials || isOpening.current) return;
    isOpening.current = true;
    const last = getLastOpened();
    try {
      const job = pickStudioRecording(await listJobs(credentials), last?.id);
      if (job) router.push({ pathname: '/job/[id]', params: { id: job.job_id, name: job.title || job.filename } });
      else onNavigate('upload');
    } catch {
      // The recording screen and Explore both explain a connection problem and offer another try.
      if (last) router.push({ pathname: '/job/[id]', params: { ...last } });
      else onNavigate('explore');
    } finally {
      isOpening.current = false;
    }
  }

  return (
    <View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: bottom }]}>
      <Tab icon="home" label="Home" isSelected={current === 'index'} onPress={() => onNavigate('index')} />
      <Tab icon="explore" label="Explore" isSelected={current === 'explore'} onPress={() => onNavigate('explore')} />
      <Tab icon="add" label="Upload" isSelected={current === 'upload'} isRaised onPress={() => onNavigate('upload')} />
      <Tab icon="studio" label="Studio" isSelected={false} onPress={openStudio} />
    </View>
  );
}

interface TabProps {
  icon: IconName;
  label: string;
  isSelected: boolean;
  isRaised?: boolean;
  onPress: () => void;
}

function Tab({ icon, label, isSelected, isRaised = false, onPress }: TabProps) {
  const color = isSelected ? 'secondary' : 'textMuted';
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: isSelected }}
      onPress={onPress}
      style={({ pressed }) => [styles.tab, { opacity: pressed ? 0.6 : 1 }]}
    >
      {isRaised ? (
        <View style={styles.raised}>
          <Icon name={icon} size={24} color={colors.surfaceLowest} />
        </View>
      ) : (
        <Icon name={icon} size={24} color={colors[color]} />
      )}
      <Text variant="label" color={color} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceLowest,
    borderTopWidth: 1,
    borderColor: colors.outlineSoft,
  },
  tab: { flex: 1, height: 66, alignItems: 'center', justifyContent: 'flex-end', gap: 3, paddingBottom: 8 },
  raised: {
    width: 44,
    height: 44,
    marginTop: -12,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryStrong,
    experimental_backgroundImage: 'linear-gradient(135deg, #ab73ff, #53e076)',
    boxShadow: '0 0 16px rgba(171, 115, 255, 0.45)',
  },
});
