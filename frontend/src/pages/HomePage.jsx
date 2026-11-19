import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import WaveformThumb from '../components/WaveformThumb'
import { deleteJob, getRecentJobs, retryJob } from '../api/client'
import { usePlayer } from '../context/usePlayer'
import { useAuth } from '../context/useAuth'
import { formatDuration, formatFullDate, formatRelativeTime } from '../utils/formatters'

export default function HomePage() {
  const navigate = useNavigate()
  const { loadTrack, showToast } = usePlayer()
  const { user, isAuthenticated, updateProfileName } = useAuth()
  const [backendJobs, setBackendJobs] = useState([])
  const [activeFilter, setActiveFilter] = useState('All')
  const [sourceFilter, setSourceFilter] = useState('all') // 'all' | 'uploads' | 'demos'
  const [retryingId, setRetryingId] = useState(null)

  // Dynamic greeting & user name
  const [userName, setUserName] = useState(() => user?.name || localStorage.getItem('echotag_user') || 'Alex')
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

  const fetchJobs = async () => {
    try {
      const data = await getRecentJobs()
      setBackendJobs(data.jobs || [])
    } catch (err) {
      console.warn('Could not fetch backend jobs, fallback to demo sessions:', err)
    }
  }

  useEffect(() => {
    fetchJobs()
    const timer = setInterval(fetchJobs, 6000)
    return () => clearInterval(timer)
  }, [])

  const handleRetry = async (e, jobId) => {
    e.stopPropagation()
    try {
      setRetryingId(jobId)
      showToast('Re-dispatching audio analysis pipeline...')
      await retryJob(jobId)
      showToast('Job queued for reprocessing')
      await fetchJobs()
    } catch (err) {
      showToast('Failed to re-queue job: ' + (err.response?.data?.detail || err.message))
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

  const filterOptions = ['All', 'Product', 'Engineering', 'Artificial Intelligence', 'Research', 'Podcasts', 'Meetings']

  // Curated demo sessions with explicit DEMO badge
  const continueListeningCards = [
    {
      id: 'demo-1',
      title: 'Autonomous AI Agents & Memory Architecture',
      subtitle: 'Stanford AI Lab • 42m remaining',
      category: 'Podcasts',
      progress: 65,
      isDemo: true,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDSr4Ht5WNseGDiBtJ6DY9w7D8kCsqvGcOawI5U1sDPLlCzCwpaIrWt4I4KkE8ccTJ5kkl_OuzlCUDEeD7YRXPw5NYMIaTzEmEBL1v_LSfLt7ZITgHvBE_L4vV0vaeeYbB2whqupLYVS_ew_zvIFx5oVO3gXGxMKFhOta95aVh_W_xdYEpChY_zYQKSNLNASYU3PGKcZn0kpmGbKKYGKbJ4o_sLTIP3x5TEvUlKKw',
    },
    {
      id: 'demo-2',
      title: 'Q3 Product Strategy & Roadmap Review',
      subtitle: 'Exec Sync • 18m remaining',
      category: 'Meetings',
      progress: 30,
      isDemo: true,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAyHVcUjjbPSXRhhJXafp2hWma0yJxq19h3H3IlCfcdrgOZIObeN03eEUgX6srtljvCLOcWIEF5kXNZJ5zu2QPDoxUnW79XhJm9y7fznt1qlLVGYsl3GQez06aU29rMIzwrq0JlEJ7xOSXi1wzt61vVLzuzBrnHG_FW7wq74JYA0Zl45bjI1_kv7T_WkFJ1Gc5k2QHB3U6N0Pk_xvNoiv7t0badRQUdrC-x3NuB2w',
    },
    {
      id: 'demo-4',
      title: 'The Neuroscience of Deep Focus',
      subtitle: 'Huberman Lab • 55m remaining',
      category: 'Lectures',
      progress: 80,
      isDemo: true,
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDD5f3NiiI-3E-JM3GLyKFiz_Y-XvLDZjCCr5suabqJhQz9PHSmHjfJZiDIxNK4AsZ2nMSjFd5oPIzfJnmwvnGo1lskQ_F7pm0nVPV026uXFS1QIASKTBHj9vwAgUZDEFBJfaYEMNQMlHpLi4CQ12CSzVeQhM-iljgoJmWCCIKC5COgMToU1RoWaq7xHHcLFfOJ7eCzsOdDkqod_SEjM7FiEgHzG4bT32h44gSxwg',
    },
  ]

  const defaultRecentDemos = [
    {
      id: 'demo-3',
      title: 'TechCrunch Founder Pitch Session',
      subtitle: 'Demo Day Series A Prep • 2 speaker turns',
      category: 'Meetings',
      timeAgo: '2h ago',
      uploadTime: '2026-11-17T12:00:00Z',
      duration: '34:12',
      chaptersCount: 8,
      actionsCount: 3,
      isDemo: true,
      status: 'done',
      tags: ['Product', 'Engineering', 'Leadership', 'Meetings'],
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBEBiiuaICUKwh5LcT2ZeZ6eTUkhKEPl6vx4zRQ9-vUQQDO7XSW6EZ8BIACwRRPFKsKCM6mgQJJOblNJkLNVUw9UvOSTxMKuSY24uITsoZ_6awlcGH09EHn62su5-mIvypAjiZ-AHUqisV3gbzkCQEBI4AwxbYq49iJa1jzJFKVh6CfSU4vJo3T61nmDVZkh3109Ky2VD84tuok4YvRHpLRNR7QgAL0cPJvFL5_Sg',
    },
    {
      id: 'demo-5',
      title: 'Distributed Systems & Paxos Consensus',
      subtitle: 'MIT 6.824 Graduate Lecture • Keynote',
      category: 'Lectures',
      timeAgo: 'Yesterday',
      uploadTime: '2026-11-16T09:00:00Z',
      duration: '1:12:40',
      chaptersCount: 14,
      actionsCount: 5,
      isDemo: true,
      status: 'done',
      tags: ['Engineering', 'Distributed Systems', 'Research', 'Lectures'],
      cover: 'https://lh3.googleusercontent.com/aida-public/AB6AXuDP45tJqR-1RyVB6K96P2tdaDmhEGXg4Pm4FjKp0tPbCRglOVaiwaXkDRKq01UZxrFRrJYPuJxF3bG5Pj_upqHUxWoVL-JGIDPLbqq5ab_UYmLYCJrWaF9tAlhao45cSQHrjO6c3Yss3rH-1sqa24nDREZr6id3EqofVkalJ-tYyTqUm6kJa2VVX4bLAB3iyS-A4VyWdQ0SIBNBBIDQeRiq2V46oWOMdmVFNo7jww',
    },
  ]

  // Map real backend jobs into formatted items
  const realUploadItems = backendJobs.map((job) => {
    return {
      id: job.job_id,
      title: job.title || job.filename?.replace(/\.[^/.]+$/, '') || 'Studio Recording',
      filename: job.filename,
      subtitle: job.status === 'failed'
        ? `Failed at ${job.failed_stage || 'processing'} • ${job.error?.slice(0, 75) || 'Error occurred'}`
        : job.status === 'done'
        ? `Uploaded ${formatRelativeTime(job.upload_time)} • ${formatDuration(job.duration)}`
        : `Processing: ${job.status}...`,
      category: 'Podcasts',
      timeAgo: formatRelativeTime(job.upload_time),
      uploadTime: job.upload_time,
      duration: job.duration ? formatDuration(job.duration) : 'Audio',
      rawDuration: job.duration || 0,
      playbackPosition: job.playback_position || 0,
      chaptersCount: job.chapters_count || 0,
      actionsCount: job.actions_count || 0,
      status: job.status,
      error: job.error,
      failedStage: job.failed_stage,
      language: job.language,
      languageProbability: job.language_probability,
      tags: (job.tags && job.tags.length > 0) ? job.tags : ['Artificial Intelligence', 'Engineering'],
      isDemo: false,
    }
  })

  // Recordings with active playback progress to resume
  const inProgressRecordings = backendJobs.filter(
    (job) => job.status === 'done' && (job.playback_position || 0) > 5.0 && (job.duration ? job.playback_position < job.duration - 2 : true)
  )

  // Combine items based on source filter
  let displayRecentItems = []
  if (sourceFilter === 'uploads') {
    displayRecentItems = realUploadItems
  } else if (sourceFilter === 'demos') {
    displayRecentItems = defaultRecentDemos
  } else {
    displayRecentItems = [...realUploadItems, ...defaultRecentDemos]
  }

  const getFilterCount = (filter) => {
    if (filter === 'All') return displayRecentItems.length
    const target = filter.toLowerCase()
    return displayRecentItems.filter((item) => {
      const catMatch = (item.category || '').toLowerCase() === target
      const tagMatch = (item.tags || []).some((t) => t.toLowerCase().includes(target))
      const titleMatch = (item.title || '').toLowerCase().includes(target)
      return catMatch || tagMatch || titleMatch
    }).length
  }

  const filteredRecentItems = displayRecentItems.filter((item) => {
    if (activeFilter === 'All') return true
    const target = activeFilter.toLowerCase()
    const catMatch = (item.category || '').toLowerCase() === target
    const tagMatch = (item.tags || []).some((t) => t.toLowerCase().includes(target))
    const titleMatch = (item.title || '').toLowerCase().includes(target)
    return catMatch || tagMatch || titleMatch
  })

  return (
    <AppLayout subtitle="Home">
      <div className="flex flex-col w-full pb-48">
        {/* ── Dynamic Greeting Header & Filter Pills ─────────────── */}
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
                      Sign in to save your recordings
                    </span>
                  </div>
                )}
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant flex items-center gap-1.5 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
                Audio engine ready • {isAuthenticated ? realUploadItems.length : 0} user recordings • {defaultRecentDemos.length} demo sessions
              </span>
            </div>

            {/* Quick Action Buttons */}
            <div className="flex items-center gap-2">
              <button
                aria-label="Refresh library recordings"
                onClick={() => {
                  fetchJobs()
                  showToast('Neural acoustic index refreshed')
                }}
                className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-primary hover:text-on-surface hover:scale-105 active:scale-90 transition-all shadow-md group relative"
                title="Refresh library recordings"
              >
                <span className="material-symbols-outlined text-[20px]">sync</span>
              </button>
            </div>
          </div>

          {/* Filter Pills Carousel with Dynamic Counts and Disabled Empty State */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-2 -mx-4 px-4 sm:-mx-6 sm:px-6">
            {filterOptions.map((filter) => {
              const isActive = activeFilter === filter
              const count = getFilterCount(filter)
              const isDisabled = count === 0 && filter !== 'All'

              return (
                <button
                  key={filter}
                  disabled={isDisabled}
                  onClick={() => {
                    if (isDisabled) return
                    setActiveFilter(filter)
                    showToast(`${filter} filter applied`)
                  }}
                  className={`px-3.5 py-1.5 rounded-full font-label-md text-label-md whitespace-nowrap transition-all flex items-center gap-1.5 ${
                    isDisabled
                      ? 'bg-surface-container/40 text-on-surface-variant/40 border border-outline-variant/15 cursor-not-allowed opacity-45'
                      : isActive
                      ? 'bg-on-surface text-surface font-bold shadow-sm active:scale-95'
                      : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface active:scale-95'
                  }`}
                  title={isDisabled ? `No recordings available in ${filter}` : `${filter} (${count})`}
                >
                  {filter === 'Artificial Intelligence' && (
                    <span className="material-symbols-outlined text-[14px] text-primary">auto_awesome</span>
                  )}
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
        </section>

        {/* ── Hero Feature Banner ─────────────────────────────────── */}
        <section className="px-4 sm:px-6 mt-4">
          <div className="relative w-full rounded-xl bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low p-5 sm:p-7 overflow-hidden shadow-xl border border-outline-variant/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            {/* Ambient Glow Blobs */}
            <div className="absolute -top-12 -right-12 w-48 h-48 rounded-full bg-primary-container/20 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-10 -left-10 w-44 h-44 rounded-full bg-secondary-container/25 blur-3xl pointer-events-none" />

            <div className="relative z-10 flex flex-col gap-2.5 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit">
                <span className="material-symbols-outlined text-[14px]">graphic_eq</span>
                <span className="font-code-sm text-code-sm uppercase tracking-wider text-[10px]">
                  Whisper ASR • DistilBART Synthesis
                </span>
              </div>
              <h2 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-bold leading-tight">
                Turn every recording into knowledge
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">
                Upload lectures, podcasts, or meeting recordings. EchoTag automatically extracts timestamped transcripts, speaker turns, semantic chapters, and executive summaries.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  onClick={() => navigate('/upload')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-secondary text-on-secondary font-label-md text-label-md shadow-[0_0_18px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                  Upload Audio
                </button>
                <button
                  onClick={() => navigate('/explore')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-surface-container-highest text-on-surface font-label-md text-label-md active:scale-95 hover:bg-surface-container-high transition-all border border-outline-variant/30"
                >
                  Explore Library
                </button>
              </div>
            </div>

            {/* Logo Showcase Badge */}
            <div className="hidden md:flex flex-col items-center justify-center p-3 rounded-xl bg-surface-container-lowest/60 border border-outline-variant/30 shadow-inner relative z-10 shrink-0">
              <img
                src="/logo-full.png"
                alt="EchoTag Audio Intelligence"
                className="w-56 h-auto object-contain rounded-lg shadow-lg hover:scale-105 transition-transform"
              />
            </div>
          </div>
        </section>

        {/* ── Section: Continue Listening (Real in-progress recordings) ── */}
        {isAuthenticated && inProgressRecordings.length > 0 && (
          <section className="flex flex-col mt-7 gap-2 animate-fadeIn">
            <div className="flex items-center justify-between px-4 sm:px-6">
              <div className="flex flex-col">
                <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold flex items-center gap-2">
                  Continue Listening
                  <span className="px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider bg-secondary/20 text-secondary border border-secondary/30">
                    In Progress
                  </span>
                </h2>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  Pick up where you left off in your recent sessions
                </span>
              </div>
            </div>

            <div className="flex gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 pt-1 pb-3">
              {inProgressRecordings.map((job) => {
                const progPct = job.duration ? Math.min(100, Math.round((job.playback_position / job.duration) * 100)) : 0
                return (
                  <div
                    key={job.job_id}
                    className="w-56 sm:w-60 flex-shrink-0 flex flex-col p-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-200 group cursor-pointer relative shadow-sm"
                    onClick={() => navigate(`/player/${job.job_id}`)}
                  >
                    <div className="relative w-full h-24 rounded-lg overflow-hidden bg-surface-container-highest mb-2.5 flex items-center justify-center border border-outline-variant/20">
                      <WaveformThumb
                        filename={job.filename || job.title}
                        duration={job.duration || 60}
                        className="w-full h-full opacity-80 group-hover:opacity-100 transition-opacity"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
                      <div className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-surface-container-lowest/90 border border-secondary/40 text-secondary font-mono text-[10px] font-bold">
                        {formatDuration(job.playback_position)} / {formatDuration(job.duration)}
                      </div>
                    </div>

                    <h3 className="font-bold text-sm text-on-surface truncate group-hover:text-primary transition-colors">
                      {job.title || job.filename?.replace(/\.[^/.]+$/, '') || 'Studio Recording'}
                    </h3>
                    <div className="w-full bg-surface-container-highest h-1.5 rounded-full mt-2 overflow-hidden">
                      <div
                        className="bg-secondary h-full rounded-full transition-all"
                        style={{ width: `${progPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-on-surface-variant mt-1.5 flex justify-between">
                      <span>{progPct}% complete</span>
                      <span className="text-secondary font-semibold">Resume ▶</span>
                    </span>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* ── Section: Featured Demos ───────────────────────────────── */}
        <section className="flex flex-col mt-7 gap-2">
          <div className="flex items-center justify-between px-4 sm:px-6">
            <div className="flex flex-col">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold flex items-center gap-2">
                Featured demos
                <span className="px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider bg-primary/20 text-primary border border-primary/30">
                  Featured Demos
                </span>
              </h2>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                Pre-indexed demonstration datasets with speaker turns & keynotes
              </span>
            </div>
            <button
              onClick={() => navigate('/explore')}
              className="font-label-md text-label-md text-secondary hover:underline"
            >
              See all
            </button>
          </div>

          {/* Horizontal Scroll List */}
          <div className="flex gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 pt-1 pb-3">
            {continueListeningCards.map((card) => (
              <div
                key={card.id}
                className="w-48 sm:w-52 flex-shrink-0 flex flex-col p-2.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-200 group cursor-pointer relative"
                onClick={() => navigate(`/player/${card.id}`)}
              >
                <div className="relative w-full aspect-square rounded-lg overflow-hidden bg-surface-container-highest mb-2.5">
                  <img
                    src={card.cover}
                    alt={card.title}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-surface-container-lowest/90 border border-primary/30 text-primary font-mono text-[9px] uppercase font-bold">
                    DEMO
                  </div>
                  <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
                  <button
                    aria-label="Play Track"
                    onClick={(e) => {
                      e.stopPropagation()
                      loadTrack(card.id, { title: card.title, cover_art: card.cover })
                      navigate(`/player/${card.id}`)
                    }}
                    className="absolute bottom-2 right-2 w-10 h-10 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-[0_4px_16px_rgba(83,224,118,0.5)] transform translate-y-1 group-hover:translate-y-0 transition-transform active:scale-95"
                  >
                    <span className="material-symbols-outlined text-[22px]">play_arrow</span>
                  </button>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-body-md text-body-md text-on-surface font-semibold truncate group-hover:text-primary transition-colors">
                    {card.title}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant truncate mt-0.5">
                    {card.subtitle}
                  </span>
                  <div className="w-full h-1 bg-surface-container-highest rounded-full overflow-hidden mt-2">
                    <div
                      className="h-full bg-secondary rounded-full shadow-[0_0_6px_rgba(83,224,118,0.7)]"
                      style={{ width: `${card.progress}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── Section 2: Recently Uploaded ────────────────────────── */}
        <section className="flex flex-col mt-7 gap-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex flex-col">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                Recently Uploaded
              </h2>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                Live transcriptions, semantic chapters & error status
              </span>
            </div>

            {/* Source Toggle: All / My Uploads / Curated Demos */}
            <div className="inline-flex items-center p-1 rounded-lg bg-surface-container-high border border-outline-variant/30 text-xs self-start sm:self-auto">
              <button
                onClick={() => setSourceFilter('all')}
                className={`px-3 py-1 rounded-md font-medium transition-all ${
                  sourceFilter === 'all'
                    ? 'bg-primary text-on-primary font-bold shadow'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                All ({realUploadItems.length + defaultRecentDemos.length})
              </button>
              <button
                onClick={() => setSourceFilter('uploads')}
                className={`px-3 py-1 rounded-md font-medium transition-all ${
                  sourceFilter === 'uploads'
                    ? 'bg-primary text-on-primary font-bold shadow'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                My Uploads ({realUploadItems.length})
              </button>
              <button
                onClick={() => setSourceFilter('demos')}
                className={`px-3 py-1 rounded-md font-medium transition-all ${
                  sourceFilter === 'demos'
                    ? 'bg-primary text-on-primary font-bold shadow'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Demos ({defaultRecentDemos.length})
              </button>
            </div>
          </div>

          {/* Uploads List Cards */}
          <div className="flex flex-col gap-2 px-4 sm:px-6 mt-1">
            {filteredRecentItems.length === 0 ? (
              <div className="p-8 rounded-xl bg-surface-container text-center border border-dashed border-outline-variant/40 flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[36px] text-on-surface-variant">audio_file</span>
                <span className="font-body-md text-on-surface font-semibold">No recordings found in this filter</span>
                <span className="font-body-sm text-on-surface-variant">Upload an audio file to start analyzing</span>
                <button
                  onClick={() => navigate('/upload')}
                  className="mt-2 px-4 py-2 rounded-full bg-secondary text-on-secondary font-bold text-xs"
                >
                  Upload Now
                </button>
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
                    {/* Thumbnail: procedural waveform for uploads, photo cover for demos */}
                    <div className="relative w-14 h-14 rounded-lg overflow-hidden flex-shrink-0">
                      {item.isDemo ? (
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

                    {/* Metadata Content */}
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
                          {item.isDemo && (
                            <span className="px-1.5 py-0.2 rounded bg-primary/20 text-primary border border-primary/30 text-[9px] font-mono font-bold uppercase shrink-0">
                              DEMO
                            </span>
                          )}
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

                      {/* Status Badges */}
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
                              Processed • {item.chaptersCount === 1 ? '1 chapter' : `${item.chaptersCount} chapters`}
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
                                <span className="material-symbols-outlined text-[11px]">task_alt</span>
                                {item.actionsCount === 1 ? '1 action item' : `${item.actionsCount} action items`}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Actions Menu / Buttons */}
                    <div className="flex items-center gap-1 shrink-0 ml-2">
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

                      {!item.isDemo && (
                        <button
                          onClick={(e) => handleDelete(e, item.id, item.title)}
                          className="w-8 h-8 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-red-400 hover:bg-surface-container-highest transition-colors opacity-80 group-hover:opacity-100"
                          title="Delete recording"
                        >
                          <span className="material-symbols-outlined text-[18px]">delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        {/* ── Section 3: Feature Highlights (Bottom of Feed) ─────── */}
        <section className="flex flex-col mt-8 gap-3 px-4 sm:px-6">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
            Studio Intelligence Engine
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 backdrop-blur-sm border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">short_text</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-body-md text-on-surface font-bold">Instant AI Summaries</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  Executive brevity at your fingertips. Generate 1-minute executive TL;DRs or deep multi-page synthesis in seconds.
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3 p-4 rounded-xl bg-surface-container-high/60 backdrop-blur-sm border border-outline-variant/20">
              <div className="w-10 h-10 rounded-lg bg-secondary/10 flex items-center justify-center text-secondary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">segment</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body-md text-body-md text-on-surface font-bold">Smart Semantic Chapters</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  Adaptive TextTiling topic segmentation splits prolonged lectures and podcasts into logical jump points.
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </AppLayout>
  )
}
