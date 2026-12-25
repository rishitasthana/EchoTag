import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ApiCredentials } from '@/api/client';
import { mediaSource } from '@/api/jobs';
import type { Playlist, PlaylistClip } from '@/api/library';
import { ListRow } from '@/components/list-row';
import { SwitchRow } from '@/components/switch-row';
import { TabScroll } from '@/components/tab-scroll';
import { Text } from '@/components/text';
import { Controls } from '@/features/player/controls';
import { usePlayer } from '@/features/player/use-player';
import { formatDuration } from '@/lib/format';
import { spacing, useTheme } from '@/theme';

/** The player reports its position four times a second, so a clip can end between two reports. */
const END_MARGIN_SECONDS = 0.25;

export function PlaylistPlayer({ credentials, playlist }: { credentials: ApiCredentials; playlist: Playlist }) {
  const { colors } = useTheme();
  const { clips } = playlist;
  const [index, setIndex] = useState<number | null>(null);
  const [continues, setContinues] = useState(true);
  const clip = index === null ? undefined : clips[index];

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.surface }]}>
      <View style={[styles.fill, { backgroundColor: colors.background }]}>
        <TabScroll>
          <Text variant="title">{playlist.title}</Text>
          <SwitchRow label="Play the next clip automatically" value={continues} onChange={setContinues} />
          {clips.length === 0 ? <Text color="textMuted">Nothing in your recordings matches this topic.</Text> : null}
          {clips.map((item, position) => (
            <ListRow
              key={position}
              label={`${position === index ? 'Playing · ' : ''}${formatDuration(item.start)} to ${formatDuration(item.end)}`}
              title={item.chapter_title ?? item.recording_title}
              description={item.recording_title}
              onPress={() => setIndex(position)}
            />
          ))}
        </TabScroll>
      </View>
      {clip && index !== null ? (
        <ClipPlayer
          // A new clip gets a new player, even when it's from the same recording.
          key={index}
          credentials={credentials}
          clip={clip}
          onEnd={() => {
            if (continues && index + 1 < clips.length) setIndex(index + 1);
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

interface ClipPlayerProps {
  credentials: ApiCredentials;
  clip: PlaylistClip;
  onEnd: () => void;
}

export function ClipPlayer({ credentials, clip, onEnd }: ClipPlayerProps) {
  const player = usePlayer(mediaSource(credentials, clip.job_id), { startAt: clip.start, autoPlay: true });
  const hasEnded = useRef(false);
  const isAtEnd = player.isPlaying && player.position >= clip.end - END_MARGIN_SECONDS;

  const end = useEffectEvent(() => {
    player.pause();
    onEnd();
  });
  useEffect(() => {
    // Only once, so the user can keep listening past the end of the clip.
    if (!isAtEnd || hasEnded.current) return;
    hasEnded.current = true;
    end();
  }, [isAtEnd]);

  return <Controls player={player} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1, gap: spacing.xs },
});
