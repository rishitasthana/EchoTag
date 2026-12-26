import { makeJobSummary } from '@/test/fixtures';

import { filterJobs, isFiltering, lensOptions, listTopics, listUnfinished, NO_FILTER, topicOptions } from './filter';

const talk = makeJobSummary({ job_id: 'talk', duration: 600, category: 'Podcasts', tags: ['AI', ' '] });
const lecture = makeJobSummary({ job_id: 'lecture', duration: 3000, lens: 'study', tags: ['ai', 'Biology'] });
const jobs = [talk, lecture];

test('no filter shows everything', () => {
  expect(filterJobs(jobs, NO_FILTER)).toEqual(jobs);
  expect(isFiltering(NO_FILTER)).toBe(false);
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

test('counts the recordings behind each pill', () => {
  expect(lensOptions(jobs).map(({ label, count }) => [label, count])).toEqual([['All', 2], ['Overview', 1], ['Study', 1]]);
  expect(topicOptions(jobs).map(({ label, count }) => [label, count])).toEqual([
    ['All topics', 2],
    ['ai', 2],
    ['Biology', 1],
    ['Podcasts', 1],
  ]);
});

test('offers to continue only recordings that were started and not finished', () => {
  const at = (playback_position: number, status = 'done') => makeJobSummary({ duration: 60, playback_position, status });
  expect(listUnfinished([at(3), at(30), at(59), at(30, 'failed')])).toEqual([at(30)]);
});
