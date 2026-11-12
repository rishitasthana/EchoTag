import React, { useState, useRef, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getJobEventsUrl, getStatus, importUrlAudio, uploadAudio } from '../api/client'
import { usePlayer } from '../context/usePlayer'
import { useAuth } from '../context/useAuth'

const formatFileSize = (bytes) => {
  if (!bytes || bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

export default function UploadPage() {
  const navigate = useNavigate()
  const { showToast } = usePlayer()
  const { isAuthenticated, loginDemoAccount } = useAuth()

  // Ingestion Mode Tab: 'file' | 'mic' | 'url'
  const [activeTab, setActiveTab] = useState('file')

  // Pipeline configuration toggles
  const [whisperModel, setWhisperModel] = useState('small')
  const [enableDiarization, setEnableDiarization] = useState(true)
  const [enableChaptering, setEnableChaptering] = useState(true)
  const [enableFillers, setEnableFillers] = useState(true)
  const [translateToEnglish, setTranslateToEnglish] = useState(false)

  // Drag & drop state
  const [isDragging, setIsDragging] = useState(false)
  const [remoteUrl, setRemoteUrl] = useState('')

  // In-Browser Live Microphone Recording state
  const [isRecording, setIsRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const recordingTimerRef = useRef(null)

  const fileInputRef = useRef(null)

  // ── Multi-File Upload Queue ──────────────────────────────────────────
  // Array of { id, file, name, size, formattedSize, isUrl, status, uploadProgress, pipelineProgress, stageName, jobId, error }
  // status: 'queued' | 'uploading' | 'processing' | 'done' | 'failed'
  const [uploadQueue, setUploadQueue] = useState([])
  const activeTrackersRef = useRef(new Map())

  // Helper to update a queue item by id
  const updateQueueItem = useCallback((id, patch) => {
    setUploadQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    )
  }, [])

  // Start tracking job status via SSE with polling fallback
  const trackJobProgress = useCallback(
    (queueId, jobId, fileName) => {
      if (activeTrackersRef.current.has(queueId)) return

      const sseUrl = getJobEventsUrl(jobId)
      let isSubscribed = true
      let pollInterval = null
      let es = null

      const completeItem = () => {
        isSubscribed = false
        if (es) es.close()
        if (pollInterval) clearInterval(pollInterval)
        activeTrackersRef.current.delete(queueId)

        updateQueueItem(queueId, {
          status: 'done',
          pipelineProgress: 100,
          stageName: 'Processing complete',
        })
        showToast(`Processing complete: ${fileName}`)
        window.dispatchEvent(
          new CustomEvent('echotag:notification', {
            detail: {
              title: 'Recording Processed',
              message: `${fileName} indexed with chapters and executive summary.`,
              type: 'done',
              link: `/player/${jobId}`,
            },
          })
        )
      }

      const failItem = (errorMsg) => {
        isSubscribed = false
        if (es) es.close()
        if (pollInterval) clearInterval(pollInterval)
        activeTrackersRef.current.delete(queueId)

        updateQueueItem(queueId, {
          status: 'failed',
          error: errorMsg || 'Processing failed',
          stageName: 'Failed',
        })
        showToast(`Failed: ${fileName} (${errorMsg || 'Error'})`)
        window.dispatchEvent(
          new CustomEvent('echotag:notification', {
            detail: {
              title: 'Processing Failed',
              message: `${fileName}: ${errorMsg || 'Pipeline error'}`,
              type: 'failed',
            },
          })
        )
      }

      const startFallbackPolling = () => {
        if (pollInterval || !isSubscribed) return
        pollInterval = setInterval(async () => {
          if (!isSubscribed) return
          try {
            const data = await getStatus(jobId)
            if (data.status === 'done') {
              completeItem()
            } else if (data.status === 'failed') {
              failItem(data.error)
            } else if (data.status === 'transcribing') {
              updateQueueItem(queueId, {
                pipelineProgress: 40,
                stageName: 'Whisper ASR: transcribing tokens...',
              })
            } else if (data.status === 'speaker_tagging') {
              updateQueueItem(queueId, {
                pipelineProgress: 55,
                stageName: 'Speaker Tagging: clustering turns...',
              })
            } else if (data.status === 'segmenting') {
              updateQueueItem(queueId, {
                pipelineProgress: 70,
                stageName: 'TextTiling: semantic depth boundaries...',
              })
            } else if (data.status === 'summarizing') {
              updateQueueItem(queueId, {
                pipelineProgress: 85,
                stageName: 'DistilBART: generating summary...',
              })
            }
          } catch (err) {
            console.warn('Status poll error:', err)
          }
        }, 2000)
      }

      if (typeof window !== 'undefined' && window.EventSource) {
        try {
          es = new EventSource(sseUrl)
          es.onmessage = (event) => {
            if (!isSubscribed) return
            try {
              const data = JSON.parse(event.data)
              const st = data.status
              if (st === 'done') {
                completeItem()
              } else if (st === 'failed') {
                failItem(data.error)
              } else if (st === 'transcribing') {
                updateQueueItem(queueId, {
                  pipelineProgress: 40,
                  stageName: 'Whisper ASR: transcribing tokens...',
                })
              } else if (st === 'speaker_tagging') {
                updateQueueItem(queueId, {
                  pipelineProgress: 55,
                  stageName: 'Speaker Tagging: clustering turns...',
                })
              } else if (st === 'segmenting') {
                updateQueueItem(queueId, {
                  pipelineProgress: 70,
                  stageName: 'TextTiling: semantic depth boundaries...',
                })
              } else if (st === 'summarizing') {
                updateQueueItem(queueId, {
                  pipelineProgress: 85,
                  stageName: 'DistilBART: generating summary...',
                })
              } else if (st === 'audio_analysis') {
                updateQueueItem(queueId, {
                  pipelineProgress: 92,
                  stageName: 'Analytics: fillers & dead air...',
                })
              }
            } catch (err) {
              console.warn('SSE parse error:', err)
            }
          }
          es.onerror = () => {
            if (es) es.close()
            startFallbackPolling()
          }
        } catch {
          startFallbackPolling()
        }
      } else {
        startFallbackPolling()
      }

      activeTrackersRef.current.set(queueId, {
        close: () => {
          isSubscribed = false
          if (es) es.close()
          if (pollInterval) clearInterval(pollInterval)
        },
      })
    },
    [showToast, updateQueueItem]
  )

  // Enqueue multiple files
  const enqueueFiles = useCallback(
    (files) => {
      if (!files || files.length === 0) return
      const newItems = files.map((f) => ({
        id: `queue-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file: f,
        name: f.name,
        size: f.size,
        formattedSize: formatFileSize(f.size),
        isUrl: false,
        status: 'queued',
        uploadProgress: 0,
        pipelineProgress: 0,
        stageName: 'Waiting in queue...',
        jobId: null,
        error: null,
      }))
      setUploadQueue((prev) => [...prev, ...newItems])
      showToast(`Added ${newItems.length} file${newItems.length > 1 ? 's' : ''} to upload queue`)
    },
    [showToast]
  )

  // Queue Dispatcher Effect: Processes up to 2 queued uploads concurrently
  useEffect(() => {
    const activeUploads = uploadQueue.filter((item) => item.status === 'uploading').length
    const MAX_CONCURRENT_UPLOADS = 2

    if (activeUploads >= MAX_CONCURRENT_UPLOADS) return

    const nextItem = uploadQueue.find((item) => item.status === 'queued')
    if (!nextItem) return

    // Begin upload for nextItem
    const queueId = nextItem.id
    updateQueueItem(queueId, {
      status: 'uploading',
      uploadProgress: 5,
      stageName: 'Uploading file to server...',
    })

    const pipelineOptions = {
      whisper_model: whisperModel,
      enable_diarization: enableDiarization,
      enable_speaker_turns: enableDiarization,
      enable_chaptering: enableChaptering,
      enable_fillers: enableFillers,
      task: translateToEnglish ? 'translate' : 'transcribe',
    }

    uploadAudio(
      nextItem.file,
      pipelineOptions,
      (progressEvent) => {
        if (progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total)
          updateQueueItem(queueId, {
            uploadProgress: Math.min(percent, 99),
            stageName: `Uploading (${percent}%)...`,
          })
        }
      }
    )
      .then((res) => {
        if (res.message && res.message.includes('Duplicate')) {
          updateQueueItem(queueId, {
            status: 'done',
            jobId: res.job_id,
            uploadProgress: 100,
            pipelineProgress: 100,
            stageName: 'Existing audio fingerprint matched',
          })
          showToast(`Existing recording matched: ${nextItem.name}`)
        } else {
          updateQueueItem(queueId, {
            status: 'processing',
            jobId: res.job_id,
            uploadProgress: 100,
            pipelineProgress: 25,
            stageName: 'Queued for normalization & transcription...',
          })
          trackJobProgress(queueId, res.job_id, nextItem.name)
        }
      })
      .catch((err) => {
        const detail =
          err.response?.data?.detail || err.message || 'File upload failed'
        updateQueueItem(queueId, {
          status: 'failed',
          error: detail,
          stageName: 'Upload error',
        })
        showToast(`Upload failed for ${nextItem.name}: ${detail}`)
      })
  }, [
    uploadQueue,
    whisperModel,
    enableDiarization,
    enableChaptering,
    enableFillers,
    translateToEnglish,
    updateQueueItem,
    showToast,
    trackJobProgress,
  ])

  // Drag & drop handlers
  const handleDragOver = (e) => {
    e.preventDefault()
    setIsDragging(true)
  }

  const handleDragLeave = (e) => {
    e.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragging(false)
    if (!isAuthenticated) {
      showToast('Please sign in or try a demo account to upload recordings.')
      return
    }
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      enqueueFiles(Array.from(e.dataTransfer.files))
    }
  }

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      enqueueFiles(Array.from(e.target.files))
      e.target.value = ''
    }
  }

  const handleImportUrl = async (e) => {
    e.preventDefault()
    if (!isAuthenticated) {
      showToast('Please sign in or try a demo account to import audio streams.')
      return
    }
    if (!remoteUrl.trim()) return

    const streamUrl = remoteUrl.trim()
    const queueId = `url-${Date.now()}`
    const newItem = {
      id: queueId,
      file: null,
      name: streamUrl,
      size: 0,
      formattedSize: 'Stream / Remote URL',
      isUrl: true,
      status: 'processing',
      uploadProgress: 100,
      pipelineProgress: 15,
      stageName: 'Downloading audio stream from URL...',
      jobId: null,
      error: null,
    }

    setUploadQueue((prev) => [newItem, ...prev])
    setRemoteUrl('')
    showToast('Importing remote audio stream…')

    try {
      const pipelineOptions = {
        whisper_model: whisperModel,
        enable_diarization: enableDiarization,
        enable_speaker_turns: enableDiarization,
        enable_chaptering: enableChaptering,
        enable_fillers: enableFillers,
        task: translateToEnglish ? 'translate' : 'transcribe',
      }
      const res = await importUrlAudio(streamUrl, pipelineOptions)

      if (res.message && res.message.includes('Duplicate')) {
        updateQueueItem(queueId, {
          status: 'done',
          jobId: res.job_id,
          pipelineProgress: 100,
          stageName: 'Existing stream matched',
        })
        showToast('Matching stream found in library')
      } else {
        updateQueueItem(queueId, {
          jobId: res.job_id,
          pipelineProgress: 30,
          stageName: 'Stream ingested. Dispatched to pipeline...',
        })
        trackJobProgress(queueId, res.job_id, streamUrl)
      }
    } catch (err) {
      const detail = err.response?.data?.detail || err.message || 'URL import failed'
      updateQueueItem(queueId, {
        status: 'failed',
        error: detail,
        stageName: 'Import failed',
      })
      showToast(`Import failed: ${detail}`)
    }
  }

  // Live microphone capture
  const startRecording = async () => {
    if (!isAuthenticated) {
      showToast('Please sign in or try a demo account to record audio.')
      return
    }
    try {
      audioChunksRef.current = []
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream)
      mediaRecorderRef.current = mediaRecorder

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunksRef.current.push(e.data)
        }
      }

      mediaRecorder.onstop = () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' })
        const recordedFile = new File(
          [audioBlob],
          `mic_recording_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.webm`,
          { type: 'audio/webm' }
        )
        stream.getTracks().forEach((track) => track.stop())
        enqueueFiles([recordedFile])
      }

      mediaRecorder.start()
      setIsRecording(true)
      setRecordingSeconds(0)
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1)
      }, 1000)
      showToast('Microphone recording started')
    } catch (err) {
      showToast('Could not access microphone: ' + err.message)
    }
  }

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
      setIsRecording(false)
      clearInterval(recordingTimerRef.current)
      showToast('Processing microphone recording…')
    }
  }

  const retryQueueItem = (id) => {
    updateQueueItem(id, {
      status: 'queued',
      error: null,
      uploadProgress: 0,
      pipelineProgress: 0,
      stageName: 'Waiting in queue...',
    })
  }

  const removeQueueItem = (id) => {
    const tracker = activeTrackersRef.current.get(id)
    if (tracker) {
      tracker.close()
      activeTrackersRef.current.delete(id)
    }
    setUploadQueue((prev) => prev.filter((item) => item.id !== id))
  }

  const clearCompletedQueue = () => {
    setUploadQueue((prev) => prev.filter((item) => item.status !== 'done'))
  }

  const handleTryDemo = (demoId) => {
    showToast('Loading pre-indexed demo session…')
    navigate(`/player/${demoId}`)
  }

  const formatRecTime = (sec) => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  const completedCount = uploadQueue.filter((item) => item.status === 'done').length
  const activeCount = uploadQueue.filter(
    (item) => item.status === 'uploading' || item.status === 'processing' || item.status === 'queued'
  ).length

  return (
    <AppLayout subtitle="Upload">
      <div className="flex flex-col w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 gap-6 pb-44">
        {/* ── Header ─────────────────────────────────────────────── */}
        <div className="flex flex-col gap-1 text-center sm:text-left">
          <div className="inline-flex items-center gap-1.5 self-center sm:self-start px-2.5 py-0.5 rounded-full bg-secondary/15 text-secondary w-fit">
            <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
            <span className="font-code-sm text-code-sm uppercase tracking-wider text-[10px]">
              Multi-File Queue • SSE Enabled
            </span>
          </div>
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-extrabold tracking-tight">
            Ingest & Analyze Audio
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-xl">
            Upload single or batch audio files, capture microphone recordings, or stream directly from YouTube and podcast URLs. EchoTag delivers word-aligned transcripts, speaker turns, semantic chapters, and executive notes.
          </p>
        </div>

        {/* ── Main Ingestion Zone ──────────────────────────────────── */}
        <div className="flex flex-col gap-6">
          {/* Guest Banner */}
          {!isAuthenticated && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-on-surface shadow-md animate-fadeIn">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                  <span className="material-symbols-outlined text-2xl">lock</span>
                </div>
                <div>
                  <h3 className="font-bold text-sm text-on-surface">Sign in to save recordings</h3>
                  <p className="text-xs text-on-surface-variant">
                    Recording data is kept strictly isolated and private. Sign in or test the app with the demo evaluator account.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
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
                  className="flex-1 sm:flex-initial px-3.5 py-2 rounded-full bg-secondary-container text-on-secondary-container hover:bg-secondary hover:text-on-secondary border border-secondary/40 text-xs font-bold transition-all active:scale-95 flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <span className="material-symbols-outlined text-[16px]">bolt</span>
                  Try demo account
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/login')}
                  className="flex-1 sm:flex-initial px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-bold transition-all active:scale-95 shadow-sm hover:scale-105 text-center"
                >
                  Sign In
                </button>
              </div>
            </div>
          )}

          {/* Tab Selector */}
          <div className="flex items-center gap-2 p-1 rounded-xl bg-surface-container border border-outline-variant/30 w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('file')}
              className={`px-4 py-2 rounded-lg font-label-md text-label-md flex items-center gap-2 transition-all ${
                activeTab === 'file'
                  ? 'bg-primary text-on-primary shadow-md'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">upload_file</span>
              Audio Files
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('mic')}
              className={`px-4 py-2 rounded-lg font-label-md text-label-md flex items-center gap-2 transition-all ${
                activeTab === 'mic'
                  ? 'bg-primary text-on-primary shadow-md'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">mic</span>
              Microphone
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('url')}
              className={`px-4 py-2 rounded-lg font-label-md text-label-md flex items-center gap-2 transition-all ${
                activeTab === 'url'
                  ? 'bg-primary text-on-primary shadow-md'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">link</span>
              URL / Stream
            </button>
          </div>

          {/* TAB 1: FILE DRAG & DROP (MULTI-FILE QUEUE) */}
          {activeTab === 'file' && (
            <section
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => {
                if (!isAuthenticated) {
                  showToast('Please sign in or try a demo account to upload recordings.')
                  return
                }
                fileInputRef.current?.click()
              }}
              className={`relative rounded-2xl p-8 sm:p-12 border-2 border-dashed transition-all flex flex-col items-center justify-center text-center group overflow-hidden ${
                !isAuthenticated
                  ? 'border-outline-variant/30 bg-surface-container/50 cursor-not-allowed opacity-75'
                  : isDragging
                  ? 'border-primary bg-primary/10 scale-[1.01] cursor-pointer'
                  : 'border-outline-variant/40 bg-surface-container hover:bg-surface-container-high hover:border-outline cursor-pointer'
              }`}
            >
              <div className="relative z-10 flex flex-col items-center gap-4 max-w-md">
                <div className="w-20 h-20 rounded-2xl bg-surface-container-high border border-outline-variant/30 flex items-center justify-center group-hover:scale-110 transition-transform shadow-lg">
                  <span className="material-symbols-outlined text-4xl text-primary">
                    {!isAuthenticated ? 'lock' : 'cloud_upload'}
                  </span>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="font-headline-sm text-headline-sm text-on-surface font-bold group-hover:text-primary transition-colors">
                    {!isAuthenticated ? 'Sign in required to upload audio' : 'Drop audio files here or browse'}
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">
                    Supports MP3, WAV, M4A, FLAC, OGG, AAC up to 500MB (2-hour limit)
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 mt-3" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    disabled={!isAuthenticated}
                    onClick={() => {
                      if (!isAuthenticated) {
                        showToast('Please sign in or try a demo account.')
                        return
                      }
                      fileInputRef.current?.click()
                    }}
                    className={`px-6 py-2.5 rounded-full font-label-md text-label-md flex items-center gap-2 transition-all ${
                      !isAuthenticated
                        ? 'bg-surface-container-highest text-on-surface-variant cursor-not-allowed border border-outline-variant/30'
                        : 'bg-secondary text-on-secondary shadow-[0_0_18px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {!isAuthenticated ? 'lock' : 'folder_open'}
                    </span>
                    {!isAuthenticated ? 'Sign in to Select Files' : 'Select Files from Computer'}
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  disabled={!isAuthenticated}
                  accept="audio/*,.m4a,.wav,.mp3,.flac,.ogg,.aac"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
            </section>
          )}

          {/* TAB 2: LIVE MICROPHONE RECORDING */}
          {activeTab === 'mic' && (
            <section className="rounded-2xl p-8 sm:p-12 border border-outline-variant/30 bg-surface-container flex flex-col items-center justify-center text-center gap-6">
              <div className="w-24 h-24 rounded-full bg-surface-container-high border border-outline-variant/40 flex items-center justify-center shadow-xl relative">
                {isRecording && (
                  <span className="absolute inset-0 rounded-full bg-red-500/20 animate-ping" />
                )}
                <span className={`material-symbols-outlined text-5xl ${isRecording ? 'text-red-500 animate-pulse' : 'text-primary'}`}>
                  mic
                </span>
              </div>

              <div className="flex flex-col gap-1 max-w-md">
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  {isRecording ? `Recording in progress: ${formatRecTime(recordingSeconds)}` : 'Record Audio from Browser'}
                </span>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  {isRecording
                    ? 'Speak clearly into your microphone. When finished, click Stop to enqueue and analyze immediately.'
                    : 'Capture meetings, classroom lectures, or personal thoughts directly with zero file uploads.'}
                </p>
              </div>

              <div className="flex items-center gap-4">
                {isRecording ? (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="px-8 py-3 rounded-full bg-red-500 hover:bg-red-600 text-white font-label-md text-label-md shadow-[0_0_24px_rgba(239,68,68,0.6)] animate-pulse flex items-center gap-2 hover:scale-105 transition-all"
                  >
                    <span className="w-3 h-3 rounded-full bg-white" />
                    Stop & Enqueue ({formatRecTime(recordingSeconds)})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startRecording}
                    className="px-8 py-3 rounded-full bg-primary hover:bg-primary-hover text-on-primary font-label-md text-label-md shadow-[0_0_20px_rgba(171,115,255,0.4)] flex items-center gap-2 hover:scale-105 transition-all"
                  >
                    <span className="material-symbols-outlined text-[20px]">mic</span>
                    Start Recording
                  </button>
                )}
              </div>
            </section>
          )}

          {/* TAB 3: STREAM & URL IMPORT */}
          {activeTab === 'url' && (
            <section className="rounded-2xl p-8 sm:p-12 border border-outline-variant/30 bg-surface-container flex flex-col items-center justify-center text-center gap-6">
              <div className="w-20 h-20 rounded-2xl bg-surface-container-high border border-outline-variant/30 flex items-center justify-center shadow-lg">
                <span className="material-symbols-outlined text-4xl text-primary">link</span>
              </div>

              <div className="flex flex-col gap-1 max-w-md">
                <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                  Import from Web or YouTube Link
                </span>
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  Paste a direct audio link, podcast feed URL, or YouTube video to ingest the audio stream into your queue.
                </p>
              </div>

              <form onSubmit={handleImportUrl} className="flex flex-col sm:flex-row items-center gap-3 w-full max-w-lg">
                <input
                  type="url"
                  required
                  placeholder="https://www.youtube.com/watch?v=... or direct .mp3"
                  value={remoteUrl}
                  onChange={(e) => setRemoteUrl(e.target.value)}
                  className="flex-1 h-12 px-4 rounded-xl bg-surface-container-highest border border-outline-variant/40 text-on-surface font-body-sm text-body-sm focus:outline-none focus:ring-2 focus:ring-primary w-full"
                />
                <button
                  type="submit"
                  className="h-12 px-6 rounded-xl bg-secondary text-on-secondary font-label-md text-label-md shadow-[0_0_16px_rgba(83,224,118,0.3)] hover:scale-105 active:scale-95 transition-all flex items-center gap-2 whitespace-nowrap w-full sm:w-auto justify-center"
                >
                  <span className="material-symbols-outlined text-[18px]">download</span>
                  Fetch & Enqueue
                </button>
              </form>
            </section>
          )}

          {/* ── LIVE MULTI-FILE UPLOAD & PROCESSING QUEUE ─────────── */}
          {uploadQueue.length > 0 && (
            <section className="flex flex-col gap-3 p-5 rounded-2xl bg-surface-container border border-outline-variant/30 shadow-xl animate-fadeIn">
              <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-outline-variant/20">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary text-xl">playlist_add_check</span>
                  <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                    Upload & Processing Queue
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-xs font-mono text-on-surface-variant">
                    {uploadQueue.length} {uploadQueue.length === 1 ? 'file' : 'files'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xs text-on-surface-variant font-mono">
                    {completedCount} done • {activeCount} active
                  </span>
                  {completedCount > 0 && (
                    <button
                      type="button"
                      onClick={clearCompletedQueue}
                      className="px-2.5 py-1 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface-variant hover:text-on-surface text-xs font-semibold transition-colors"
                    >
                      Clear Done
                    </button>
                  )}
                </div>
              </div>

              {/* Queue Items List */}
              <div className="flex flex-col gap-3">
                {uploadQueue.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl bg-surface-container-high/60 border border-outline-variant/30 flex flex-col gap-3 transition-all"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                            item.status === 'done'
                              ? 'bg-secondary/15 border-secondary/30 text-secondary'
                              : item.status === 'failed'
                              ? 'bg-red-500/15 border-red-500/30 text-red-400'
                              : item.status === 'uploading'
                              ? 'bg-primary/15 border-primary/30 text-primary'
                              : 'bg-surface-container-highest border-outline-variant/20 text-on-surface-variant'
                          }`}
                        >
                          <span className="material-symbols-outlined text-2xl">
                            {item.status === 'done'
                              ? 'check_circle'
                              : item.status === 'failed'
                              ? 'error'
                              : item.status === 'uploading'
                              ? 'cloud_upload'
                              : item.status === 'processing'
                              ? 'autorenew'
                              : 'hourglass_empty'}
                          </span>
                        </div>

                        <div className="flex flex-col min-w-0">
                          <span className="font-body-sm text-body-sm font-bold text-on-surface truncate">
                            {item.name}
                          </span>
                          <span className="font-label-sm text-[11px] text-on-surface-variant flex items-center gap-2">
                            <span>{item.formattedSize}</span>
                            <span>•</span>
                            <span
                              className={
                                item.status === 'done'
                                  ? 'text-secondary font-semibold'
                                  : item.status === 'failed'
                                  ? 'text-red-400 font-semibold'
                                  : 'text-primary'
                              }
                            >
                              {item.stageName}
                            </span>
                          </span>
                        </div>
                      </div>

                      {/* Right actions */}
                      <div className="flex items-center gap-2 shrink-0">
                        {item.status === 'done' && item.jobId && (
                          <button
                            type="button"
                            onClick={() => navigate(`/player/${item.jobId}`)}
                            className="px-3.5 py-1.5 rounded-full bg-secondary text-on-secondary text-xs font-bold hover:scale-105 active:scale-95 transition-all shadow-[0_0_12px_rgba(83,224,118,0.4)] flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[15px]">play_arrow</span>
                            Open Player
                          </button>
                        )}

                        {item.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => retryQueueItem(item.id)}
                            className="px-3 py-1 rounded-full bg-surface-container-highest hover:bg-primary hover:text-on-primary text-xs font-bold transition-all flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[14px]">refresh</span>
                            Retry
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => removeQueueItem(item.id)}
                          className="p-1 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-highest transition-colors"
                          title="Remove from queue"
                        >
                          <span className="material-symbols-outlined text-[18px]">close</span>
                        </button>
                      </div>
                    </div>

                    {/* Progress Bars */}
                    {item.status === 'uploading' && (
                      <div className="w-full h-1.5 rounded-full bg-surface-container-highest overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-all duration-200"
                          style={{ width: `${item.uploadProgress}%` }}
                        />
                      </div>
                    )}

                    {item.status === 'processing' && (
                      <div className="w-full h-1.5 rounded-full bg-surface-container-highest overflow-hidden">
                        <div
                          className="h-full bg-secondary rounded-full shadow-[0_0_8px_rgba(83,224,118,0.8)] transition-all duration-300"
                          style={{ width: `${item.pipelineProgress}%` }}
                        />
                      </div>
                    )}

                    {/* Explicit Error Display */}
                    {item.status === 'failed' && item.error && (
                      <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-mono flex items-start gap-2">
                        <span className="material-symbols-outlined text-sm shrink-0 text-red-400">warning</span>
                        <span className="break-all">{item.error}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Quick Demo Shortcuts */}
          <section className="flex flex-col gap-2">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-on-surface-variant font-semibold">
              Or Try Sample Studio Datasets (Instant Inspector)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleTryDemo('demo-1')}
                className="flex items-center gap-3 p-3.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all text-left group"
              >
                <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary flex-shrink-0 group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[20px]">psychology</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-body-sm text-body-sm font-bold text-on-surface truncate group-hover:text-primary transition-colors">
                    Autonomous AI Agents (Stanford)
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1.5">
                    <span className="px-1.5 py-0.2 rounded bg-primary/20 text-primary text-[9px] font-mono font-bold">DEMO</span>
                    <span>54m • 3 speaker turns • 7 chapters</span>
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleTryDemo('demo-2')}
                className="flex items-center gap-3 p-3.5 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/20 transition-all text-left group"
              >
                <div className="w-10 h-10 rounded-lg bg-secondary/10 flex items-center justify-center text-secondary flex-shrink-0 group-hover:scale-105 transition-transform">
                  <span className="material-symbols-outlined text-[20px]">memory</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-body-sm text-body-sm font-bold text-on-surface truncate group-hover:text-secondary transition-colors">
                    Mamba State Spaces (AI Frontiers)
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1.5">
                    <span className="px-1.5 py-0.2 rounded bg-secondary/20 text-secondary text-[9px] font-mono font-bold">DEMO</span>
                    <span>38m • 2 speaker turns • 5 chapters</span>
                  </span>
                </div>
              </button>
            </div>
          </section>

          {/* Pipeline Configuration Parameters */}
          <section className="flex flex-col gap-3 p-5 rounded-xl bg-surface-container border border-outline-variant/20">
            <div className="flex items-center justify-between">
              <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                Pipeline Configuration
              </span>
              <span className="font-code-sm text-code-sm text-secondary">Ready for Ingest</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {/* Model Selector */}
              <div className="flex flex-col gap-1">
                <label className="font-label-sm text-label-sm text-on-surface-variant">
                  Whisper ASR Model
                </label>
                <select
                  value={whisperModel}
                  onChange={(e) => setWhisperModel(e.target.value)}
                  className="h-10 px-3 rounded-lg bg-surface-container-high border border-outline-variant/30 text-on-surface font-body-sm text-body-sm focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="small">Whisper Small (Default • CPU int8)</option>
                  <option value="base">Whisper Base (Fastest)</option>
                  <option value="large-v3">Whisper Large-v3 (Studio Accuracy)</option>
                </select>
              </div>

              {/* Translate to English Toggle (Phase 3) */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-high/60 border border-outline-variant/20">
                <div className="flex flex-col">
                  <div className="flex items-center gap-1.5">
                    <span className="font-body-sm text-body-sm text-on-surface font-semibold">
                      Translate to English
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-primary/20 text-primary font-bold">
                      Whisper ASR
                    </span>
                  </div>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    Transcribes foreign speech directly into English
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={translateToEnglish}
                  onChange={(e) => setTranslateToEnglish(e.target.checked)}
                  className="w-5 h-5 accent-secondary cursor-pointer"
                />
              </div>

              {/* Speaker Turn Detection Toggle */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-high/60 border border-outline-variant/20">
                <div className="flex flex-col">
                  <span className="font-body-sm text-body-sm text-on-surface font-semibold">
                    Speaker Turn Detection
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    Assign turns by pause clustering
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={enableDiarization}
                  onChange={(e) => setEnableDiarization(e.target.checked)}
                  className="w-5 h-5 accent-secondary cursor-pointer"
                />
              </div>

              {/* Semantic Chaptering */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-high/60 border border-outline-variant/20">
                <div className="flex flex-col">
                  <span className="font-body-sm text-body-sm text-on-surface font-semibold">
                    TextTiling Semantic Chaptering
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    Adaptive depth scoring boundaries
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={enableChaptering}
                  onChange={(e) => setEnableChaptering(e.target.checked)}
                  className="w-5 h-5 accent-secondary cursor-pointer"
                />
              </div>

              {/* Filler Word Extraction */}
              <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-high/60 border border-outline-variant/20">
                <div className="flex flex-col">
                  <span className="font-body-sm text-body-sm text-on-surface font-semibold">
                    Filler Word Analysis
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    Timestamp ums, uhs, likes
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={enableFillers}
                  onChange={(e) => setEnableFillers(e.target.checked)}
                  className="w-5 h-5 accent-secondary cursor-pointer"
                />
              </div>
            </div>
          </section>
        </div>
      </div>
    </AppLayout>
  )
}
