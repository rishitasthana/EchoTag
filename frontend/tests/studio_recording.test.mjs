import assert from 'node:assert/strict'
import test from 'node:test'
import { pickStudioRecording } from '../src/utils/studioRecording.js'

const jobs = [
  { job_id: 'failed', status: 'failed' },
  { job_id: 'running', status: 'transcribing' },
  { job_id: 'new', status: 'done' },
  { job_id: 'old', status: 'done' },
]

test('Studio opens the last recording, also while it is processing', () => {
  assert.equal(pickStudioRecording(jobs, 'old'), 'old')
  assert.equal(pickStudioRecording(jobs, 'running'), 'running')
})

test('Studio opens the newest finished recording when the last one is missing, deleted or failed', () => {
  for (const last of [null, 'deleted', 'failed']) assert.equal(pickStudioRecording(jobs, last), 'new')
})

test('Studio falls back to a recording in progress, then to nothing', () => {
  assert.equal(pickStudioRecording(jobs.slice(0, 2), null), 'running')
  assert.equal(pickStudioRecording(jobs.slice(0, 1), 'failed'), null)
  assert.equal(pickStudioRecording([], null), null)
})
