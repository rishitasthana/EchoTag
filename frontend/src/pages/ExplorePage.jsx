import React, { useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getRecentJobs } from '../api/client'
import { usePlayer } from '../context/usePlayer'

const TOPICS = [
  'All Topics',
  'Machine Learning',
  'Leadership',
  'Design Systems',
  'Finance',
  'System Architecture',
  'Interview Prep',
]

const CURATED_CHAPTERS = [
  {
    id: 'ch-1',
    source: 'AI Frontiers #88',
    timeRange: '08:42 → 19:15',
    title: 'Transformers vs. State-Space (Mamba Architecture)',
    insight: '5x inference throughput at linear context scale',
    tag: 'Machine Learning',
    durationMinutes: 11,
    icon: 'psychology',
  },
  {
    id: 'ch-2',
    source: 'Stanford CS229',
    timeRange: '24:10 → 38:50',
    title: 'Markov Decision Processes & Bellman Optimality',
    insight: 'Convergence guarantees under discounted infinite horizons',
    tag: 'Machine Learning',
    durationMinutes: 14,
    icon: 'school',
  },
  {
    id: 'ch-3',
    source: 'Engineering All-Hands',
    timeRange: '04:15 → 16:30',
    title: 'Zero-Downtime Database Migration Runbook',
    insight: 'Dual-write proxy architecture eliminates lock contention',
    tag: 'System Architecture',
    durationMinutes: 12,
    icon: 'storage',
  },
  {
    id: 'ch-4',
    source: 'Product Strategy Review',
    timeRange: '12:00 → 29:45',
    title: 'Monetization & Enterprise SLA Tiering',
    insight: 'Gross margin expanded to 82% with dedicated compute quotas',
    tag: 'Leadership',
    durationMinutes: 17,
    icon: 'trending_up',
  },
]

export default function ExplorePage() {
  const navigate = useNavigate()
  const { loadTrack, showToast } = usePlayer()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTopic, setSelectedTopic] = useState('All Topics')
  const [selectedDuration, setSelectedDuration] = useState('All')
  const [jobs, setJobs] = useState([])

  useEffect(() => {
    async function loadData() {
      try {
        const res = await getRecentJobs(30)
        setJobs(res.jobs || [])
      } catch (e) {
        console.error(e)
      }
    }
    loadData()
  }, [])

  const filteredChapters = useMemo(() => {
    return CURATED_CHAPTERS.filter((ch) => {
      const matchesSearch =
        !searchQuery.trim() ||
        ch.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        ch.insight.toLowerCase().includes(searchQuery.toLowerCase()) ||
        ch.source.toLowerCase().includes(searchQuery.toLowerCase())
      const matchesTopic = selectedTopic === 'All Topics' || ch.tag === selectedTopic
      return matchesSearch && matchesTopic
    })
  }, [searchQuery, selectedTopic])

  const filteredJobs = useMemo(() => {
    return jobs.filter((j) => {
      if (!searchQuery.trim()) return true
      return (j.filename || '').toLowerCase().includes(searchQuery.toLowerCase())
    })
  }, [jobs, searchQuery])

  return (
    <AppLayout subtitle="Explore">
      <div className="flex flex-col w-full px-4 sm:px-6 pb-12 gap-6">
        {/* ── Discovery Hero & Search Bar ────────────────────────── */}
        <div className="flex flex-col gap-3 pt-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="inline-flex w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
              <span className="font-label text-xs uppercase tracking-wider text-primary font-bold">
                Acoustic Search Engine
              </span>
            </div>
            <span className="font-mono text-xs text-on-surface-variant flex items-center gap-1 bg-surface-container-high px-2.5 py-0.5 rounded-full border border-outline-variant/30">
              <span className="material-symbols-outlined text-[14px] text-tertiary">memory</span>
              Indexed {jobs.length + 12} recordings
            </span>
          </div>

          {/* Search Input Control */}
          <div className="relative flex items-center w-full">
            <div className="absolute left-4 flex items-center pointer-events-none text-on-surface-variant">
              <span className="material-symbols-outlined text-[20px]">search</span>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search recordings, topics, transcripts..."
              className="w-full h-13 py-3 pl-11 pr-24 rounded-xl bg-surface-container text-on-surface placeholder:text-on-surface-variant/60 font-body text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:bg-surface-container-high transition-all shadow-md border border-outline-variant/30"
            />
            <div className="absolute right-2 flex items-center gap-1">
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="w-8 h-8 rounded-lg text-on-surface-variant hover:text-on-surface flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              )}
              <button
                onClick={() => showToast('Voice acoustic search query ready')}
                className="w-9 h-9 rounded-lg bg-surface-container-highest/60 hover:bg-surface-container-highest text-on-surface-variant hover:text-primary flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">mic</span>
              </button>
              <button
                onClick={() => showToast('Filter tuning panel')}
                className="w-9 h-9 rounded-lg bg-surface-container-highest text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">tune</span>
              </button>
            </div>
          </div>

          {/* Quick Duration Filters */}
          <div className="flex items-center gap-2 pt-1 overflow-x-auto no-scrollbar">
            <span className="font-label text-xs text-on-surface-variant shrink-0 flex items-center gap-1">
              <span className="material-symbols-outlined text-[14px]">timelapse</span>
              Span:
            </span>
            {['All', 'Short (<15m)', 'Medium (15-45m)', 'Deep Dive (>45m)'].map((span) => (
              <button
                key={span}
                onClick={() => setSelectedDuration(span)}
                className={`px-3 py-1 rounded-full font-label text-xs whitespace-nowrap transition-colors ${
                  selectedDuration === span
                    ? 'bg-secondary text-on-secondary font-bold shadow-md'
                    : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                }`}
              >
                {span}
              </button>
            ))}
          </div>
        </div>

        {/* ── Topic Filter Scroll Rail ───────────────────────────── */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:-mx-6 sm:px-6">
          {TOPICS.map((t) => {
            const isSelected = selectedTopic === t
            return (
              <button
                key={t}
                onClick={() => setSelectedTopic(t)}
                className={`px-4 py-1.5 rounded-full font-label text-xs sm:text-sm shrink-0 transition-all active:scale-95 flex items-center gap-1.5 ${
                  isSelected
                    ? 'bg-primary text-on-primary font-bold shadow-[0_0_14px_rgba(214,186,255,0.35)]'
                    : 'bg-surface-container-high text-on-surface hover:bg-surface-container-highest'
                }`}
              >
                {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-on-primary" />}
                {t}
              </button>
            )
          })}
        </div>

        {/* ── Section: Curated Smart Chapters ─────────────────────── */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[20px]">auto_read_play</span>
              <h2 className="font-headline text-lg sm:text-xl font-bold text-on-surface">Curated Smart Chapters</h2>
            </div>
            <span className="font-label text-xs text-primary font-semibold">
              {filteredChapters.length} Chapters
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredChapters.map((ch) => (
              <div
                key={ch.id}
                className="group relative rounded-xl bg-surface-container p-4 flex flex-col justify-between gap-3 shadow-md hover:bg-surface-container-high border border-outline-variant/20 transition-all cursor-pointer"
                onClick={() => {
                  if (jobs.length > 0) navigate(`/player/${jobs[0].job_id}`)
                  else navigate('/upload')
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-lg bg-surface-container-highest relative overflow-hidden shrink-0 shadow-sm flex items-center justify-center">
                      <span className="material-symbols-outlined text-primary text-[24px]">
                        {ch.icon}
                      </span>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs text-primary px-2 py-0.5 rounded-full bg-primary/10 font-semibold">
                          {ch.timeRange}
                        </span>
                        <span className="font-label text-xs text-on-surface-variant truncate">
                          • {ch.source}
                        </span>
                      </div>
                      <h3 className="font-body text-sm font-bold text-on-surface truncate mt-1 group-hover:text-primary transition-colors">
                        {ch.title}
                      </h3>
                    </div>
                  </div>

                  <button
                    aria-label="Play chapter"
                    onClick={(e) => {
                      e.stopPropagation()
                      if (jobs.length > 0) {
                        loadTrack(jobs[0].job_id, { title: ch.title })
                      } else {
                        navigate('/upload')
                      }
                    }}
                    className="w-10 h-10 rounded-full bg-secondary text-on-secondary shadow-[0_0_14px_rgba(83,224,118,0.4)] flex items-center justify-center shrink-0 active:scale-90 transition-transform"
                  >
                    <span className="material-symbols-outlined text-[20px]">play_arrow</span>
                  </button>
                </div>

                {/* Synthetic Highlight Pill */}
                <div className="rounded-lg bg-surface-container-lowest p-2.5 flex items-center justify-between gap-2 border border-outline-variant/20">
                  <div className="flex items-center gap-1.5 min-w-0 text-on-surface">
                    <span className="material-symbols-outlined text-secondary text-[16px] shrink-0">bolt</span>
                    <span className="font-body text-xs truncate text-on-surface-variant">
                      <strong className="text-secondary font-semibold">Key Insight:</strong> {ch.insight}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── Section: Workspace Uploads Matching Query ───────────── */}
        <div className="flex flex-col gap-3 mt-4">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-lg sm:text-xl font-bold text-on-surface">
              Workspace Sessions {searchQuery && `("${searchQuery}")`}
            </h2>
            <span className="font-label text-xs text-on-surface-variant">
              {filteredJobs.length} results
            </span>
          </div>

          {filteredJobs.length === 0 ? (
            <div className="p-6 rounded-xl bg-surface-container text-center text-on-surface-variant text-sm">
              No matching sessions found. Try a different query.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {filteredJobs.map((j) => (
                <div
                  key={j.job_id}
                  onClick={() => navigate(`/player/${j.job_id}`)}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-surface-container-highest flex items-center justify-center flex-shrink-0">
                      <span className="material-symbols-outlined text-[20px] text-primary">graphic_eq</span>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-body text-sm font-semibold text-on-surface truncate group-hover:text-primary transition-colors">
                        {j.filename}
                      </span>
                      <span className="font-label text-xs text-on-surface-variant">
                        Status: {j.status} • {j.upload_time ? new Date(j.upload_time).toLocaleDateString() : 'Recent'}
                      </span>
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-on-surface-variant group-hover:translate-x-1 transition-transform">
                    chevron_right
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}
