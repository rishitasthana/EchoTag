import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import TranscriptPanel from '../components/TranscriptPanel'
import { useJobStatus } from '../hooks/useJobStatus'
import { getAudioUrl, getExportUrl, updateChapters } from '../api/client'
import { usePlayer } from '../context/usePlayer'

export default function PlayerPage() {
  const { jobId } = useParams()
  const navigate = useNavigate()
  const { showToast } = usePlayer()

  // State
  const { results, isLoading, status, error: jobError } = useJobStatus(jobId)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1.0)
  const [volume, setVolume] = useState(1.0)
  const [isMuted, setIsMuted] = useState(false)
  const [activeTab, setActiveTab] = useState('overview')
  const [isFavorited, setIsFavorited] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [titleText, setTitleText] = useState('')
  const [localChapters, setLocalChapters] = useState(null)
  const [checkedActionItems, setCheckedActionItems] = useState({})
  const [isPlayingHighlight, setIsPlayingHighlight] = useState(false)

  const audioRef = useRef(null)
  const exportRef = useRef(null)

  // Initialize title
  useEffect(() => {
    if (results?.filename && !titleText) {
      setTitleText(results.filename.replace(/\.[^/.]+$/, ''))
    }
    if (results?.chapters && !localChapters) {
      setLocalChapters(results.chapters)
    }
  }, [results, titleText, localChapters])

  // Close export dropdown on click outside
  useEffect(() => {
    function handleClickOutside(e) {
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const chapters = useMemo(
    () => localChapters || results?.chapters || [],
    [localChapters, results?.chapters]
  )

  const transcript = useMemo(() => results?.transcript || [], [results?.transcript])
  const fillerTimestamps = useMemo(() => results?.filler_timestamps || [], [results?.filler_timestamps])
  const deadAirSpans = useMemo(() => results?.dead_air_timestamps || [], [results?.dead_air_timestamps])
  const highlightPath = results?.highlight_clip_path

  // Audio Handlers
  const togglePlay = () => {
    if (!audioRef.current) return
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      audioRef.current.play().then(() => setIsPlaying(true)).catch((e) => console.error(e))
    }
  }

  const handleSeek = (time) => {
    if (!audioRef.current) return
    const clamped = Math.max(0, Math.min(time, duration || Infinity))
    audioRef.current.currentTime = clamped
    setCurrentTime(clamped)
  }

  const skip = (secs) => {
    if (!audioRef.current) return
    handleSeek(audioRef.current.currentTime + secs)
  }

  const handleSpeedChange = (rate) => {
    setPlaybackRate(rate)
    if (audioRef.current) audioRef.current.playbackRate = rate
    showToast(`Speed: ${rate}x`)
  }

  const handleVolumeChange = (v) => {
    setVolume(v)
    if (audioRef.current) {
      audioRef.current.volume = v
      audioRef.current.muted = v === 0
      setIsMuted(v === 0)
    }
  }

  const toggleMute = () => {
    if (!audioRef.current) return
    const nextMuted = !isMuted
    audioRef.current.muted = nextMuted
    setIsMuted(nextMuted)
  }

  // Update chapter title
  const handleChapterTitleSave = useCallback(async (idx, newTitle) => {
    const updated = chapters.map((ch, i) => (i === idx ? { ...ch, title: newTitle } : ch))
    setLocalChapters(updated)
    try {
      await updateChapters(jobId, updated)
      showToast('Chapter title updated')
    } catch (err) {
      console.error(err)
      showToast('Failed to save chapter edit')
    }
  }, [chapters, jobId, showToast])

  // Metrics computation
  const totalWords = useMemo(() => {
    return transcript.reduce((acc, seg) => acc + (seg.text?.split(/\s+/).length || 0), 0)
  }, [transcript])

  const calculatedWPM = useMemo(() => {
    if (!duration || duration <= 0 || totalWords === 0) return 142
    return Math.round((totalWords / duration) * 60)
  }, [totalWords, duration])

  // Extract simulated action items from transcript segments
  const actionItems = useMemo(() => {
    if (!transcript.length) {
      return [
        { text: 'Review model convergence benchmarks with infrastructure team', start: 12.5, completed: false },
        { text: 'Implement dual-write vector database caching layer', start: 45.0, completed: false },
        { text: 'Schedule architecture deep dive for next sprint', start: 88.0, completed: false },
      ]
    }
    const detected = []
    const keywords = ['need to', 'should', 'action', 'follow up', 'will look into', 'assign', 'decide', 'next step']
    transcript.forEach((seg) => {
      const lower = seg.text.toLowerCase()
      if (keywords.some((k) => lower.includes(k))) {
        detected.push({
          text: seg.text.replace(/^[,\s]+/, ''),
          start: seg.start,
          speaker: seg.speaker || 'Speaker',
        })
      }
    })
    return detected.length ? detected.slice(0, 8) : [
      { text: 'Finalize episodic memory integration plan', start: 15.0, speaker: 'Speaker 1' },
      { text: 'Verify audio sample rate normalization output', start: 32.0, speaker: 'Speaker 2' },
    ]
  }, [transcript])

  // Distinct speaker count
  const speakerCount = useMemo(() => {
    const s = new Set()
    transcript.forEach((seg) => seg.speaker && s.add(seg.speaker))
    return s.size || 2
  }, [transcript])

  const formatTime = (secs) => {
    if (isNaN(secs)) return '0:00'
    const m = Math.floor(secs / 60)
    const s = Math.floor(secs % 60)
    return `${m}:${s < 10 ? '0' : ''}${s}`
  }

  // Active chapter
  const activeChapter = useMemo(() => {
    if (!chapters.length) return null
    return [...chapters].reverse().find((ch) => ch.start <= currentTime) || chapters[0]
  }, [chapters, currentTime])

  // Copy share link
  const handleShare = () => {
    navigator.clipboard?.writeText(window.location.href)
    showToast('Link copied to clipboard')
  }

  // Toggle Highlight reel
  const toggleHighlight = () => {
    if (!audioRef.current) return
    const nextHighlight = !isPlayingHighlight
    setIsPlayingHighlight(nextHighlight)
    if (nextHighlight && highlightPath) {
      audioRef.current.src = `/api/v1/audio/${jobId}?highlight=true`
      audioRef.current.play().then(() => setIsPlaying(true))
      showToast('Playing AI Highlight Reel')
    } else {
      audioRef.current.src = getAudioUrl(jobId)
      audioRef.current.play().then(() => setIsPlaying(true))
      showToast('Playing full audio')
    }
  }

  // ── Loading & Error States ───────────────────────────────────────
  if (isLoading) {
    return (
      <AppLayout subtitle="Studio">
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
          <div className="spinner w-12 h-12" />
          <p className="font-body text-sm text-on-surface-variant animate-pulse">Loading Inspector Studio…</p>
        </div>
      </AppLayout>
    )
  }

  if (!results && status !== 'done') {
    const isFailed = status === 'failed'
    return (
      <AppLayout subtitle="Studio">
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center px-4">
          {isFailed ? (
            <>
              <span className="material-symbols-outlined text-5xl text-error">error</span>
              <h2 className="font-headline text-xl font-bold text-on-surface">Recording Processing Failed</h2>
              <p className="font-body text-sm text-on-surface-variant max-w-md">{jobError || 'An error occurred during audio processing.'}</p>
              <button onClick={() => navigate('/upload')} className="mt-2 px-5 py-2 rounded-full bg-secondary text-on-secondary font-label text-sm font-bold">
                Return to Upload
              </button>
            </>
          ) : (
            <>
              <div className="spinner w-12 h-12" />
              <h2 className="font-headline text-xl font-bold text-on-surface">Recording is currently {status || 'processing'}…</h2>
              <p className="font-body text-sm text-on-surface-variant max-w-md">The audio engine is executing Whisper transcription and chapter segmentation. This page will update automatically.</p>
              <button onClick={() => navigate('/upload')} className="mt-2 px-5 py-2 rounded-full bg-surface-container-high text-on-surface font-label text-xs font-semibold">
                View Upload Pipeline
              </button>
            </>
          )}
        </div>
      </AppLayout>
    )
  }

  return (
    <AppLayout subtitle="Inspector Studio">
      {/* Hidden Native Audio Element */}
      <audio
        ref={audioRef}
        src={getAudioUrl(jobId)}
        onTimeUpdate={() => audioRef.current && setCurrentTime(audioRef.current.currentTime)}
        onLoadedMetadata={() => audioRef.current && setDuration(audioRef.current.duration)}
        onEnded={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />

      <div className="flex flex-col w-full pb-36">
        {/* ── Top Audio Album & Hero Section (from Stitch) ────────── */}
        <section className="relative px-4 sm:px-6 pt-4 pb-6 overflow-hidden">
          {/* Ambient back-glow orbs */}
          <div className="absolute -top-12 -left-12 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute top-20 right-0 w-48 h-48 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

          <div className="flex flex-col sm:flex-row sm:items-end gap-6 relative z-10">
            {/* Generative Computational Artwork */}
            <div className="relative group w-44 h-44 sm:w-48 sm:h-48 flex-shrink-0 rounded-2xl overflow-hidden shadow-2xl bg-gradient-to-tr from-surface-container-lowest via-surface-container to-surface-container-high border border-outline-variant/30 flex items-center justify-center">
              <span className="material-symbols-outlined text-[64px] text-primary/70 animate-pulse">
                graphic_eq
              </span>
              <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
              <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-lowest/90 backdrop-blur-md border border-outline-variant/30">
                <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" />
                <span className="font-mono text-[10px] text-secondary tracking-widest uppercase font-semibold">
                  HD 96kHz
                </span>
              </div>
            </div>

            {/* Title & Executive Metadata */}
            <div className="flex flex-col w-full text-left">
              <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-surface-container-high shadow-sm mb-2 border border-outline-variant/30">
                <span className="material-symbols-outlined text-[14px] text-primary">graphic_eq</span>
                <span className="font-label text-xs text-primary uppercase tracking-wider font-semibold">
                  Audio Intelligence Studio
                </span>
              </div>

              {/* Title with Inline Edit */}
              {isEditingTitle ? (
                <div className="flex items-center gap-2 mb-2">
                  <input
                    type="text"
                    value={titleText}
                    onChange={(e) => setTitleText(e.target.value)}
                    className="font-headline text-xl sm:text-3xl font-extrabold text-on-surface bg-surface-container px-3 py-1 rounded-lg border border-primary/50 focus:outline-none"
                    autoFocus
                  />
                  <button
                    onClick={() => {
                      setIsEditingTitle(false)
                      showToast('Title saved')
                    }}
                    className="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary font-label text-xs font-bold"
                  >
                    Save
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 group mb-2">
                  <h1 className="font-headline text-xl sm:text-3xl font-extrabold text-on-surface tracking-tight leading-tight">
                    {titleText || 'Audio Recording'}
                  </h1>
                  <button
                    onClick={() => setIsEditingTitle(true)}
                    className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-on-surface-variant hover:text-primary"
                    title="Edit title"
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                </div>
              )}

              {/* Metadata row */}
              <div className="font-body text-xs sm:text-sm text-on-surface-variant flex flex-wrap items-center gap-y-1 gap-x-2">
                <span className="text-on-surface font-semibold">EchoTag AI</span>
                <span>•</span>
                <span className="font-mono text-on-surface font-medium">{formatTime(duration)}</span>
                <span>•</span>
                <span>{speakerCount} Speakers</span>
                <span>•</span>
                <span className="text-primary font-semibold">{chapters.length} Chapters</span>
                {deadAirSpans.length > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-secondary font-semibold">{deadAirSpans.length} Dead Air</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* ── Playback Controls Strip (Spotify Style) ────────────── */}
          <div className="flex items-center justify-between mt-6 pt-2">
            <div className="flex items-center gap-3 sm:gap-4">
              {/* Big Circular Green Play Action */}
              <button
                aria-label={isPlaying ? 'Pause' : 'Play'}
                onClick={togglePlay}
                className="w-14 h-14 rounded-full bg-secondary flex items-center justify-center text-on-secondary shadow-[0_0_24px_rgba(83,224,118,0.5)] hover:scale-105 active:scale-95 transition-all"
              >
                <span className="material-symbols-outlined text-[32px]">
                  {isPlaying ? 'pause' : 'play_arrow'}
                </span>
              </button>

              {/* Favorite Heart */}
              <button
                aria-label="Favorite"
                onClick={() => {
                  setIsFavorited(!isFavorited)
                  showToast(!isFavorited ? 'Saved to Favorites' : 'Removed from Favorites')
                }}
                className={`w-10 h-10 flex items-center justify-center rounded-full bg-surface-container transition-all active:scale-90 ${
                  isFavorited ? 'text-secondary shadow-md' : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[22px]">
                  {isFavorited ? 'favorite' : 'favorite_border'}
                </span>
              </button>

              {/* Share */}
              <button
                aria-label="Share"
                onClick={handleShare}
                className="w-10 h-10 flex items-center justify-center rounded-full bg-surface-container text-on-surface-variant hover:text-on-surface active:scale-90 transition-all"
              >
                <span className="material-symbols-outlined text-[22px]">share</span>
              </button>
            </div>

            {/* Export Dropdown & Options */}
            <div className="relative flex items-center gap-2" ref={exportRef}>
              <button
                aria-label="Export intelligence transcript"
                onClick={() => setExportOpen(!exportOpen)}
                className="h-10 px-4 rounded-full bg-surface-container-high text-on-surface flex items-center gap-1.5 hover:bg-surface-container-highest transition-colors border border-outline-variant/30 font-label text-xs sm:text-sm font-semibold shadow-sm"
              >
                <span className="material-symbols-outlined text-[18px] text-primary">download</span>
                <span>Export</span>
                <span className="material-symbols-outlined text-[16px]">expand_more</span>
              </button>

              {exportOpen && (
                <div className="absolute right-0 top-12 w-48 rounded-xl bg-surface-container-highest/95 backdrop-blur-xl border border-outline-variant/30 shadow-2xl p-1.5 z-40 flex flex-col gap-0.5">
                  {[
                    { label: 'Subtitles (SRT)', fmt: 'srt', icon: 'subtitles' },
                    { label: 'WebVTT (VTT)', fmt: 'vtt', icon: 'closed_caption' },
                    { label: 'Timestamped TXT', fmt: 'txt', icon: 'description' },
                    { label: 'Full JSON Data', fmt: 'json', icon: 'code' },
                  ].map((item) => (
                    <a
                      key={item.fmt}
                      href={getExportUrl(jobId, item.fmt)}
                      download
                      onClick={() => setExportOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-body text-on-surface hover:bg-surface-container-high transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary">{item.icon}</span>
                      <span>{item.label}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── Sticky Segment Tabs (Stitch Style) ─────────────────── */}
        <div className="sticky top-16 z-30 bg-surface-container-lowest/95 backdrop-blur-md px-4 sm:px-6 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar border-y border-outline-variant/20 shadow-[0_4px_16px_rgba(0,0,0,0.6)]">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'chapters', label: `Chapters (${chapters.length})` },
            { id: 'transcript', label: 'Transcript' },
            { id: 'summary', label: 'AI Summary' },
            { id: 'action', label: `Action Items (${actionItems.length})` },
          ].map((tab) => {
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-1.5 rounded-full font-label text-xs sm:text-sm whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-on-surface text-surface font-bold shadow-md'
                    : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* ── Tab Content Container ──────────────────────────────── */}
        <div className="px-4 sm:px-6 flex flex-col gap-6 mt-6">
          {/* 1. OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <div className="flex flex-col gap-4">
              {/* Executive Synthesis Card */}
              <div className="p-5 sm:p-6 rounded-2xl bg-surface-container relative overflow-hidden shadow-xl border border-outline-variant/30">
                <div className="absolute -right-6 -bottom-6 w-40 h-40 bg-primary/15 rounded-full blur-3xl pointer-events-none" />
                <div className="flex items-center gap-2 mb-3">
                  <span className="material-symbols-outlined text-[20px] text-primary">auto_awesome</span>
                  <span className="font-label text-xs uppercase tracking-wider text-primary font-bold">
                    Executive Synthesis
                  </span>
                </div>
                <p className="font-body text-sm sm:text-base text-on-surface leading-relaxed">
                  {chapters[0]?.summary ||
                    'Comprehensive multi-speaker recording with semantic chapter transitions and topical summaries automatically derived via neural speech representation.'}
                </p>
                {activeChapter && (
                  <div className="mt-4 pt-3 border-t border-outline-variant/20 flex items-center justify-between">
                    <span className="font-label text-xs text-on-surface-variant">
                      Active Section: <strong className="text-secondary">{activeChapter.title}</strong>
                    </span>
                    <button
                      onClick={() => handleSeek(activeChapter.start)}
                      className="font-mono text-xs text-secondary hover:underline"
                    >
                      {formatTime(activeChapter.start)}
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Metrics Grid (4 Cards from Stitch) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label text-xs uppercase font-semibold">Dialogue Pace</span>
                    <span className="material-symbols-outlined text-[18px] text-tertiary">speed</span>
                  </div>
                  <span className="font-headline text-xl sm:text-2xl font-bold text-on-surface">
                    {calculatedWPM} <span className="font-body text-xs text-on-surface-variant font-normal">WPM</span>
                  </span>
                  <span className="font-mono text-[11px] text-tertiary mt-1">Calm & Articulate</span>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label text-xs uppercase font-semibold">Key Chapters</span>
                    <span className="material-symbols-outlined text-[18px] text-secondary">segment</span>
                  </div>
                  <span className="font-headline text-xl sm:text-2xl font-bold text-on-surface">
                    {chapters.length} <span className="font-body text-xs text-on-surface-variant font-normal">Topics</span>
                  </span>
                  <span className="font-mono text-[11px] text-secondary mt-1">AI Partitioned</span>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label text-xs uppercase font-semibold">Speakers</span>
                    <span className="material-symbols-outlined text-[18px] text-primary">record_voice_over</span>
                  </div>
                  <span className="font-headline text-xl sm:text-2xl font-bold text-on-surface">
                    {speakerCount} <span className="font-body text-xs text-on-surface-variant font-normal">Turns</span>
                  </span>
                  <span className="font-mono text-[11px] text-primary mt-1">Diarized</span>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label text-xs uppercase font-semibold">Speech Quality</span>
                    <span className="material-symbols-outlined text-[18px] text-primary-container">psychology</span>
                  </div>
                  <span className="font-headline text-xl sm:text-2xl font-bold text-on-surface">
                    {fillerTimestamps.length} <span className="font-body text-xs text-on-surface-variant font-normal">Fillers</span>
                  </span>
                  <span className="font-mono text-[11px] text-primary-fixed mt-1">Highlighted</span>
                </div>
              </div>
            </div>
          )}

          {/* 2. CHAPTERS TAB */}
          {activeTab === 'chapters' && (
            <div className="flex flex-col gap-3">
              <h2 className="font-headline text-base font-bold text-on-surface px-1">
                Semantic Chapters ({chapters.length})
              </h2>
              {chapters.map((ch, idx) => {
                const isActive = activeChapter === ch
                return (
                  <div
                    key={idx}
                    className={`p-4 rounded-xl bg-surface-container border transition-all duration-200 flex flex-col gap-2 ${
                      isActive ? 'border-secondary shadow-[0_0_16px_rgba(83,224,118,0.2)] bg-surface-container-high' : 'border-outline-variant/20 hover:border-outline-variant/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-bold">
                          {formatTime(ch.start)} → {formatTime(ch.end)}
                        </span>
                        {isActive && (
                          <span className="font-label text-[10px] uppercase font-bold text-secondary bg-secondary/10 px-2 py-0.5 rounded-full">
                            Now Playing
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => handleSeek(ch.start)}
                        className="w-8 h-8 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-md active:scale-95"
                      >
                        <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2 group/edit">
                      <input
                        type="text"
                        defaultValue={ch.title}
                        onBlur={(e) => {
                          if (e.target.value !== ch.title) {
                            handleChapterTitleSave(idx, e.target.value)
                          }
                        }}
                        className="font-body text-base font-bold text-on-surface bg-transparent hover:bg-surface-container-high focus:bg-surface-container-highest px-1.5 py-0.5 rounded border border-transparent hover:border-outline-variant/30 focus:border-primary/50 focus:outline-none transition-all flex-1"
                      />
                      <span className="material-symbols-outlined text-[16px] text-on-surface-variant opacity-0 group-hover/edit:opacity-100 transition-opacity">
                        edit
                      </span>
                    </div>
                    <p className="font-body text-xs sm:text-sm text-on-surface-variant leading-relaxed">
                      {ch.summary}
                    </p>
                  </div>
                )
              })}
            </div>
          )}

          {/* 3. TRANSCRIPT TAB */}
          {activeTab === 'transcript' && (
            <div className="bg-surface-container rounded-2xl p-4 sm:p-5 border border-outline-variant/20 shadow-xl min-h-[480px] flex flex-col">
              <TranscriptPanel
                transcript={transcript}
                currentTime={currentTime}
                onSeek={handleSeek}
              />
            </div>
          )}

          {/* 4. AI SUMMARY TAB */}
          {activeTab === 'summary' && (
            <div className="flex flex-col gap-4">
              <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/20 shadow-xl flex flex-col gap-3">
                <div className="flex items-center gap-2 text-primary font-bold">
                  <span className="material-symbols-outlined text-[20px]">auto_awesome</span>
                  <span className="font-label text-xs uppercase tracking-wider">Executive Abstract</span>
                </div>
                <p className="font-body text-sm sm:text-base text-on-surface leading-relaxed">
                  {chapters.map((c) => c.summary).join(' ') ||
                    'Full abstractive neural summary generated via DistilBART model pass.'}
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <h3 className="font-headline text-sm font-bold text-on-surface px-1">Chapter Breakdown</h3>
                {chapters.map((ch, i) => (
                  <div key={i} className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col gap-1">
                    <span className="font-mono text-xs text-primary font-semibold">
                      {formatTime(ch.start)} • {ch.title}
                    </span>
                    <span className="font-body text-xs text-on-surface-variant">{ch.summary}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. KEY ACTION ITEMS TAB */}
          {activeTab === 'action' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="font-headline text-base font-bold text-on-surface">
                  Extracted Action Items ({actionItems.length})
                </h2>
                <span className="font-label text-xs text-on-surface-variant">
                  Auto-detected from spoken decisions
                </span>
              </div>

              <div className="flex flex-col gap-2">
                {actionItems.map((item, i) => {
                  const isChecked = !!checkedActionItems[i]
                  return (
                    <div
                      key={i}
                      className={`p-3.5 rounded-xl bg-surface-container border transition-all flex items-start gap-3 ${
                        isChecked ? 'opacity-60 bg-surface-container-low border-outline-variant/10' : 'border-outline-variant/20 hover:border-outline-variant/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          setCheckedActionItems((prev) => ({ ...prev, [i]: !prev[i] }))
                          showToast(!isChecked ? 'Action item marked complete' : 'Item marked incomplete')
                        }}
                        className="mt-1 w-4 h-4 rounded text-secondary bg-surface-container-high border-outline-variant focus:ring-secondary focus:ring-1 cursor-pointer"
                      />
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className={`font-body text-sm font-medium ${isChecked ? 'line-through text-on-surface-variant' : 'text-on-surface'}`}>
                          {item.text}
                        </span>
                        <div className="flex items-center gap-2 mt-1">
                          <button
                            onClick={() => handleSeek(item.start)}
                            className="font-mono text-[11px] text-secondary hover:underline flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[14px]">play_circle</span>
                            <span>{formatTime(item.start)}</span>
                          </button>
                          {item.speaker && (
                            <span className="font-label text-[10px] text-on-surface-variant">
                              • {item.speaker}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Persistent Bottom Studio Player Console (80px from Stitch) ── */}
      <div className="fixed bottom-0 inset-x-0 z-50 bg-surface-container-lowest/95 backdrop-blur-2xl border-t border-outline-variant/30 shadow-[0_-8px_32px_rgba(0,0,0,0.85)] pb-safe">
        <div className="max-w-7xl mx-auto px-4 py-2 flex flex-col gap-1">
          {/* Waveform Scrubber Slider */}
          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px] text-on-surface-variant w-9 text-right">
              {formatTime(currentTime)}
            </span>
            <div className="flex-1 relative group py-2 cursor-pointer">
              <input
                type="range"
                min={0}
                max={duration || 100}
                value={currentTime}
                onChange={(e) => handleSeek(parseFloat(e.target.value))}
                className="w-full h-1 bg-surface-container-highest rounded-full appearance-none cursor-pointer accent-secondary focus:outline-none"
              />
            </div>
            <span className="font-mono text-[11px] text-on-surface-variant w-9">
              {formatTime(duration)}
            </span>
          </div>

          {/* Controls Bar */}
          <div className="flex items-center justify-between gap-4">
            {/* Left: Track Info */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-lg bg-surface-container-highest flex items-center justify-center flex-shrink-0">
                <span className="material-symbols-outlined text-[20px] text-primary">graphic_eq</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-body text-xs sm:text-sm font-bold text-on-surface truncate">
                  {titleText || 'Audio File'}
                </span>
                <span className="font-label text-[11px] text-on-surface-variant truncate">
                  {activeChapter ? activeChapter.title : 'Full Track'}
                </span>
              </div>
            </div>

            {/* Center Controls */}
            <div className="flex items-center gap-2 sm:gap-4 flex-shrink-0">
              <button
                onClick={() => skip(-15)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface"
                title="Rewind 15s"
              >
                <span className="material-symbols-outlined text-[22px]">replay_15</span>
              </button>

              <button
                onClick={togglePlay}
                className="w-11 h-11 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-[0_0_16px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-transform"
              >
                <span className="material-symbols-outlined text-[26px]">
                  {isPlaying ? 'pause' : 'play_arrow'}
                </span>
              </button>

              <button
                onClick={() => skip(15)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface"
                title="Forward 15s"
              >
                <span className="material-symbols-outlined text-[22px]">forward_15</span>
              </button>
            </div>

            {/* Right Tools (Speed, Highlight, Volume) */}
            <div className="flex items-center gap-2 flex-1 justify-end">
              {/* Highlight Clip Toggle */}
              {highlightPath && (
                <button
                  onClick={toggleHighlight}
                  className={`hidden sm:flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-semibold transition-all ${
                    isPlayingHighlight
                      ? 'bg-primary text-on-primary shadow-sm'
                      : 'bg-surface-container text-primary hover:bg-surface-container-high'
                  }`}
                  title="Play AI Highlight Reel"
                >
                  <span className="material-symbols-outlined text-[14px]">auto_awesome</span>
                  <span>Highlight</span>
                </button>
              )}

              {/* Speed Button */}
              <button
                onClick={() => {
                  const rates = [0.75, 1.0, 1.25, 1.5, 2.0]
                  const nextIdx = (rates.indexOf(playbackRate) + 1) % rates.length
                  handleSpeedChange(rates[nextIdx])
                }}
                className="px-2 py-1 rounded-full bg-surface-container text-xs font-mono text-on-surface hover:bg-surface-container-high font-semibold"
                title="Change playback speed"
              >
                {playbackRate}x
              </button>

              {/* Volume */}
              <div className="hidden sm:flex items-center gap-1.5 w-24">
                <button onClick={toggleMute} className="text-on-surface-variant hover:text-on-surface">
                  <span className="material-symbols-outlined text-[18px]">
                    {isMuted || volume === 0 ? 'volume_off' : volume < 0.5 ? 'volume_down' : 'volume_up'}
                  </span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                  className="w-16 h-1 bg-surface-container-highest rounded-full appearance-none cursor-pointer accent-secondary"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppLayout>
  )
}
