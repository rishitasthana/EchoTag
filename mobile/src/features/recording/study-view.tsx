import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { StudyItems } from '@/api/lenses';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Choices } from '@/components/choices';
import { CopyButton } from '@/components/copy-button';
import { Text } from '@/components/text';
import { spacing } from '@/theme';

import { Quiz } from './quiz';
import { TimedText } from './timed-text';

const PARTS = [
  { value: 'explain', label: 'Explain' },
  { value: 'notes', label: 'Notes' },
  { value: 'cards', label: 'Cards' },
  { value: 'quiz', label: 'Quiz' },
  { value: 'questions', label: 'Q&A' },
] as const;

interface StudyProps {
  items: StudyItems;
  onSeek: (seconds: number) => void;
}

export function StudyView({ items, onSeek }: StudyProps) {
  const [part, setPart] = useState<(typeof PARTS)[number]['value']>('explain');
  return (
    <>
      <Choices label="Study material" role="tab" options={PARTS} value={part} onChange={setPart} />
      {part === 'explain' ? <Explanation items={items} onSeek={onSeek} /> : null}
      {part === 'notes' ? <Notes items={items} /> : null}
      {part === 'cards' ? <Flashcards items={items} onSeek={onSeek} /> : null}
      {part === 'quiz' ? <Quiz questions={items.mcq_questions} onSeek={onSeek} /> : null}
      {part === 'questions' ? (
        <Card>
          {items.qa_pairs.map((pair) => (
            <TimedText key={pair.id} start={pair.start} title={pair.question} detail={pair.answer} onSeek={onSeek} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

function Explanation({ items: { explanation }, onSeek }: StudyProps) {
  return (
    <>
      <Card>
        <Text variant="heading">In simple words</Text>
        <Text selectable>{explanation.simple_summary}</Text>
      </Card>
      {explanation.key_takeaways.length > 0 ? (
        <Card>
          <Text variant="heading">Key points</Text>
          {explanation.key_takeaways.map((point, index) => (
            <Text key={index} selectable>{`• ${point}`}</Text>
          ))}
        </Card>
      ) : null}
      {explanation.concept_cards.length > 0 ? (
        <Card>
          <Text variant="heading">Concepts</Text>
          {explanation.concept_cards.map((card, index) => (
            <TimedText key={index} start={card.start} title={card.concept} detail={card.simple_explanation} onSeek={onSeek} />
          ))}
        </Card>
      ) : null}
      {explanation.chapter_walkthrough.length > 0 ? (
        <Card>
          <Text variant="heading">Chapter by chapter</Text>
          {explanation.chapter_walkthrough.map((step, index) => (
            <TimedText key={index} start={step.start} title={step.title} detail={step.plain_explanation} onSeek={onSeek} />
          ))}
        </Card>
      ) : null}
    </>
  );
}

function Notes({ items: { study_notes: notes } }: { items: StudyItems }) {
  const text = [
    notes.overview,
    ...notes.sections.map((section) => [section.heading, ...section.bullets.map((bullet) => `• ${bullet}`)].join('\n')),
    ...(notes.key_terms.length > 0
      ? [['Key terms', ...notes.key_terms.map(({ term, definition }) => `${term}: ${definition}`)].join('\n')]
      : []),
  ].join('\n\n');
  return (
    <Card>
      <Text selectable>{notes.overview}</Text>
      {notes.sections.map((section, index) => (
        <View key={index} style={styles.group}>
          <Text variant="heading">{section.heading}</Text>
          {section.time_range ? (
            <Text variant="small" color="textMuted">
              {section.time_range}
            </Text>
          ) : null}
          {section.bullets.map((bullet, line) => (
            <Text key={line} selectable>{`• ${bullet}`}</Text>
          ))}
        </View>
      ))}
      {notes.key_terms.length > 0 ? <Text variant="heading">Key terms</Text> : null}
      {notes.key_terms.map(({ term, definition }, index) => (
        <View key={index}>
          <Text bold>{term}</Text>
          <Text color="textMuted">{definition}</Text>
        </View>
      ))}
      <CopyButton label="Copy notes" text={text} />
    </Card>
  );
}

function Flashcards({ items: { cue_cards: cards }, onSeek }: StudyProps) {
  const [index, setIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const card = cards[index];
  if (!card) return <Text color="textMuted">No cards were made for this recording.</Text>;

  function move(step: number) {
    setIndex((index + step + cards.length) % cards.length);
    setIsFlipped(false);
  }

  return (
    <Card>
      <Text variant="small" color="textMuted">
        Card {index + 1} of {cards.length}
      </Text>
      <Text variant="heading" accessibilityLiveRegion="polite">
        {isFlipped ? card.back : card.front}
      </Text>
      {!isFlipped && card.hint ? <Text color="textMuted">Hint: {card.hint}</Text> : null}
      <Button label={isFlipped ? 'Show the question' : 'Show the answer'} onPress={() => setIsFlipped(!isFlipped)} />
      <Button label="Next card" variant="secondary" onPress={() => move(1)} />
      <Button label="Previous card" variant="secondary" onPress={() => move(-1)} />
      <Button label="Listen to this part" variant="secondary" onPress={() => onSeek(card.start)} />
    </Card>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.xs },
});
