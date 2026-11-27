import React, { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getStatus, uploadAudio } from '../api/client'
import { usePlayer } from '../context/usePlayer'

export default function UploadPage() {
  const navigate = useNavigate()
  const { showToast } = usePlayer()

  // State
  const [file, setFile] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [activeJobId, setActiveJobId] = useState(null)
  const [pipelineProgress, setPipelineProgress] = useState(0)
  const [currentStep, setCurrentStep] = useState(1)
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
  const pollIntervalRef = useRef(null)

  // ── Polling logic when job is active ────────────────────────
  useEffect(() => {
    if (!activeJobId) return

    async function poll() {
      try {
        const data = await getStatus(activeJobId)
        if (data.status === 'done') {
          setPipelineProgress(100)
          setCurrentStep(5)
          clearInterval(pollIntervalRef.current)
          showToast('Audio intelligence pipeline complete!')
          setTimeout(() => {
            navigate(`/player/${activeJobId}`)
          }, 1000)
        } else if (data.status === 'failed') {
          clearInterval(pollIntervalRef.current)
          setErrorMessage(data.error || 'Audio processing pipeline failed.')
          setUploading(false)
        } else {
          // Progress advancement based on backend status
          if (data.status === 'transcribing') {
            setPipelineProgress(40)
            setCurrentStep(2)
          } else if (data.status === 'segmenting') {
            setPipelineProgress(65)
            setCurrentStep(3)
          } else if (data.status === 'summarizing') {
            setPipelineProgress(85)
            setCurrentStep(4)
          }
        }
      } catch (err) {
        console.warn('Status poll error:', err)
      }
    }

    poll()
    pollIntervalRef.current = setInterval(poll, 2500)
    return () => clearInterval(pollIntervalRef.current)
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

    try {
      showToast(`Uploading ${selectedFile.name}…`)
      const res = await uploadAudio(selectedFile)

      if (res.message && res.message.includes('Duplicate')) {
        showToast('Existing recording found with matching fingerprint. Navigating…')
        setTimeout(() => {
          navigate(`/player/${res.job_id}`)
        }, 800)
        return
      }

      setActiveJobId(res.job_id)
      setPipelineProgress(35)
      setCurrentStep(2)
    } catch (err) {
      setUploading(false)
      const detail = err.response?.data?.detail || err.message || 'Upload failed'
      setErrorMessage(detail)
      showToast(`Upload failed: ${detail}`)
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
              Pipeline Ready
            </span>
          </div>
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-extrabold tracking-tight">
            Ingest & Analyze Audio
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-xl">
            Upload raw audio files or record directly from your microphone. EchoTag extracts word-aligned transcripts, speaker turns, and executive summaries.
          </p>
        </div>

        {/* ── Main Upload Interaction Zone ────────────────────────── */}
        {!uploading ? (
          <div className="flex flex-col gap-6">
            {/* Drag & Drop Target Box */}
            <section
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => !isRecording && fileInputRef.current?.click()}
              className={`relative rounded-2xl p-8 sm:p-12 border-2 border-dashed transition-all flex flex-col items-center justify-center text-center cursor-pointer group overflow-hidden ${
                isDragging
                  ? 'border-primary bg-primary/10 scale-[1.01]'
                  : 'border-outline-variant/40 bg-surface-container hover:bg-surface-container-high hover:border-outline'
              }`}
            >
              {/* Backglow Blob */}
              <div className="absolute inset-0 bg-radial-gradient from-primary/10 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />

              <div className="relative z-10 flex flex-col items-center gap-4 max-w-md">
                {/* Visualizer Art SVG */}
                <div className="w-20 h-20 rounded-2xl bg-surface-container-high border border-outline-variant/30 flex items-center justify-center group-hover:scale-110 transition-transform shadow-lg">
                  <svg
                    className="w-10 h-10"
                    fill="none"
                    viewBox="0 0 120 40"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <rect className="animate-pulse" fill="#53E076" height="16" rx="1.5" style={{ animationDuration: '0.9s' }} width="3" x="7" y="12" />
                    <rect className="animate-pulse" fill="#53E076" height="28" rx="1.5" style={{ animationDuration: '1.3s' }} width="3" x="14" y="6" />
                    <rect className="animate-pulse" fill="#53E076" height="12" rx="1.5" style={{ animationDuration: '1.0s' }} width="3" x="21" y="14" />
                    <rect className="animate-pulse" fill="#53E076" height="20" rx="1.5" style={{ animationDuration: '1.4s' }} width="3" x="28" y="10" />
                    <rect className="animate-pulse" fill="#53E076" height="32" rx="1.5" style={{ animationDuration: '0.8s' }} width="3" x="35" y="4" />
                    <rect className="animate-pulse" fill="#AB73FF" height="24" rx="1.5" style={{ animationDuration: '1.5s' }} width="3" x="49" y="8" />
                    <rect className="animate-pulse" fill="#AB73FF" height="36" rx="1.5" style={{ animationDuration: '0.95s' }} width="3" x="56" y="2" />
                    <rect className="animate-pulse" fill="#AB73FF" height="18" rx="1.5" style={{ animationDuration: '1.25s' }} width="3" x="63" y="11" />
                    <rect className="animate-pulse" fill="#53E076" height="24" rx="1.5" style={{ animationDuration: '1.1s' }} width="3" x="70" y="8" />
                    <rect className="animate-pulse" fill="#53E076" height="34" rx="1.5" style={{ animationDuration: '0.85s' }} width="3" x="77" y="3" />
                  </svg>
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

                  {/* Browser Live Microphone Recording Button */}
                  {isRecording ? (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="px-6 py-2.5 rounded-full bg-red-500 hover:bg-red-600 text-white font-label-md text-label-md shadow-[0_0_18px_rgba(239,68,68,0.6)] animate-pulse flex items-center gap-2"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping" />
                      Stop Recording ({formatRecTime(recordingSeconds)})
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={startRecording}
                      className="px-6 py-2.5 rounded-full bg-surface-container-highest hover:bg-surface-container-high border border-outline-variant/30 text-on-surface font-label-md text-label-md flex items-center gap-2 hover:scale-105 active:scale-95 transition-all"
                    >
                      <span className="material-symbols-outlined text-[18px] text-red-400">mic</span>
                      Record from Microphone
                    </button>
                  )}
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
          /* ── In-Flight Pipeline Visualization ─────────────────── */
          <div className="flex flex-col gap-6 p-6 sm:p-8 rounded-2xl bg-surface-container border border-outline-variant/30 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="spinner w-8 h-8" />
                <div className="flex flex-col">
                  <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                    Analyzing: {file?.name || 'Live Recording'}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    Job ID: {activeJobId || 'Allocating…'}
                  </span>
                </div>
              </div>
              <span className="font-mono text-sm text-secondary font-bold">
                {pipelineProgress}%
              </span>
            </div>

            {/* Overall Progress Bar */}
            <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
              <div
                className="h-full bg-secondary rounded-full shadow-[0_0_12px_rgba(83,224,118,0.8)] transition-all duration-300"
                style={{ width: `${pipelineProgress}%` }}
              />
            </div>

            {/* Step Milestones */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2">
              {[
                { step: 1, title: 'Upload & Normalization', desc: '16kHz Mono conversion' },
                { step: 2, title: 'Whisper Transcription', desc: 'Word-aligned tokens' },
                { step: 3, title: 'Semantic Chaptering', desc: 'TextTiling depth scoring' },
                { step: 4, title: 'DistilBART Summary', desc: 'Executive synthesis' },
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
                    className="mt-2 self-start px-3 py-1 rounded bg-surface-container text-on-surface text-xs font-bold"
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
