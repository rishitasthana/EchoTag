/** Complete server answers for tests, so each test only spells out what it's about. */
import type { JobDetails, JobSummary } from '@/api/types';

export function makeJobSummary(overrides: Partial<JobSummary> = {}): JobSummary {
  return {
    job_id: 'j1',
    filename: 'talk.mp3',
    title: 'Talk',
    summary: null,
    media_type: 'audio',
    language: null,
    error: null,
    category: null,
    tags: [],
    lens: 'overview',
    playback_position: 0,
    status: 'done',
    duration: 60,
    chapters_count: 2,
    upload_time: null,
    ...overrides,
  };
}

export function makeJobDetails(overrides: Partial<JobDetails> = {}): JobDetails {
  return {
    job_id: 'j1',
    filename: 'talk.mp3',
    title: null,
    summary: null,
    duration: null,
    status: 'done',
    error: null,
    failed_stage: null,
    media_type: 'audio',
    language: null,
    diarization_notice: null,
    playback_position: 0,
    share_token: null,
    transcript: [],
    chapters: [],
    action_items: [],
    lens: 'overview',
    suggested_lens: 'overview',
    lens_outputs: {},
    vocabulary_used: [],
    density_series: {},
    sentiment_timeline: {},
    filler_timestamps: [],
    dead_air_timestamps: [],
    pii_redaction: null,
    access_role: 'owner',
    workspace_ids: [],
    speaker_detection: null,
    ...overrides,
  };
}
