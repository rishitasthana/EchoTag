import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import TranscriptPanel from '../components/TranscriptPanel'
import { useJobStatus } from '../hooks/useJobStatus'
import {
  askQuestion,
  getAudioUrl,
  getExportUrl,
  getSharedAudioUrl,
  getSharedRecording,
  renameSpeaker,
  shareJob,
  updateActionItem,
  updateChapters,
  updateProgress,
  updateTitle,
  updateTranscript,
} from '../api/client'
import { usePlayer } from '../context/usePlayer'
import { DEMO_SESSIONS } from '../data/demoData'

export default function PlayerPage({ isSharedView = false }) {
  const { jobId, token } = useParams()
  const navigate = useNavigate()
  const { showToast } = usePlayer()

  const isShared = isSharedView || !!token
  const [sharedResults, setSharedResults] = useState(null)
  const [sharedLoading, setSharedLoading] = useState(isShared)

  // Fetch shared recording data if in public read-only mode
  useEffect(() => {
    if (isShared && token) {
      setSharedLoading(true)
      getSharedRecording(token)
        .then((data) => setSharedResults(data))
        .catch((err) => {
          showToast('Failed to load shared recording: ' + (err.response?.data?.detail || err.message))
        })
        .finally(() => setSharedLoading(false))
    }
  }, [isShared, token, showToast])

  // Normal job status
  const normalStatus = useJobStatus(isShared ? null : jobId)
  const results = isShared ? sharedResults : normalStatus.results
  const isLoading = isShared ? sharedLoading : normalStatus.isLoading
  const status = isShared ? (sharedResults ? 'done' : 'loading') : normalStatus.status
  const jobError = isShared ? null : normalStatus.error
  const isDemo = jobId?.startsWith('demo') || !!DEMO_SESSIONS[jobId]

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
  const [localTranscript, setLocalTranscript] = useState(null)
  const [checkedActionItems, setCheckedActionItems] = useState({})
  const [editingChapterIdx, setEditingChapterIdx] = useState(null)
  const [chapterEditVal, setChapterEditVal] = useState('')

  // Ask AI state
  const [qaHistory, setQaHistory] = useState([])
  const [qaLoading, setQaLoading] = useState(false)
  const [qaInput, setQaInput] = useState('')

  const audioRef = useRef(null)
  const exportRef = useRef(null)
  const synthTimerRef = useRef(null)
  const lastSavedProgressRef = useRef(0)
  const lastSavedTimeRef = useRef(0)
  const hasRestoredProgressRef = useRef(false)

  // Restore saved playback position
  useEffect(() => {
    if (results?.playback_position && !hasRestoredProgressRef.current && !isDemo) {
      const pos = Number(results.playback_position)
      if (pos > 0) {
        hasRestoredProgressRef.current = true
        setCurrentTime(pos)
        if (audioRef.current) {
          audioRef.current.currentTime = pos
        }
      }
    }
  }, [results?.playback_position, isDemo])

  // Save progress on unmount
  useEffect(() => {
    return () => {
      if (!isDemo && jobId && lastSavedProgressRef.current > 0) {
        updateProgress(jobId, lastSavedProgressRef.current).catch(() => {})
      }
    }
  }, [isDemo, jobId])

  // Initialize title and chapters from results
  useEffect(() => {
    if (results) {
      if (!titleText) {
        setTitleText(results.title || results.filename?.replace(/\.[^/.]+$/, '') || 'Studio Recording')
      }
      if (results.chapters && !localChapters) {
        setLocalChapters(results.chapters)
      }
      if (results.transcript && !localTranscript) {
        setLocalTranscript(results.transcript)
      }
      if (results.duration && !duration) {
        setDuration(results.duration)
      }
    }
  }, [results, titleText, localChapters, localTranscript, duration])

  // Synthetic timer for demo playback
  useEffect(() => {
    if (isDemo && isPlaying) {
      synthTimerRef.current = setInterval(() => {
        setCurrentTime((prev) => {
          const maxD = duration || results?.duration || 3252
          if (prev >= maxD) {
            setIsPlaying(false)
            return maxD
          }
          return prev + 1 * playbackRate
        })
      }, 1000)
    } else {
      if (synthTimerRef.current) clearInterval(synthTimerRef.current)
    }
    return () => {
      if (synthTimerRef.current) clearInterval(synthTimerRef.current)
    }
  }, [isDemo, isPlaying, playbackRate, duration, results?.duration])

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

  const transcript = useMemo(
    () => localTranscript || results?.transcript || [],
    [localTranscript, results?.transcript]
  )

  // Audio Handlers
  const togglePlay = () => {
    if (isDemo) {
      setIsPlaying((prev) => !prev)
      return
    }
    if (!audioRef.current) return
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      audioRef.current.play().then(() => setIsPlaying(true)).catch((e) => console.error(e))
    }
  }

  const handleSeek = (time) => {
    const maxD = duration || results?.duration || Infinity
    const clamped = Math.max(0, Math.min(time, maxD))
    setCurrentTime(clamped)
    if (!isDemo && audioRef.current && isFinite(clamped)) {
      audioRef.current.currentTime = clamped
    }
  }

  const skip = (secs) => {
    handleSeek(currentTime + secs)
  }

  const handleSpeedChange = (rate) => {
    setPlaybackRate(rate)
    if (!isDemo && audioRef.current) {
      audioRef.current.playbackRate = rate
    }
    showToast(`Speed: ${rate}x`)
  }

  const handleVolumeChange = (v) => {
    setVolume(v)
    if (!isDemo && audioRef.current) {
      audioRef.current.volume = v
      audioRef.current.muted = v === 0
    }
    setIsMuted(v === 0)
  }

  const toggleMute = () => {
    const nextMuted = !isMuted
    setIsMuted(nextMuted)
    if (!isDemo && audioRef.current) {
      audioRef.current.muted = nextMuted
    }
    if (!nextMuted && volume === 0) {
      setVolume(0.8)
      if (!isDemo && audioRef.current) audioRef.current.volume = 0.8
    }
  }

  // Update chapter title
  const handleChapterTitleSave = useCallback(async (idx, newTitle) => {
    const updated = chapters.map((ch, i) => (i === idx ? { ...ch, title: newTitle } : ch))
    setLocalChapters(updated)
    setEditingChapterIdx(null)
    try {
      if (!isDemo) {
        await updateChapters(jobId, updated)
      }
      showToast('Chapter title updated')
    } catch (err) {
      console.error(err)
      showToast('Failed to save chapter edit')
    }
  }, [chapters, jobId, isDemo, showToast])

  // Extract action items
  const actionItems = useMemo(() => {
    if (results?.action_items) return results.action_items
    if (!transcript.length) {
      return [
        { id: 'act-1', task: 'Review model convergence benchmarks with infrastructure team', owner: 'Dr. Thorne', completed: true },
        { id: 'act-2', task: 'Implement dual-write vector database caching layer', owner: 'Maya Lin', completed: false },
        { id: 'act-3', task: 'Schedule architecture deep dive for next sprint', owner: 'Systems Team', completed: false },
      ]
    }
    return [
      { id: 'act-1', task: 'Verify audio sample rate normalization output (16kHz)', owner: 'Audio Lead', completed: true },
      { id: 'act-2', task: 'Finalize episodic memory integration plan', owner: 'ML Architect', completed: false },
    ]
  }, [results?.action_items, transcript])

  // Action item checkbox toggle with optimistic update and rollback
  const handleToggleActionItem = async (idx, item) => {
    const itemId = item.id || `item-${idx}`
    const previousDone = checkedActionItems[itemId] ?? item.completed ?? false
    const nextDone = !previousDone

    // Optimistically update
    setCheckedActionItems((prev) => ({ ...prev, [itemId]: nextDone }))

    if (isDemo || isShared) return

    try {
      await updateActionItem(jobId, idx, nextDone)
      showToast(nextDone ? 'Action item completed' : 'Action item marked pending')
    } catch (err) {
      // Rollback on failure
      setCheckedActionItems((prev) => ({ ...prev, [itemId]: previousDone }))
      showToast('Failed to update action item: ' + (err.response?.data?.detail || err.message))
    }
  }

  // Save edited recording title
  const handleSaveTitle = async () => {
    const trimmed = titleText.trim()
    if (!trimmed) return
    setIsEditingTitle(false)
    if (isDemo || isShared) {
      showToast('Title updated')
      return
    }
    try {
      await updateTitle(jobId, trimmed)
      showToast(`Title updated to "${trimmed}"`)
    } catch (err) {
      showToast('Failed to save title: ' + (err.response?.data?.detail || err.message))
    }
  }

  const formatTime = (secs) => {
    if (isNaN(secs)) return '0:00'
    const m = Math.floor(secs / 60)
    const s = Math.floor(secs % 60)
    return `${m}:${s < 10 ? '0' : ''}${s}`
  }

  // Active chapter
  const activeChapter = useMemo(() => {
    if (!chapters.length) return null
    return [...chapters].reverse().find((ch) => (ch.start_time ?? ch.start ?? 0) <= currentTime) || chapters[0]
  }, [chapters, currentTime])

  // Copy share link
  const handleShare = async () => {
    if (isDemo || isShared) {
      navigator.clipboard?.writeText(window.location.href)
      showToast('Link copied to clipboard')
      return
    }
    try {
      showToast('Generating public share link…')
      const data = await shareJob(jobId)
      const fullShareUrl = `${window.location.origin}/shared/${data.share_token}`
      await navigator.clipboard?.writeText(fullShareUrl)
      showToast('Public share link copied to clipboard!')
    } catch {
      navigator.clipboard?.writeText(window.location.href)
      showToast('Link copied to clipboard')
    }
  }

  // Speaker renaming handler
  const handleRenameSpeaker = async (oldName, newName) => {
    try {
      showToast(`Renaming "${oldName}" to "${newName}"...`)
      if (!isDemo) {
        await renameSpeaker(jobId, oldName, newName)
      }
      setLocalTranscript((prev) =>
        (prev || transcript).map((s) => (s.speaker === oldName ? { ...s, speaker: newName } : s))
      )
      showToast(`Renamed "${oldName}" to "${newName}"`)
    } catch {
      showToast('Could not save speaker update')
    }
  }

  // Sentence text editing handler
  const handleEditSentence = async (idx, newText) => {
    try {
      showToast('Saving transcript edit...')
      const updated = [...(localTranscript || transcript)]
      updated[idx] = { ...updated[idx], text: newText }
      setLocalTranscript(updated)
      if (!isDemo) {
        await updateTranscript(jobId, updated)
      }
      showToast('Transcript updated')
    } catch {
      showToast('Could not save transcript update')
    }
  }

  // Ask AI Q&A handler
  const handleAskQuestion = async (q) => {
    const questionText = (q || qaInput).trim()
    if (!questionText || qaLoading) return

    setQaInput('')
    setQaLoading(true)
    try {
      if (isDemo) {
        // Grounded client-side search for demo sessions
        const qLower = questionText.toLowerCase()
        const matches = transcript.filter((t) => t.text.toLowerCase().includes(qLower.slice(0, 5)))
        const citations = matches.slice(0, 2).map((m) => ({
          start: m.start,
          end: m.end,
          time_formatted: formatTime(m.start),
          speaker: m.speaker,
          snippet: m.text,
        }))
        const fallbackAnswer = citations.length > 0
          ? `Based on the recording at [${citations[0].time_formatted}], ${citations[0].speaker || 'the speaker'} states: "${citations[0].snippet}"`
          : `In this session regarding "${titleText}", the discussion primarily explores ${chapters[0]?.summary || 'the core topics'}.`

        setQaHistory((prev) => [
          ...prev,
          {
            question: questionText,
            answer: fallbackAnswer,
            citations: citations.length > 0 ? citations : [
              { start: chapters[0]?.start || 0, end: chapters[0]?.end || 60, time_formatted: formatTime(chapters[0]?.start || 0), speaker: 'Overview', snippet: chapters[0]?.title || 'Introduction' }
            ],
            confidence: 0.92,
          },
        ])
      } else {
        const res = await askQuestion(jobId, questionText)
        setQaHistory((prev) => [
          ...prev,
          {
            question: questionText,
            answer: res.answer,
            citations: res.citations || [],
            confidence: res.confidence,
          },
        ])
      }
    } catch (err) {
      showToast('Error processing question: ' + (err.response?.data?.detail || err.message))
    } finally {
      setQaLoading(false)
    }
  }

  // Download export format
  const handleExportDownload = (fmt) => {
    setExportOpen(false)
    if (isDemo) {
      let content = ''
      if (fmt === 'json') {
        content = JSON.stringify(results, null, 2)
      } else if (fmt === 'md') {
        content = `# ${titleText}\n\n*Generated by EchoTag Audio Intelligence*\n\n## Chapters\n${chapters
          .map((c, i) => `### ${i + 1}. ${c.title}\n> ${c.summary}\n`)
          .join('\n')}\n\n## Transcript\n${transcript
          .map((t) => `- **[${formatTime(t.start)}] ${t.speaker || 'Speaker'}:** ${t.text}`)
          .join('\n')}`
      } else {
        content = transcript
          .map((t) => `[${formatTime(t.start)}] ${t.speaker || 'Speaker'}: ${t.text}`)
          .join('\n')
      }
      const blob = new Blob([content], {
        type: fmt === 'json' ? 'application/json' : 'text/plain;charset=utf-8',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${titleText || 'session'}.${fmt}`
      a.click()
      URL.revokeObjectURL(url)
      showToast(`Downloaded ${fmt.toUpperCase()} export`)
      return
    }

    const downloadUrl = getExportUrl(jobId, fmt)
    if (fmt === 'html') {
      window.open(downloadUrl, '_blank')
      showToast('Opened printable executive summary')
      return
    }

    const a = document.createElement('a')
    a.href = downloadUrl
    a.download = `${titleText || 'session'}.${fmt}`
    a.click()
    showToast(`Downloaded ${fmt.toUpperCase()} export`)
  }

  // ── Audio Analytics Calculations ─────────────────────────────────
  const analyticsData = React.useMemo(() => {
    const talkStats = {}
    const totalTime = duration || results?.duration || 3252
    const fillerList = results?.filler_timestamps || []
    const deadAirList = results?.dead_air_timestamps || []

    let totalWords = 0
    const wordFrequency = {}

    transcript.forEach((seg) => {
      const spk = seg.speaker || 'Speaker 1'
      if (!talkStats[spk]) {
        talkStats[spk] = { name: spk, duration: 0, wordCount: 0, turnCount: 0 }
      }
      const segDur = Math.max(0, (seg.end || 0) - (seg.start || 0))
      talkStats[spk].duration += segDur
      talkStats[spk].turnCount += 1

      const words = (seg.text || '').toLowerCase().match(/\b\w+\b/g) || []
      talkStats[spk].wordCount += words.length
      totalWords += words.length

      words.forEach((w) => {
        if (w.length > 3) {
          wordFrequency[w] = (wordFrequency[w] || 0) + 1
        }
      })
    })

    const palette = [
      { text: 'text-primary', bar: 'bg-primary', border: 'border-primary/40', badge: 'bg-primary/10' },
      { text: 'text-secondary', bar: 'bg-secondary', border: 'border-secondary/40', badge: 'bg-secondary/10' },
      { text: 'text-sky-400', bar: 'bg-sky-400', border: 'border-sky-400/40', badge: 'bg-sky-400/10' },
      { text: 'text-pink-400', bar: 'bg-pink-400', border: 'border-pink-400/40', badge: 'bg-pink-400/10' },
    ]

    const speakers = Object.values(talkStats).map((s, idx) => {
      const percentage = Math.min(100, Math.round((s.duration / totalTime) * 100))
      const wpm = s.duration > 0 ? Math.round((s.wordCount / (s.duration / 60))) : 0
      const color = palette[idx % palette.length]
      return { ...s, percentage, wpm, color }
    })

    const totalDeadAirSec = deadAirList.reduce((acc, curr) => acc + Math.max(0, (curr.end || 0) - (curr.start || 0)), 0)
    const deadAirPct = Math.min(100, Math.round((totalDeadAirSec / totalTime) * 100))
    const fillerRatePerMin = totalTime > 0 ? (fillerList.length / (totalTime / 60)).toFixed(1) : '0.0'

    const topKeywords = Object.entries(wordFrequency)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([word, count]) => ({ word, count }))

    return {
      speakers,
      totalWords,
      fillersCount: fillerList.length,
      fillerRatePerMin,
      deadAirSpans: deadAirList.length,
      totalDeadAirSec: Math.round(totalDeadAirSec),
      deadAirPct,
      topKeywords,
    }
  }, [transcript, duration, results?.duration, results?.filler_timestamps, results?.dead_air_timestamps])

  // ── Loading & Error States ───────────────────────────────────────
  if (isLoading) {
    return (
      <AppLayout subtitle="Studio">
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
          <div className="spinner w-12 h-12" />
          <p className="font-body-md text-body-md text-on-surface-variant animate-pulse">
            Loading Inspector Studio…
          </p>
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
              <h2 className="font-headline-sm text-headline-sm font-bold text-on-surface">
                Recording Processing Failed
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant max-w-md">
                {jobError || 'An error occurred during audio processing.'}
              </p>
              <button
                onClick={() => navigate('/upload')}
                className="mt-2 px-5 py-2.5 rounded-full bg-secondary text-on-secondary font-label-md text-label-md font-bold"
              >
                Return to Upload
              </button>
            </>
          ) : (
            <>
              <div className="spinner w-12 h-12" />
              <h2 className="font-headline-sm text-headline-sm font-bold text-on-surface">
                Recording is currently {status || 'processing'}…
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant max-w-md">
                The audio engine is executing Whisper transcription and chapter segmentation. This page will update automatically.
              </p>
              <button
                onClick={() => navigate('/upload')}
                className="mt-2 px-5 py-2.5 rounded-full bg-surface-container-high text-on-surface font-label-sm text-label-sm font-semibold"
              >
                View Upload Pipeline
              </button>
            </>
          )}
        </div>
      </AppLayout>
    )
  }

  const coverArt = results?.cover_art || '/logo-banner.png'
  const effectiveDuration = duration || results?.duration || 3252
  const progressPercent = effectiveDuration > 0 ? (currentTime / effectiveDuration) * 100 : 0

  return (
    <AppLayout subtitle="Studio">
      {/* Hidden Native Audio Element (used for real backend files) */}
      {!isDemo && (
        <audio
          ref={audioRef}
          src={isShared && token ? getSharedAudioUrl(token) : getAudioUrl(jobId)}
          onTimeUpdate={() => {
            if (!audioRef.current) return
            const cur = audioRef.current.currentTime
            setCurrentTime(cur)
            if (!isDemo && jobId) {
              const now = Date.now()
              if (now - lastSavedTimeRef.current >= 5000 && Math.abs(cur - lastSavedProgressRef.current) >= 4) {
                lastSavedTimeRef.current = now
                lastSavedProgressRef.current = cur
                updateProgress(jobId, cur).catch(() => {})
              }
            }
          }}
          onLoadedMetadata={() => audioRef.current && setDuration(audioRef.current.duration)}
          onEnded={() => setIsPlaying(false)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => {
            setIsPlaying(false)
            if (!isDemo && jobId && audioRef.current) {
              const cur = audioRef.current.currentTime
              lastSavedProgressRef.current = cur
              updateProgress(jobId, cur).catch(() => {})
            }
          }}
        />
      )}

      <div className="flex flex-col w-full pb-48">
        {/* ── Top Audio Album & Hero Section (from Stitch) ────────── */}
        <section className="relative px-4 sm:px-6 pt-4 pb-6 overflow-hidden">
          {/* Ambient back-glow orbs */}
          <div className="absolute -top-12 -left-12 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute top-20 right-0 w-48 h-48 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

          <div className="flex flex-col sm:flex-row sm:items-end gap-6 relative z-10">
            {/* Generative Computational Artwork */}
            <div className="relative group w-48 h-48 sm:w-44 sm:h-44 flex-shrink-0 rounded-xl overflow-hidden shadow-2xl bg-surface-container-high border border-outline-variant/30">
              <img
                src={coverArt}
                alt="Session Artwork"
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/80 via-transparent to-transparent" />
              <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-lowest/90 backdrop-blur-md border border-outline-variant/30">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary animate-pulse" />
                <span className="font-code-sm text-code-sm text-secondary tracking-widest uppercase font-semibold">
                  {results?.sample_rate || '16kHz Master'}
                </span>
              </div>
            </div>

            {/* Title & Executive Metadata */}
            <div className="flex flex-col w-full text-left">
              <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-surface-container-high shadow-sm mb-2.5 border border-outline-variant/30">
                <span className="material-symbols-outlined text-[14px] text-primary">graphic_eq</span>
                <span className="font-label-sm text-label-sm text-primary uppercase tracking-wider font-semibold">
                  {results?.category || 'Podcasts & Tech'}
                </span>
              </div>

              {/* Title with Inline Edit */}
              {isEditingTitle && !isShared ? (
                <div className="flex items-center gap-2 mb-2">
                  <input
                    type="text"
                    value={titleText}
                    onChange={(e) => setTitleText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSaveTitle()}
                    className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg font-extrabold text-on-surface bg-surface-container px-3 py-1 rounded-lg border border-primary/50 focus:outline-none"
                    autoFocus
                  />
                  <button
                    onClick={handleSaveTitle}
                    className="px-3 py-1.5 rounded-lg bg-secondary text-on-secondary font-label-md text-label-md font-bold"
                  >
                    Save
                  </button>
                  <button
                    onClick={() => setIsEditingTitle(false)}
                    className="px-3 py-1.5 rounded-lg bg-surface-container text-on-surface-variant font-label-md text-label-md"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 group mb-2">
                  <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg font-extrabold text-on-surface tracking-tight leading-tight">
                    {titleText || results?.title || 'Audio Recording'}
                  </h1>
                  {!isShared && (
                    <button
                      onClick={() => setIsEditingTitle(true)}
                      className="opacity-0 group-hover:opacity-100 transition-opacity p-1 text-on-surface-variant hover:text-primary"
                      title="Edit title"
                    >
                      <span className="material-symbols-outlined text-[18px]">edit</span>
                    </button>
                  )}
                  {isShared && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase bg-primary/20 text-primary border border-primary/30">
                      Public Shared View
                    </span>
                  )}
                </div>
              )}

              {/* Metadata row */}
              <div className="font-body-sm text-body-sm text-on-surface-variant flex flex-wrap items-center gap-y-1 gap-x-2">
                <span className="text-on-surface font-semibold">{results?.speakers?.[0] || 'EchoTag AI'}</span>
                <span>•</span>
                <span className="font-code-sm text-code-sm text-on-surface font-medium">{formatTime(effectiveDuration)}</span>
                <span>•</span>
                <span>{results?.speakers_count || 2} speaker turns</span>
                <span>•</span>
                <span className="text-primary font-semibold">
                  {chapters.length === 1 ? '1 chapter' : `${chapters.length} chapters`}
                </span>
                {results?.language && (
                  <>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 font-code-sm text-xs border border-purple-500/30">
                      <span className="material-symbols-outlined text-[13px]">translate</span>
                      {results.language.toUpperCase()}
                      {results.language_probability ? ` (${Math.round(results.language_probability * 100)}%)` : ''}
                    </span>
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
                <span className="material-symbols-outlined text-[32px] translate-x-0.5">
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
                className="h-10 px-4 rounded-full bg-surface-container-high text-on-surface flex items-center gap-1.5 hover:bg-surface-container-highest transition-colors border border-outline-variant/30 font-label-md text-label-md font-semibold shadow-sm"
              >
                <span className="material-symbols-outlined text-[18px] text-primary">download</span>
                <span>Export</span>
                <span className="material-symbols-outlined text-[16px]">expand_more</span>
              </button>

              {exportOpen && (
                <div className="absolute right-0 top-12 w-48 rounded-xl bg-surface-container-highest/95 backdrop-blur-xl border border-outline-variant/30 shadow-2xl p-1.5 z-40 flex flex-col gap-0.5">
                  {[
                    { label: 'Printable Notes (HTML/PDF)', fmt: 'html', icon: 'picture_as_pdf' },
                    { label: 'Markdown Notes (MD)', fmt: 'md', icon: 'markdown' },
                    { label: 'Subtitles (SRT)', fmt: 'srt', icon: 'subtitles' },
                    { label: 'WebVTT (VTT)', fmt: 'vtt', icon: 'closed_caption' },
                    { label: 'Timestamped TXT', fmt: 'txt', icon: 'description' },
                    { label: 'Full JSON Data', fmt: 'json', icon: 'code' },
                  ].map((item) => (
                    <button
                      key={item.fmt}
                      onClick={() => handleExportDownload(item.fmt)}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-body-sm text-on-surface hover:bg-surface-container-high transition-colors text-left"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary">{item.icon}</span>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ── Interactive Scrubber & Transport Bar ───────────────── */}
          <div className="mt-5 p-4 rounded-xl bg-surface-container border border-outline-variant/20 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs font-code-sm text-on-surface-variant">
              <span>{formatTime(currentTime)}</span>
              <span className="text-primary font-semibold truncate max-w-xs px-2">
                {activeChapter?.title || 'Segment Playing'}
              </span>
              <span>{formatTime(effectiveDuration)}</span>
            </div>

            {/* Scrubber Track */}
            <div
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect()
                const pos = (e.clientX - rect.left) / rect.width
                handleSeek(pos * effectiveDuration)
              }}
              className="relative w-full h-3 bg-surface-container-highest rounded-full cursor-pointer flex items-center group"
            >
              <div
                className="h-full bg-secondary rounded-full shadow-[0_0_8px_rgba(83,224,118,0.7)]"
                style={{ width: `${progressPercent}%` }}
              />
              {/* Chapter markers along the bar */}
              {chapters.map((ch, idx) => {
                const start = ch.start_time ?? ch.start ?? 0
                const leftPct = (start / effectiveDuration) * 100
                return (
                  <div
                    key={idx}
                    style={{ left: `${leftPct}%` }}
                    className="absolute top-0 bottom-0 w-0.5 bg-surface-lowest z-10 pointer-events-none"
                  />
                )
              })}
            </div>

            {/* Quick Transport Buttons */}
            <div className="flex flex-wrap items-center justify-between pt-2 gap-2">
              <div className="flex items-center gap-1 sm:gap-2">
                <button
                  onClick={() => skip(-10)}
                  className="px-2.5 py-1 rounded-lg bg-surface-container-high text-xs font-code-sm hover:text-on-surface"
                  title="Rewind 10s"
                >
                  -10s
                </button>
                <button
                  onClick={() => skip(30)}
                  className="px-2.5 py-1 rounded-lg bg-surface-container-high text-xs font-code-sm hover:text-on-surface"
                  title="Forward 30s"
                >
                  +30s
                </button>
                {/* Volume & Mute */}
                <button
                  onClick={toggleMute}
                  className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface"
                  title={isMuted ? 'Unmute' : 'Mute'}
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {isMuted ? 'volume_off' : volume > 0.5 ? 'volume_up' : 'volume_down'}
                  </span>
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                  className="w-16 h-1 accent-secondary cursor-pointer hidden sm:block"
                />
              </div>

              {/* Playback speed selector */}
              <div className="flex items-center gap-1">
                {[0.75, 1.0, 1.25, 1.5, 2.0].map((rate) => (
                  <button
                    key={rate}
                    onClick={() => handleSpeedChange(rate)}
                    className={`px-2 py-0.5 rounded text-[11px] font-code-sm transition-colors ${
                      playbackRate === rate
                        ? 'bg-primary text-on-primary font-bold'
                        : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ── Sticky Segment Tabs (Stitch Style) ─────────────────── */}
        <div className="sticky top-16 z-30 bg-surface-container-lowest/95 backdrop-blur-md px-4 sm:px-6 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar border-y border-outline-variant/20 shadow-[0_4px_16px_rgba(0,0,0,0.6)]">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'chapters', label: `Chapters (${chapters.length})` },
            { id: 'transcript', label: 'Transcript' },
            { id: 'analytics', label: 'Analytics 📊' },
            { id: 'ask', label: 'Ask AI ✦' },
            { id: 'actions', label: `Action Items (${actionItems.length})` },
            { id: 'raw', label: 'Raw Data' },
          ].map((tab) => {
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-1.5 rounded-full font-label-md text-label-md whitespace-nowrap transition-all ${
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
              {/* Highlight Clip Banner */}
              <div className="p-4 rounded-xl bg-gradient-to-r from-primary-container/20 via-surface-container to-secondary-container/20 border border-primary/30 flex items-center justify-between gap-3 shadow-lg">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center text-primary shrink-0">
                    <span className="material-symbols-outlined text-[22px]">auto_videocam</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                      Smart Highlight Takeaway Clip
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      AI-ranked highest density segment • 60s briefing
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => {
                    handleSeek(results?.highlight_clip?.start_time || chapters[0]?.start_time || 0)
                    if (!isPlaying) togglePlay()
                    showToast('Playing highlight segment')
                  }}
                  className="px-4 py-2 rounded-full bg-secondary text-on-secondary font-label-md text-label-md font-bold shadow-md hover:scale-105 active:scale-95 transition-all flex items-center gap-1.5 shrink-0"
                >
                  <span className="material-symbols-outlined text-[18px]">play_arrow</span>
                  Play Highlight
                </button>
              </div>

              {/* Executive Synthesis Card */}
              <div className="p-5 sm:p-6 rounded-2xl bg-surface-container relative overflow-hidden shadow-xl border border-outline-variant/30">
                <div className="absolute -right-6 -bottom-6 w-40 h-40 bg-primary/15 rounded-full blur-3xl pointer-events-none" />
                <div className="flex items-center gap-2 mb-3">
                  <span className="material-symbols-outlined text-[20px] text-primary">auto_awesome</span>
                  <span className="font-label-sm text-label-sm uppercase tracking-wider text-primary font-bold">
                    Executive Synthesis
                  </span>
                </div>
                <p className="font-body-md text-body-md text-on-surface leading-relaxed">
                  {results?.summary || chapters[0]?.summary ||
                    'Comprehensive multi-speaker recording with semantic chapter transitions and topical summaries automatically derived via neural speech representation.'}
                </p>
                {activeChapter && (
                  <div className="mt-4 pt-3 border-t border-outline-variant/20 flex items-center justify-between">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      Active Section: <strong className="text-secondary">{activeChapter.title}</strong>
                    </span>
                    <button
                      onClick={() => handleSeek(activeChapter.start_time ?? activeChapter.start ?? 0)}
                      className="font-code-sm text-code-sm text-secondary hover:underline"
                    >
                      {formatTime(activeChapter.start_time ?? activeChapter.start ?? 0)}
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Metrics Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label-sm text-label-sm uppercase font-semibold">Pace</span>
                    <span className="material-symbols-outlined text-[18px] text-tertiary">speed</span>
                  </div>
                  <span className="font-headline-md text-headline-md font-bold text-on-surface">
                    148 <span className="font-body-sm text-body-sm text-on-surface-variant font-normal">WPM</span>
                  </span>
                  <span className="font-code-sm text-code-sm text-tertiary mt-1">Articulate</span>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label-sm text-label-sm uppercase font-semibold">Chapters</span>
                    <span className="material-symbols-outlined text-[18px] text-secondary">segment</span>
                  </div>
                  <span className="font-headline-md text-headline-md font-bold text-on-surface">
                    {chapters.length} <span className="font-body-sm text-body-sm text-on-surface-variant font-normal">Topics</span>
                  </span>
                  <span className="font-code-sm text-code-sm text-secondary mt-1">AI Partitioned</span>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label-sm text-label-sm uppercase font-semibold">Speakers</span>
                    <span className="material-symbols-outlined text-[18px] text-primary">record_voice_over</span>
                  </div>
                  <span className="font-headline-md text-headline-md font-bold text-on-surface">
                    {results?.speakers_count || 2} <span className="font-body-sm text-body-sm text-on-surface-variant font-normal">Voices</span>
                  </span>
                  <span className="font-code-sm text-code-sm text-primary mt-1">Speaker Turns</span>
                </div>

                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-on-surface-variant mb-2">
                    <span className="font-label-sm text-label-sm uppercase font-semibold">Density</span>
                    <span className="material-symbols-outlined text-[18px] text-secondary">insights</span>
                  </div>
                  <span className="font-headline-md text-headline-md font-bold text-on-surface">
                    94% <span className="font-body-sm text-body-sm text-on-surface-variant font-normal">Score</span>
                  </span>
                  <span className="font-code-sm text-code-sm text-secondary mt-1">High Focus</span>
                </div>
              </div>
            </div>
          )}

          {/* 2. CHAPTERS TAB */}
          {activeTab === 'chapters' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  Semantic Chapters ({chapters.length})
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  Click any chapter to seek audio
                </span>
              </div>

              <div className="flex flex-col gap-3">
                {chapters.map((ch, idx) => {
                  const start = ch.start_time ?? ch.start ?? 0
                  const end = ch.end_time ?? ch.end ?? 0
                  const isCurrent = (activeChapter?.title === ch.title)
                  const isEditing = editingChapterIdx === idx

                  return (
                    <div
                      key={idx}
                      onClick={() => !isEditing && handleSeek(start)}
                      className={`p-4 rounded-xl transition-all cursor-pointer border ${
                        isCurrent
                          ? 'bg-surface-container-high border-secondary shadow-[0_0_20px_rgba(83,224,118,0.25)]'
                          : 'bg-surface-container border-outline-variant/20 hover:bg-surface-container-high/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <div className="flex items-center gap-2">
                          <span className={`font-mono text-xs font-bold px-2 py-0.5 rounded-full ${
                            isCurrent ? 'bg-secondary text-on-secondary' : 'bg-surface-container-highest text-primary'
                          }`}>
                            #{idx + 1}
                          </span>
                          <span className="font-code-sm text-code-sm text-on-surface-variant">
                            {formatTime(start)} — {formatTime(end)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {ch.density_score && (
                            <span className="font-code-sm text-code-sm px-2 py-0.5 rounded-full bg-secondary/15 text-secondary">
                              {ch.density_score}% density
                            </span>
                          )}
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              setEditingChapterIdx(idx)
                              setChapterEditVal(ch.title)
                            }}
                            className="p-1 text-on-surface-variant hover:text-primary transition-colors"
                            title="Edit title"
                          >
                            <span className="material-symbols-outlined text-[16px]">edit</span>
                          </button>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="flex items-center gap-2 my-1" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={chapterEditVal}
                            onChange={(e) => setChapterEditVal(e.target.value)}
                            className="flex-1 bg-surface-container-lowest px-2 py-1 rounded text-sm text-on-surface border border-primary/50"
                            autoFocus
                          />
                          <button
                            onClick={() => handleChapterTitleSave(idx, chapterEditVal)}
                            className="px-2.5 py-1 rounded bg-secondary text-on-secondary text-xs font-bold"
                          >
                            Save
                          </button>
                        </div>
                      ) : (
                        <h3 className="font-headline-sm text-headline-sm text-on-surface font-bold mb-1">
                          {ch.title}
                        </h3>
                      )}

                      <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
                        {ch.summary}
                      </p>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* 3. TRANSCRIPT TAB */}
          {activeTab === 'transcript' && (
            <div className="flex flex-col gap-3">
              <TranscriptPanel
                transcript={transcript}
                currentTime={currentTime}
                onSeek={handleSeek}
                onRenameSpeaker={handleRenameSpeaker}
                onEditSentence={handleEditSentence}
              />
            </div>
          )}

          {/* 4. ANALYTICS TAB */}
          {activeTab === 'analytics' && (
            <div className="flex flex-col gap-6">
              {/* Speaker Talk Time & Balance Header */}
              <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-4 shadow-lg">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                      Speaker Talk-Time & Balance
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      Active conversational presence and conversational turn statistics
                    </span>
                  </div>
                  <span className="font-code-sm text-code-sm text-secondary bg-secondary/10 px-2.5 py-1 rounded-full border border-secondary/20 w-fit">
                    {analyticsData.speakers.length} Speakers Identified
                  </span>
                </div>

                {/* Horizontal Segmented Bar */}
                <div className="w-full h-4 rounded-full bg-surface-container-highest overflow-hidden flex shadow-inner">
                  {analyticsData.speakers.map((spk) => (
                    <div
                      key={spk.name}
                      style={{ width: `${Math.max(5, spk.percentage)}%` }}
                      className={`${spk.color.bar} h-full transition-all duration-300 relative group cursor-pointer`}
                      title={`${spk.name}: ${spk.percentage}% (${formatTime(spk.duration)})`}
                    />
                  ))}
                </div>

                {/* Speaker Metric Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {analyticsData.speakers.map((spk) => (
                    <div
                      key={spk.name}
                      className={`p-4 rounded-xl bg-surface-container-high/60 border ${spk.color.border} flex flex-col gap-2`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className={`w-3 h-3 rounded-full ${spk.color.bar}`} />
                          <span className="font-body-md text-body-md text-on-surface font-bold">
                            {spk.name}
                          </span>
                        </div>
                        <span className={`font-mono font-bold text-sm ${spk.color.text}`}>
                          {spk.percentage}%
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-outline-variant/15 text-xs">
                        <div className="flex flex-col">
                          <span className="text-on-surface-variant">Active Duration</span>
                          <span className="font-mono text-on-surface font-semibold">{formatTime(spk.duration)}</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-on-surface-variant">Pace</span>
                          <span className="font-mono text-on-surface font-semibold">{spk.wpm} WPM</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-on-surface-variant">Words Spoken</span>
                          <span className="font-mono text-on-surface font-semibold">{spk.wordCount}</span>
                        </div>
                        <div className="flex flex-col">
                          <span className="text-on-surface-variant">Turn Count</span>
                          <span className="font-mono text-on-surface font-semibold">{spk.turnCount} turns</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Conversational Fluency & Dead Air Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Filler Word Fluency */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-purple-500/15 flex items-center justify-center text-purple-400">
                      <span className="material-symbols-outlined text-[22px]">record_voice_over</span>
                    </div>
                    <div className="flex flex-col">
                      <span className="font-body-md text-body-md text-on-surface font-bold">
                        Speech Fluency & Fillers
                      </span>
                      <span className="font-label-sm text-label-sm text-on-surface-variant">
                        Detected hesitations (ums, uhs, likes)
                      </span>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-3 mt-2">
                    <span className="font-headline-lg text-headline-lg font-black text-on-surface">
                      {analyticsData.fillersCount}
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      total fillers ({analyticsData.fillerRatePerMin}/min)
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-surface-container-highest/60 border border-outline-variant/15 flex items-center justify-between text-xs">
                    <span className="text-on-surface-variant">Fluency Rating</span>
                    <span className="text-secondary font-bold">
                      {parseFloat(analyticsData.fillerRatePerMin) < 1.5
                        ? 'Studio Broadcast Quality ✦'
                        : parseFloat(analyticsData.fillerRatePerMin) < 4.0
                        ? 'Natural Conversational'
                        : 'Elevated Hesitation'}
                    </span>
                  </div>
                </div>

                {/* Dead Air & Pacing */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-500/15 flex items-center justify-center text-sky-400">
                      <span className="material-symbols-outlined text-[22px]">timer</span>
                    </div>
                    <div className="flex flex-col">
                      <span className="font-body-md text-body-md text-on-surface font-bold">
                        Silence & Dead Air Pacing
                      </span>
                      <span className="font-label-sm text-label-sm text-on-surface-variant">
                        Gaps exceeding 2.0s silence threshold
                      </span>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-3 mt-2">
                    <span className="font-headline-lg text-headline-lg font-black text-on-surface">
                      {analyticsData.totalDeadAirSec}s
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      total silence ({analyticsData.deadAirPct}% of recording)
                    </span>
                  </div>

                  <div className="p-3 rounded-lg bg-surface-container-highest/60 border border-outline-variant/15 flex items-center justify-between text-xs">
                    <span className="text-on-surface-variant">Dead Air Spans</span>
                    <span className="text-sky-300 font-mono font-bold">
                      {analyticsData.deadAirSpans} silence segments
                    </span>
                  </div>
                </div>
              </div>

              {/* Topic Density & High Frequency Keywords */}
              <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  High-Frequency Conceptual Keywords
                </span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  Key technical nouns and recurring topics extracted across all chapters
                </span>

                <div className="flex flex-wrap gap-2 pt-2">
                  {analyticsData.topKeywords.length > 0 ? (
                    analyticsData.topKeywords.map((k) => (
                      <span
                        key={k.word}
                        className="px-3 py-1 rounded-full bg-surface-container-high border border-outline-variant/30 text-on-surface font-body-sm text-body-sm flex items-center gap-1.5"
                      >
                        <span className="font-semibold">{k.word}</span>
                        <span className="px-1.5 py-0.2 rounded-full bg-primary/20 text-primary font-mono text-[10px]">
                          ×{k.count}
                        </span>
                      </span>
                    ))
                  ) : (
                    <span className="text-on-surface-variant text-xs italic">
                      Keywords will generate automatically as transcript is processed.
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 5. ASK AI TAB (Interactive Semantic Q&A) */}
          {activeTab === 'ask' && (
            <div className="flex flex-col gap-4">
              <div className="p-4 rounded-xl bg-gradient-to-r from-primary-container/20 via-surface-container to-surface-container-high border border-primary/30 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center text-primary flex-shrink-0">
                    <span className="material-symbols-outlined text-[24px]">chat_spark</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="font-body-md text-on-surface font-bold">Ask Your Recording</span>
                    <span className="font-body-sm text-on-surface-variant">
                      Grounded semantic Q&A using MiniLM neural embeddings with clickable timestamp links
                    </span>
                  </div>
                </div>
              </div>

              {/* Suggestions */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-on-surface-variant font-medium">Try asking:</span>
                {[
                  'What were the key takeaways?',
                  'Summarize the action items',
                  'What was discussed at the beginning?',
                  'Explain the main conclusion',
                ].map((sugg) => (
                  <button
                    key={sugg}
                    onClick={() => handleAskQuestion(sugg)}
                    className="px-3 py-1 rounded-full bg-surface-container hover:bg-surface-container-high text-xs text-on-surface-variant hover:text-primary border border-outline-variant/30 transition-all active:scale-95"
                  >
                    {sugg}
                  </button>
                ))}
              </div>

              {/* Chat Thread */}
              <div className="flex flex-col gap-3 min-h-[200px] max-h-[460px] overflow-y-auto no-scrollbar p-1">
                {qaHistory.length === 0 ? (
                  <div className="p-8 text-center text-on-surface-variant/70 text-sm font-body border border-dashed border-outline-variant/30 rounded-xl">
                    No questions asked yet. Type a question below or pick a suggestion above!
                  </div>
                ) : (
                  qaHistory.map((item, i) => (
                    <div
                      key={i}
                      className="flex flex-col gap-2 p-4 rounded-xl bg-surface-container border border-outline-variant/20 shadow-md"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 pb-2">
                        <span className="font-body-md font-bold text-on-surface flex items-center gap-2">
                          <span className="material-symbols-outlined text-[18px] text-primary">contact_support</span>
                          {item.question}
                        </span>
                        {item.confidence && (
                          <span className="font-code-sm text-[10px] text-secondary bg-secondary/10 px-2 py-0.5 rounded-full border border-secondary/20">
                            {Math.round(item.confidence * 100)}% match
                          </span>
                        )}
                      </div>

                      <p className="font-body-sm text-on-surface-variant leading-relaxed whitespace-pre-line mt-1">
                        {item.answer}
                      </p>

                      {/* Clickable Timestamp Citations */}
                      {item.citations?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-variant/10">
                          <span className="text-xs text-on-surface-variant/80 font-medium">Jump to citation:</span>
                          {item.citations.map((cite, cIdx) => (
                            <button
                              key={cIdx}
                              onClick={() => handleSeek(cite.start)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-container-high hover:bg-primary/20 text-primary border border-primary/30 text-xs font-mono font-bold transition-all active:scale-95 hover:scale-105"
                              title={cite.snippet}
                            >
                              <span className="material-symbols-outlined text-[13px]">play_circle</span>
                              [{cite.time_formatted}] {cite.speaker ? `• ${cite.speaker}` : ''}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}

                {qaLoading && (
                  <div className="p-4 rounded-xl bg-surface-container border border-primary/30 flex items-center gap-3 animate-pulse">
                    <div className="spinner w-5 h-5" />
                    <span className="text-xs text-primary font-medium">
                      Scanning audio transcript with semantic embeddings…
                    </span>
                  </div>
                )}
              </div>

              {/* Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  handleAskQuestion(qaInput)
                }}
                className="flex items-center gap-2 mt-2"
              >
                <input
                  type="text"
                  value={qaInput}
                  onChange={(e) => setQaInput(e.target.value)}
                  placeholder="Ask a question about this recording..."
                  className="flex-1 bg-surface-container text-xs sm:text-sm text-on-surface px-4 py-3 rounded-xl border border-outline-variant/40 outline-none focus:border-primary focus:ring-1 focus:ring-primary font-body"
                />
                <button
                  type="submit"
                  disabled={!qaInput.trim() || qaLoading}
                  className="px-5 py-3 rounded-xl bg-primary text-on-primary font-bold text-xs flex items-center gap-1.5 shadow-md hover:scale-105 active:scale-95 disabled:opacity-50 disabled:hover:scale-100 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">send</span>
                  <span>Ask</span>
                </button>
              </form>
            </div>
          )}

          {/* 4. ACTION ITEMS TAB */}
          {activeTab === 'actions' && (
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  Extracted Action Items ({actionItems.length})
                </span>
                <span className="font-code-sm text-code-sm text-secondary">Auto-Assigned</span>
              </div>

              <div className="flex flex-col gap-2.5">
                {actionItems.map((item, idx) => {
                  const itemId = item.id || `item-${idx}`
                  const isDone = checkedActionItems[itemId] ?? (item.completed || item.done)
                  return (
                    <div
                      key={itemId}
                      onClick={() => handleToggleActionItem(idx, item)}
                      className="flex items-start gap-3 p-3.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(isDone)}
                        onChange={() => {}}
                        className="mt-1 w-4 h-4 accent-secondary cursor-pointer"
                      />
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className={`font-body-md text-body-md ${isDone ? 'line-through text-on-surface-variant' : 'text-on-surface font-medium'}`}>
                          {item.task || item.text}
                        </span>
                        {item.owner && (
                          <span className="font-label-sm text-label-sm text-primary mt-1">
                            Owner: {item.owner}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* 5. RAW DATA TAB */}
          {activeTab === 'raw' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  JSON Engine Document
                </span>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(JSON.stringify(results, null, 2))
                    showToast('Full JSON copied to clipboard')
                  }}
                  className="px-3 py-1 rounded-full bg-surface-container-high text-xs font-label-md text-secondary hover:bg-surface-container-highest"
                >
                  Copy JSON
                </button>
              </div>
              <pre className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs font-code-sm text-on-surface overflow-x-auto max-h-[500px]">
                {JSON.stringify(results, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  )
}
