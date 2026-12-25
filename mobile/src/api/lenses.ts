/** Lens contents, mirrored from backend/pipeline/lens_schemas.py and the study, meeting and podcast generators. */
import { array, number, object, optional, string, type Infer } from './schema';

export const isStudyItems = object({
  explanation: object({
    simple_summary: string,
    key_takeaways: array(string),
    concept_cards: array(object({ concept: string, simple_explanation: string, start: number })),
    chapter_walkthrough: array(object({ title: string, plain_explanation: string, start: number })),
  }),
  study_notes: object({
    overview: string,
    sections: array(object({ heading: string, time_range: optional(string), bullets: array(string) })),
    key_terms: array(object({ term: string, definition: string })),
  }),
  cue_cards: array(object({ id: string, front: string, back: string, hint: optional(string), start: number })),
  mcq_questions: array(
    object({
      id: string,
      question: string,
      options: array(string),
      correct_index: number,
      explanation: string,
      start: number,
    }),
  ),
  qa_pairs: array(object({ id: string, question: string, answer: string, start: number })),
});
export type StudyItems = Infer<typeof isStudyItems>;

export const isMeetingItems = object({
  decisions: array(object({ id: string, decision: string, speaker: optional(string), start: number })),
  action_items: array(
    object({ id: string, task: string, owner: optional(string), due_date: optional(string), start: optional(number) }),
  ),
  follow_ups: array(object({ id: string, topic: string, details: string, start: number })),
  meeting_minutes: string,
});
export type MeetingItems = Infer<typeof isMeetingItems>;

export const isPodcastItems = object({
  show_notes: string,
  chapter_list_text: string,
  quotable_moments: array(object({ id: string, quote: string, speaker: optional(string), timestamp: number })),
});
export type PodcastItems = Infer<typeof isPodcastItems>;
