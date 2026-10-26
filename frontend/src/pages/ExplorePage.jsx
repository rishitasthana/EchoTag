import React, { useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import WaveformThumb from '../components/WaveformThumb'
import { FEATURED_EXPLORE_ITEMS } from '../data/demoData'
import { getRecentJobs, searchRecordings } from '../api/client'
import { usePlayer } from '../context/usePlayer'
import { formatDuration } from '../utils/formatters'

const TOPICS = [
  'All Topics',
  'Artificial Intelligence',
  'Engineering',
  'Product',
  'Research',
  'Systems',
  'Leadership',
]

const SPANS = [
  { label: 'All', id: 'All' },
  { label: 'Short (<15m)', id: 'short', max: 900 },
  { label: 'Medium (15-45m)', id: 'medium', min: 900, max: 2700 },
  { label: 'Deep Dive (>45m)', id: 'deep', min: 2700 },
]

export default function ExplorePage() {
  const navigate = useNavigate()
  const { loadTrack, showToast } = usePlayer()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTopic, setSelectedTopic] = useState('All Topics')
  const [selectedSpan, setSelectedSpan] = useState('All')
  const [userJobs, setUserJobs] = useState([])
  const [semanticResults, setSemanticResults] = useState([])
  const [isSearching, setIsSearching] = useState(false)

  // Fetch real user jobs
  useEffect(() => {
    async function fetchUserJobs() {
      try {
        const data = await getRecentJobs()
        setUserJobs(data.jobs || [])
      } catch (err) {
        console.warn('Failed to load user jobs in explore:', err)
      }
    }
    fetchUserJobs()
  }, [])

  // Debounced semantic search
  useEffect(() => {
    if (!searchQuery.trim() || searchQuery.trim().length < 2) {
      setSemanticResults([])
      setIsSearching(false)
      return
    }

    const timer = setTimeout(async () => {
      setIsSearching(true)
      try {
        const res = await searchRecordings(searchQuery.trim())
        setSemanticResults(res.results || [])
      } catch (err) {
        console.warn('Semantic search error:', err)
      } finally {
        setIsSearching(false)
      }
    }, 400)

    return () => clearTimeout(timer)
  }, [searchQuery])

  const filteredItems = useMemo(() => {
    return FEATURED_EXPLORE_ITEMS.filter((item) => {
      // Query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchTitle = item.title?.toLowerCase().includes(q)
        const matchSub = item.subtitle?.toLowerCase().includes(q)
        const matchSummary = item.summary?.toLowerCase().includes(q)
        if (!matchTitle && !matchSub && !matchSummary) return false
      }

      // Topic filter
      if (selectedTopic !== 'All Topics') {
        const top = selectedTopic.toLowerCase()
        const tags = item.tags || []
        const hasTag = tags.some((t) => t.toLowerCase().includes(top))
        const cat = (item.category || '').toLowerCase()
        const titleMatch = (item.title || '').toLowerCase().includes(top)
        const subMatch = (item.subtitle || '').toLowerCase().includes(top)
        if (!hasTag && !cat.includes(top) && !titleMatch && !subMatch) {
          return false
        }
      }

      // Span filter
      if (selectedSpan !== 'All') {
        const spanObj = SPANS.find((s) => s.id === selectedSpan)
        if (spanObj) {
          if (spanObj.min && item.duration < spanObj.min) return false
          if (spanObj.max && item.duration > spanObj.max) return false
        }
      }

      return true
    })
  }, [searchQuery, selectedTopic, selectedSpan])

  const filteredUserJobs = useMemo(() => {
    return userJobs.filter((job) => {
      if (job.status !== 'done') return false
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const titleMatch = (job.title || '').toLowerCase().includes(q)
        const fnMatch = (job.filename || '').toLowerCase().includes(q)
        if (!titleMatch && !fnMatch) return false
      }
      if (selectedTopic !== 'All Topics') {
        const top = selectedTopic.toLowerCase()
        const tags = job.tags || []
        const hasTag = tags.some((t) => t.toLowerCase().includes(top))
        const titleMatch = (job.title || '').toLowerCase().includes(top)
        if (!hasTag && !titleMatch) return false
      }
      if (selectedSpan !== 'All') {
        const spanObj = SPANS.find((s) => s.id === selectedSpan)
        if (spanObj) {
          if (spanObj.min && (job.duration || 0) < spanObj.min) return false
          if (spanObj.max && (job.duration || 0) > spanObj.max) return false
        }
      }
      return true
    })
  }, [userJobs, searchQuery, selectedTopic, selectedSpan])

  const getTopicCount = (t) => {
    if (t === 'All Topics') {
      return FEATURED_EXPLORE_ITEMS.length + userJobs.filter((j) => j.status === 'done').length
    }
    const top = t.toLowerCase()
    const demoCount = FEATURED_EXPLORE_ITEMS.filter((item) => {
      const tags = item.tags || []
      const hasTag = tags.some((tag) => tag.toLowerCase().includes(top))
      const cat = (item.category || '').toLowerCase()
      const titleMatch = (item.title || '').toLowerCase().includes(top)
      return hasTag || cat.includes(top) || titleMatch
    }).length
    const userCount = userJobs.filter((job) => {
      if (job.status !== 'done') return false
      const tags = job.tags || []
      const hasTag = tags.some((tag) => tag.toLowerCase().includes(top))
      const titleMatch = (job.title || '').toLowerCase().includes(top)
      return hasTag || titleMatch
    }).length
    return demoCount + userCount
  }

  return (
    <AppLayout subtitle="Explore">
      <div className="flex flex-col w-full px-4 sm:px-6 pb-44 gap-5">
        {/* ── Discovery Hero & Search Bar ────────────────────────── */}
        <div className="flex flex-col gap-3 pt-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="inline-flex w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
              <span className="font-label-md text-label-md uppercase tracking-wider text-primary">
                Acoustic Semantic Engine
              </span>
            </div>
            <span className="font-code-sm text-code-sm text-on-surface-variant flex items-center gap-1 bg-surface-container-high px-2 py-0.5 rounded-full">
              <span className="material-symbols-outlined text-[14px] text-tertiary">memory</span>
              MiniLM Embeddings Active
            </span>
          </div>

          {/* Search Input Control */}
          <div className="relative flex items-center w-full">
            <div className="absolute left-3.5 flex items-center pointer-events-none text-on-surface-variant">
              <span className="material-symbols-outlined text-[20px]">search</span>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search recordings, topics, transcripts semantically..."
              className="w-full h-12 pl-11 pr-20 rounded-xl bg-surface-container text-on-surface placeholder:text-on-surface-variant/60 font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/40 focus:bg-surface-container-high transition-all shadow-md border border-outline-variant/20"
            />
            <div className="absolute right-2 flex items-center gap-1">
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="w-8 h-8 rounded-lg text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              )}
              <button
                onClick={() => showToast('Voice search ready')}
                className="w-8 h-8 rounded-lg bg-surface-container-highest/60 hover:bg-surface-container-highest text-on-surface-variant hover:text-primary flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">mic</span>
              </button>
            </div>
          </div>

          {/* Quick Duration Filters */}
          <div className="flex items-center gap-2 pt-1 overflow-x-auto no-scrollbar">
            <span className="font-label-sm text-label-sm text-on-surface-variant shrink-0 flex items-center gap-1">
              <span className="material-symbols-outlined text-[14px]">timelapse</span>
              Span:
            </span>
            {SPANS.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setSelectedSpan(s.id)
                  showToast(`Span filter: ${s.label}`)
                }}
                className={`px-3 py-1 rounded-full font-label-sm text-label-sm whitespace-nowrap transition-colors ${
                  selectedSpan === s.id
                    ? 'bg-secondary text-on-secondary font-bold shadow-sm'
                    : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Semantic Search Live Matches Rail ──────────────────── */}
        {searchQuery.trim().length >= 2 && (
          <div className="flex flex-col gap-2 p-4 rounded-xl bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low border border-primary/30 shadow-lg animate-fadeIn">
            <div className="flex items-center justify-between">
              <span className="font-headline-sm text-sm font-bold text-primary flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">saved_search</span>
                Cross-Recording Semantic Matches ({semanticResults.length})
              </span>
              {isSearching && <div className="spinner w-4 h-4" />}
            </div>

            {semanticResults.length === 0 && !isSearching ? (
              <span className="text-xs text-on-surface-variant">
                No matching topics or sentences found across stored recordings for "{searchQuery}".
              </span>
            ) : (
              <div className="flex flex-col gap-2 mt-1">
                {semanticResults.map((match, mIdx) => (
                  <div
                    key={mIdx}
                    onClick={() => navigate(`/player/${match.job_id}`)}
                    className="p-2.5 rounded-lg bg-surface-container-lowest/80 border border-outline-variant/30 hover:border-primary transition-all cursor-pointer flex items-center justify-between gap-3 group"
                  >
                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-xs text-on-surface group-hover:text-primary transition-colors truncate">
                          {match.title}
                        </span>
                        <span className="font-mono text-[10px] text-primary bg-primary/10 px-1.5 py-0.2 rounded border border-primary/20">
                          [{match.time_formatted}]
                        </span>
                      </div>
                      <p className="text-xs text-on-surface-variant line-clamp-1 mt-0.5">
                        "{match.snippet}"
                      </p>
                    </div>
                    <span className="material-symbols-outlined text-primary text-[18px] opacity-0 group-hover:opacity-100 transition-opacity">
                      play_circle
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Tag Filter Scroll Rail with Dynamic Counts & Empty State ── */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:-mx-6 sm:px-6">
          {TOPICS.map((t) => {
            const count = getTopicCount(t)
            const isDisabled = count === 0 && t !== 'All Topics'
            const isSelected = selectedTopic === t

            return (
              <button
                key={t}
                disabled={isDisabled}
                onClick={() => {
                  if (isDisabled) return
                  setSelectedTopic(t)
                  showToast(`Filter: ${t}`)
                }}
                className={`px-3.5 py-1.5 rounded-full font-label-md text-label-md shrink-0 transition-all flex items-center gap-1.5 ${
                  isDisabled
                    ? 'bg-surface-container/40 text-on-surface-variant/40 border border-outline-variant/15 cursor-not-allowed opacity-45'
                    : isSelected
                    ? 'bg-primary text-on-primary font-bold shadow-[0_0_12px_rgba(214,186,255,0.35)] active:scale-95'
                    : 'bg-surface-container-high text-on-surface hover:bg-surface-container-highest active:scale-95'
                }`}
                title={isDisabled ? `No recordings in ${t}` : `${t} (${count})`}
              >
                {t === 'Machine Learning' && <span className="w-1.5 h-1.5 rounded-full bg-secondary" />}
                <span>{t}</span>
                <span
                  className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                    isSelected
                      ? 'bg-surface-container-lowest/30 text-on-primary font-bold'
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

        {/* ── User Uploads Section (if any completed) ─────────────── */}
        {filteredUserJobs.length > 0 && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary text-[20px]">mic</span>
                Your Analyzed Recordings ({filteredUserJobs.length})
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredUserJobs.map((job) => (
                  <div
                    key={job.job_id}
                    onClick={() => navigate(`/player/${job.job_id}`)}
                    className="flex items-center gap-3 p-3 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all cursor-pointer group"
                  >
                    <WaveformThumb seed={job.job_id} status="done" className="w-16 h-16 shrink-0" />
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-body-md font-semibold text-on-surface truncate group-hover:text-primary transition-colors">
                        {job.title}
                      </span>
                      <span className="text-xs text-on-surface-variant truncate mt-0.5">
                        {job.chapters_count === 1 ? '1 chapter' : `${job.chapters_count} chapters`} • {formatDuration(job.duration)}
                      </span>
                      <span className="text-[10px] text-secondary mt-1 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                        Ready to play & inspect
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* ── Curated Smart Chapters & Explore Grid ──────────────── */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[20px]">auto_read_play</span>
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
                Curated Demonstration Library ({filteredItems.length})
              </h2>
            </div>
            <span className="font-label-sm text-label-sm text-secondary">
              High Density Index
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredItems.map((item) => (
              <div
                key={item.job_id}
                className="flex flex-col p-4 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all duration-200 group shadow-md"
              >
                <div className="flex items-start gap-3">
                  <div className="relative w-20 h-20 rounded-lg overflow-hidden bg-surface-container-highest flex-shrink-0 shadow-inner">
                    <img
                      src={item.cover_art}
                      alt={item.title}
                      className="w-full h-full object-cover transition-transform group-hover:scale-105"
                    />
                    <div className="absolute top-1 left-1 px-1 py-0.2 rounded bg-surface-container-lowest/80 text-primary text-[9px] font-mono font-bold">
                      DEMO
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
                    <button
                      aria-label="Play recording"
                      onClick={() => {
                        loadTrack(item.job_id, { title: item.title, cover_art: item.cover_art })
                        navigate(`/player/${item.job_id}`)
                      }}
                      className="absolute bottom-1.5 right-1.5 w-8 h-8 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-md active:scale-90 transition-transform"
                    >
                      <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                    </button>
                  </div>

                  <div className="flex flex-col min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-code-sm text-code-sm px-2 py-0.5 rounded-full bg-primary/10 text-primary uppercase text-[10px] font-semibold">
                        {item.category || 'Audio'}
                      </span>
                      <span className="font-label-sm text-label-sm text-on-surface-variant">
                        {item.speakers_count || 2} speaker turns
                      </span>
                    </div>

                    <h3
                      onClick={() => navigate(`/player/${item.job_id}`)}
                      className="font-headline-sm text-headline-sm text-on-surface font-bold truncate group-hover:text-primary transition-colors cursor-pointer"
                    >
                      {item.title}
                    </h3>
                    <p className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2 mt-1 leading-relaxed">
                      {item.summary}
                    </p>
                  </div>
                </div>

                {/* Bottom Card Footer */}
                <div className="flex items-center justify-between pt-3 mt-3 border-t border-outline-variant/15">
                  <div className="flex items-center gap-2">
                    <span className="font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1">
                      <span className="material-symbols-outlined text-[14px] text-secondary">segment</span>
                      {item.chapters?.length === 1 ? '1 chapter' : `${item.chapters?.length || 5} chapters`}
                    </span>
                    <span>•</span>
                    <span className="font-code-sm text-code-sm text-on-surface-variant">
                      {Math.floor((item.duration || 1800) / 60)}m
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        loadTrack(item.job_id, { title: item.title, cover_art: item.cover_art })
                        navigate(`/player/${item.job_id}`)
                      }}
                      className="px-3 py-1 rounded-full bg-secondary/15 text-secondary hover:bg-secondary hover:text-on-secondary font-label-sm text-label-sm font-semibold transition-colors flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[14px]">play_circle</span>
                      Listen
                    </button>
                    <button
                      onClick={() => navigate(`/player/${item.job_id}`)}
                      className="px-3 py-1 rounded-full bg-surface-container-highest text-on-surface hover:bg-surface-container-high font-label-sm text-label-sm transition-colors"
                    >
                      Inspect
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
