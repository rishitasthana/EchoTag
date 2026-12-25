import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import type { StudyItems } from '@/api/lenses';
import { Button } from '@/components/button';
import { Card } from '@/components/card';
import { Text } from '@/components/text';
import { plural } from '@/lib/format';
import { radius, spacing, useTheme } from '@/theme';

import { TimedText } from './timed-text';

interface QuizProps {
  questions: StudyItems['mcq_questions'];
  onSeek: (seconds: number) => void;
}

export function Quiz({ questions, onSeek }: QuizProps) {
  const { colors } = useTheme();
  /** The option picked for each question, by its place in the list. */
  const [picked, setPicked] = useState<Record<number, number>>({});
  const answered = Object.keys(picked).length;
  const correct = questions.filter((question, index) => picked[index] === question.correct_index).length;

  if (questions.length === 0) return <Text color="textMuted">No quiz was made for this recording.</Text>;

  return (
    <>
      <Text bold accessibilityLiveRegion="polite">
        {answered === 0 ? plural(questions.length, 'question') : `${correct} of ${answered} correct`}
      </Text>
      {questions.map((question, index) => {
        const answer = picked[index];
        const isAnswered = answer !== undefined;
        return (
          <Card key={question.id}>
            <Text bold>{`${index + 1}. ${question.question}`}</Text>
            {question.options.map((option, optionIndex) => {
              const isCorrect = isAnswered && optionIndex === question.correct_index;
              const isWrong = isAnswered && optionIndex === answer && !isCorrect;
              // A word as well as a color, for people who can't tell the colors apart.
              const verdict = isCorrect ? 'Correct: ' : isWrong ? 'Your answer: ' : '';
              return (
                <Pressable
                  key={optionIndex}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isAnswered, selected: optionIndex === answer }}
                  disabled={isAnswered}
                  onPress={() => setPicked({ ...picked, [index]: optionIndex })}
                  style={({ pressed }) => [
                    styles.option,
                    { borderColor: isCorrect ? colors.secondary : isWrong ? colors.error : colors.outlineSoft },
                    pressed && { backgroundColor: colors.surfaceHigh },
                  ]}
                >
                  <Text color={isCorrect ? 'secondary' : isWrong ? 'error' : 'text'}>{`${verdict}${option}`}</Text>
                </Pressable>
              );
            })}
            {isAnswered ? <TimedText start={question.start} title={question.explanation} onSeek={onSeek} /> : null}
          </Card>
        );
      })}
      {answered > 0 ? <Button label="Start again" variant="secondary" onPress={() => setPicked({})} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  option: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, padding: spacing.md, justifyContent: 'center' },
});
