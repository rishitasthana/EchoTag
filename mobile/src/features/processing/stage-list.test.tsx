import { render, screen } from '@testing-library/react-native';

import { StageList } from './stage-list';

test('shows how far the transcription has got', async () => {
  await render(<StageList status="transcribing" progress={0.426} />);
  expect(screen.getByText('Transcribing 43%')).toBeTruthy();
});

test('shows no percentage before the server reports one', async () => {
  await render(<StageList status="transcribing" progress={null} />);
  expect(screen.getByText('Transcribing')).toBeTruthy();
});
