import React, { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getJobEventsUrl, getStatus, importUrlAudio, uploadAudio } from '../api/client'
import { usePlayer } from '../context/usePlayer'

export default function UploadPage() {
  const navigate = useNavigate()
  const { showToast } = usePlayer()

  // Ingestion Mode Tab: 'file' | 'mic' | 'url'
  const [activeTab, setActiveTab] = useState('file')

  // State
  const [file, setFile] = useState(null)
  const [remoteUrl, setRemoteUrl] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [activeJobId, setActiveJobId] = useState(null)
  const [pipelineProgress, setPipelineProgress] = useState(0)
  const [currentStep, setCurrentStep] = useState(1)
  const [stepDetail, setStepDetail] = useState('Initializing...')
  const [errorMessage, setErrorMessage] = useState(null)

  // In-Browser Live Microphone Recording state
  const [isRecording, setIsRecording] = useState(false)
  const [recordingSeconds, setRecordingSeconds] = useState(0)
  const mediaRecorderRef = useRef(null)
  const audioChunksRef = useRef([])
  const recordingTimerRef = useRef(null)

  // Pipeline configuration toggles
  const [whisperModel, setWhisperModel] = useState('small')
  const [enableDiarization, setEnableDiarization] = useState(true)
  const [enableChaptering, setEnableChaptering] = useState(true)
  const [enableFillers, setEnableFillers] = useState(true)

  const fileInputRef = useRef(null)
  const eventSourceRef = useRef(null)
  const pollIntervalRef = useRef(null)

  // ── SSE Live Pipeline Progress with graceful polling fallback ───────
  useEffect(() => {
    if (!activeJobId) return

    let isSubscribed = true
    const sseUrl = getJobEventsUrl(activeJobId)

    // Helper to handle completion
    const handleJobCompletion = () => {
      setPipelineProgress(100)
      setCurrentStep(5)
      setStepDetail('Pipeline complete! Loading interactive player...')
      showToast('Audio intelligence pipeline complete!')
      setTimeout(() => {
        if (isSubscribed) {
          navigate(`/player/${activeJobId}`)
        }
      }, 1000)
    }

    // Helper to handle failure
    const handleJobFailure = (err) => {
      setErrorMessage(err || 'Audio processing pipeline failed.')
      setUploading(false)
    }

    function startFallbackPolling() {
      if (pollIntervalRef.current) return
      pollIntervalRef.current = setInterval(async () => {
        if (!isSubscribed) return
        try {
          const data = await getStatus(activeJobId)
          if (data.status === 'done') {
            clearInterval(pollIntervalRef.current)
            handleJobCompletion()
          } else if (data.status === 'failed') {
            clearInterval(pollIntervalRef.current)
            handleJobFailure(data.error)
          } else if (data.status === 'transcribing') {
            setPipelineProgress(40)
            setCurrentStep(2)
          } else if (data.status === 'segmenting') {
            setPipelineProgress(70)
            setCurrentStep(3)
          } else if (data.status === 'summarizing') {
            setPipelineProgress(85)
            setCurrentStep(4)
          }
        } catch (err) {
          console.warn('Status poll error:', err)
        }
      }, 2000)
    }

    // Attempt Server-Sent Events (SSE)
    if (typeof window !== 'undefined' && window.EventSource) {
      try {
        const es = new EventSource(sseUrl)
        eventSourceRef.current = es

        es.onmessage = (event) => {
          if (!isSubscribed) return
          try {
            const data = JSON.parse(event.data)
            const st = data.status

            if (st === 'done') {
              es.close()
              handleJobCompletion()
            } else if (st === 'failed') {
              es.close()
              handleJobFailure(data.error)
            } else if (st === 'transcribing') {
              setPipelineProgress(40)
              setCurrentStep(2)
              setStepDetail('Whisper ASR: transcribing sentence tokens...')
            } else if (st === 'speaker_tagging') {
              setPipelineProgress(55)
              setCurrentStep(2)
              setStepDetail('Speaker Tagging: clustering conversational turns...')
            } else if (st === 'segmenting') {
              setPipelineProgress(70)
              setCurrentStep(3)
              setStepDetail('TextTiling: computing semantic depth boundaries...')
            } else if (st === 'summarizing') {
              setPipelineProgress(85)
              setCurrentStep(4)
              setStepDetail('DistilBART: generating executive summaries...')
            } else if (st === 'audio_analysis') {
              setPipelineProgress(92)
              setCurrentStep(4)
              setStepDetail('Analytics: detecting filler words & dead air...')
            }
          } catch (parseErr) {
            console.warn('SSE parse error:', parseErr)
          }
        }

        es.onerror = () => {
          // If SSE encounters an issue, close and start fallback polling
          es.close()
          startFallbackPolling()
        }
      } catch {
        startFallbackPolling()
      }
    } else {
      startFallbackPolling()
    }

    return () => {
      isSubscribed = false
      if (eventSourceRef.current) {
        eventSourceRef.current.close()
      }
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current)
      }
    }
  }, [activeJobId, navigate, showToast])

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
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      startProcessing(e.dataTransfer.files[0])
    }
  }

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      startProcessing(e.target.files[0])
    }
  }

  const startProcessing = async (selectedFile) => {
    setFile(selectedFile)
    setUploading(true)
    setErrorMessage(null)
    setPipelineProgress(15)
    setCurrentStep(1)
    setStepDetail('Uploading & normalizing audio format...')

    try {
      showToast(`Uploading ${selectedFile.name}…`)
      const res = await uploadAudio(selectedFile)

      if (res.message && res.message.includes('Duplicate')) {
        showToast('Matching audio fingerprint found. Navigating to player…')
        setTimeout(() => {
          navigate(`/player/${res.job_id}`)
        }, 800)
        return
      }

      setActiveJobId(res.job_id)
      setPipelineProgress(30)
      setCurrentStep(1)
      setStepDetail('Queued for audio normalization & transcription...')
    } catch (err) {
      setUploading(false)
      const detail = err.response?.data?.detail || err.message || 'Upload failed'
      setErrorMessage(detail)
      showToast(`Upload failed: ${detail}`)
    }
  }

  const handleImportUrl = async (e) => {
    e.preventDefault()
    if (!remoteUrl.trim()) return

    setUploading(true)
    setErrorMessage(null)
    setPipelineProgress(15)
    setCurrentStep(1)
    setFile({ name: remoteUrl })
    setStepDetail('Fetching audio stream from remote URL...')

    try {
      showToast('Downloading audio from stream URL…')
      const res = await importUrlAudio(remoteUrl.trim())

      if (res.message && res.message.includes('Duplicate')) {
        showToast('Existing recording found. Navigating to player…')
        setTimeout(() => {
          navigate(`/player/${res.job_id}`)
        }, 800)
        return
      }

      setActiveJobId(res.job_id)
      setPipelineProgress(30)
      setCurrentStep(1)
      setStepDetail('Audio stream retrieved. Dispatched to pipeline...')
    } catch (err) {
      setUploading(false)
      const detail = err.response?.data?.detail || err.message || 'URL import failed'
      setErrorMessage(detail)
      showToast(`URL import failed: ${detail}`)
    }
  }

  // Live microphone capture
  const startRecording = async () => {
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
        startProcessing(recordedFile)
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

  const handleTryDemo = (demoId) => {
    showToast('Loading pre-indexed demo session…')
    navigate(`/player/${demoId}`)
  }

  const formatRecTime = (sec) => {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  return (
    <AppLayout subtitle="Upload">
      <div className="flex flex-col w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 gap-6 pb-44">
        {/* ── Header ─────────────────────────────────────────────── */}
        <div className="flex flex-col gap-1 text-center sm:text-left">
          <div className="inline-flex items-center gap-1.5 self-center sm:self-start px-2.5 py-0.5 rounded-full bg-secondary/15 text-secondary w-fit">
            <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)] animate-pulse" />
            <span className="font-code-sm text-code-sm uppercase tracking-wider text-[10px]">
              Pipeline Ready • SSE Enabled
            </span>
          </div>
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-extrabold tracking-tight">
            Ingest & Analyze Audio
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-xl">
            Upload files, record via microphone, or stream directly from YouTube and podcast URLs. EchoTag delivers word-aligned transcripts, speaker turns, semantic chapters, and executive notes.
          </p>
        </div>

        {/* ── Main Ingestion Interaction Zone ──────────────────────── */}
        {!uploading ? (
          <div className="flex flex-col gap-6">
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
                Audio File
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

            {/* TAB 1: FILE DRAG & DROP */}
            {activeTab === 'file' && (
              <section
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`relative rounded-2xl p-8 sm:p-12 border-2 border-dashed transition-all flex flex-col items-center justify-center text-center cursor-pointer group overflow-hidden ${
                  isDragging
                    ? 'border-primary bg-primary/10 scale-[1.01]'
                    : 'border-outline-variant/40 bg-surface-container hover:bg-surface-container-high hover:border-outline'
                }`}
              >
                <div className="relative z-10 flex flex-col items-center gap-4 max-w-md">
                  <div className="w-20 h-20 rounded-2xl bg-surface-container-high border border-outline-variant/30 flex items-center justify-center group-hover:scale-110 transition-transform shadow-lg">
                    <span className="material-symbols-outlined text-4xl text-primary">cloud_upload</span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="font-headline-sm text-headline-sm text-on-surface font-bold group-hover:text-primary transition-colors">
                      Drop audio files here or browse
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      Supports MP3, WAV, M4A, FLAC, OGG, AAC up to 500MB
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 mt-3" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-6 py-2.5 rounded-full bg-secondary text-on-secondary font-label-md text-label-md shadow-[0_0_18px_rgba(83,224,118,0.4)] hover:scale-105 active:scale-95 transition-all flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[18px]">folder_open</span>
                      Select File from Computer
                    </button>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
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
                      ? 'Speak clearly into your microphone. When finished, click Stop to process immediately.'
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
                      Stop & Analyze ({formatRecTime(recordingSeconds)})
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
                    Paste a direct audio link, podcast feed URL, or YouTube video to ingest the audio stream automatically.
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
                    Fetch & Analyze
                  </button>
                </form>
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
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      54m • 3 Speakers • 7 Chapters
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
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      38m • 2 Speakers • 5 Chapters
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
        ) : (
          /* ── In-Flight Pipeline Visualization with Live SSE Updates ── */
          <div className="flex flex-col gap-6 p-6 sm:p-8 rounded-2xl bg-surface-container border border-outline-variant/30 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="spinner w-8 h-8" />
                <div className="flex flex-col">
                  <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                    Analyzing: {file?.name || 'Audio Recording'}
                  </span>
                  <span className="font-label-sm text-label-sm text-secondary font-mono">
                    {stepDetail}
                  </span>
                </div>
              </div>
              <span className="font-mono text-base text-secondary font-bold">
                {pipelineProgress}%
              </span>
            </div>

            {/* Overall Progress Bar */}
            <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
              <div
                className="h-full bg-secondary rounded-full shadow-[0_0_12px_rgba(83,224,118,0.8)] transition-all duration-500 ease-out"
                style={{ width: `${pipelineProgress}%` }}
              />
            </div>

            {/* Step Milestones */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
              {[
                { step: 1, title: 'Upload & Normalization', desc: '16kHz Mono conversion' },
                { step: 2, title: 'Whisper Transcription', desc: 'Word-aligned tokens' },
                { step: 3, title: 'Semantic Chaptering', desc: 'TextTiling depth scoring' },
                { step: 4, title: 'Synthesis & Analytics', desc: 'Summaries, fillers & dead air' },
              ].map((s) => {
                const isPassed = currentStep > s.step || pipelineProgress === 100
                const isCurrent = currentStep === s.step && pipelineProgress < 100
                return (
                  <div
                    key={s.step}
                    className={`p-3 rounded-xl border flex flex-col gap-1 transition-all ${
                      isPassed
                        ? 'bg-secondary/10 border-secondary/40 text-on-surface'
                        : isCurrent
                        ? 'bg-primary/10 border-primary text-on-surface shadow-md'
                        : 'bg-surface-container-high/40 border-outline-variant/15 text-on-surface-variant opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold">0{s.step}</span>
                      {isPassed ? (
                        <span className="material-symbols-outlined text-[16px] text-secondary">check_circle</span>
                      ) : isCurrent ? (
                        <div className="w-2 h-2 rounded-full bg-primary animate-ping" />
                      ) : null}
                    </div>
                    <span className="font-body-sm text-body-sm font-semibold">{s.title}</span>
                    <span className="font-label-sm text-[11px] text-on-surface-variant">{s.desc}</span>
                  </div>
                )
              })}
            </div>

            {errorMessage && (
              <div className="p-4 rounded-xl bg-error-container text-on-error-container border border-error/30 flex items-start gap-3">
                <span className="material-symbols-outlined text-[20px] text-error flex-shrink-0">error</span>
                <div className="flex flex-col gap-1">
                  <span className="font-bold text-sm">Processing Error</span>
                  <span className="text-xs font-mono">{errorMessage}</span>
                  <button
                    onClick={() => {
                      setUploading(false)
                      setErrorMessage(null)
                    }}
                    className="mt-2 self-start px-3 py-1 rounded bg-surface-container text-on-surface text-xs font-bold hover:bg-surface-container-high transition-colors"
                  >
                    Dismiss & Try Again
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  )
}
