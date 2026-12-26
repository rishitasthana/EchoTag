import Slider from '@react-native-community/slider';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ErrorMessage } from '@/components/error-message';
import { Icon } from '@/components/icon';
import { Text } from '@/components/text';
import { formatDuration } from '@/lib/format';
import { colors, radius, spacing } from '@/theme';

import { SKIP_SECONDS, type Playback } from './use-player';

export function Controls({ player }: { player: Playback }) {
  /** Set while a finger is on the slider. The audio only moves when the finger lifts. */
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const { isReady, isPlaying, isBuffering, error, duration, rate } = player;
  const position = dragPosition ?? player.position;
  const isLoading = !isReady && !error;

  return (
    <View style={styles.container}>
      {error ? <ErrorMessage message={`This recording couldn't be played. (${error})`} /> : null}
      <View style={styles.row}>
        <Text variant="mono" color="secondary" style={styles.time}>
          {formatDuration(position)}
        </Text>
        <Slider
          accessibilityLabel="Position"
          accessibilityValue={{ text: `${formatDuration(position)} of ${formatDuration(duration)}` }}
          style={styles.slider}
          minimumValue={0}
          maximumValue={duration > 0 ? duration : 1}
          value={position}
          disabled={!isReady}
          onSlidingStart={setDragPosition}
          onValueChange={(value) => setDragPosition((current) => (current === null ? null : value))}
          onSlidingComplete={(value) => {
            setDragPosition(null);
            void player.seekTo(value);
          }}
          minimumTrackTintColor={colors.secondary}
          maximumTrackTintColor={colors.outline}
          thumbTintColor={colors.secondary}
        />
        <Text variant="mono" color="textMuted" style={[styles.time, styles.end]}>
          {formatDuration(duration)}
        </Text>
      </View>
      <View style={styles.buttons}>
        {/* Balances the speed button so Play stays in the middle. */}
        <View style={styles.button} />
        <TextButton
          label={`−${SKIP_SECONDS}s`}
          description={`Back ${SKIP_SECONDS} seconds`}
          disabled={!isReady}
          onPress={() => void player.skip(-SKIP_SECONDS)}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
          accessibilityState={{ disabled: !isReady, busy: isLoading || isBuffering }}
          disabled={!isReady}
          onPress={() => void player.togglePlay()}
          style={({ pressed }) => [styles.play, { opacity: error ? 0.4 : pressed ? 0.8 : 1 }]}
        >
          {isLoading || isBuffering ? (
            <ActivityIndicator color={colors.onSecondary} />
          ) : (
            <Icon name={isPlaying ? 'pause' : 'play'} size={30} color={colors.onSecondary} />
          )}
        </Pressable>
        <TextButton
          label={`+${SKIP_SECONDS}s`}
          description={`Forward ${SKIP_SECONDS} seconds`}
          disabled={!isReady}
          onPress={() => void player.skip(SKIP_SECONDS)}
        />
        <TextButton
          label={`${rate}×`}
          description={`Playback speed, ${rate} times. Changes to the next speed.`}
          disabled={!isReady}
          onPress={player.nextRate}
          isChip
        />
      </View>
    </View>
  );
}

interface TextButtonProps {
  label: string;
  description: string;
  disabled: boolean;
  isChip?: boolean;
  onPress: () => void;
}

function TextButton({ label, description, disabled, isChip = false, onPress }: TextButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={description}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <View style={isChip && styles.chip}>
        <Text variant="small" bold color={isChip ? 'primary' : 'text'} maxFontSizeMultiplier={1.4}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderColor: colors.outlineSoft,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  slider: { flex: 1, height: 44 },
  time: { minWidth: 44, fontVariant: ['tabular-nums'] },
  end: { textAlign: 'right' },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: { width: 60, height: 52, alignItems: 'center', justifyContent: 'center' },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
  },
  play: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.secondary,
    boxShadow: '0 0 20px rgba(83, 224, 118, 0.35)',
  },
});
