import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, radius } from '@/theme';

const BAR_COUNT = 12;
const BLEND = {
  done: ['#ab73ff', '#68d3ff', '#53e076'],
  failed: ['#ff5449', '#c42a2a', '#93000a'],
  working: ['#d6baff', '#c196ff', '#ab73ff'],
} as const;

/** The web app's picture for a recording without one: bars whose heights always come out the same for the same recording. */
export function Waveform({ seed, status }: { seed: string; status: string }) {
  const heights = useMemo(() => barHeights(seed), [seed]);
  const blend = BLEND[status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'working'];
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.box}>
      {heights.map((height, index) => (
        <View
          key={index}
          style={[styles.bar, { height: `${height}%`, backgroundColor: mix(blend, index / (BAR_COUNT - 1)) }]}
        />
      ))}
    </View>
  );
}

/** Same steps as frontend/src/components/WaveformThumb.jsx, so both apps draw the same picture. */
export function barHeights(seed: string): number[] {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) hash = (Math.imul(hash, 31) + seed.charCodeAt(index)) | 0;
  return Array.from({ length: BAR_COUNT }, () => {
    hash = Math.imul(hash ^ (hash >>> 16), 2246822507) >>> 0;
    return 20 + (hash % 75);
  });
}

function mix(blend: readonly [string, string, string], at: number): string {
  const [from, to, fraction] = at < 0.5 ? [blend[0], blend[1], at * 2] : [blend[1], blend[2], at * 2 - 1];
  const channel = (start: number) => {
    const [low, high] = [from, to].map((color) => Number.parseInt(color.slice(start, start + 2), 16));
    return Math.round(low + (high - low) * fraction);
  };
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

const styles = StyleSheet.create({
  box: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    padding: 6,
    backgroundColor: '#1b1724',
    borderWidth: 1,
    borderColor: colors.outlineSoft,
    borderRadius: radius.md,
  },
  bar: { width: '5%', borderRadius: 2, opacity: 0.85 },
});
