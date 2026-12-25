import { makeJobSummary } from '@/test/fixtures';

import { countActive, filterJobs, listTopics, listUnfinished, NO_FILTER } from './filter';

const talk = makeJobSummary({ job_id: 'talk', duration: 600, category: 'Podcasts', tags: ['AI', ' '] });
const lecture = makeJobSummary({ job_id: 'lecture', duration: 3000, lens: 'study', tags: ['ai', 'Biology'] });
const jobs = [talk, lecture];

test('no filter shows everything', () => {
  expect(filterJobs(jobs, NO_FILTER)).toEqual(jobs);
  expect(countActive(NO_FILTER)).toBe(0);
});

test('filters by lens, length and topic together', () => {
  expect(filterJobs(jobs, { ...NO_FILTER, lens: 'study' })).toEqual([lecture]);
  expect(filterJobs(jobs, { ...NO_FILTER, length: 'short' })).toEqual([talk]);
  expect(filterJobs(jobs, { ...NO_FILTER, topic: 'AI' })).toEqual(jobs);
  expect(filterJobs(jobs, { lens: 'study', length: 'short', topic: 'AI' })).toEqual([]);
});

test('lists each topic once', () => {
  expect(listTopics(jobs)).toEqual(['ai', 'Biology', 'Podcasts']);
});

test('offers to continue only recordings that were started and not finished', () => {
  const at = (playback_position: number, status = 'done') => makeJobSummary({ duration: 60, playback_position, status });
  expect(listUnfinished([at(3), at(30), at(59), at(30, 'failed')])).toEqual([at(30)]);
});
