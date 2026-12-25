import Slider from '@react-native-community/slider';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ErrorMessage } from '@/components/error-message';
import { Text } from '@/components/text';
import { formatDuration } from '@/lib/format';
import { spacing, useTheme } from '@/theme';

import { SKIP_SECONDS, type usePlayer } from './use-player';

export function Controls({ player }: { player: ReturnType<typeof usePlayer> }) {
  const { colors } = useTheme();
  /** Set while a finger is on the slider. The audio only moves when the finger lifts. */
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  const { isReady, isPlaying, isBuffering, error, duration, rate } = player;
  const position = dragPosition ?? player.position;
  const isLoading = !isReady && !error;

  return (
    <View style={[styles.container, { borderColor: colors.outlineSoft, backgroundColor: colors.surface }]}>
      {error ? <ErrorMessage message={`This recording couldn't be played. (${error})`} /> : null}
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
        minimumTrackTintColor={colors.primary}
        maximumTrackTintColor={colors.outline}
        thumbTintColor={colors.primary}
      />
      <View style={styles.times}>
        <Text variant="small" color="textMuted" style={styles.time}>
          {formatDuration(position)}
        </Text>
        <Text variant="small" color="textMuted" style={styles.time}>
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
          style={({ pressed }) => [
            styles.play,
            { backgroundColor: colors.primary, opacity: error ? 0.4 : pressed ? 0.8 : 1 },
          ]}
        >
          {isLoading || isBuffering ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <SymbolView
              name={isPlaying ? { ios: 'pause.fill', android: 'pause' } : { ios: 'play.fill', android: 'play_arrow' }}
              size={30}
              tintColor={colors.onPrimary}
            />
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
        />
      </View>
    </View>
  );
}

interface TextButtonProps {
  label: string;
  description: string;
  disabled: boolean;
  onPress: () => void;
}

function TextButton({ label, description, disabled, onPress }: TextButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={description}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <Text style={styles.buttonLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { borderTopWidth: 1, paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm },
  slider: { height: 44 },
  times: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { fontVariant: ['tabular-nums'] },
  buttons: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  button: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  buttonLabel: { fontWeight: '700' },
  play: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
});
