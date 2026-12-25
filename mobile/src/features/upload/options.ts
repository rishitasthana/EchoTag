import type { Lens } from '@/api/recording';

/** The same three models as the web app. */
export const MODELS = [
  { value: 'base', label: 'Fast' },
  { value: 'small', label: 'Balanced' },
  { value: 'large-v3', label: 'Most accurate' },
] as const;

export interface ProcessingOptions {
  model: (typeof MODELS)[number]['value'];
  lens: Lens;
  createLensNow: boolean;
  translateToEnglish: boolean;
  speakers: boolean;
  voiceBasedSpeakers: boolean;
  chapters: boolean;
  fillers: boolean;
  /** Words to listen for, separated by commas. */
  terms: string;
}

/** What the web app starts with. */
export const DEFAULT_OPTIONS: ProcessingOptions = {
  model: 'small',
  lens: 'overview',
  createLensNow: false,
  translateToEnglish: false,
  speakers: true,
  voiceBasedSpeakers: false,
  chapters: true,
  fillers: true,
  terms: '',
};

/** The names the server uses: PipelineOptions in backend/app/api/v1/schemas.py. */
export function toServerOptions(options: ProcessingOptions) {
  return {
    whisper_model: options.model,
    enable_diarization: options.speakers,
    enable_speaker_turns: options.speakers,
    enable_neural_diarization: options.voiceBasedSpeakers,
    enable_chaptering: options.chapters,
    enable_fillers: options.fillers,
    task: options.translateToEnglish ? 'translate' : 'transcribe',
    output_lens: options.lens,
    generate_lens_now: options.createLensNow && options.lens !== 'overview',
    custom_terms: options.terms
      .split(',')
      .map((term) => term.trim())
      .filter(Boolean),
  };
}
export type ServerOptions = ReturnType<typeof toServerOptions>;
