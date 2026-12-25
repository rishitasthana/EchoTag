import { DEFAULT_OPTIONS, toServerOptions } from './options';

test('starts with the same settings as the web app', () => {
  expect(toServerOptions(DEFAULT_OPTIONS)).toEqual({
    whisper_model: 'small',
    enable_diarization: true,
    enable_speaker_turns: true,
    enable_neural_diarization: false,
    enable_chaptering: true,
    enable_fillers: true,
    task: 'transcribe',
    output_lens: 'overview',
    generate_lens_now: false,
    custom_terms: [],
  });
});

test('splits up the words to listen for', () => {
  const options = toServerOptions({ ...DEFAULT_OPTIONS, terms: ' EchoTag, , Dr. Rao ', lens: 'study', createLensNow: true });
  expect(options).toMatchObject({ custom_terms: ['EchoTag', 'Dr. Rao'], output_lens: 'study', generate_lens_now: true });
});
