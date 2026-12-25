import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { isDensitySeries, isSentimentTimeline, type JobDetails } from '@/api/types';
import { Card } from '@/components/card';
import { ProgressBar } from '@/components/progress-bar';
import { TabScroll } from '@/components/tab-scroll';
import { Text } from '@/components/text';
import { formatDuration, plural } from '@/lib/format';
import { spacing } from '@/theme';

import { fillersPerMinute, pauseStats, speakerStats, topWords } from './analytics';
import { TimeChart } from './time-chart';

interface AnalyticsTabProps {
  details: JobDetails;
  duration: number;
  onSeek: (seconds: number) => void;
}

const signed = (score: number) => `${score > 0 ? '+' : ''}${score.toFixed(2)}`;

export function AnalyticsTab({ details, duration, onSeek }: AnalyticsTabProps) {
  const { transcript, dead_air_timestamps: pauses, filler_timestamps: fillers } = details;
  const speakers = useMemo(() => speakerStats(transcript, duration), [transcript, duration]);
  const words = useMemo(() => topWords(transcript), [transcript]);
  const silence = pauseStats(pauses, duration);
  const density = isDensitySeries(details.density_series) ? details.density_series : null;
  const sentiment = isSentimentTimeline(details.sentiment_timeline) ? details.sentiment_timeline : null;

  return (
    <TabScroll>
      <Card>
        <Text variant="heading">Who spoke</Text>
        {speakers.length === 0 ? <Text color="textMuted">No speech was found in this recording.</Text> : null}
        {speakers.map((speaker) => (
          <View key={speaker.name} style={styles.group}>
            <View style={styles.row}>
              <Text bold style={styles.fill}>
                {speaker.name}
              </Text>
              <Text bold>{speaker.percent}%</Text>
            </View>
            <ProgressBar fraction={speaker.percent / 100} label={`${speaker.name}'s share of the recording`} />
            <Text variant="small" color="textMuted">
              {formatDuration(speaker.seconds)} · {plural(speaker.words, 'word')} · {plural(speaker.turns, 'turn')} ·{' '}
              {speaker.wordsPerMinute} words a minute
            </Text>
          </View>
        ))}
        {details.diarization_notice ? (
          <Text variant="small" color="textMuted">
            {details.diarization_notice}
          </Text>
        ) : null}
      </Card>
      <Card>
        <Text variant="heading">Fillers and pauses</Text>
        <Text>
          {plural(fillers.length, 'filler')} such as &quot;um&quot; and &quot;uh&quot;, or {fillersPerMinute(fillers.length, duration)} a
          minute.
        </Text>
        <Text>
          {plural(silence.count, 'long pause')}, {plural(silence.seconds, 'second')} in total. That is {silence.percent}% of the recording.
        </Text>
      </Card>
      {density?.windows?.length ? (
        <Card>
          <Text variant="heading">Where the most is said</Text>
          <TimeChart
            bars={density.windows.map(({ start, score }) => ({ start, height: score / 100, label: `${Math.round(score)} of 100` }))}
            onSeek={onSeek}
          />
        </Card>
      ) : null}
      {sentiment?.timeline?.length ? (
        <Card>
          <Text variant="heading">Tone</Text>
          <Text variant="small" color="textMuted">
            Taller bars sound more positive.
          </Text>
          <TimeChart
            bars={sentiment.timeline.map(({ start, avg_score: score, label }) => ({
              start,
              height: (score + 1) / 2,
              label,
              color: label === 'positive' ? 'secondary' : label === 'negative' ? 'error' : 'primary',
            }))}
            onSeek={onSeek}
          />
          {sentiment.per_speaker?.map(({ speaker, label, avg_score: score }) => (
            <View key={speaker} style={styles.row}>
              <Text style={styles.fill}>{speaker}</Text>
              <Text bold color={label === 'positive' ? 'secondary' : label === 'negative' ? 'error' : 'text'}>
                {label} ({signed(score)})
              </Text>
            </View>
          ))}
        </Card>
      ) : null}
      {words.length > 0 ? (
        <Card>
          <Text variant="heading">Most used words</Text>
          <Text>{words.map(({ word, count }) => `${word} (${count})`).join(', ')}</Text>
        </Card>
      ) : null}
    </TabScroll>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', gap: spacing.md },
  group: { gap: spacing.xs },
});
