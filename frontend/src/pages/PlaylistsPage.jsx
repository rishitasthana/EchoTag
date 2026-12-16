import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import {
  createPlaylist,
  deletePlaylist,
  listPlaylists,
} from '../api/client'
import { useStreamMediaSrc } from '../hooks/useStreamMediaSrc'
import { useAuth } from '../context/useAuth'
import { usePlayer } from '../context/usePlayer'

function formatClock(secs) {
  if (!isFinite(secs) || isNaN(secs)) return '0:00'
  const m = Math.floor(Math.max(0, secs) / 60)
  const s = Math.floor(Math.max(0, secs) % 60)
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export default function PlaylistsPage() {
  const navigate = useNavigate()
  const { isAuthenticated, loginDemoAccount } = useAuth()
  const { showToast } = usePlayer()

  const [playlists, setPlaylists] = useState([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [queryInput, setQueryInput] = useState('')
  const [titleInput, setTitleInput] = useState('')

  const [activePlaylist, setActivePlaylist] = useState(null)
  const [currentIdx, setCurrentIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [clipTime, setClipTime] = useState(0)
  const [autoAdvance, setAutoAdvance] = useState(false)

  const queueAudioRef = useRef(null)
  const pendingSeekRef = useRef(null)
  const activeClips = useMemo(() => activePlaylist?.clips || [], [activePlaylist?.clips])
  const currentClip = activeClips[currentIdx] || null
  const { mediaSrc: clipMediaSrc } = useStreamMediaSrc({
    jobId: currentClip?.job_id,
    mediaRef: queueAudioRef,
    enabled: Boolean(currentClip?.job_id),
  })

  const fetchPlaylists = useCallback(async () => {
    if (!isAuthenticated) {
      setPlaylists([])
      return
    }
    setLoading(true)
    try {
      const data = await listPlaylists()
      const items = data.playlists || []
      setPlaylists(items)
      if (!activePlaylist && items.length > 0) {
        setActivePlaylist(items[0])
        setCurrentIdx(0)
      }
    } catch (err) {
      console.warn('Failed to fetch playlists:', err)
    } finally {
      setLoading(false)
    }
  }, [isAuthenticated, activePlaylist])

  useEffect(() => {
    fetchPlaylists()
  }, [fetchPlaylists])

  const playClipAt = useCallback((idx) => {
    if (!activeClips[idx]) return
    const target = activeClips[idx]
    pendingSeekRef.current = Number(target.start || 0)
    setCurrentIdx(idx)
    setClipTime(Number(target.start || 0))
    setIsPlaying(true)
    if (queueAudioRef.current) {
      const sameSrc = queueAudioRef.current.src.includes(`/api/v1/media/${target.job_id}`)
      if (sameSrc) {
        queueAudioRef.current.currentTime = Number(target.start || 0)
        queueAudioRef.current.play().catch(() => {})
      }
    }
  }, [activeClips])

  const handleTogglePlay = () => {
    if (!queueAudioRef.current || !currentClip) return
    if (isPlaying) {
      queueAudioRef.current.pause()
      setIsPlaying(false)
    } else {
      if (queueAudioRef.current.currentTime < currentClip.start || queueAudioRef.current.currentTime >= currentClip.end) {
        queueAudioRef.current.currentTime = currentClip.start
      }
      queueAudioRef.current.play().catch(() => {})
      setIsPlaying(true)
    }
  }

  const handleCreatePlaylist = async (e) => {
    e.preventDefault()
    const q = queryInput.trim()
    if (!q || creating) return
    setCreating(true)
    try {
      const created = await createPlaylist(q, titleInput.trim() || null)
      setPlaylists((prev) => [created, ...prev])
      setActivePlaylist(created)
      setCurrentIdx(0)
      setIsPlaying(false)
      setQueryInput('')
      setTitleInput('')
      showToast(`Created playlist with ${created.clips?.length || 0} chapter clip(s)`)
    } catch (err) {
      showToast('Failed to build playlist: ' + (err.response?.data?.detail || err.message))
    } finally {
      setCreating(false)
    }
  }

  const handleDeletePlaylist = async (playlistId) => {
    try {
      await deletePlaylist(playlistId)
      setPlaylists((prev) => {
        const next = prev.filter((p) => p.playlist_id !== playlistId)
        if (activePlaylist?.playlist_id === playlistId) {
          setActivePlaylist(next[0] || null)
          setCurrentIdx(0)
          setIsPlaying(false)
        }
        return next
      })
      showToast('Playlist removed')
    } catch {
      showToast('Could not delete playlist')
    }
  }

  return (
    <AppLayout subtitle="Topic Playlists">
      <div className="flex flex-col w-full px-4 sm:px-6 pt-4 pb-36 gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit text-[10px] font-mono uppercase tracking-wider">
              <span className="material-symbols-outlined text-[13px]">queue_music</span>
              Cross-Recording Queue
            </div>
            <h1 className="font-headline-lg text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight">
              Topic Playlists & Segment Player
            </h1>
            <p className="text-sm text-on-surface-variant max-w-2xl">
              Build semantic chapter playlists across all your recordings, play segments sequentially, and stop cleanly at each chapter end.
            </p>
          </div>
        </div>

        {!isAuthenticated ? (
          <div className="p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-4xl text-primary">queue_music</span>
            <h2 className="font-headline-sm font-bold text-on-surface">
              Sign in to create topic playlists
            </h2>
            <button
              type="button"
              onClick={loginDemoAccount}
              className="px-5 py-2 rounded-full bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px]">bolt</span>
              Try Demo Account
            </button>
          </div>
        ) : (
          <>
            {/* Playlist Creator Form */}
            <form
              onSubmit={handleCreatePlaylist}
              className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
            >
              <div className="flex-1 flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-on-surface-variant">
                  Topic Search Query
                </label>
                <input
                  type="text"
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="e.g., latency optimization, INT8 quantization, pricing decisions..."
                  className="h-10 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <div className="sm:w-56 flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-on-surface-variant">
                  Playlist Title (Optional)
                </label>
                <input
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Auto-named from query"
                  className="h-10 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <button
                type="submit"
                disabled={!queryInput.trim() || creating}
                className="h-10 px-5 rounded-lg bg-secondary text-on-secondary text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]">playlist_add</span>
                {creating ? 'Building...' : 'Create Playlist'}
              </button>
            </form>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Saved Playlists Sidebar */}
              <div className="lg:col-span-4 flex flex-col gap-2.5">
                <span className="font-headline-sm text-sm font-bold text-on-surface">
                  Saved Playlists ({playlists.length})
                </span>
                {loading ? (
                  <div className="p-4 rounded-xl bg-surface-container text-xs text-on-surface-variant">
                    Loading playlists...
                  </div>
                ) : playlists.length === 0 ? (
                  <div className="p-6 rounded-xl bg-surface-container border border-dashed border-outline-variant/30 text-xs text-on-surface-variant">
                    No playlists yet. Enter a topic query above to gather matching chapter clips across your library.
                  </div>
                ) : (
                  playlists.map((pl) => {
                    const isActive = activePlaylist?.playlist_id === pl.playlist_id
                    return (
                      <div
                        key={pl.playlist_id}
                        onClick={() => {
                          setActivePlaylist(pl)
                          setCurrentIdx(0)
                          setIsPlaying(false)
                        }}
                        className={`p-3.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-all ${
                          isActive
                            ? 'bg-primary/15 border-primary shadow-md'
                            : 'bg-surface-container hover:bg-surface-container-high border-outline-variant/25'
                        }`}
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="font-bold text-xs text-on-surface truncate">{pl.title}</span>
                          <span className="text-[11px] text-on-surface-variant truncate">
                            Query: "{pl.query}" • {pl.clips?.length || 0} clips
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete playlist ${pl.title}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDeletePlaylist(pl.playlist_id)
                          }}
                          className="p-1 text-on-surface-variant hover:text-red-400 rounded"
                        >
                          <span className="material-symbols-outlined text-[16px]">delete</span>
                        </button>
                      </div>
                    )
                  })
                )}
              </div>

              {/* Queue Player + Now Playing List */}
              <div className="lg:col-span-8 flex flex-col gap-4">
                {activePlaylist ? (
                  <>
                    <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3 shadow-lg">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-secondary font-bold">
                            Now Playing Queue ({activeClips.length > 0 ? `${currentIdx + 1}/${activeClips.length}` : '0/0'})
                          </span>
                          <h2 className="font-headline-sm text-lg font-bold text-on-surface truncate">
                            {currentClip?.chapter_title || activePlaylist.title}
                          </h2>
                          {currentClip && (
                            <span className="text-xs text-on-surface-variant truncate">
                              From: {currentClip.recording_title} • [{formatClock(currentClip.start)} — {formatClock(currentClip.end)}]
                            </span>
                          )}
                        </div>

                        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-on-surface-variant cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoAdvance}
                            onChange={(e) => setAutoAdvance(e.target.checked)}
                            className="accent-secondary"
                          />
                          Auto-advance next clip
                        </label>
                      </div>

                      {currentClip && (
                        <>
                          <audio
                            ref={queueAudioRef}
                            src={clipMediaSrc || undefined}
                            onLoadedMetadata={() => {
                              if (!queueAudioRef.current) return
                              const startPos = pendingSeekRef.current ?? Number(currentClip.start || 0)
                              pendingSeekRef.current = null
                              queueAudioRef.current.currentTime = startPos
                              setClipTime(startPos)
                              if (isPlaying) {
                                queueAudioRef.current.play().catch(() => {})
                              }
                            }}
                            onTimeUpdate={() => {
                              if (!queueAudioRef.current) return
                              const cur = queueAudioRef.current.currentTime
                              setClipTime(cur)
                              if (cur >= Number(currentClip.end || 0)) {
                                queueAudioRef.current.pause()
                                if (autoAdvance && currentIdx + 1 < activeClips.length) {
                                  playClipAt(currentIdx + 1)
                                } else {
                                  setIsPlaying(false)
                                  showToast('Stopped at chapter end')
                                }
                              }
                            }}
                            onEnded={() => {
                              setIsPlaying(false)
                              if (autoAdvance && currentIdx + 1 < activeClips.length) {
                                playClipAt(currentIdx + 1)
                              }
                            }}
                          />

                          {/* Segment Progress Bar */}
                          {(() => {
                            const s = Number(currentClip.start || 0)
                            const e = Math.max(s + 0.5, Number(currentClip.end || s + 10))
                            const pct = Math.min(100, Math.max(0, ((clipTime - s) / (e - s)) * 100))
                            return (
                              <div className="flex flex-col gap-1">
                                <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
                                  <div className="h-full bg-secondary rounded-full transition-all" style={{ width: `${pct}%` }} />
                                </div>
                                <div className="flex justify-between text-[10px] font-mono text-on-surface-variant">
                                  <span>{formatClock(clipTime)}</span>
                                  <span>Ends at {formatClock(e)}</span>
                                </div>
                              </div>
                            )
                          })()}

                          <div className="flex items-center justify-between pt-1">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={currentIdx <= 0}
                                onClick={() => playClipAt(currentIdx - 1)}
                                className="px-3 py-1.5 rounded-lg bg-surface-container-high text-xs font-bold text-on-surface disabled:opacity-40 flex items-center gap-1"
                              >
                                <span className="material-symbols-outlined text-[16px]">skip_previous</span>
                                Prev
                              </button>
                              <button
                                type="button"
                                onClick={handleTogglePlay}
                                className="px-4 py-1.5 rounded-full bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1"
                              >
                                <span className="material-symbols-outlined text-[18px]">
                                  {isPlaying ? 'pause' : 'play_arrow'}
                                </span>
                                {isPlaying ? 'Pause' : 'Play Segment'}
                              </button>
                              <button
                                type="button"
                                disabled={currentIdx + 1 >= activeClips.length}
                                onClick={() => playClipAt(currentIdx + 1)}
                                className="px-3 py-1.5 rounded-lg bg-surface-container-high text-xs font-bold text-on-surface disabled:opacity-40 flex items-center gap-1"
                              >
                                Next
                                <span className="material-symbols-outlined text-[16px]">skip_next</span>
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => navigate(`/player/${currentClip.job_id}?tab=chapters&t=${Math.floor(currentClip.start || 0)}`)}
                              className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                            >
                              Open Full Recording
                              <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>

                    {/* Now Playing Queue List */}
                    <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant/25 flex flex-col gap-2">
                      <span className="text-xs font-bold text-on-surface">
                        Queue Segments ({activeClips.length})
                      </span>
                      {activeClips.length === 0 ? (
                        <span className="text-xs text-on-surface-variant">No matching chapter segments found for this query.</span>
                      ) : (
                        activeClips.map((clip, idx) => {
                          const selected = idx === currentIdx
                          return (
                            <div
                              key={`${clip.job_id}-${clip.chapter_id}-${idx}`}
                              onClick={() => playClipAt(idx)}
                              className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between gap-3 transition-all ${
                                selected
                                  ? 'bg-secondary/10 border-secondary/40'
                                  : 'bg-surface-container-high/50 hover:bg-surface-container-high border-outline-variant/20'
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <span className={`font-mono text-xs font-bold w-6 text-center ${selected ? 'text-secondary' : 'text-on-surface-variant'}`}>
                                  {idx + 1}
                                </span>
                                <div className="flex flex-col min-w-0">
                                  <span className="text-xs font-bold text-on-surface truncate">
                                    {clip.chapter_title}
                                  </span>
                                  <span className="text-[11px] text-on-surface-variant truncate">
                                    {clip.recording_title} • {formatClock(clip.start)} - {formatClock(clip.end)}
                                  </span>
                                </div>
                              </div>
                              <span className="material-symbols-outlined text-[18px] text-secondary shrink-0">
                                {selected && isPlaying ? 'equalizer' : 'play_circle'}
                              </span>
                            </div>
                          )
                        })
                      )}
                    </div>
                  </>
                ) : (
                  <div className="p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/30 text-center text-xs text-on-surface-variant">
                    Select or create a playlist to start playing cross-recording segments.
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppLayout>
  )
}
