import React, { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import WaveformThumb from '../components/WaveformThumb'
import { deleteJob, getRecentJobs, retryJob } from '../api/client'
import { usePlayer } from '../context/usePlayer'
import { useAuth } from '../context/useAuth'
import { formatDuration, formatFullDate, formatRelativeTime } from '../utils/formatters'

const LENS_META = {
  overview: { label: 'Overview', icon: 'dashboard' },
  study: { label: 'Study', icon: 'school' },
  meeting: { label: 'Meeting', icon: 'groups' },
  podcast: { label: 'Podcast', icon: 'podcasts' },
}

const LENS_FILTER_KEYS = ['all', 'overview', 'study', 'meeting', 'podcast']

export default function HomePage() {
  const navigate = useNavigate()
  const { showToast } = usePlayer()
  const { user, isAuthenticated, updateProfileName, loginDemoAccount } = useAuth()
  const [backendJobs, setBackendJobs] = useState([])
  const [activeLensFilter, setActiveLensFilter] = useState('all')
  const [activeFilter, setActiveFilter] = useState('All')
  const [retryingId, setRetryingId] = useState(null)
  const [compareIds, setCompareIds] = useState([])

  const toggleCompareSelection = (e, jobId) => {
    e.stopPropagation()
    setCompareIds((prev) => {
      if (prev.includes(jobId)) return prev.filter((id) => id !== jobId)
      if (prev.length >= 2) return [prev[1], jobId]
      return [...prev, jobId]
    })
  }

  const [userName, setUserName] = useState(() => user?.name || localStorage.getItem('echotag_user') || '')
  const [isEditingName, setIsEditingName] = useState(false)
  const [nameInput, setNameInput] = useState(userName)

  useEffect(() => {
    if (user?.name) {
      setUserName(user.name)
      setNameInput(user.name)
    }
  }, [user?.name])

  const [greetingPrefix] = useState(() => {
    const hour = new Date().getHours()
    if (hour < 12) return 'Good morning'
    if (hour < 18) return 'Good afternoon'
    return 'Good evening'
  })

  const saveUserName = async () => {
    const trimmed = nameInput.trim()
    if (!trimmed) return
    try {
      if (updateProfileName) {
        await updateProfileName(trimmed)
      }
      setUserName(trimmed)
      setIsEditingName(false)
      showToast(`Name updated to ${trimmed}`)
    } catch (err) {
      showToast('Failed to update name: ' + (err.response?.data?.detail || err.message))
    }
  }

  const fetchJobs = useCallback(async () => {
    try {
      const data = await getRecentJobs()
      setBackendJobs(data.jobs || [])
    } catch (err) {
      console.warn('Could not fetch library recordings:', err)
    }
  }, [])

  useEffect(() => {
    fetchJobs()
    const timer = setInterval(fetchJobs, 6000)
    return () => clearInterval(timer)
  }, [fetchJobs, isAuthenticated])

  const handleRetry = async (e, jobId) => {
    e.stopPropagation()
    try {
      setRetryingId(jobId)
      showToast('Re-dispatching processing pipeline...')
      await retryJob(jobId)
      showToast('Recording queued for reprocessing')
      await fetchJobs()
    } catch (err) {
      showToast('Failed to re-queue recording: ' + (err.response?.data?.detail || err.message))
    } finally {
      setRetryingId(null)
    }
  }

  const handleDelete = async (e, jobId, title) => {
    e.stopPropagation()
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return
    try {
      await deleteJob(jobId)
      showToast(`Deleted ${title}`)
      setBackendJobs((prev) => prev.filter((j) => j.job_id !== jobId))
    } catch {
      showToast('Could not delete recording')
    }
  }

  const realUploadItems = backendJobs.map((job) => {
    const activeLens = (job.lens || 'overview').toLowerCase()
    const suggestedLens = (job.suggested_lens || activeLens || 'overview').toLowerCase()
    return {
      id: job.job_id,
      title: job.title || job.filename?.replace(/\.[^/.]+$/, '') || 'Media Recording',
      filename: job.filename,
      subtitle: job.status === 'failed'
        ? `Failed at ${job.failed_stage || 'processing'} • ${job.error?.slice(0, 75) || 'Error occurred'}`
        : job.subtitle
        ? job.subtitle
        : job.status === 'done'
        ? `Processed ${formatRelativeTime(job.upload_time)} • ${formatDuration(job.duration)}`
        : `Processing: ${job.status}...`,
      category: job.category || (job.media_type === 'video' ? 'Video' : 'Podcasts'),
      mediaType: job.media_type || 'audio',
      lens: activeLens,
      suggestedLens,
      cover: job.cover_art || null,
      timeAgo: formatRelativeTime(job.upload_time),
      uploadTime: job.upload_time,
      duration: job.duration ? formatDuration(job.duration) : 'Media',
      rawDuration: job.duration || 0,
      playbackPosition: job.playback_position || 0,
      chaptersCount: job.chapters_count || 0,
      actionsCount: job.actions_count || 0,
      status: job.status,
      error: job.error,
      failedStage: job.failed_stage,
      language: job.language,
      languageProbability: job.language_probability,
      tags: job.tags || [],
    }
  })

  const tagFilterOptions = (() => {
    const base = ['All', 'Podcasts', 'Artificial Intelligence', 'Engineering', 'Product', 'Systems']
    const seen = new Set(base.map((t) => t.toLowerCase()))
    const dynamic = [...base]
    for (const item of realUploadItems) {
      for (const tag of item.tags || []) {
        const clean = String(tag || '').trim()
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase())
          dynamic.push(clean)
        }
      }
    }
    return dynamic
  })()

  const inProgressRecordings = backendJobs.filter(
    (job) => job.status === 'done' && (job.playback_position || 0) > 5.0 && (job.duration ? job.playback_position < job.duration - 2 : true)
  )

  const getLensFilterCount = (lensKey) => {
    if (lensKey === 'all') return realUploadItems.length
    return realUploadItems.filter((item) => item.lens === lensKey).length
  }

  const lensScopedItems = activeLensFilter === 'all'
    ? realUploadItems
    : realUploadItems.filter((item) => item.lens === activeLensFilter)

  const matchesTagFilter = (item, filter) => {
    if (filter === 'All') return true
    const target = filter.toLowerCase()
    const catMatch = (item.category || '').toLowerCase() === target
    const tagMatch = (item.tags || []).some((t) => t.toLowerCase().includes(target))
    const titleMatch = (item.title || '').toLowerCase().includes(target)
    return catMatch || tagMatch || titleMatch
  }

  const getFilterCount = (filter) => {
    if (filter === 'All') return lensScopedItems.length
    return lensScopedItems.filter((item) => matchesTagFilter(item, filter)).length
  }

  const filteredRecentItems = lensScopedItems.filter((item) => matchesTagFilter(item, activeFilter))

  return (
    <AppLayout subtitle="Home">
      <div className="flex flex-col w-full pb-48">
        {/* ── Greeting Header & Filter Pills ────────────────────── */}
        <section className="flex flex-col px-4 sm:px-6 pt-4 gap-2">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <div className="flex items-center gap-2">
                {isAuthenticated ? (
                  isEditingName ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && saveUserName()}
                        className="bg-surface-container-high px-3 py-1 rounded text-headline-sm font-extrabold text-on-surface border border-primary outline-none focus:ring-1 focus:ring-primary"
                        autoFocus
                      />
                      <button
                        onClick={saveUserName}
                        className="px-2.5 py-1 rounded bg-primary text-on-primary text-xs font-bold"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setIsEditingName(false)}
                        className="px-2.5 py-1 rounded bg-surface-container text-on-surface-variant text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-extrabold tracking-tight flex items-center gap-2">
                      {greetingPrefix}, {user?.name || userName}
                      <button
                        aria-label="Edit Name"
                        onClick={() => {
                          setNameInput(user?.name || userName)
                          setIsEditingName(true)
                        }}
                        className="text-on-surface-variant/60 hover:text-primary transition-colors text-sm p-1 rounded-full hover:bg-surface-container"
                        title="Edit profile name"
                      >
                        <span className="material-symbols-outlined text-[16px]">edit</span>
                      </button>
                    </h1>
                  )
                ) : (
                  <div className="flex flex-col">
                    <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-extrabold tracking-tight">
                      {greetingPrefix}
                    </h1>
                    <span className="text-xs text-secondary font-medium mt-0.5">
                      Sign in to transcribe recordings, browse chapters, and search across lenses
                    </span>
                  </div>
                )}
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
                Media intelligence ready • {isAuthenticated ? realUploadItems.length : 0} {realUploadItems.length === 1 ? 'recording' : 'recordings'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                aria-label="Refresh library recordings"
                onClick={() => {
                  fetchJobs()
                  showToast('Library index refreshed')
                }}
                className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-primary hover:text-on-surface hover:scale-105 active:scale-90 transition-all shadow-md"
                title="Refresh library recordings"
              >
                <span className="material-symbols-outlined text-[20px]">sync</span>
              </button>
            </div>
          </div>

          {realUploadItems.length > 0 && (
            <div className="flex flex-col gap-1.5 py-2">
              {/* Lens Filter Pills */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:-mx-6 sm:px-6">
                <span className="text-[10px] font-mono uppercase tracking-wider text-on-surface-variant shrink-0 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[13px]">filter_alt</span>
                  Lens:
                </span>
                {LENS_FILTER_KEYS.map((lensKey) => {
                  const isActive = activeLensFilter === lensKey
                  const count = getLensFilterCount(lensKey)
                  const isDisabled = count === 0 && lensKey !== 'all'
                  const meta = LENS_META[lensKey]
                  const label = lensKey === 'all' ? 'All Lenses' : meta?.label || lensKey

                  return (
                    <button
                      key={lensKey}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        if (isDisabled) return
                        setActiveLensFilter(lensKey)
                        showToast(`${label} lens filter applied`)
                      }}
                      className={`px-3 py-1 rounded-full font-label-md text-label-md whitespace-nowrap transition-all flex items-center gap-1.5 ${
                        isDisabled
                          ? 'bg-surface-container/40 text-on-surface-variant/40 border border-outline-variant/15 cursor-not-allowed opacity-45'
                          : isActive
                          ? 'bg-primary text-on-primary font-bold shadow-sm active:scale-95'
                          : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface active:scale-95'
                      }`}
                    >
                      {meta?.icon && (
                        <span className="material-symbols-outlined text-[13px]">{meta.icon}</span>
                      )}
                      <span>{label}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                          isActive
                            ? 'bg-surface-container-lowest/25 text-on-primary font-bold'
                            : isDisabled
                            ? 'bg-transparent text-on-surface-variant/40'
                            : 'bg-surface-container-highest text-on-surface-variant'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  )
                })}
              </div>

              {/* Tag Filter Pills */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:-mx-6 sm:px-6">
                <span className="text-[10px] font-mono uppercase tracking-wider text-on-surface-variant shrink-0 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[13px]">label</span>
                  Tags:
                </span>
                {tagFilterOptions.map((filter) => {
                  const isActive = activeFilter === filter
                  const count = getFilterCount(filter)
                  const isDisabled = count === 0 && filter !== 'All'

                  return (
                    <button
                      key={filter}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => {
                        if (isDisabled) return
                        setActiveFilter(filter)
                        showToast(`${filter} filter applied`)
                      }}
                      className={`px-3 py-1 rounded-full font-label-md text-label-md whitespace-nowrap transition-all flex items-center gap-1.5 ${
                        isDisabled
                          ? 'bg-surface-container/40 text-on-surface-variant/40 border border-outline-variant/15 cursor-not-allowed opacity-45'
                          : isActive
                          ? 'bg-on-surface text-surface font-bold shadow-sm active:scale-95'
                          : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface active:scale-95'
                      }`}
                      title={isDisabled ? `No recordings available in ${filter}` : `${filter} (${count})`}
                    >
                      <span>{filter}</span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                          isActive
                            ? 'bg-surface/30 text-surface font-bold'
                            : isDisabled
                            ? 'bg-transparent text-on-surface-variant/40'
                            : 'bg-surface-container-highest text-on-surface-variant'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        {/* ── Hero Banner ───────────────────────────────────────── */}
        <section className="px-4 sm:px-6 mt-4">
          <div className="relative w-full rounded-xl bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low p-5 sm:p-7 overflow-hidden shadow-xl border border-outline-variant/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-primary-container/20 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-10 -left-10 w-44 h-44 rounded-full bg-secondary-container/25 blur-3xl pointer-events-none" />

            <div className="relative z-10 flex flex-col gap-2.5 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit">
                <span className="material-symbols-outlined text-[14px]">graphic_eq</span>
                <span className="font-code-sm text-code-sm uppercase tracking-wider text-[10px]">
                  Audio & Video Intelligence Platform
                </span>
              </div>
              <h2 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-bold leading-tight">
                Turn recordings into structured, searchable knowledge.
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">
                Get timestamped transcripts, semantic chapters, grounded Q&A, and view every recording through Overview, Study, Meeting, or Podcast lenses with instant exports.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  onClick={() => navigate('/upload')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-secondary text-on-secondary font-label-md text-label-md shadow-[0_0_18px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                  Upload Video / Audio
                </button>
                {!isAuthenticated && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await loginDemoAccount()
                        showToast('Logged in as Demo Account')
                      } catch {
                        showToast('Could not sign into demo account')
                      }
                    }}
                    className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-surface-container-highest text-on-surface font-label-md text-label-md active:scale-95 hover:bg-surface-container-high transition-all border border-outline-variant/30"
                  >
                    <span className="material-symbols-outlined text-[16px] text-secondary">bolt</span>
                    Try Demo Account
                  </button>
                )}
                <button
                  onClick={() => navigate('/explore')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-surface-container-highest text-on-surface font-label-md text-label-md active:scale-95 hover:bg-surface-container-high transition-all border border-outline-variant/30"
                >
                  Search Library
                </button>
              </div>
            </div>

            <div className="hidden md:flex flex-col items-center justify-center p-3 rounded-xl bg-surface-container-lowest/60 border border-outline-variant/30 shadow-inner relative z-10 shrink-0">
              <img
                src="/logo-full.png"
                alt="EchoTag Media & Study Intelligence"
                className="w-56 h-auto object-contain rounded-lg shadow-lg hover:scale-105 transition-transform"
              />
            </div>
          </div>
        </section>

        {/* ── Continue Listening / Watching ─────────────────────── */}
        {isAuthenticated && inProgressRecordings.length > 0 && (
          <section className="flex flex-col mt-7 gap-2 animate-fadeIn">
            <div className="flex items-center justify-between px-4 sm:px-6">
              <div className="flex flex-col">
                <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold flex items-center gap-2">
                  Continue
                  <span className="px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider bg-secondary/20 text-secondary border border-secondary/30">
                    In Progress
                  </span>
                </h2>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  Resume playback and analysis from your saved timestamp
                </span>
              </div>
            </div>

            <div className="flex gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 pt-1 pb-3">
              {inProgressRecordings.map((job) => {
                const progPct = job.duration ? Math.min(100, Math.round((job.playback_position / job.duration) * 100)) : 0
                return (
                  <div
                    key={job.job_id}
                    className="w-60 sm:w-64 flex-shrink-0 flex flex-col p-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-200 group cursor-pointer relative shadow-sm"
                    onClick={() => navigate(`/player/${job.job_id}`)}
                  >
                    <div className="relative w-full h-24 rounded-lg overflow-hidden bg-surface-container-highest mb-2.5 flex items-center justify-center border border-outline-variant/20">
                      {job.cover_art ? (
                        <img src={job.cover_art} alt={job.title} className="w-full h-full object-cover" />
                      ) : (
                        <WaveformThumb
                          filename={job.filename || job.title}
                          duration={job.duration || 60}
                          className="w-full h-full opacity-80 group-hover:opacity-100 transition-opacity"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
                      <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-surface-container-lowest/90 border border-secondary/40 text-secondary font-mono text-[10px] font-bold">
                        {formatDuration(job.playback_position)} / {formatDuration(job.duration)}
                      </div>
                    </div>

                    <h3 className="font-bold text-sm text-on-surface truncate group-hover:text-primary transition-colors">
                      {job.title || job.filename?.replace(/\.[^/.]+$/, '') || 'Media Recording'}
                    </h3>
                    <div className="w-full bg-surface-container-highest h-1.5 rounded-full mt-2 overflow-hidden">
                      <div
                        className="bg-secondary h-full rounded-full transition-all"
                        style={{ width: `${progPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-on-surface-variant mt-1.5 flex justify-between items-center">
                      <span>{progPct}% complete</span>
                      <span className="text-secondary font-semibold inline-flex items-center gap-0.5">
                        Resume
                        <span className="material-symbols-outlined text-[12px]">play_arrow</span>
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* ── Your Media Library ─────────────────────────────────── */}
        <section className="flex flex-col mt-7 gap-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex flex-col">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                Your Recordings & Media
              </h2>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                Click any recording to inspect chapters, transcripts, grounded Q&A, viewing lenses, and exports
              </span>
            </div>

            {isAuthenticated && filteredRecentItems.some((it) => it.status === 'done') && (
              <div className="flex items-center gap-2">
                {compareIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCompareIds([])}
                    className="px-2.5 py-1.5 rounded-lg bg-surface-container-high text-[11px] text-on-surface-variant hover:text-on-surface"
                  >
                    Clear ({compareIds.length}/2)
                  </button>
                )}
                <button
                  type="button"
                  disabled={compareIds.length !== 2}
                  onClick={() => navigate(`/compare?a=${encodeURIComponent(compareIds[0])}&b=${encodeURIComponent(compareIds[1])}`)}
                  className="px-3.5 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 transition-all"
                  title="Select 2 recordings below to compare them side by side"
                >
                  <span className="material-symbols-outlined text-[15px]">compare_arrows</span>
                  Compare ({compareIds.length}/2)
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2 px-4 sm:px-6 mt-1">
            {filteredRecentItems.length === 0 ? (
              <div className="p-8 rounded-xl bg-surface-container text-center border border-dashed border-outline-variant/40 flex flex-col items-center gap-2.5">
                <span className="material-symbols-outlined text-[38px] text-primary">video_library</span>
                <span className="font-body-md text-on-surface font-semibold">
                  {isAuthenticated
                    ? 'No analyzed recordings yet'
                    : 'Sign in to view your saved transcripts & study packs'}
                </span>
                <span className="font-body-sm text-on-surface-variant max-w-md">
                  {isAuthenticated
                    ? 'Upload a video, podcast, or audio file — or paste a YouTube link — to generate interactive notes, cue cards, quizzes, PPT decks, and Word documents.'
                    : 'Use the one-click Demo Account button to explore a real pre-processed podcast with full transcripts, study notes, flashcards, MCQ tests, and PPT/Word exports.'}
                </span>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
                  {!isAuthenticated && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await loginDemoAccount()
                          showToast('Logged in as Demo Account')
                        } catch {
                          showToast('Could not load demo account')
                        }
                      }}
                      className="px-4 py-2 rounded-full bg-secondary-container text-on-secondary-container border border-secondary/40 font-bold text-xs flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[15px] text-secondary">bolt</span>
                      Try Demo Account
                    </button>
                  )}
                  <button
                    onClick={() => navigate('/upload')}
                    className="px-4 py-2 rounded-full bg-secondary text-on-secondary font-bold text-xs flex items-center gap-1.5"
                  >
                    <span className="material-symbols-outlined text-[15px]">cloud_upload</span>
                    Upload Media Now
                  </button>
                </div>
              </div>
            ) : (
              filteredRecentItems.map((item) => {
                const isFailed = item.status === 'failed'
                const isProcessing = ['queued', 'transcribing', 'segmenting', 'summarizing'].includes(item.status)

                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (!isFailed) {
                        navigate(`/player/${item.id}`)
                      }
                    }}
                    className={`flex items-center gap-3 p-3 rounded-xl border transition-all duration-200 group relative ${
                      isFailed
                        ? 'bg-[#201114] border-red-500/40 hover:border-red-500/80 cursor-default'
                        : isProcessing
                        ? 'bg-surface-container border-primary/30 cursor-pointer animate-pulse'
                        : 'bg-surface-container hover:bg-surface-container-high border-outline-variant/20 cursor-pointer active:scale-[0.99]'
                    }`}
                  >
                    <div className="relative w-14 h-14 rounded-lg overflow-hidden flex-shrink-0">
                      {item.cover ? (
                        <img
                          src={item.cover}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <WaveformThumb seed={item.id} status={item.status} className="w-14 h-14" />
                      )}
                      <span className="absolute bottom-1 right-1 font-code-sm text-code-sm text-[10px] px-1 py-0.5 rounded bg-surface-container-lowest/90 text-on-surface font-mono">
                        {item.duration}
                      </span>
                    </div>

                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`font-body-md text-body-md font-semibold truncate ${
                              isFailed ? 'text-red-200' : 'text-on-surface group-hover:text-primary transition-colors'
                            }`}
                          >
                            {item.title}
                          </span>
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-container-highest text-on-surface-variant text-[9px] font-mono uppercase shrink-0">
                            <span className="material-symbols-outlined text-[11px]">
                              {item.mediaType === 'video' ? 'videocam' : 'graphic_eq'}
                            </span>
                            {item.mediaType}
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25 text-[10px] font-semibold shrink-0">
                            <span className="material-symbols-outlined text-[11px]">
                              {LENS_META[item.lens]?.icon || 'dashboard'}
                            </span>
                            {LENS_META[item.lens]?.label || 'Overview'}
                          </span>
                        </div>
                        <span
                          className="font-label-sm text-label-sm text-on-surface-variant flex-shrink-0 cursor-help"
                          title={formatFullDate(item.uploadTime)}
                        >
                          {item.timeAgo}
                        </span>
                      </div>

                      <span className="font-label-sm text-label-sm text-on-surface-variant truncate mt-0.5">
                        {item.subtitle}
                      </span>

                      <div className="flex flex-wrap items-center gap-2 mt-1.5">
                        {isFailed ? (
                          <>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 border border-red-500/30 font-label-sm text-[11px] font-medium">
                              <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
                              Failed: {item.failedStage || 'pipeline'}
                            </span>
                            <span className="text-[11px] text-red-300/80 truncate max-w-xs" title={item.error}>
                              {item.error?.slice(0, 50)}...
                            </span>
                          </>
                        ) : isProcessing ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-primary/20 text-primary border border-primary/30 font-label-sm text-[11px]">
                            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-ping" />
                            {item.status === 'transcribing' ? 'Transcribing audio...' : `${item.status}...`}
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary/15 text-secondary font-label-sm text-[10px]">
                              <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                              Ready • {item.chaptersCount === 1 ? '1 chapter' : `${item.chaptersCount} chapters`}
                            </span>
                            {item.language && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 border border-purple-500/25 font-label-sm text-[10px]">
                                <span className="material-symbols-outlined text-[11px]">translate</span>
                                {item.language.toUpperCase()}
                                {item.languageProbability ? ` • ${Math.round(item.languageProbability * 100)}%` : ''}
                              </span>
                            )}
                            {item.actionsCount > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary font-label-sm text-[10px]">
                                <span className="material-symbols-outlined text-[11px]">auto_stories</span>
                                Notes, Cue Cards & Quiz
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 ml-2">
                      {isAuthenticated && item.status === 'done' && (
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.title} to compare`}
                          checked={compareIds.includes(item.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => toggleCompareSelection(e, item.id)}
                          className="w-4 h-4 accent-secondary cursor-pointer"
                          title="Select for comparison"
                        />
                      )}
                      {isFailed && (
                        <button
                          onClick={(e) => handleRetry(e, item.id)}
                          disabled={retryingId === item.id}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-500/40 text-xs font-bold transition-all active:scale-95"
                          title="Retry processing"
                        >
                          <span className={`material-symbols-outlined text-[16px] ${retryingId === item.id ? 'animate-spin' : ''}`}>
                            refresh
                          </span>
                          Retry
                        </button>
                      )}

                      <button
                        onClick={(e) => handleDelete(e, item.id, item.title)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-red-400 hover:bg-surface-container-highest transition-colors opacity-80 group-hover:opacity-100"
                        title="Delete recording"
                      >
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        {/* ── Learning & Document Capabilities ──────────────────── */}
        <section className="flex flex-col mt-8 gap-3 px-4 sm:px-6">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
            Interactive Learning & Report Exports
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">lightbulb</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-on-surface font-bold">Easy Explanations</span>
                <span className="font-body-sm text-on-surface-variant mt-0.5">
                  Plain-English summaries, visual concept cards, and chapter-by-chapter guides.
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-secondary/10 flex items-center justify-center text-secondary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">style</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-on-surface font-bold">Cue Cards & MCQ Tests</span>
                <span className="font-body-sm text-on-surface-variant mt-0.5">
                  Flip flashcards and instant-graded quizzes tied directly to audio timestamps.
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">quiz</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-on-surface font-bold">AI Notes & Q&A Chat</span>
                <span className="font-body-sm text-on-surface-variant mt-0.5">
                  Structured revision notes, Q&A practice banks, and citation-backed AI answers.
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-secondary/10 flex items-center justify-center text-secondary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">slideshow</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-on-surface font-bold">PPT & Word Reports</span>
                <span className="font-body-sm text-on-surface-variant mt-0.5">
                  Download formatted .pptx slide decks, .docx reports, PDF print notes, and subtitles.
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </AppLayout>
  )
}
