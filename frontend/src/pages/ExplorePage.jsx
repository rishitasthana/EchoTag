import React, { useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import WaveformThumb from '../components/WaveformThumb'
import { getChapterThumbnailUrl, getRecentJobs, searchRecordings } from '../api/client'
import { usePlayer } from '../context/usePlayer'
import { useAuth } from '../context/useAuth'
import { formatDuration } from '../utils/formatters'

const TOPICS = [
  'All Topics',
  'Artificial Intelligence',
  'Engineering',
  'Podcasts',
  'Product',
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
  const { isAuthenticated, loginDemoAccount } = useAuth()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTopic, setSelectedTopic] = useState('All Topics')
  const [selectedSpan, setSelectedSpan] = useState('All')
  const [userJobs, setUserJobs] = useState([])
  const [semanticResults, setSemanticResults] = useState([])
  const [isSearching, setIsSearching] = useState(false)

  useEffect(() => {
    async function fetchUserJobs() {
      try {
        const data = await getRecentJobs()
        setUserJobs(data.jobs || [])
      } catch (err) {
        console.warn('Failed to load user recordings in explore:', err)
      }
    }
    fetchUserJobs()
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated || !searchQuery.trim() || searchQuery.trim().length < 2) {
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
  }, [searchQuery, isAuthenticated])

  const completedJobs = useMemo(
    () => userJobs.filter((job) => job.status === 'done'),
    [userJobs]
  )

  const filteredUserJobs = useMemo(() => {
    return completedJobs.filter((job) => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const titleMatch = (job.title || '').toLowerCase().includes(q)
        const fnMatch = (job.filename || '').toLowerCase().includes(q)
        const sumMatch = (job.summary || '').toLowerCase().includes(q)
        if (!titleMatch && !fnMatch && !sumMatch) return false
      }
      if (selectedTopic !== 'All Topics') {
        const top = selectedTopic.toLowerCase()
        const tags = job.tags || []
        const hasTag = tags.some((t) => t.toLowerCase().includes(top))
        const catMatch = (job.category || '').toLowerCase().includes(top)
        const titleMatch = (job.title || '').toLowerCase().includes(top)
        if (!hasTag && !catMatch && !titleMatch) return false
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
  }, [completedJobs, searchQuery, selectedTopic, selectedSpan])

  const getTopicCount = (t) => {
    if (t === 'All Topics') {
      return completedJobs.length
    }
    const top = t.toLowerCase()
    return completedJobs.filter((job) => {
      const tags = job.tags || []
      const hasTag = tags.some((tag) => tag.toLowerCase().includes(top))
      const catMatch = (job.category || '').toLowerCase().includes(top)
      const titleMatch = (job.title || '').toLowerCase().includes(top)
      return hasTag || catMatch || titleMatch
    }).length
  }

  return (
    <AppLayout subtitle="Library">
      <div className="flex flex-col w-full px-4 sm:px-6 pb-44 gap-5">
        {/* ── Search Bar & Engine Status ────────────────────────── */}
        <div className="flex flex-col gap-3 pt-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="inline-flex w-2 h-2 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
              <span className="font-label-md text-label-md uppercase tracking-wider text-primary">
                Semantic Media Search
              </span>
            </div>
            <span className="font-code-sm text-code-sm text-on-surface-variant flex items-center gap-1 bg-surface-container-high px-2 py-0.5 rounded-full">
              <span className="material-symbols-outlined text-[14px] text-tertiary">memory</span>
              MiniLM Embeddings Active
            </span>
          </div>

          <div className="relative flex items-center w-full">
            <div className="absolute left-3.5 flex items-center pointer-events-none text-on-surface-variant">
              <span className="material-symbols-outlined text-[20px]">search</span>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search videos, podcasts, lectures, and transcripts..."
              className="w-full h-12 pl-11 pr-12 rounded-xl bg-surface-container text-on-surface placeholder:text-on-surface-variant/60 font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/40 focus:bg-surface-container-high transition-all shadow-md border border-outline-variant/20"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 w-8 h-8 rounded-lg text-on-surface-variant hover:text-on-surface flex items-center justify-center transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>

          {/* Duration Filters */}
          <div className="flex items-center gap-2 pt-1 overflow-x-auto no-scrollbar">
            <span className="font-label-sm text-label-sm text-on-surface-variant shrink-0 flex items-center gap-1">
              <span className="material-symbols-outlined text-[14px]">timelapse</span>
              Length:
            </span>
            {SPANS.map((s) => (
              <button
                key={s.id}
                onClick={() => {
                  setSelectedSpan(s.id)
                  showToast(`Length filter: ${s.label}`)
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

        {/* ── Semantic Search Matches ───────────────────────────── */}
        {searchQuery.trim().length >= 2 && (
          <div className="flex flex-col gap-2 p-4 rounded-xl bg-gradient-to-br from-surface-container-high via-surface-container to-surface-container-low border border-primary/30 shadow-lg animate-fadeIn">
            <div className="flex items-center justify-between">
              <span className="font-headline-sm text-sm font-bold text-primary flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">saved_search</span>
                Cross-Recording Semantic Matches ({semanticResults.length})
              </span>
              {isSearching && <div className="spinner w-4 h-4" />}
            </div>

            {!isAuthenticated ? (
              <span className="text-xs text-on-surface-variant">
                Sign in or use the Try Demo Account button below to run semantic search across your recordings.
              </span>
            ) : semanticResults.length === 0 && !isSearching ? (
              <span className="text-xs text-on-surface-variant">
                No matching chapters or sentences found across stored recordings for "{searchQuery}".
              </span>
            ) : (
              <div className="flex flex-col gap-2 mt-1">
                {semanticResults.map((match, mIdx) => {
                  const targetSec = Math.max(0, Math.floor(Number(match.timestamp || 0)))
                  const deepLink = match.type === 'chapter'
                    ? `/player/${match.job_id}?tab=chapters&t=${targetSec}`
                    : `/player/${match.job_id}?t=${targetSec}`
                  const recTitle = match.recording_title || match.title
                  const thumbSrc = match.chapter_id
                    ? getChapterThumbnailUrl(match.job_id, match.chapter_id)
                    : null
                  return (
                    <div
                      key={`${match.job_id}-${match.chapter_id || mIdx}-${mIdx}`}
                      onClick={() => navigate(deepLink)}
                      className="p-3 rounded-lg bg-surface-container-lowest/80 border border-outline-variant/30 hover:border-primary transition-all cursor-pointer flex items-center justify-between gap-3 group"
                    >
                      {thumbSrc && (
                        <img
                          src={thumbSrc}
                          alt={match.chapter_title || recTitle}
                          onError={(e) => { e.currentTarget.style.display = 'none' }}
                          className="w-16 h-10 rounded-md object-cover bg-surface-container-highest border border-outline-variant/20 shrink-0"
                        />
                      )}
                      <div className="flex flex-col min-w-0 flex-1 gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[10px] font-bold uppercase shrink-0">
                            <span className="material-symbols-outlined text-[12px]">
                              {match.type === 'chapter' ? 'bookmarks' : 'graphic_eq'}
                            </span>
                            {match.type === 'chapter' ? 'Chapter' : 'Segment'}
                          </span>
                          {match.chapter_title && (
                            <span className="font-semibold text-xs text-on-surface group-hover:text-primary transition-colors truncate">
                              {match.chapter_title}
                            </span>
                          )}
                          <span className="font-mono text-[10px] text-secondary bg-secondary/10 px-1.5 py-0.5 rounded border border-secondary/20 shrink-0">
                            {match.time_formatted}
                          </span>
                          <span className="font-label-sm text-[11px] text-on-surface-variant truncate">
                            in {recTitle}
                          </span>
                        </div>
                        <p className="text-xs text-on-surface-variant line-clamp-1">
                          {match.snippet}
                        </p>
                      </div>
                      <span className="material-symbols-outlined text-primary text-[18px] opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        play_circle
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* ── Tag Filter Rail ───────────────────────────────────── */}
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

        {/* ── Analyzed Media Library ────────────────────────────── */}
        {filteredUserJobs.length > 0 ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary text-[20px]">library_music</span>
                Your Analyzed Media ({filteredUserJobs.length})
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredUserJobs.map((job) => (
                <div
                  key={job.job_id}
                  onClick={() => navigate(`/player/${job.job_id}`)}
                  className="flex flex-col p-4 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all cursor-pointer group shadow-md"
                >
                  <div className="flex items-start gap-3">
                    <div className="relative w-20 h-20 rounded-lg overflow-hidden bg-surface-container-highest flex-shrink-0">
                      {job.cover_art ? (
                        <img
                          src={job.cover_art}
                          alt={job.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <WaveformThumb seed={job.job_id} status="done" className="w-20 h-20" />
                      )}
                      <button
                        type="button"
                        aria-label="Play media"
                        onClick={(e) => {
                          e.stopPropagation()
                          loadTrack(job.job_id, { title: job.title, cover_art: job.cover_art })
                          navigate(`/player/${job.job_id}`)
                        }}
                        className="absolute bottom-1.5 right-1.5 w-8 h-8 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-md active:scale-90 transition-transform"
                      >
                        <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                      </button>
                    </div>

                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="font-code-sm text-code-sm px-2 py-0.5 rounded-full bg-primary/10 text-primary uppercase text-[10px] font-semibold">
                          {job.category || (job.media_type === 'video' ? 'Video' : 'Audio')}
                        </span>
                        <span className="font-code-sm text-code-sm px-2 py-0.5 rounded-full bg-secondary/10 text-secondary capitalize text-[10px] font-semibold">
                          {job.lens || 'overview'}
                        </span>
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          {formatDuration(job.duration)}
                        </span>
                      </div>

                      <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold truncate group-hover:text-primary transition-colors">
                        {job.title}
                      </h3>
                      <p className="font-body-sm text-body-sm text-on-surface-variant line-clamp-2 mt-1 leading-relaxed">
                        {job.summary || `${job.chapters_count === 1 ? '1 chapter' : `${job.chapters_count} chapters`} • Transcript, notes, cue cards, quiz & exports ready`}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="p-10 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-4xl text-primary">library_books</span>
            <h2 className="font-headline-sm font-bold text-on-surface">
              {isAuthenticated ? 'No matching recordings found' : 'Sign in to explore your media library'}
            </h2>
            <p className="font-body-sm text-on-surface-variant max-w-md">
              {isAuthenticated
                ? 'Upload a video lecture, podcast, or audio recording to generate transcripts, explanations, AI notes, cue cards, and MCQ quizzes.'
                : 'Sign in or use the one-click demo account to browse real recordings with transcripts, notes, cue cards, and downloadable PowerPoint and Word reports.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
              {!isAuthenticated && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await loginDemoAccount()
                      showToast('Logged in as Demo Evaluator')
                    } catch {
                      showToast('Could not load demo account')
                    }
                  }}
                  className="px-5 py-2 rounded-full bg-secondary-container text-on-secondary-container border border-secondary/40 text-xs font-bold flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[16px] text-secondary">bolt</span>
                  Try Demo Account
                </button>
              )}
              <button
                type="button"
                onClick={() => navigate('/upload')}
                className="px-5 py-2 rounded-full bg-primary text-on-primary text-xs font-bold flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">cloud_upload</span>
                Upload Video or Audio
              </button>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  )
}
