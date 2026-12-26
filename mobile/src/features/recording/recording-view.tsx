import { useRouter } from 'expo-router';
import { VideoView } from 'expo-video';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ApiCredentials } from '@/api/client';
import { mediaSource } from '@/api/jobs';
import { thumbnailSource } from '@/api/recording';
import type { Chapter, JobDetails } from '@/api/types';
import { Badge } from '@/components/badge';
import { Choices } from '@/components/choices';
import { IconButton } from '@/components/icon-button';
import { Text } from '@/components/text';
import { Waveform } from '@/components/waveform';
import { JobMenu } from '@/features/library/job-menu';
import { Chapters } from '@/features/player/chapters';
import { Controls } from '@/features/player/controls';
import { findActiveIndex } from '@/features/player/timeline';
import { usePlayback, usePlayer, type Playback } from '@/features/player/use-player';
import { useSavedPosition } from '@/features/player/use-saved-position';
import { useVideoEngine } from '@/features/player/use-video-engine';
import { formatDuration, plural } from '@/lib/format';
import { spacing, colors } from '@/theme';

import { AnalyticsTab } from './analytics-tab';
import { AskTab } from './ask-tab';
import { ChapterDialog } from './chapter-dialog';
import { ClipDialog } from './clip-dialog';
import { setLastOpened } from './last-opened';
import { OverviewTab } from './overview-tab';
import { ShareTab } from './share-tab';
import { listSpeakers } from './speakers';
import { TranscriptTab } from './transcript-tab';
import { useRecording, type Recording } from './use-recording';

const TABS = [
  { value: 'overview', label: 'Overview', icon: 'overview' },
  { value: 'transcript', label: 'Transcript', icon: 'summary' },
  { value: 'chapters', label: 'Chapters', icon: 'chapters' },
  { value: 'ask', label: 'Ask', icon: 'search' },
  { value: 'analytics', label: 'Analytics', icon: 'analytics' },
  { value: 'share', label: 'Share', icon: 'share' },
] as const;
export type Tab = (typeof TABS)[number]['value'];

export function toTab(value: string | undefined): Tab {
  return TABS.find((tab) => tab.value === value)?.value ?? 'overview';
}

const DEFAULT_CLIP_SECONDS = 60;
/** The web app doesn't resume from the first or last few seconds either. */
const MIN_RESUME_SECONDS = 5;
const RESUME_END_MARGIN_SECONDS = 2;

interface RecordingViewProps {
  credentials: ApiCredentials;
  jobId: string;
  fallbackTitle: string;
  details: JobDetails;
  initialView: Tab;
  /** Where to begin, when the user came from a search result. Otherwise it continues where they stopped. */
  startAt: number | null;
}

export function RecordingView({ credentials, jobId, fallbackTitle, details, initialView, startAt }: RecordingViewProps) {
  const recording = useRecording(credentials, jobId, fallbackTitle, details);
  const options = { knownDuration: details.duration ?? 0, startAt: startAt ?? resumePosition(details) };
  const props = { recording, initialView, options };
  return details.media_type === 'video' ? <VideoRecording {...props} /> : <AudioRecording {...props} />;
}

function resumePosition({ playback_position: position, duration }: JobDetails): number {
  const isFinished = duration !== null && duration > 0 && position >= duration - RESUME_END_MARGIN_SECONDS;
  return position > MIN_RESUME_SECONDS && !isFinished ? position : 0;
}

interface MediaProps {
  recording: Recording;
  initialView: Tab;
  options: { knownDuration: number; startAt: number };
}

function AudioRecording({ recording, initialView, options }: MediaProps) {
  const player = usePlayer(mediaSource(recording.credentials, recording.jobId), options);
  return <RecordingTabs recording={recording} initialView={initialView} player={player} />;
}

function VideoRecording({ recording, initialView, options }: MediaProps) {
  const { engine, player } = useVideoEngine(mediaSource(recording.credentials, recording.jobId));
  const playback = usePlayback(engine, options);
  return (
    <RecordingTabs
      recording={recording}
      initialView={initialView}
      player={playback}
      video={<VideoView player={player} nativeControls={false} contentFit="contain" style={styles.video} />}
    />
  );
}

interface RecordingTabsProps {
  recording: Recording;
  initialView: Tab;
  player: Playback;
  video?: ReactNode;
}

function RecordingTabs({ recording, initialView, player, video }: RecordingTabsProps) {
  const { credentials, jobId, title, details, update, isOwner } = recording;
  const { seekTo, position, duration } = player;
  const router = useRouter();
  const [view, setView] = useState(initialView);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuChapter, setMenuChapter] = useState<Chapter | null>(null);
  const [clip, setClip] = useState<{ start: number; end: number } | null>(null);
  useSavedPosition(credentials, jobId, player);
  useEffect(() => setLastOpened({ id: jobId, name: title }), [jobId, title]);

  const chapters = useMemo(() => [...details.chapters].sort((a, b) => a.start - b.start), [details.chapters]);
  const speakerCount = useMemo(() => listSpeakers(details.transcript).length, [details.transcript]);
  const isVideo = details.media_type === 'video';
  const { baseUrl, apiKey } = credentials;
  const thumbnailFor = useCallback(
    ({ chapter_id: id }: Chapter) => (isVideo && id ? thumbnailSource({ baseUrl, apiKey }, jobId, id) : null),
    [isVideo, baseUrl, apiKey, jobId],
  );

  return (
    <SafeAreaView edges={['bottom']} style={[styles.fill, { backgroundColor: colors.surface }]}>
      <View style={[styles.fill, { backgroundColor: colors.background }]}>
        {video}
        <View style={styles.header}>
          <View style={styles.titleRow}>
            {isVideo ? null : (
              <View style={styles.cover}>
                <Waveform seed={jobId} status="done" />
              </View>
            )}
            <View style={styles.about}>
              <View style={styles.badges}>
                <Badge icon={isVideo ? 'video' : 'audio'} label={isVideo ? 'Video' : 'Audio'} tone="primary" />
                {details.language ? <Badge label={details.language.toUpperCase()} /> : null}
                {isOwner ? null : <Badge label="Shared with you" />}
              </View>
              <Text variant="heading" numberOfLines={2}>
                {title}
              </Text>
              <Text variant="mono" color="secondary">
                {formatDuration(duration)} • {plural(speakerCount, 'speaker')} • {plural(chapters.length, 'chapter')}
              </Text>
            </View>
            {isOwner ? <IconButton icon="menu" label="Recording options" onPress={() => setIsMenuOpen(true)} /> : null}
          </View>
          <Choices label="Parts of this recording" role="tab" tone="light" options={TABS} value={view} onChange={setView} />
        </View>
        <View style={styles.fill}>
          {view === 'overview' ? <OverviewTab recording={recording} onSeek={seekTo} /> : null}
          {view === 'transcript' ? (
            <TranscriptTab recording={recording} chapters={chapters} position={position} onSeek={seekTo} />
          ) : null}
          {view === 'chapters' ? (
            <Chapters
              chapters={chapters}
              activeIndex={findActiveIndex(chapters, position)}
              onSeek={seekTo}
              onMenu={setMenuChapter}
              thumbnailFor={thumbnailFor}
            />
          ) : null}
          {view === 'ask' ? <AskTab recording={recording} onSeek={seekTo} /> : null}
          {view === 'analytics' ? <AnalyticsTab details={details} duration={duration} onSeek={seekTo} /> : null}
          {view === 'share' ? (
            <ShareTab
              recording={recording}
              position={position}
              onClip={() => setClip({ start: position, end: Math.min(position + DEFAULT_CLIP_SECONDS, duration) })}
            />
          ) : null}
        </View>
      </View>
      <Controls player={player} />

      {isMenuOpen ? (
        <JobMenu
          credentials={credentials}
          job={{ job_id: jobId, title, status: details.status }}
          onClose={() => setIsMenuOpen(false)}
          onRenamed={(renamed) => update({ title: renamed })}
          onDeleted={() => {
            setLastOpened(null);
            router.back();
          }}
        />
      ) : null}
      {menuChapter ? (
        <ChapterDialog
          recording={recording}
          chapter={menuChapter}
          isLast={menuChapter === chapters.at(-1)}
          onClip={() => {
            setClip({ start: menuChapter.start, end: menuChapter.end });
            setMenuChapter(null);
          }}
          onClose={() => setMenuChapter(null)}
        />
      ) : null}
      {clip ? <ClipDialog recording={recording} {...clip} onClose={() => setClip(null)} /> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: spacing.md, paddingTop: 12, paddingBottom: 12, gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cover: { width: 76, height: 76 },
  about: { flex: 1, gap: spacing.xs },
  badges: { flexDirection: 'row', gap: 6 },
  video: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
});
