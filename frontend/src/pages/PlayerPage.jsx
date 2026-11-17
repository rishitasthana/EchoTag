import React, { useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useJobStatus } from '../hooks/useJobStatus'
import { getExportUrl, updateChapters } from '../api/client'
import AudioPlayer from '../components/AudioPlayer'
import ChapterSidebar from '../components/ChapterSidebar'
import TranscriptPanel from '../components/TranscriptPanel'

export default function PlayerPage() {
  const { jobId } = useParams()
  const navigate = useNavigate()
  const { results, isLoading, status, error } = useJobStatus(jobId)
  const [currentTime, setCurrentTime] = useState(0)
  const [seekTo, setSeekTo] = useState(null)
  const [localChapters, setLocalChapters] = useState(null)

  const handleChapterClick = useCallback((startTime) => {
    setSeekTo(startTime + 0.001) // tiny offset forces effect re-run
  }, [])

  const handleTranscriptSeek = useCallback((startTime) => {
    setSeekTo(startTime + 0.001)
  }, [])

  const chapters = useMemo(
    () => localChapters || results?.chapters || [],
    [localChapters, results?.chapters]
  )

  const handleChapterUpdate = useCallback(async (idx, newTitle) => {
    const updated = chapters.map((ch, i) => i === idx ? { ...ch, title: newTitle } : ch)
    setLocalChapters(updated)
    try {
      await updateChapters(jobId, updated)
    } catch (err) {
      console.error('Failed to persist chapter title edit:', err)
    }
  }, [chapters, jobId])

  if (isLoading) {
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexDirection: 'column', gap: '20px',
      }}>
        <div className="spinner" style={{ width: 40, height: 40 }} />
        <p style={{ color: 'var(--text-secondary)' }}>Loading results…</p>
      </div>
    )
  }

  // Job is still processing or failed — show status info instead of broken player
  if (!results) {
    const statusLabel = status || 'queued'
    const isFailed = status === 'failed'
    return (
      <div style={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexDirection: 'column', gap: '20px',
      }}>
        {isFailed ? (
          <>
            <span style={{ fontSize: 40 }}>❌</span>
            <p style={{ color: 'var(--error)', fontWeight: 600 }}>Processing failed</p>
            {error && <p style={{ color: 'var(--text-secondary)', fontSize: 13 }}>{error}</p>}
          </>
        ) : (
          <>
            <div className="spinner" style={{ width: 40, height: 40 }} />
            <p style={{ color: 'var(--text-secondary)' }}>
              Job is still <strong style={{ color: 'var(--accent-light)' }}>{statusLabel}</strong>…
            </p>
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
              This page will update automatically when processing completes.
            </p>
          </>
        )}
        <button onClick={() => navigate('/')} className="btn-ghost" style={{ marginTop: 8 }}>
          ← Back to Upload
        </button>
      </div>
    )
  }

  const { transcript = [], filler_timestamps = [], dead_air_timestamps = [], filename } = results

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      padding: '0',
    }}>
      {/* ── Top bar ── */}
      <header style={{
        padding: '14px 24px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--bg-glass)',
        backdropFilter: 'blur(12px)',
        display: 'flex', alignItems: 'center', gap: '16px',
        position: 'sticky', top: 0, zIndex: 10,
      }}>
        <button
          onClick={() => navigate('/')}
          className="btn-ghost"
          style={{ padding: '6px 12px' }}
        >
          ← Upload another
        </button>
        <div style={{ flex: 1 }}>
          <h1 style={{
            fontFamily: 'var(--font-heading)', fontSize: '15px', fontWeight: 600,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            <span className="gradient-text">EchoTag</span>
            {filename && <span style={{ color: 'var(--text-secondary)', fontWeight: 400, marginLeft: 10 }}>— {filename}</span>}
          </h1>
        </div>
        <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: '10px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span>{chapters.length} chapters</span>
            <span>·</span>
            <span>{filler_timestamps.length} fillers</span>
            <span>·</span>
            <span>{dead_air_timestamps.length} dead air</span>
          </div>

          <select
            aria-label="Export transcript"
            onChange={(e) => {
              if (e.target.value) {
                window.open(getExportUrl(jobId, e.target.value), '_blank')
                e.target.value = ''
              }
            }}
            defaultValue=""
            className="btn-ghost"
            style={{
              fontSize: '12px',
              padding: '6px 12px',
              background: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              cursor: 'pointer',
            }}
          >
            <option value="" disabled>📥 Export Transcript…</option>
            <option value="srt">SRT Subtitles (.srt)</option>
            <option value="vtt">WebVTT Subtitles (.vtt)</option>
            <option value="txt">Plain Text (.txt)</option>
            <option value="json">Full JSON (.json)</option>
          </select>
        </div>
      </header>

      {/* ── Main three-panel layout ── */}
      <div style={{
        flex: 1, display: 'grid',
        gridTemplateColumns: '280px 1fr 340px',
        gridTemplateRows: '1fr',
        overflow: 'hidden',
        height: 'calc(100vh - 57px)',
      }}>

        {/* ── Left: Chapter sidebar ── */}
        <aside style={{
          borderRight: '1px solid var(--border)',
          background: 'var(--bg-surface)',
          overflow: 'hidden', display: 'flex', flexDirection: 'column',
        }}>
          <ChapterSidebar
            chapters={chapters}
            currentTime={currentTime}
            onChapterClick={handleChapterClick}
            onChapterUpdate={handleChapterUpdate}
          />
        </aside>

        {/* ── Center: Player ── */}
        <main style={{
          display: 'flex', flexDirection: 'column', gap: '0',
          background: 'var(--bg-base)', overflow: 'hidden',
        }}>
          {/* Audio player pinned at top */}
          <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
            <AudioPlayer
              jobId={jobId}
              chapters={chapters}
              fillerTimestamps={filler_timestamps}
              deadAirTimestamps={dead_air_timestamps}
              onTimeUpdate={setCurrentTime}
              onSeek={handleChapterClick}
              seekTo={seekTo}
            />
          </div>

          {/* Active chapter info */}
          {chapters.length > 0 && (() => {
            const active = [...chapters].reverse().find(ch => ch.start <= currentTime)
            return active ? (
              <div className="anim-fade-in" style={{
                padding: '20px 24px',
                borderBottom: '1px solid var(--border)',
                flexShrink: 0,
              }}>
                <p style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '6px' }}>
                  Now playing
                </p>
                <h2 style={{
                  fontFamily: 'var(--font-heading)', fontSize: '20px', fontWeight: 700,
                  marginBottom: '6px',
                }}>
                  {active.title || 'Untitled Section'}
                </h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: 1.6 }}>
                  {active.summary}
                </p>
              </div>
            ) : null
          })()}

          {/* Empty state */}
          {chapters.length === 0 && (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
              <p>No chapter data available.</p>
            </div>
          )}

          {/* Download highlight clip */}
          {results.highlight_clip_path && (
            <div style={{ padding: '12px 24px', flexShrink: 0 }}>
              <a
                href={`/api/v1/audio/${jobId}?highlight=1`}
                download
                className="btn-ghost"
              >
                ⬇ Download highlight reel
              </a>
            </div>
          )}
        </main>

        {/* ── Right: Transcript panel ── */}
        <aside style={{
          borderLeft: '1px solid var(--border)',
          background: 'var(--bg-surface)',
          overflow: 'hidden', display: 'flex', flexDirection: 'column',
        }}>
          <TranscriptPanel
            transcript={transcript}
            currentTime={currentTime}
            fillerTimestamps={filler_timestamps}
            onSeek={handleTranscriptSeek}
          />
        </aside>

      </div>
    </div>
  )
}
