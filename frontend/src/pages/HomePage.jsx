import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getRecentJobs } from '../api/client'
import { usePlayer } from '../context/usePlayer'

export default function HomePage() {
  const navigate = useNavigate()
  const { loadTrack, currentJobId, isPlaying } = usePlayer()
  const [recentJobs, setRecentJobs] = useState([])
  const [activeFilter, setActiveFilter] = useState('All')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchJobs() {
      try {
        const data = await getRecentJobs(10)
        setRecentJobs(data.jobs || [])
      } catch (err) {
        console.error('Failed to fetch recent jobs:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchJobs()
  }, [])

  const filterOptions = ['All', 'Podcasts', 'Lectures', 'Meetings', 'AI Smart Tags']

  // Curated demo sessions for "Continue Listening" carousel
  const featuredTracks = [
    {
      id: 'demo-1',
      title: 'Autonomous AI Agents & Memory Architecture',
      subtitle: 'Stanford AI Lab • 42m remaining',
      tag: 'Neural v4.8',
      progress: 68,
      gradient: 'from-primary-container/20 to-secondary/20',
      icon: 'psychology',
    },
    {
      id: 'demo-2',
      title: 'State Space Models & Mamba Architecture',
      subtitle: 'AI Frontiers #88 • 18m remaining',
      tag: 'Deep Learning',
      progress: 35,
      gradient: 'from-secondary/20 to-tertiary/20',
      icon: 'memory',
    },
    {
      id: 'demo-3',
      title: 'Product Strategy & Vector Search Consensus',
      subtitle: 'Executive Review • 52m remaining',
      tag: 'Strategy',
      progress: 82,
      gradient: 'from-tertiary/20 to-primary/20',
      icon: 'hub',
    },
  ]

  return (
    <AppLayout subtitle="Home">
      <div className="flex flex-col w-full pb-8">
        {/* ── Greeting Header & Filter Pills ─────────────────────── */}
        <section className="flex flex-col px-4 sm:px-6 pt-4 gap-2">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <h1 className="font-headline text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight">
                Good evening, Maya
              </h1>
              <span className="font-body text-xs text-on-surface-variant flex items-center gap-1.5 mt-0.5">
                <span className="w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
                Audio engine ready • {recentJobs.length} sessions indexed
              </span>
            </div>
            <button
              aria-label="Audio Intelligence Sync"
              onClick={() => navigate('/upload')}
              className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-primary hover:text-on-surface hover:scale-105 active:scale-95 transition-all shadow-md"
            >
              <span className="material-symbols-outlined text-[20px]">bolt</span>
            </button>
          </div>

          {/* Filter Pills Carousel */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-2 -mx-4 px-4 sm:-mx-6 sm:px-6">
            {filterOptions.map((filter) => {
              const isActive = activeFilter === filter
              return (
                <button
                  key={filter}
                  onClick={() => setActiveFilter(filter)}
                  className={`px-4 py-1.5 rounded-full font-label text-xs sm:text-sm whitespace-nowrap transition-all active:scale-95 flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-on-surface text-surface font-bold shadow-md'
                      : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {filter === 'AI Smart Tags' && (
                    <span className="material-symbols-outlined text-[14px] text-primary">auto_awesome</span>
                  )}
                  {filter}
                </button>
              )
            })}
          </div>
        </section>

        {/* ── Hero Feature Banner ─────────────────────────────────── */}
        <section className="px-4 sm:px-6 mt-4">
          <div className="relative w-full rounded-2xl bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low p-6 sm:p-8 overflow-hidden shadow-2xl border border-outline-variant/30">
            {/* Ambient Glow Blobs */}
            <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full bg-primary-container/20 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-16 -left-16 w-56 h-56 rounded-full bg-secondary-container/20 blur-3xl pointer-events-none" />

            <div className="relative z-10 flex flex-col gap-3 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit">
                <span className="material-symbols-outlined text-[14px]">graphic_eq</span>
                <span className="font-mono text-[11px] uppercase tracking-wider font-semibold">
                  Whisper ASR • DistilBART Synthesis
                </span>
              </div>
              <h2 className="font-headline text-2xl sm:text-4xl font-extrabold text-on-surface leading-tight tracking-tight">
                Turn every recording into structured knowledge
              </h2>
              <p className="font-body text-sm sm:text-base text-on-surface-variant leading-relaxed">
                Upload lectures, podcasts, or meeting recordings. EchoTag automatically generates timestamped transcripts,
                speaker diarization, semantic chapters, and executive summaries.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  onClick={() => navigate('/upload')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-secondary text-on-secondary font-label text-sm font-bold shadow-[0_0_20px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">cloud_upload</span>
                  Upload Audio
                </button>
                <button
                  onClick={() => navigate('/explore')}
                  className="flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-surface-container-highest text-on-surface font-label text-sm font-semibold hover:bg-surface-container-high active:scale-95 transition-all border border-outline-variant/30"
                >
                  Explore Library
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ── Section 1: Continue Listening ───────────────────────── */}
        <section className="flex flex-col mt-8 gap-3">
          <div className="flex items-center justify-between px-4 sm:px-6">
            <div className="flex flex-col">
              <h2 className="font-headline text-lg sm:text-xl font-bold text-on-surface">Continue Listening</h2>
              <span className="font-label text-xs text-on-surface-variant">Jump straight into highlighted bookmarks</span>
            </div>
            <button onClick={() => navigate('/explore')} className="font-label text-xs sm:text-sm text-secondary hover:underline font-semibold">
              See all
            </button>
          </div>

          <div className="flex gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 pt-1 pb-3">
            {featuredTracks.map((track) => (
              <div
                key={track.id}
                className="w-56 sm:w-64 flex-shrink-0 flex flex-col p-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-200 group cursor-pointer"
                onClick={() => {
                  if (recentJobs.length > 0) {
                    navigate(`/player/${recentJobs[0].job_id}`)
                  } else {
                    navigate('/upload')
                  }
                }}
              >
                {/* Artwork / Wave Thumbnail */}
                <div className={`relative w-full aspect-square rounded-lg overflow-hidden bg-gradient-to-tr ${track.gradient} bg-surface-container-highest mb-3 flex items-center justify-center shadow-inner`}>
                  <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
                  <span className="material-symbols-outlined text-[48px] text-primary/70 animate-pulse">
                    {track.icon}
                  </span>
                  <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-surface-container-lowest/90 text-primary font-mono text-[10px] tracking-wider uppercase font-semibold">
                    {track.tag}
                  </div>
                  <button
                    aria-label="Play Track"
                    onClick={(e) => {
                      e.stopPropagation()
                      if (recentJobs.length > 0) {
                        loadTrack(recentJobs[0].job_id, { title: track.title })
                      } else {
                        navigate('/upload')
                      }
                    }}
                    className="absolute bottom-2.5 right-2.5 w-11 h-11 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-[0_4px_16px_rgba(83,224,118,0.5)] transform translate-y-1 group-hover:translate-y-0 transition-transform active:scale-95"
                  >
                    <span className="material-symbols-outlined text-[24px]">play_arrow</span>
                  </button>
                </div>

                <div className="flex flex-col min-w-0">
                  <span className="font-body text-sm font-bold text-on-surface truncate group-hover:text-primary transition-colors">
                    {track.title}
                  </span>
                  <span className="font-label text-xs text-on-surface-variant truncate mt-0.5">
                    {track.subtitle}
                  </span>
                  {/* Progress bar */}
                  <div className="w-full h-1 bg-surface-container-highest rounded-full overflow-hidden mt-3">
                    <div
                      className="h-full bg-secondary rounded-full shadow-[0_0_8px_rgba(83,224,118,0.5)]"
                      style={{ width: `${track.progress}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── Section 2: Recent Sessions (Live from DB) ───────────── */}
        <section className="flex flex-col mt-8 gap-3 px-4 sm:px-6">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <h2 className="font-headline text-lg sm:text-xl font-bold text-on-surface">Recent Sessions</h2>
              <span className="font-label text-xs text-on-surface-variant">Processed recordings in your workspace</span>
            </div>
            <button
              onClick={() => navigate('/upload')}
              className="px-3 py-1 rounded-full bg-surface-container-high text-xs font-label text-primary hover:text-on-surface transition-colors"
            >
              + New Upload
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center p-8 text-on-surface-variant">
              <div className="spinner w-8 h-8 mr-3" />
              <span>Loading workspace recordings…</span>
            </div>
          ) : recentJobs.length === 0 ? (
            <div className="p-6 rounded-xl bg-surface-container-low border border-dashed border-outline-variant/40 flex flex-col items-center justify-center text-center gap-2">
              <span className="material-symbols-outlined text-4xl text-on-surface-variant">audio_file</span>
              <p className="font-body text-sm text-on-surface-variant">No recordings uploaded yet.</p>
              <button
                onClick={() => navigate('/upload')}
                className="mt-2 px-4 py-1.5 rounded-full bg-secondary text-on-secondary font-label text-xs font-bold shadow-md"
              >
                Upload your first audio file
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {recentJobs.map((job) => {
                const isComplete = job.status === 'done'
                const isFailed = job.status === 'failed'
                const isCurrent = currentJobId === job.job_id

                return (
                  <div
                    key={job.job_id}
                    onClick={() => navigate(`/player/${job.job_id}`)}
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-150 cursor-pointer group active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-lg bg-surface-container-highest flex-shrink-0 relative overflow-hidden flex items-center justify-center shadow-sm">
                        <span className={`material-symbols-outlined text-[24px] ${isComplete ? 'text-secondary' : isFailed ? 'text-error' : 'text-primary animate-pulse'}`}>
                          {isComplete ? 'graphic_eq' : isFailed ? 'error' : 'hourglass_top'}
                        </span>
                      </div>
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-body text-sm font-bold text-on-surface truncate group-hover:text-primary transition-colors">
                            {job.filename || 'Audio Recording'}
                          </span>
                          <span
                            className={`font-mono text-[9px] px-1.5 py-0.5 rounded-full uppercase tracking-wider font-semibold ${
                              isComplete
                                ? 'bg-secondary/15 text-secondary'
                                : isFailed
                                ? 'bg-error/20 text-error'
                                : 'bg-primary/15 text-primary'
                            }`}
                          >
                            {job.status}
                          </span>
                        </div>
                        <span className="font-label text-xs text-on-surface-variant truncate mt-0.5">
                          ID: {job.job_id.slice(0, 8)} •{' '}
                          {job.upload_time ? new Date(job.upload_time).toLocaleDateString() : 'Recent'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          loadTrack(job.job_id, { title: job.filename })
                        }}
                        className={`w-9 h-9 rounded-full flex items-center justify-center transition-all ${
                          isCurrent && isPlaying
                            ? 'bg-secondary text-on-secondary shadow-md'
                            : 'bg-surface-container-highest text-on-surface hover:bg-secondary hover:text-on-secondary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[20px]">
                          {isCurrent && isPlaying ? 'pause' : 'play_arrow'}
                        </span>
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* ── Section 3: AI Playlists & Collections ──────────────── */}
        <section className="flex flex-col mt-8 gap-3 px-4 sm:px-6">
          <div className="flex items-center justify-between">
            <div className="flex flex-col">
              <h2 className="font-headline text-lg sm:text-xl font-bold text-on-surface">Your AI Playlists</h2>
              <span className="font-label text-xs text-on-surface-variant">Auto-clustered by semantic topic tags</span>
            </div>
            <button
              onClick={() => navigate('/explore')}
              className="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[
              {
                title: 'College & Lectures',
                meta: 'Smart notes • Equations',
                count: '18 audio',
                gradient: 'from-primary-container/20 to-secondary/20',
                icon: 'school',
              },
              {
                title: 'Exec Meetings',
                meta: 'Action items • Deadlines',
                count: '12 audio',
                gradient: 'from-secondary/20 to-tertiary/20',
                icon: 'groups',
              },
              {
                title: 'Tech & AI Dives',
                meta: 'Key quotes • Code snips',
                count: '29 audio',
                gradient: 'from-tertiary/20 to-primary/20',
                icon: 'terminal',
              },
              {
                title: 'Saved Insights',
                meta: 'Pinned clips • Bookmarks',
                count: '44 quotes',
                gradient: 'from-primary/20 to-secondary/20',
                icon: 'bookmark',
              },
            ].map((col) => (
              <div
                key={col.title}
                onClick={() => navigate('/explore')}
                className="flex flex-col p-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all cursor-pointer group active:scale-[0.98]"
              >
                <div
                  className={`relative w-full aspect-square rounded-lg overflow-hidden bg-gradient-to-tr ${col.gradient} bg-surface-container-highest mb-2.5 flex items-center justify-center shadow-inner`}
                >
                  <span className="material-symbols-outlined text-[36px] text-primary/60">
                    {col.icon}
                  </span>
                  <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-surface-container-lowest/80 text-secondary font-mono text-[10px] font-semibold">
                    {col.count}
                  </div>
                </div>
                <span className="font-body text-sm font-bold text-on-surface truncate group-hover:text-secondary transition-colors">
                  {col.title}
                </span>
                <span className="font-label text-xs text-on-surface-variant truncate mt-0.5">
                  {col.meta}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* ── Section 4: EchoTag Intelligence Features ───────────── */}
        <section className="flex flex-col mt-8 gap-3 px-4 sm:px-6">
          <div className="flex flex-col">
            <h2 className="font-headline text-lg sm:text-xl font-bold text-on-surface">EchoTag Intelligence</h2>
            <span className="font-label text-xs text-on-surface-variant">Built directly into your playback experience</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                title: 'Instant AI Summaries',
                desc: 'Executive brevity at your fingertips. Generate 1-minute executive TL;DRs or deep multi-page synthesis in seconds.',
                icon: 'short_text',
                color: 'text-primary bg-primary/10',
              },
              {
                title: 'Smart Semantic Chapters',
                desc: 'Auto-detected topical segments split prolonged lectures and 3-hour podcasts into logical jump points.',
                icon: 'segment',
                color: 'text-secondary bg-secondary/10',
              },
              {
                title: 'Synced Interactive Transcripts',
                desc: 'Tap any word in the transcript to jump audio playback instantly with millisecond timestamp precision.',
                icon: 'subtitles',
                color: 'text-tertiary bg-tertiary/10',
              },
              {
                title: 'Action Item Extraction',
                desc: 'Auto-identifies assigned owners, deadlines, decisions, and follow-ups straight from spoken conversation.',
                icon: 'checklist',
                color: 'text-primary-container bg-primary-container/20',
              },
            ].map((f) => (
              <div
                key={f.title}
                className="flex items-start gap-3 p-4 rounded-xl bg-surface-container border border-outline-variant/20 hover:border-outline-variant/40 transition-colors"
              >
                <div className={`w-10 h-10 rounded-lg ${f.color} flex items-center justify-center flex-shrink-0 shadow-sm`}>
                  <span className="material-symbols-outlined text-[22px]">{f.icon}</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-body text-sm font-bold text-on-surface">{f.title}</span>
                  <span className="font-body text-xs text-on-surface-variant mt-1 leading-relaxed">
                    {f.desc}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppLayout>
  )
}
