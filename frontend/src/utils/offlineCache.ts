import type { RecordingJob } from '../types/api'

/**
 * EchoTag — Safe Read-Only Offline Recording Cache (Phase 10).
 *
 * Caches ONLY opened transcripts, chapters, summaries, and lens notes (capped at 10 items)
 * so offline users can browse read-only text. Never caches auth tokens, API keys, or media.
 */
const CACHE_STORAGE_KEY = 'echotag_offline_recordings_v1'
const MAX_CACHED_JOBS = 10

interface CachedRecordingEntry {
  cachedAt: number
  data: RecordingJob
}

type OfflineCacheStore = Record<string, CachedRecordingEntry>

function _readStore(): OfflineCacheStore {
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as OfflineCacheStore) : {}
  } catch {
    return {}
  }
}

function _writeStore(store: OfflineCacheStore): void {
  try {
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Ignore quota overflow silently
  }
}

export function cacheOfflineRecording(job: RecordingJob | null | undefined): void {
  if (!job || !job.job_id || job.status !== 'done') return
  const store = _readStore()

  // Strip heavy embeddings or transient server tokens/secrets explicitly
  const safeTranscript = (job.transcript || []).map((seg) => ({
    start: seg.start,
    end: seg.end,
    text: seg.text,
    speaker: seg.speaker,
  }))
  const safeChapters = (job.chapters || []).map((ch) => ({
    chapter_id: ch.chapter_id,
    title: ch.title,
    summary: ch.summary,
    start: ch.start,
    end: ch.end,
    start_time: ch.start_time,
    end_time: ch.end_time,
    density_score: ch.density_score,
    entities: ch.entities,
  }))

  store[job.job_id] = {
    cachedAt: Date.now(),
    data: {
      job_id: job.job_id,
      title: job.title,
      filename: job.filename,
      status: 'done',
      duration: job.duration,
      language: job.language,
      summary: job.summary,
      tags: job.tags || [],
      action_items: job.action_items || [],
      lens: job.lens || 'overview',
      suggested_lens: job.suggested_lens || 'overview',
      lens_outputs: job.lens_outputs || {},
      study_guide: job.study_guide || {},
      chapters: safeChapters,
      transcript: safeTranscript,
      sentiment_timeline: job.sentiment_timeline || {},
      density_series: job.density_series || {},
      diarization_mode: job.diarization_mode,
      diarization_notice: job.diarization_notice,
    },
  }

  // Keep only the most recent MAX_CACHED_JOBS entries
  const entries = Object.entries(store).sort((a, b) => (b[1]?.cachedAt || 0) - (a[1]?.cachedAt || 0))
  const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHED_JOBS))
  _writeStore(trimmed)
}

export function getOfflineRecording(jobId: string | null | undefined): RecordingJob | null {
  if (!jobId) return null
  const store = _readStore()
  return store[jobId]?.data || null
}

export function listOfflineRecordings(): RecordingJob[] {
  const store = _readStore()
  return Object.values(store)
    .sort((a, b) => (b?.cachedAt || 0) - (a?.cachedAt || 0))
    .map((entry) => entry.data)
}

export function clearOfflineRecordings(): void {
  try {
    localStorage.removeItem(CACHE_STORAGE_KEY)
  } catch {
    // Ignore storage cleanup error
  }
}
