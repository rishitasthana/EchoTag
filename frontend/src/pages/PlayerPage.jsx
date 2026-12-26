import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import TranscriptPanel from '../components/TranscriptPanel'
import RecogniseSpeakers from '../components/RecogniseSpeakers'
import WorkspaceShareList from '../components/WorkspaceShareList'
import { AuthorizedImage } from '../components/AuthorizedImage'
import {
  ExportTabView,
  MeetingLensView,
  OverviewLensView,
  PodcastLensView,
  StudyLensView,
} from '../components/StudyStudioTabs'
import { useJobStatus } from '../hooks/useJobStatus'
import { useStreamMediaSrc } from '../hooks/useStreamMediaSrc'
import {
  askQuestion,
  downloadJobClip,
  fetchAuthorizedExportBlob,
  generateJobLens,
  getRelatedChapters,
  getResults,
  getSharedExportUrl,
  getSharedRecording,
  pushJobToIntegration,
  renameSpeaker,
  setJobLens,
  shareJob,
  updateActionItem,
  updateChapters,
  updateProgress,
  updateTitle,
  updateTranscript,
} from '../api/client'
import { usePlayer } from '../context/usePlayer'
import { rememberRecording } from '../utils/studioRecording'

const LENS_OPTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'study', label: 'Study' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'podcast', label: 'Podcast' },
]

const VALID_MAIN_TABS = new Set(['overview', 'chapters', 'transcript', 'ask', 'analytics', 'export'])

export default function PlayerPage({ isSharedView = false }) {
  const { jobId, token } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { showToast } = usePlayer()

  const isShared = isSharedView || !!token
  const [sharedResults, setSharedResults] = useState(null)
  const [sharedLoading, setSharedLoading] = useState(isShared)

  const urlTabParam = searchParams.get('tab')
  const urlLensParam = searchParams.get('lens')
  const urlTimeParam = searchParams.get('t')
  const urlStartParam = searchParams.get('start')
  const urlEndParam = searchParams.get('end')
  const urlRedactParam = searchParams.get('redact') === 'true' || searchParams.get('redact') === '1'
  const [redactPii, setRedactPii] = useState(urlRedactParam)
  const [redactedResults, setRedactedResults] = useState(null)
  const [redactBusy, setRedactBusy] = useState(false)

  useEffect(() => {
    if (isShared && token) {
      setSharedLoading(true)
      getSharedRecording(token, { redact: urlRedactParam })
        .then((data) => setSharedResults(data))
        .catch((err) => {
          showToast('Failed to load shared recording: ' + (err.response?.data?.detail || err.message))
        })
        .finally(() => setSharedLoading(false))
    }
  }, [isShared, token, urlRedactParam, showToast])

  const normalStatus = useJobStatus(isShared ? null : jobId)
  const isOfflineReadOnly = Boolean(!isShared && normalStatus.isOfflineFallback)
  const results = isShared ? sharedResults : (redactPii && redactedResults ? redactedResults : normalStatus.results)
  const isLoading = isShared ? sharedLoading : normalStatus.isLoading
  const status = isShared ? (sharedResults ? 'done' : 'loading') : normalStatus.status
  const jobError = isShared ? null : normalStatus.error

  // Recordings shared through a workspace come with a role. Copies saved for offline use
  // before workspaces existed have none, and those are always the user's own.
  const accessRole = results?.access_role ?? 'owner'
  const isOwner = !isShared && accessRole === 'owner'
  const canEdit = !isShared && accessRole !== 'viewer'

  useEffect(() => {
    if (!isShared && jobId && status) rememberRecording(jobId)
  }, [isShared, jobId, status])
  const isDemo = false
  const isVideo = results?.media_type === 'video' || /\.(mp4|mov|mkv|webm|avi)$/i.test(results?.filename || '')

  const handleToggleRedactPii = async (nextVal) => {
    setRedactPii(nextVal)
    if (!nextVal) {
      setRedactedResults(null)
      return
    }
    if (isShared && token) {
      try {
        const data = await getSharedRecording(token, { redact: true })
        setSharedResults(data)
      } catch {
        showToast('Failed to load redacted shared view')
      }
      return
    }
    if (jobId) {
      setRedactBusy(true)
      try {
        const data = await getResults(jobId, { redact: true })
        setRedactedResults(data)
        const cnt = data?.pii_redaction?.counts?.total || 0
        showToast(`PII redaction preview active (${cnt} item${cnt === 1 ? '' : 's'} masked)`)
      } catch {
        showToast('Could not compute PII redaction view')
        setRedactPii(false)
      } finally {
        setRedactBusy(false)
      }
    }
  }

  const handlePushIntegration = async (provider) => {
    if (!resolvedJobId || isShared) return
    try {
      const res = await pushJobToIntegration(resolvedJobId, provider)
      showToast(res.detail || `Sent to ${provider}`)
    } catch (err) {
      showToast(err.response?.data?.detail || `Failed sending to ${provider}`)
    }
  }
  const sharedClipBounds = useMemo(() => {
    if (!isShared || urlStartParam === null || urlEndParam === null) return null
    const s = Number(urlStartParam)
    const e = Number(urlEndParam)
    if (!isFinite(s) || !isFinite(e) || e <= s) return null
    return { start: Math.max(0, s), end: e }
  }, [isShared, urlStartParam, urlEndParam])

  const initialTab = VALID_MAIN_TABS.has(urlTabParam) && !(isShared && urlTabParam === 'ask')
    ? urlTabParam
    : 'overview'

  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1.0)
  const [volume, setVolume] = useState(1.0)
  const [isMuted, setIsMuted] = useState(false)
  const [activeTab, setActiveTab] = useState(initialTab)
  const [activeLens, setActiveLens] = useState(
    LENS_OPTIONS.some((l) => l.id === urlLensParam) ? urlLensParam : null
  )
  const [localLensOutputs, setLocalLensOutputs] = useState({})
  const [generatingLens, setGeneratingLens] = useState(null)
  const [isFavorited, setIsFavorited] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [shareMenuOpen, setShareMenuOpen] = useState(false)
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [titleText, setTitleText] = useState('')
  const [localChapters, setLocalChapters] = useState(null)
  const [localTranscript, setLocalTranscript] = useState(null)
  const [localWorkspaceIds, setLocalWorkspaceIds] = useState(null)
  const [localDensitySeries, setLocalDensitySeries] = useState(null)
  const [checkedActionItems, setCheckedActionItems] = useState({})
  const [editingChapterIdx, setEditingChapterIdx] = useState(null)
  const [chapterEditVal, setChapterEditVal] = useState('')
  const [splittingChapterIdx, setSplittingChapterIdx] = useState(null)
  const [chapterActionBusy, setChapterActionBusy] = useState(false)
  const [relatedOpenCid, setRelatedOpenCid] = useState(null)
  const [relatedByChapter, setRelatedByChapter] = useState({})
  const [relatedLoadingCid, setRelatedLoadingCid] = useState(null)
  const [clipModal, setClipModal] = useState({ open: false, start: 0, end: 30, format: 'audio', busy: false })

  // Ask AI state
  const [qaHistory, setQaHistory] = useState([])
  const [qaLoading, setQaLoading] = useState(false)
  const [qaInput, setQaInput] = useState('')
  const [qaSpeakerFilter, setQaSpeakerFilter] = useState('')

  const audioRef = useRef(null)
  const { mediaSrc } = useStreamMediaSrc({
    jobId: jobId || results?.job_id,
    isShared,
    shareToken: token,
    mediaRef: audioRef,
    enabled: !isDemo && !isOfflineReadOnly,
  })
  const exportRef = useRef(null)
  const shareRef = useRef(null)
  const lastSavedProgressRef = useRef(0)
  const lastSavedTimeRef = useRef(0)
  const hasRestoredProgressRef = useRef(false)
  const pendingSeekTimeRef = useRef(
    urlTimeParam !== null && !isNaN(Number(urlTimeParam))
      ? Math.max(0, Number(urlTimeParam))
      : sharedClipBounds
        ? sharedClipBounds.start
        : null
  )

  // Deep-link initial ?t= or saved playback_position restore
  useEffect(() => {
    if (!results || hasRestoredProgressRef.current) return
    const targetSeek = pendingSeekTimeRef.current
    if (targetSeek !== null) {
      hasRestoredProgressRef.current = true
      setCurrentTime(targetSeek)
      if (audioRef.current) {
        audioRef.current.currentTime = targetSeek
      }
      return
    }
    if (results.playback_position) {
      const pos = Number(results.playback_position)
      if (pos > 0) {
        hasRestoredProgressRef.current = true
        setCurrentTime(pos)
        if (audioRef.current) {
          audioRef.current.currentTime = pos
        }
      }
    }
  }, [results])

  // Sync URL query params if ?tab= or ?lens= changes externally
  useEffect(() => {
    if (urlTabParam && VALID_MAIN_TABS.has(urlTabParam) && !(isShared && urlTabParam === 'ask')) {
      setActiveTab(urlTabParam)
    }
    if (urlLensParam && LENS_OPTIONS.some((l) => l.id === urlLensParam)) {
      setActiveLens(urlLensParam)
    }
    if (urlTimeParam !== null && !isNaN(Number(urlTimeParam))) {
      const target = Math.max(0, Number(urlTimeParam))
      pendingSeekTimeRef.current = target
      setCurrentTime(target)
      if (audioRef.current && isFinite(target)) {
        audioRef.current.currentTime = target
      }
    }
  }, [urlTabParam, urlLensParam, urlTimeParam, isShared])

  useEffect(() => {
    return () => {
      if (!isShared && jobId && lastSavedProgressRef.current > 0) {
        updateProgress(jobId, lastSavedProgressRef.current).catch(() => { })
      }
    }
  }, [isShared, jobId])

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
      if (!activeLens) {
        const persisted = results.lens
        setActiveLens(LENS_OPTIONS.some((l) => l.id === persisted) ? persisted : 'overview')
      }
    }
  }, [results, titleText, localChapters, localTranscript, duration, activeLens])

  useEffect(() => {
    function handleClickOutside(e) {
      if (exportRef.current && !exportRef.current.contains(e.target)) {
        setExportOpen(false)
      }
      if (shareRef.current && !shareRef.current.contains(e.target)) {
        setShareMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const resolvedLens = activeLens || results?.lens || 'overview'

  const lensOutputsMap = useMemo(
    () => ({ ...(results?.lens_outputs || {}), ...localLensOutputs }),
    [results?.lens_outputs, localLensOutputs]
  )

  const handleSelectLens = async (nextLens) => {
    setActiveLens(nextLens)
    setActiveTab('overview')
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('lens', nextLens)
    nextParams.set('tab', 'overview')
    setSearchParams(nextParams, { replace: true })

    if (canEdit && jobId) {
      try {
        await setJobLens(jobId, nextLens)
      } catch {
        // Ignore persistence errors if visitor/unowned
      }
    }
  }

  const handleSelectTab = (nextTab) => {
    if (isShared && nextTab === 'ask') return
    setActiveTab(nextTab)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', nextTab)
    setSearchParams(nextParams, { replace: true })
  }

  const handleGenerateLens = async (lensName) => {
    if (!jobId || !canEdit || generatingLens) return
    setGeneratingLens(lensName)
    try {
      const envelope = await generateJobLens(jobId, lensName)
      setLocalLensOutputs((prev) => ({
        ...prev,
        [lensName]: {
          generated_by: envelope.generated_by,
          generated_at: envelope.generated_at,
          stale: envelope.stale,
          items: envelope.items,
        },
      }))
      showToast(`${lensName.charAt(0).toUpperCase() + lensName.slice(1)} lens generated`)
    } catch (err) {
      showToast('Failed to generate lens: ' + (err.response?.data?.detail || err.message))
    } finally {
      setGeneratingLens(null)
    }
  }

  const chapters = useMemo(
    () => localChapters || results?.chapters || [],
    [localChapters, results?.chapters]
  )

  const transcript = useMemo(
    () => localTranscript || results?.transcript || [],
    [localTranscript, results?.transcript]
  )

  const speakerOptions = useMemo(() => {
    const seen = new Set()
    const list = []
    for (const seg of transcript) {
      const spk = (seg.speaker || '').trim()
      if (spk && !seen.has(spk)) {
        seen.add(spk)
        list.push(spk)
      }
    }
    return list
  }, [transcript])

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

  const resolvedJobId = jobId || results?.job_id

  const handleToggleRelated = useCallback(async (cid) => {
    if (relatedOpenCid === cid) {
      setRelatedOpenCid(null)
      return
    }
    setRelatedOpenCid(cid)
    if (!resolvedJobId || isShared || relatedByChapter[cid]) return
    setRelatedLoadingCid(cid)
    try {
      const res = await getRelatedChapters(resolvedJobId, cid)
      setRelatedByChapter((prev) => ({ ...prev, [cid]: res.related || [] }))
    } catch {
      setRelatedByChapter((prev) => ({ ...prev, [cid]: [] }))
    } finally {
      setRelatedLoadingCid(null)
    }
  }, [relatedOpenCid, resolvedJobId, isShared, relatedByChapter])

  const applyChapterEditAction = useCallback(async (payload, successMsg) => {
    if (!resolvedJobId || !canEdit) return
    setChapterActionBusy(true)
    try {
      const res = await updateChapters(resolvedJobId, payload)
      if (Array.isArray(res?.chapters)) {
        setLocalChapters(res.chapters)
      }
      if (res?.lens_outputs && typeof res.lens_outputs === 'object') {
        setLocalLensOutputs(res.lens_outputs)
      }
      if (res?.density_series && typeof res.density_series === 'object') {
        setLocalDensitySeries(res.density_series)
      }
      setEditingChapterIdx(null)
      setSplittingChapterIdx(null)
      showToast(successMsg)
    } catch (err) {
      console.error(err)
      showToast('Failed to update chapters: ' + (err.response?.data?.detail || err.message))
    } finally {
      setChapterActionBusy(false)
    }
  }, [resolvedJobId, canEdit, showToast])

  // Update chapter title
  const handleChapterTitleSave = useCallback(async (idx, newTitle) => {
    const trimmed = (newTitle || '').trim()
    if (!trimmed) {
      showToast('Chapter title cannot be empty')
      return
    }
    const targetCh = chapters[idx]
    const cid = targetCh?.chapter_id || `ch-${idx}`
    if (isDemo) {
      setLocalChapters(chapters.map((ch, i) => (i === idx ? { ...ch, title: trimmed } : ch)))
      setEditingChapterIdx(null)
      return
    }
    await applyChapterEditAction(
      { action: 'rename', chapter_id: cid, title: trimmed },
      'Chapter renamed'
    )
  }, [chapters, isDemo, showToast, applyChapterEditAction])

  const handleMergeWithNext = useCallback(async (idx) => {
    if (idx < 0 || idx >= chapters.length - 1 || isDemo) return
    const cid = chapters[idx]?.chapter_id || `ch-${idx}`
    await applyChapterEditAction(
      { action: 'merge_next', chapter_id: cid },
      'Merged chapter with next and recomputed summary'
    )
  }, [chapters, isDemo, applyChapterEditAction])

  const handleSplitAtSentence = useCallback(async (idx, sentenceIndex) => {
    if (idx < 0 || idx >= chapters.length || isDemo) return
    const cid = chapters[idx]?.chapter_id || `ch-${idx}`
    await applyChapterEditAction(
      { action: 'split', chapter_id: cid, sentence_index: sentenceIndex },
      'Split chapter at sentence and recomputed summaries'
    )
  }, [chapters, isDemo, applyChapterEditAction])

  const getChapterSentences = useCallback((ch) => {
    const stored = Array.isArray(ch?.sentence_indices) ? ch.sentence_indices : []
    if (stored.length > 0) {
      return stored
        .filter((si) => si >= 0 && si < transcript.length)
        .map((si) => ({ idx: si, seg: transcript[si] }))
    }
    const start = ch?.start_time ?? ch?.start ?? 0
    const end = ch?.end_time ?? ch?.end ?? start
    return transcript
      .map((seg, idx) => ({ idx, seg }))
      .filter(({ seg }) => {
        const mid = ((seg.start ?? 0) + (seg.end ?? seg.start ?? 0)) / 2
        return mid >= start - 0.25 && mid <= end + 0.25
      })
  }, [transcript])

  // Extract action items (prefer Meeting lens output if generated, else job-level action_items)
  const actionItems = useMemo(() => {
    const meetingItems = lensOutputsMap?.meeting?.items?.action_items
    if (meetingItems && meetingItems.length > 0) return meetingItems
    return results?.action_items || []
  }, [lensOutputsMap?.meeting?.items?.action_items, results?.action_items])

  // Action item checkbox toggle with optimistic update and rollback
  const handleToggleActionItem = async (idx, item) => {
    const itemId = item.id || `item-${idx}`
    const previousDone = checkedActionItems[itemId] ?? item.completed ?? false
    const nextDone = !previousDone

    // Optimistically update
    setCheckedActionItems((prev) => ({ ...prev, [itemId]: nextDone }))

    if (isDemo || !canEdit) return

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

  // Copy share link (full, timestamped ?t=, or bounded clip view)
  const handleShare = async (mode = 'full') => {
    setShareMenuOpen(false)
    const activeStart = Math.max(0, Math.floor(activeChapter?.start_time ?? activeChapter?.start ?? 0))
    const activeEnd = Math.max(activeStart + 5, Math.ceil(activeChapter?.end_time ?? activeChapter?.end ?? (activeStart + 30)))
    const baseParams = new URLSearchParams()
    if (mode === 'timestamp') {
      baseParams.set('t', String(Math.max(0, Math.floor(currentTime))))
    } else if (mode === 'clip') {
      baseParams.set('t', String(activeStart))
      baseParams.set('start', String(activeStart))
      baseParams.set('end', String(activeEnd))
    }
    if (redactPii) {
      baseParams.set('redact', 'true')
    }
    const qs = baseParams.toString()
    const suffix = qs ? `?${qs}` : ''

    // Only the owner can make a public link. For others the link works for members of the workspace.
    if (isDemo || !isOwner) {
      const base = window.location.origin + window.location.pathname
      navigator.clipboard?.writeText(`${base}${suffix}`)
      showToast(mode === 'timestamp' ? 'Timestamped share link copied!' : 'Link copied to clipboard')
      return
    }
    try {
      showToast('Generating share link...')
      const data = await shareJob(jobId)
      const fullShareUrl = `${window.location.origin}/shared/${data.share_token}${suffix}`
      await navigator.clipboard?.writeText(fullShareUrl)
      showToast(
        mode === 'clip'
          ? 'Read-only clip link copied!'
          : mode === 'timestamp'
            ? 'Timestamped share link copied!'
            : 'Public share link copied!'
      )
    } catch {
      navigator.clipboard?.writeText(window.location.href)
      showToast('Link copied to clipboard')
    }
  }

  const openClipModal = (startSec, endSec) => {
    if (isShared || !resolvedJobId) return
    const safeStart = Math.max(0, Math.floor(startSec))
    const safeEnd = Math.max(safeStart + 1, Math.min(safeStart + 600, Math.ceil(endSec || safeStart + 30)))
    setClipModal({
      open: true,
      start: safeStart,
      end: safeEnd,
      format: 'audio',
      busy: false,
    })
  }

  const handleDownloadClip = async (e) => {
    e.preventDefault()
    if (!resolvedJobId || clipModal.busy) return
    const s = Number(clipModal.start)
    const endVal = Number(clipModal.end)
    if (!isFinite(s) || !isFinite(endVal) || s < 0 || endVal <= s) {
      showToast('Clip end must be greater than start (>= 0)')
      return
    }
    if (endVal - s > 600) {
      showToast('Clip duration cannot exceed 10 minutes (600s)')
      return
    }
    setClipModal((prev) => ({ ...prev, busy: true }))
    try {
      const { blob, filename } = await downloadJobClip(resolvedJobId, s, endVal, clipModal.format)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
      showToast(`Downloaded clip: ${filename}`)
      setClipModal((prev) => ({ ...prev, open: false, busy: false }))
    } catch (err) {
      showToast('Clip extraction failed: ' + (err.response?.data?.detail || err.message))
      setClipModal((prev) => ({ ...prev, busy: false }))
    }
  }

  const { reloadResults } = normalStatus
  const handleSpeakersRecognised = useCallback(async () => {
    await reloadResults()
    setLocalTranscript(null)
    showToast('Speakers recognised')
  }, [reloadResults, showToast])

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
        const res = await askQuestion(jobId, questionText, qaSpeakerFilter || null)
        setQaHistory((prev) => [
          ...prev,
          {
            question: questionText,
            answer: res.answer,
            citations: res.citations || [],
            confidence: res.confidence,
            speakerFilter: res.speaker_filter,
          },
        ])
      }
    } catch (err) {
      showToast('Error processing question: ' + (err.response?.data?.detail || err.message))
    } finally {
      setQaLoading(false)
    }
  }

  // Download export format (Bearer auth Blob download, or share_token for public shared views)
  const handleExportDownload = async (fmt) => {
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

    const ext = fmt.includes('/') ? fmt.split('/').pop() : fmt
    const fileExt = ext === 'chapters' || ext === 'cards' ? 'txt' : ext

    if (isShared && token) {
      const downloadUrl = getSharedExportUrl(resolvedJobId, fmt, token, { redact: redactPii })
      if (fmt === 'html') {
        window.open(downloadUrl, '_blank', 'noopener,noreferrer')
        showToast('Opened printable executive summary')
        return
      }
      const a = document.createElement('a')
      a.href = downloadUrl
      a.download = `${titleText || 'session'}.${fileExt}`
      a.click()
      showToast(`Downloaded ${fmt.toUpperCase()} export`)
      return
    }

    try {
      const { blob } = await fetchAuthorizedExportBlob(resolvedJobId, fmt, { redact: redactPii })
      const url = URL.createObjectURL(blob)
      if (fmt === 'html') {
        window.open(url, '_blank', 'noopener,noreferrer')
        setTimeout(() => URL.revokeObjectURL(url), 60000)
        showToast('Opened printable executive summary')
        return
      }
      const a = document.createElement('a')
      a.href = url
      a.download = `${titleText || 'session'}.${fileExt}`
      a.click()
      URL.revokeObjectURL(url)
      showToast(`Downloaded ${fmt.toUpperCase()} export`)
    } catch (err) {
      showToast('Failed to export: ' + (err.response?.data?.detail || err.message))
    }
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
    const isMissing = !status && Boolean(jobError)
    const isFailed = status === 'failed' || isMissing
    return (
      <AppLayout subtitle="Studio">
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 text-center px-4">
          {isFailed ? (
            <>
              <span className="material-symbols-outlined text-5xl text-error">error</span>
              <h2 className="font-headline-sm text-headline-sm font-bold text-on-surface">
                {isMissing ? 'Recording Not Available' : 'Recording Processing Failed'}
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
                Recording is currently {status || 'processing'}
                {normalStatus.progress != null ? ` (${Math.round(normalStatus.progress * 100)}%)` : '…'}
              </h2>
              <p className="font-body-md text-body-md text-on-surface-variant max-w-md">
                The audio engine is executing Whisper transcription and chapter segmentation. Long recordings can take an hour or more. This page will update automatically.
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
  const densitySeries = localDensitySeries || results?.density_series || null

  const handleMediaTimeUpdate = () => {
    if (!audioRef.current) return
    const cur = audioRef.current.currentTime
    setCurrentTime(cur)
    if (sharedClipBounds && cur >= sharedClipBounds.end) {
      audioRef.current.pause()
      setIsPlaying(false)
      showToast('Shared clip playback ended')
    }
    if (jobId) {
      const now = Date.now()
      if (now - lastSavedTimeRef.current >= 5000 && Math.abs(cur - lastSavedProgressRef.current) >= 4) {
        lastSavedTimeRef.current = now
        lastSavedProgressRef.current = cur
        updateProgress(jobId, cur).catch(() => { })
      }
    }
  }

  return (
    <AppLayout subtitle="Studio">
      {/* Media Element: Video player for video uploads, Audio element for audio/podcasts */}
      {!isVideo && (
        <audio
          ref={audioRef}
          src={mediaSrc || undefined}
          onTimeUpdate={handleMediaTimeUpdate}
          onLoadedMetadata={() => {
            if (!audioRef.current) return
            setDuration(audioRef.current.duration)
            if (pendingSeekTimeRef.current !== null && isFinite(pendingSeekTimeRef.current)) {
              audioRef.current.currentTime = pendingSeekTimeRef.current
              setCurrentTime(pendingSeekTimeRef.current)
              pendingSeekTimeRef.current = null
            }
          }}
          onEnded={() => setIsPlaying(false)}
          onPlay={() => setIsPlaying(true)}
          onPause={() => {
            setIsPlaying(false)
            if (jobId && audioRef.current) {
              const cur = audioRef.current.currentTime
              lastSavedProgressRef.current = cur
              updateProgress(jobId, cur).catch(() => { })
            }
          }}
        />
      )}

      <div className="flex flex-col w-full pb-48">
        {isOfflineReadOnly && (
          <div className="mx-4 sm:mx-6 mt-2 px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs font-semibold flex items-center gap-2">
            <span className="material-symbols-outlined text-[16px]">offline_pin</span>
            Offline Cached View (Read-Only) — Audio/video playback and AI mutations are paused until reconnected.
          </div>
        )}
        {/* ── Top Media & Hero Section ──────────────────────────── */}
        <section className="relative px-4 sm:px-6 pt-4 pb-6 overflow-x-clip">
          <div className="absolute -top-12 -left-12 w-64 h-64 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute top-20 right-0 w-48 h-48 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

          <div className="flex flex-col sm:flex-row sm:items-end gap-6 relative z-10">
            {isVideo ? (
              <div className="relative w-full sm:w-80 aspect-video flex-shrink-0 rounded-xl overflow-hidden shadow-2xl bg-black border border-outline-variant/30">
                <video
                  ref={audioRef}
                  src={mediaSrc || undefined}
                  controls
                  playsInline
                  className="w-full h-full object-contain"
                  onTimeUpdate={handleMediaTimeUpdate}
                  onLoadedMetadata={() => {
                    if (!audioRef.current) return
                    setDuration(audioRef.current.duration)
                    if (pendingSeekTimeRef.current !== null && isFinite(pendingSeekTimeRef.current)) {
                      audioRef.current.currentTime = pendingSeekTimeRef.current
                      setCurrentTime(pendingSeekTimeRef.current)
                      pendingSeekTimeRef.current = null
                    }
                  }}
                  onEnded={() => setIsPlaying(false)}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => {
                    setIsPlaying(false)
                    if (jobId && audioRef.current) {
                      const cur = audioRef.current.currentTime
                      lastSavedProgressRef.current = cur
                      updateProgress(jobId, cur).catch(() => { })
                    }
                  }}
                />
              </div>
            ) : (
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
            )}

            {/* Title & Executive Metadata */}
            <div className="flex flex-col w-full text-left">
              <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-surface-container-high shadow-sm mb-2.5 border border-outline-variant/30">
                <span className="material-symbols-outlined text-[14px] text-primary">graphic_eq</span>
                <span className="font-label-sm text-label-sm text-primary uppercase tracking-wider font-semibold">
                  {results?.category || 'Podcasts & Tech'}
                </span>
              </div>

              {/* Title with Inline Edit */}
              {isEditingTitle && canEdit ? (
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
                  {canEdit && (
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
                  {!isShared && !isOwner && (
                    <span className="px-2 py-0.5 rounded text-[11px] bg-primary/20 text-primary border border-primary/30 whitespace-nowrap">
                      {canEdit ? 'Shared with you' : 'Shared with you, view only'}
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
                <span>
                  {results?.speakers_count || speakerOptions.length || 2}{' '}
                  {results?.diarization_mode === 'neural_diarization'
                    ? 'Neural speakers'
                    : results?.diarization_mode === 'voice' ? 'speakers, told apart by voice' : 'Speaker turns'}
                </span>
                <span>•</span>
                <span className="text-primary font-semibold">
                  {chapters.length === 1 ? '1 chapter' : `${chapters.length} chapters`}
                </span>
                {results?.diarization_notice && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-mono text-[10px]">
                    <span className="material-symbols-outlined text-[12px]">info</span>
                    {results.diarization_notice}
                  </span>
                )}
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
                className={`w-10 h-10 flex items-center justify-center rounded-full bg-surface-container transition-all active:scale-90 ${isFavorited ? 'text-secondary shadow-md' : 'text-on-surface-variant hover:text-on-surface'
                  }`}
              >
                <span className="material-symbols-outlined text-[22px]">
                  {isFavorited ? 'favorite' : 'favorite_border'}
                </span>
              </button>

              {/* Share Menu (Full, Timestamped ?t=, Clip View) */}
              <div className="relative" ref={shareRef}>
                <button
                  aria-label="Share"
                  onClick={() => setShareMenuOpen((prev) => !prev)}
                  className="w-10 h-10 flex items-center justify-center rounded-full bg-surface-container text-on-surface-variant hover:text-on-surface active:scale-90 transition-all"
                  title="Share link options"
                >
                  <span className="material-symbols-outlined text-[22px]">share</span>
                </button>
                {shareMenuOpen && (
                  <div className="absolute left-0 top-12 w-64 rounded-xl bg-surface-container-highest/95 backdrop-blur-xl border border-outline-variant/30 shadow-2xl p-1.5 z-40 flex flex-col gap-0.5">
                    {isOwner && (
                      <label className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container-high cursor-pointer border-b border-outline-variant/20 mb-0.5">
                        <input
                          type="checkbox"
                          checked={redactPii}
                          onChange={(e) => handleToggleRedactPii(e.target.checked)}
                          className="accent-secondary"
                        />
                        <span>Redact PII in shared link</span>
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => handleShare('full')}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container-high text-left"
                    >
                      <span className="material-symbols-outlined text-[15px] text-primary">link</span>
                      <span>Copy Full Recording Link</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShare('timestamp')}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container-high text-left"
                    >
                      <span className="material-symbols-outlined text-[15px] text-secondary">schedule</span>
                      <span>Copy Link at {formatTime(currentTime)}</span>
                    </button>
                    {activeChapter && (
                      <button
                        type="button"
                        onClick={() => handleShare('clip')}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-on-surface hover:bg-surface-container-high text-left"
                      >
                        <span className="material-symbols-outlined text-[15px] text-secondary">content_cut</span>
                        <span>Copy Active Chapter Clip</span>
                      </button>
                    )}
                    {isOwner && !isOfflineReadOnly && resolvedJobId && (
                      <WorkspaceShareList
                        jobId={resolvedJobId}
                        sharedWith={localWorkspaceIds || results?.workspace_ids || []}
                        onChange={setLocalWorkspaceIds}
                        showToast={showToast}
                      />
                    )}
                  </div>
                )}
              </div>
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
                <div className="absolute right-0 top-12 w-64 rounded-xl bg-surface-container-highest/95 backdrop-blur-xl border border-outline-variant/30 shadow-2xl p-1.5 z-40 flex flex-col gap-0.5">
                  {(() => {
                    const byLens = {
                      overview: [
                        { label: 'Printable Report (HTML/PDF)', fmt: 'html', icon: 'picture_as_pdf' },
                        { label: 'Markdown Summary (.md)', fmt: 'md', icon: 'markdown' },
                        { label: 'Subtitles (.srt)', fmt: 'srt', icon: 'subtitles' },
                        { label: 'WebVTT (.vtt)', fmt: 'vtt', icon: 'closed_caption' },
                        { label: 'Timestamped Text (.txt)', fmt: 'txt', icon: 'description' },
                        { label: 'Full JSON Data (.json)', fmt: 'json', icon: 'code' },
                      ],
                      study: [
                        { label: 'Word Study Report (.docx)', fmt: 'docx', icon: 'article' },
                        { label: 'PowerPoint Slides (.pptx)', fmt: 'pptx', icon: 'slideshow' },
                        { label: 'Cue Cards for Anki / Quizlet (.txt)', fmt: 'cards', icon: 'style' },
                      ],
                      meeting: [
                        { label: 'Meeting Minutes (.docx)', fmt: 'meeting/docx', icon: 'assignment' },
                        { label: 'Meeting Minutes (.md)', fmt: 'meeting/md', icon: 'markdown' },
                      ],
                      podcast: [
                        { label: 'Show Notes (.md)', fmt: 'podcast/md', icon: 'podcasts' },
                        { label: 'Plain Chapter List (.txt)', fmt: 'podcast/chapters', icon: 'format_list_numbered' },
                      ],
                    }
                    const items = byLens[resolvedLens] || byLens.overview
                    return items.map((item) => (
                      <button
                        key={item.fmt}
                        onClick={() => handleExportDownload(item.fmt)}
                        className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-body-sm text-on-surface hover:bg-surface-container-high transition-colors text-left"
                      >
                        <span className="material-symbols-outlined text-[16px] text-primary">{item.icon}</span>
                        <span>{item.label}</span>
                      </button>
                    ))
                  })()}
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

            {/* Shared Clip Banner */}
            {sharedClipBounds && (
              <div className="mb-1 px-3 py-1.5 rounded-lg bg-secondary/15 border border-secondary/30 flex items-center justify-between text-xs text-secondary font-mono">
                <span className="flex items-center gap-1.5 font-bold">
                  <span className="material-symbols-outlined text-[15px]">content_cut</span>
                  Read-Only Clip View: {formatTime(sharedClipBounds.start)} — {formatTime(sharedClipBounds.end)}
                </span>
                <button
                  type="button"
                  onClick={() => handleSeek(sharedClipBounds.start)}
                  className="underline font-sans text-[11px] font-bold"
                >
                  Replay Clip
                </button>
              </div>
            )}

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

            {/* Density Heatmap Strip & Legend */}
            {Array.isArray(densitySeries?.windows) && densitySeries.windows.length > 0 && (
              <div className="flex flex-col gap-1.5 pt-1">
                <div className="w-full h-2.5 rounded-full overflow-hidden flex gap-px bg-surface-container-lowest border border-outline-variant/20">
                  {densitySeries.windows.map((win) => {
                    const score = Number(win.score || 0)
                    const colorClass =
                      score >= 80
                        ? 'bg-secondary'
                        : score >= 55
                          ? 'bg-primary'
                          : score >= 30
                            ? 'bg-primary/45'
                            : 'bg-surface-container-highest'
                    return (
                      <button
                        key={win.index}
                        type="button"
                        onClick={() => handleSeek(win.start)}
                        style={{ flex: Math.max(1, (win.end - win.start)) }}
                        className={`h-full ${colorClass} hover:opacity-80 transition-opacity`}
                        title={`${win.time_formatted} — ${win.chapter_title || 'Segment'} (Density ${score}%)`}
                        aria-label={`Seek to ${win.time_formatted} density ${score}%`}
                      />
                    )
                  })}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-on-surface-variant">
                  <div className="flex items-center gap-2 font-mono">
                    <span>Density Heatmap:</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-surface-container-highest" />Low</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-primary/45" />Mid</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-primary" />High</span>
                    <span className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-secondary" />Peak</span>
                  </div>
                  {densitySeries.peak && (
                    <button
                      type="button"
                      onClick={() => handleSeek(densitySeries.peak.start)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary/15 text-secondary border border-secondary/30 font-mono font-bold hover:bg-secondary/25 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[12px]">local_fire_department</span>
                      Jump to Peak ({densitySeries.peak.time_formatted})
                    </button>
                  )}
                </div>
              </div>
            )}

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

              {/* Playback speed selector & Clip This */}
              <div className="flex flex-wrap items-center gap-1.5">
                {!isShared && (
                  <button
                    type="button"
                    onClick={() => openClipModal(currentTime, Math.min(effectiveDuration, currentTime + 30))}
                    className="px-2.5 py-1 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary border border-secondary/30 text-[11px] font-bold flex items-center gap-1 mr-1 transition-colors"
                    title="Export audio or video clip starting here (max 10 min)"
                  >
                    <span className="material-symbols-outlined text-[14px]">content_cut</span>
                    Clip this
                  </button>
                )}
                {[0.75, 1.0, 1.25, 1.5, 2.0].map((rate) => (
                  <button
                    key={rate}
                    onClick={() => handleSpeedChange(rate)}
                    className={`px-2 py-0.5 rounded text-[11px] font-code-sm transition-colors ${playbackRate === rate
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

        {/* ── Lens Selector & Sticky Main Tabs (Zero Emojis) ───── */}
        <div className="sticky top-16 z-30 bg-surface-container-lowest/95 backdrop-blur-md px-4 sm:px-6 py-2.5 flex flex-col gap-2.5 border-y border-outline-variant/20 shadow-[0_4px_16px_rgba(0,0,0,0.6)]">
          {/* Segmented Lens Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-1 rounded-xl bg-surface-container border border-outline-variant/30 overflow-x-auto no-scrollbar max-w-full">
              {LENS_OPTIONS.map((opt) => {
                const isSelected = resolvedLens === opt.id
                const isSuggested = results?.suggested_lens === opt.id && opt.id !== 'overview'
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectLens(opt.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center gap-1.5 ${isSelected
                      ? 'bg-primary text-on-primary shadow'
                      : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                  >
                    <span>{opt.label}</span>
                    {isSuggested && (
                      <span
                        className={`px-1.5 py-0.2 rounded text-[9px] font-mono uppercase ${isSelected
                          ? 'bg-surface/20 text-on-primary'
                          : 'bg-secondary/20 text-secondary border border-secondary/30'
                          }`}
                      >
                        Suggested
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* 6 Main Tabs (Ask excluded in shared read-only links) */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {[
              { id: 'overview', label: 'Overview' },
              { id: 'chapters', label: `Chapters (${chapters.length})` },
              { id: 'transcript', label: 'Transcript' },
              ...(!isShared ? [{ id: 'ask', label: 'Ask' }] : []),
              { id: 'analytics', label: 'Analytics' },
              { id: 'export', label: 'Export' },
            ].map((tab) => {
              const isActive = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  onClick={() => handleSelectTab(tab.id)}
                  className={`px-4 py-1.5 rounded-full font-label-md text-label-md whitespace-nowrap transition-all ${isActive
                    ? 'bg-on-surface text-surface font-bold shadow-md'
                    : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                    }`}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* ── Tab Content Container ──────────────────────────────── */}
        <div className="px-4 sm:px-6 flex flex-col gap-6 mt-6">
          {/* 1. OVERVIEW TAB (Renders Active Lens: Overview | Study | Meeting | Podcast) */}
          {activeTab === 'overview' && (
            <>
              {resolvedLens === 'overview' && (
                <OverviewLensView
                  jobId={resolvedJobId}
                  results={{ ...results, lens: resolvedLens }}
                  chapters={chapters}
                  activeChapter={activeChapter}
                  actionItems={actionItems}
                  checkedActionItems={checkedActionItems}
                  isPlaying={isPlaying}
                  togglePlay={togglePlay}
                  onSeek={handleSeek}
                  onOpenMeetingLens={() => handleSelectLens('meeting')}
                  isShared={isShared}
                  showToast={showToast}
                />
              )}

              {resolvedLens === 'study' && (
                <StudyLensView
                  title={titleText || results?.title || 'Media Study Notes'}
                  lensOutput={lensOutputsMap.study}
                  legacyStudyGuide={results?.study_guide}
                  chapters={chapters}
                  isGenerating={generatingLens === 'study'}
                  isShared={!canEdit}
                  onGenerate={() => handleGenerateLens('study')}
                  onSeek={handleSeek}
                  onDownloadFormat={handleExportDownload}
                  onCopySuccess={showToast}
                />
              )}

              {resolvedLens === 'meeting' && (
                <MeetingLensView
                  lensOutput={lensOutputsMap.meeting}
                  fallbackActionItems={results?.action_items || []}
                  checkedActionItems={checkedActionItems}
                  isGenerating={generatingLens === 'meeting'}
                  isShared={!canEdit}
                  onGenerate={() => handleGenerateLens('meeting')}
                  onToggleActionItem={handleToggleActionItem}
                  onSeek={handleSeek}
                  onCopySuccess={showToast}
                />
              )}

              {resolvedLens === 'podcast' && (
                <PodcastLensView
                  lensOutput={lensOutputsMap.podcast}
                  isGenerating={generatingLens === 'podcast'}
                  isShared={!canEdit}
                  onGenerate={() => handleGenerateLens('podcast')}
                  onSeek={handleSeek}
                  onCopySuccess={showToast}
                />
              )}
            </>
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
                  const cid = ch.chapter_id || `ch-${idx}`
                  const isCurrent = (activeChapter?.title === ch.title)
                  const isEditing = editingChapterIdx === idx
                  const isSplitting = splittingChapterIdx === idx
                  const chapterSentences = isSplitting ? getChapterSentences(ch) : []

                  return (
                    <div
                      key={cid}
                      onClick={() => !isEditing && !isSplitting && handleSeek(start)}
                      className={`p-4 rounded-xl transition-all cursor-pointer border ${isCurrent
                        ? 'bg-surface-container-high border-secondary shadow-[0_0_20px_rgba(83,224,118,0.25)]'
                        : 'bg-surface-container border-outline-variant/20 hover:bg-surface-container-high/80'
                        }`}
                    >
                      <div className="flex flex-col sm:flex-row gap-3.5 items-start">
                        {resolvedJobId && (
                          <div className="w-full sm:w-36 h-24 sm:h-20 rounded-lg overflow-hidden bg-surface-container-highest border border-outline-variant/25 shrink-0">
                            <AuthorizedImage
                              jobId={resolvedJobId}
                              chapterId={cid}
                              shareToken={isShared ? token : null}
                              alt={ch.title || `Chapter ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}

                        <div className="flex flex-col flex-1 min-w-0 w-full">
                          <div className="flex items-center justify-between gap-3 mb-2">
                            <div className="flex items-center gap-2">
                              <span className={`font-mono text-xs font-bold px-2 py-0.5 rounded-full ${isCurrent ? 'bg-secondary text-on-secondary' : 'bg-surface-container-highest text-primary'
                                }`}>
                                #{idx + 1}
                              </span>
                              <span className="font-code-sm text-code-sm text-on-surface-variant">
                                {formatTime(start)} — {formatTime(end)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {ch.density_score && (
                                <span className="font-code-sm text-code-sm px-2 py-0.5 rounded-full bg-secondary/15 text-secondary">
                                  {ch.density_score}% density
                                </span>
                              )}
                              {canEdit && (
                                <>
                                  <button
                                    type="button"
                                    disabled={chapterActionBusy}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSplittingChapterIdx(null)
                                      setEditingChapterIdx(idx)
                                      setChapterEditVal(ch.title)
                                    }}
                                    className="p-1 text-on-surface-variant hover:text-primary transition-colors rounded hover:bg-surface-container-highest"
                                    title="Rename chapter"
                                  >
                                    <span className="material-symbols-outlined text-[16px]">edit</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={chapterActionBusy}
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setEditingChapterIdx(null)
                                      setSplittingChapterIdx(isSplitting ? null : idx)
                                    }}
                                    className={`p-1 transition-colors rounded hover:bg-surface-container-highest ${isSplitting ? 'text-secondary bg-secondary/10' : 'text-on-surface-variant hover:text-secondary'
                                      }`}
                                    title="Split chapter at a transcript sentence"
                                  >
                                    <span className="material-symbols-outlined text-[16px]">call_split</span>
                                  </button>
                                  {idx < chapters.length - 1 && (
                                    <button
                                      type="button"
                                      disabled={chapterActionBusy}
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        handleMergeWithNext(idx)
                                      }}
                                      className="p-1 text-on-surface-variant hover:text-primary transition-colors rounded hover:bg-surface-container-highest"
                                      title="Merge with next chapter"
                                    >
                                      <span className="material-symbols-outlined text-[16px]">merge</span>
                                    </button>
                                  )}
                                </>
                              )}
                              {!isShared && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      openClipModal(start, end)
                                    }}
                                    className="px-2 py-0.5 rounded text-[11px] font-bold bg-secondary/15 text-secondary hover:bg-secondary/25 flex items-center gap-1 transition-colors"
                                    title="Clip this chapter (max 10 min)"
                                  >
                                    <span className="material-symbols-outlined text-[13px]">content_cut</span>
                                    Clip this
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleToggleRelated(cid)
                                    }}
                                    className={`px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 transition-colors ${relatedOpenCid === cid
                                      ? 'bg-primary text-on-primary'
                                      : 'bg-surface-container-highest text-on-surface-variant hover:text-primary'
                                      }`}
                                    title="Find related chapters across other recordings"
                                  >
                                    <span className="material-symbols-outlined text-[14px]">hub</span>
                                    Related
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="flex items-center gap-2 my-1" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="text"
                                value={chapterEditVal}
                                onChange={(e) => setChapterEditVal(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleChapterTitleSave(idx, chapterEditVal)
                                  if (e.key === 'Escape') setEditingChapterIdx(null)
                                }}
                                className="flex-1 bg-surface-container-lowest px-2.5 py-1 rounded text-sm text-on-surface border border-primary/50"
                                autoFocus
                              />
                              <button
                                type="button"
                                disabled={chapterActionBusy}
                                onClick={() => handleChapterTitleSave(idx, chapterEditVal)}
                                className="px-2.5 py-1 rounded bg-secondary text-on-secondary text-xs font-bold"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingChapterIdx(null)}
                                className="px-2 py-1 rounded bg-surface-container-highest text-on-surface-variant text-xs"
                              >
                                Cancel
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

                          {/* Clickable Entity Chips */}
                          {Array.isArray(ch.entities) && ch.entities.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 mt-2.5" onClick={(e) => e.stopPropagation()}>
                              {ch.entities.slice(0, 8).map((ent, eIdx) => (
                                <button
                                  key={`${ent.type}-${ent.value}-${eIdx}`}
                                  type="button"
                                  onClick={() =>
                                    navigate(`/entities?type=${encodeURIComponent(ent.type)}&value=${encodeURIComponent(ent.value)}`)
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 hover:bg-primary/20 border border-primary/25 text-[11px] text-on-surface transition-colors"
                                  title={`${ent.type}: ${ent.value} (${ent.time_formatted || ''})`}
                                >
                                  <span className="text-[9px] font-mono uppercase text-primary font-bold">
                                    {ent.type}
                                  </span>
                                  <span className="font-medium">{ent.value}</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Related Chapters Panel */}
                          {!isShared && relatedOpenCid === cid && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-3 p-3 rounded-lg bg-surface-container-lowest border border-primary/30 flex flex-col gap-2"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-primary flex items-center gap-1">
                                  <span className="material-symbols-outlined text-[15px]">hub</span>
                                  Related Chapters Across Your Recordings
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setRelatedOpenCid(null)}
                                  className="text-xs text-on-surface-variant hover:text-on-surface"
                                >
                                  Close
                                </button>
                              </div>
                              {relatedLoadingCid === cid ? (
                                <span className="text-xs text-on-surface-variant">Scanning recordings...</span>
                              ) : (relatedByChapter[cid] || []).length === 0 ? (
                                <span className="text-xs text-on-surface-variant">
                                  No closely related chapters found across your other recordings yet.
                                </span>
                              ) : (
                                <div className="flex flex-col gap-1.5">
                                  {(relatedByChapter[cid] || []).map((rel) => (
                                    <button
                                      key={`${rel.job_id}-${rel.chapter_id}`}
                                      type="button"
                                      onClick={() =>
                                        navigate(`/player/${rel.job_id}?tab=chapters&t=${Math.max(0, Math.floor(rel.timestamp || 0))}`)
                                      }
                                      className="p-2 rounded bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 hover:border-primary text-left flex items-center justify-between gap-2 transition-colors"
                                    >
                                      <div className="flex flex-col min-w-0">
                                        <span className="text-xs font-bold text-on-surface truncate">
                                          {rel.chapter_title}
                                        </span>
                                        <span className="text-[11px] text-on-surface-variant truncate">
                                          {rel.recording_title} • {rel.time_formatted}
                                        </span>
                                      </div>
                                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-secondary/15 text-secondary shrink-0">
                                        {Math.round((rel.score || 0) * 100)}% similar
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {isSplitting && canEdit && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-3 p-3 rounded-lg bg-surface-container-lowest border border-secondary/30 flex flex-col gap-2"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-secondary">
                                  Split Chapter at Transcript Sentence
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setSplittingChapterIdx(null)}
                                  className="text-xs text-on-surface-variant hover:text-on-surface"
                                >
                                  Close
                                </button>
                              </div>
                              {chapterSentences.length < 2 ? (
                                <span className="text-xs text-on-surface-variant">
                                  This chapter needs at least two transcript sentences to split.
                                </span>
                              ) : (
                                <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                                  {chapterSentences.slice(1).map(({ idx: sentIdx, seg }) => (
                                    <button
                                      key={sentIdx}
                                      type="button"
                                      disabled={chapterActionBusy}
                                      onClick={() => handleSplitAtSentence(idx, sentIdx)}
                                      className="p-2 rounded bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 hover:border-secondary text-left flex items-start justify-between gap-2 transition-colors"
                                    >
                                      <span className="text-xs text-on-surface line-clamp-2 flex-1">
                                        <span className="font-mono text-[10px] text-primary mr-1.5">
                                          [{formatTime(seg.start ?? 0)}]
                                        </span>
                                        {seg.text}
                                      </span>
                                      <span className="text-[10px] font-bold text-secondary shrink-0 px-1.5 py-0.5 rounded bg-secondary/15">
                                        Split here
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* 3. TRANSCRIPT TAB */}
          {activeTab === 'transcript' && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-surface-container border border-outline-variant/25">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-on-surface cursor-pointer">
                  <input
                    type="checkbox"
                    checked={redactPii}
                    disabled={redactBusy}
                    onChange={(e) => handleToggleRedactPii(e.target.checked)}
                    className="accent-secondary"
                  />
                  <span>Redact PII (emails, phones, person names)</span>
                </label>
                {redactPii && results?.pii_redaction?.counts && (
                  <span className="font-mono text-[11px] px-2.5 py-0.5 rounded-full bg-secondary/15 text-secondary border border-secondary/30">
                    Masked: {results.pii_redaction.counts.email} email • {results.pii_redaction.counts.phone} phone • {results.pii_redaction.counts.person} person
                  </span>
                )}
              </div>
              {canEdit && !isOfflineReadOnly && !redactPii && resolvedJobId && (
                <RecogniseSpeakers
                  key={resolvedJobId}
                  jobId={resolvedJobId}
                  initial={results?.speaker_detection}
                  hasNames={transcript.some((t) => t.speaker && !/^Speaker\s*\w{1,2}$/i.test(t.speaker))}
                  onDone={handleSpeakersRecognised}
                />
              )}
              <TranscriptPanel
                transcript={transcript}
                currentTime={currentTime}
                onSeek={handleSeek}
                onRenameSpeaker={handleRenameSpeaker}
                onEditSentence={handleEditSentence}
                readOnly={!canEdit || redactPii || isOfflineReadOnly}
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
                        ? 'Studio Broadcast Quality'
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

              {/* Sentiment & Emotion Timeline (60s Windows & Per-Speaker) */}
              {results?.sentiment_timeline?.timeline?.length > 0 && (
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-4 shadow-lg">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-col">
                      <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                        Sentiment & Emotion Timeline (60s Windows)
                      </span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant">
                        Click any 60-second window bar to jump directly to that timestamp
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] font-mono">
                      <span className="inline-flex items-center gap-1 text-secondary">
                        <span className="w-2 h-2 rounded-sm bg-secondary" /> Positive
                      </span>
                      <span className="inline-flex items-center gap-1 text-primary">
                        <span className="w-2 h-2 rounded-sm bg-primary" /> Neutral
                      </span>
                      <span className="inline-flex items-center gap-1 text-red-400">
                        <span className="w-2 h-2 rounded-sm bg-red-400" /> Negative
                      </span>
                    </div>
                  </div>

                  {/* Interactive 60s bar chart */}
                  <div className="flex items-end gap-1.5 h-28 pt-3 px-2 rounded-xl bg-surface-container-lowest border border-outline-variant/20">
                    {results.sentiment_timeline.timeline.map((win) => {
                      const avg = Number(win.avg_score || 0)
                      const heightPct = Math.max(20, Math.min(100, Math.round(50 + avg * 50)))
                      const barColor =
                        win.label === 'positive'
                          ? 'bg-secondary'
                          : win.label === 'negative'
                            ? 'bg-red-400'
                            : 'bg-primary'
                      return (
                        <button
                          key={win.index}
                          type="button"
                          onClick={() => handleSeek(win.start)}
                          className="flex-1 h-full flex flex-col justify-end items-center gap-1 group pb-1.5"
                          title={`${win.time_formatted} (${win.label}, score ${avg}) — Click to seek`}
                        >
                          <div
                            className={`w-full max-w-[36px] rounded-t-md ${barColor} opacity-85 group-hover:opacity-100 transition-all`}
                            style={{ height: `${heightPct}%` }}
                          />
                          <span className="text-[9px] font-mono text-on-surface-variant group-hover:text-on-surface">
                            {win.time_formatted}
                          </span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Per-speaker sentiment breakdown */}
                  {results.sentiment_timeline.per_speaker?.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {results.sentiment_timeline.per_speaker.map((sp) => (
                        <div
                          key={sp.speaker}
                          className="p-3 rounded-xl bg-surface-container-high/50 border border-outline-variant/20 flex flex-col gap-1.5"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-on-surface truncate">{sp.speaker}</span>
                            <span className={`font-mono text-[11px] font-bold capitalize ${sp.label === 'positive'
                              ? 'text-secondary'
                              : sp.label === 'negative'
                                ? 'text-red-400'
                                : 'text-primary'
                              }`}>
                              {sp.label} ({sp.avg_score >= 0 ? `+${sp.avg_score}` : sp.avg_score})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] font-mono text-on-surface-variant">
                            <span>Pos {sp.positive_pct}%</span>
                            <span>•</span>
                            <span>Neu {sp.neutral_pct}%</span>
                            <span>•</span>
                            <span>Neg {sp.negative_pct}%</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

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

          {/* 5. ASK TAB (Hidden on public read-only /shared/:token links) */}
          {activeTab === 'ask' && !isShared && (
            <div className="flex flex-col gap-5">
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

              {/* Suggestions & Speaker Filter */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-on-surface-variant font-medium">Try asking:</span>
                  {[
                    'What were the key takeaways?',
                    'Summarize the action items',
                    speakerOptions[0] ? `What did ${speakerOptions[0]} say about key topics?` : 'What was discussed at the beginning?',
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

                {speakerOptions.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-on-surface-variant">Speaker:</span>
                    <select
                      aria-label="Filter Ask AI by speaker"
                      value={qaSpeakerFilter}
                      onChange={(e) => setQaSpeakerFilter(e.target.value)}
                      className="h-8 px-2.5 rounded-lg bg-surface-container-high border border-outline-variant/30 text-xs text-on-surface focus:outline-none focus:border-primary"
                    >
                      <option value="">All Speakers (or ask by name)</option>
                      {speakerOptions.map((spk) => (
                        <option key={spk} value={spk}>{spk}</option>
                      ))}
                    </select>
                  </div>
                )}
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
                          {item.speakerFilter && (
                            <span className="px-2 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-mono">
                              Speaker: {item.speakerFilter}
                            </span>
                          )}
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

          {/* 6. EXPORT TAB (Formats grouped by lens + Raw Data JSON) */}
          {activeTab === 'export' && (
            <ExportTabView
              results={results}
              activeLens={resolvedLens}
              onDownloadFormat={handleExportDownload}
              onCopySuccess={showToast}
              redactPii={redactPii}
              onToggleRedactPii={handleToggleRedactPii}
              onPushIntegration={isOwner ? handlePushIntegration : undefined}
              isShared={isShared || isOfflineReadOnly}
            />
          )}
        </div>
      </div>

      {/* Clip Extractor Modal */}
      {clipModal.open && !isShared && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !clipModal.busy && setClipModal((prev) => ({ ...prev, open: false }))}
        >
          <form
            onSubmit={handleDownloadClip}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-surface-container-highest border border-outline-variant/40 p-5 shadow-2xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary text-[22px]">content_cut</span>
                <h3 className="font-headline-sm font-bold text-on-surface">
                  Export Custom Clip (Max 10 min)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setClipModal((prev) => ({ ...prev, open: false }))}
                className="text-on-surface-variant hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-on-surface-variant">Start (seconds)</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={clipModal.start}
                  onChange={(e) => setClipModal((prev) => ({ ...prev, start: e.target.value }))}
                  className="h-9 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs font-mono text-on-surface"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-on-surface-variant">End (seconds)</label>
                <input
                  type="number"
                  min={1}
                  step="1"
                  value={clipModal.end}
                  onChange={(e) => setClipModal((prev) => ({ ...prev, end: e.target.value }))}
                  className="h-9 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs font-mono text-on-surface"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-semibold text-on-surface-variant">Clip Format</label>
              <select
                value={clipModal.format}
                onChange={(e) => setClipModal((prev) => ({ ...prev, format: e.target.value }))}
                className="h-9 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
              >
                <option value="audio">Audio Clip (.mp3)</option>
                {isVideo && <option value="video">Video Clip (.mp4)</option>}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={clipModal.busy}
                onClick={() => setClipModal((prev) => ({ ...prev, open: false }))}
                className="px-4 py-2 rounded-lg bg-surface-container text-xs text-on-surface-variant"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={clipModal.busy}
                className="px-4 py-2 rounded-lg bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[16px]">download</span>
                {clipModal.busy ? 'Cutting Clip...' : 'Download Clip'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppLayout>
  )
}
