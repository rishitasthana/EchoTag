import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { listJobs } from '@/api/jobs';
import { setLastOpened } from '@/features/recording/last-opened';

import { BottomBar } from './bottom-bar';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/features/connection/connection-context', () => ({
  useConnection: () => ({ credentials: { baseUrl: 'http://server', apiKey: 'key' } }),
}));
jest.mock('@/api/jobs', () => ({ listJobs: jest.fn() }));

const mockListJobs = jest.mocked(listJobs);
const job = (job_id: string, status: string) => ({ job_id, status, title: job_id, filename: `${job_id}.mp3` });
const respond = (...jobs: ReturnType<typeof job>[]) => mockListJobs.mockResolvedValue(jobs as Awaited<ReturnType<typeof listJobs>>);
const onNavigate = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  setLastOpened(null);
});

async function pressStudio() {
  await render(<BottomBar current="explore" onNavigate={onNavigate} />);
  await fireEvent.press(screen.getByLabelText('Studio'));
}

const opened = (id: string) => expect(mockPush).toHaveBeenCalledWith({ pathname: '/job/[id]', params: { id, name: id } });

test('opens the newest finished recording when none was opened yet', async () => {
  respond(job('failed', 'failed'), job('running', 'transcribing'), job('new', 'done'), job('old', 'done'));
  await pressStudio();
  await waitFor(() => opened('new'));
});

test('opens the last recording, but not one that was deleted', async () => {
  respond(job('new', 'done'), job('old', 'done'));
  setLastOpened({ id: 'old', name: 'old' });
  await pressStudio();
  await waitFor(() => opened('old'));
  mockPush.mockClear();
  setLastOpened({ id: 'deleted', name: 'deleted' });
  await fireEvent.press(screen.getByLabelText('Studio'));
  await waitFor(() => opened('new'));
});

test('goes to Upload without recordings, and to Explore when the server is unreachable', async () => {
  respond();
  await pressStudio();
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('upload'));
  mockListJobs.mockRejectedValue(new Error('offline'));
  await fireEvent.press(screen.getByLabelText('Studio'));
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('explore'));
});
