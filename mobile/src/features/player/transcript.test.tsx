import { fireEvent, render, screen } from '@testing-library/react-native';

import type { TranscriptRow } from './timeline';
import { Transcript } from './transcript';

const mockScrollToIndex = jest.fn(() => Promise.resolve());
jest.mock('@shopify/flash-list', () => {
  const { useImperativeHandle, createElement } = jest.requireActual<typeof import('react')>('react');
  const { FlatList } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    FlashList: ({ ref, ...props }: { ref: React.Ref<unknown> } & React.ComponentProps<typeof FlatList>) => {
      useImperativeHandle(ref, () => ({ scrollToIndex: mockScrollToIndex }));
      return createElement(FlatList, { ...props, testID: 'list' });
    },
  };
});

const rows: TranscriptRow[] = [
  { type: 'chapter', start: 0, title: 'Opening' },
  { type: 'line', start: 0, text: 'Hello.', index: 0, speaker: 'Asha' },
  { type: 'line', start: 4, text: 'Welcome back.', index: 1, speaker: null },
];
const onSeek = jest.fn();
beforeEach(() => jest.clearAllMocks());

test('follows the audio, stops when the user scrolls, and resumes on request', async () => {
  const { rerender } = await render(<Transcript rows={rows} activeIndex={1} onSeek={onSeek} />);
  expect(mockScrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 1 }));

  await fireEvent(screen.getByTestId('list'), 'scrollBeginDrag');
  mockScrollToIndex.mockClear();
  await rerender(<Transcript rows={rows} activeIndex={2} onSeek={onSeek} />);
  expect(mockScrollToIndex).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText('Back to current line'));
  expect(mockScrollToIndex).toHaveBeenLastCalledWith(expect.objectContaining({ index: 2 }));
  expect(screen.queryByText('Back to current line')).toBeNull();
});

test('tapping a line or heading seeks there', async () => {
  await render(<Transcript rows={rows} activeIndex={1} onSeek={onSeek} />);
  await fireEvent.press(screen.getByText('Welcome back.'));
  expect(onSeek).toHaveBeenLastCalledWith(4);
  await fireEvent.press(screen.getByText('Opening'));
  expect(onSeek).toHaveBeenLastCalledWith(0);
});

test('while editing, tapping a line opens it instead of playing', async () => {
  const onEdit = jest.fn();
  await render(<Transcript rows={rows} activeIndex={1} onSeek={onSeek} onEdit={onEdit} />);
  await fireEvent.press(screen.getByText('Welcome back.'));
  expect(onEdit).toHaveBeenCalledWith(1);
  expect(onSeek).not.toHaveBeenCalled();
});
