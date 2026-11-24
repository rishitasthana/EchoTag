import React, { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { uploadAudio, getStatus } from '../api/client'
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

  // Pipeline configuration toggles
  const [whisperModel, setWhisperModel] = useState('large-v3')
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
          // Progress simulation based on backend status
          setPipelineProgress((prev) => Math.min(95, prev + 8))
          setCurrentStep((prev) => Math.min(4, prev + 1))
        }
      } catch (err) {
        console.warn('Status poll error:', err)
      }
    }

    poll()
    pollIntervalRef.current = setInterval(poll, 2000)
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
      setActiveJobId(res.job_id)
      setPipelineProgress(35)
      setCurrentStep(2)
    } catch (err) {
      console.error('Upload failed:', err)
      setErrorMessage(
        err.response?.data?.detail || 'Failed to connect to backend server on port 8000.'
      )
      setUploading(false)
    }
  }

  const handleTryDemo = (demoId) => {
    showToast(`Loading pre-indexed session: ${demoId}`)
    navigate(`/player/${demoId}`)
  }

  return (
    <AppLayout subtitle="Upload">
      <div className="flex flex-col w-full px-4 sm:px-6 pb-12 gap-6">
        {/* Header Section */}
        <section className="flex flex-col gap-1 pt-2">
          <div className="flex items-center gap-2">
            <span className="font-code-sm text-code-sm px-2 py-0.5 rounded-full bg-primary/10 text-primary uppercase text-[10px] tracking-wider font-semibold">
              Studio Engine
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)]" />
            <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider">
              Acoustic Pipeline
            </span>
          </div>
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:text-headline-lg text-on-surface font-extrabold tracking-tight">
            {uploading ? 'Processing Audio Session' : 'Upload Recording'}
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">
            {uploading
              ? 'Our multi-stage neural pipeline is transcribing, diarizing speakers, and generating chapters.'
              : 'Add raw audio to let EchoTag generate chapters, speakers, and executive summaries.'}
          </p>
        </section>

        {errorMessage && (
          <div className="p-4 rounded-xl bg-error/15 border border-error/30 text-error flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">error</span>
              <span className="font-body-sm text-body-sm">{errorMessage}</span>
            </div>
            <button
              onClick={() => setErrorMessage(null)}
              className="text-xs font-label-md uppercase hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* ── MODE 1: FILE DROP ZONE ───────────────────────────────── */}
        {!uploading ? (
          <>
            <section className="w-full">
              <div
                id="drop-zone"
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`relative group cursor-pointer overflow-hidden rounded-xl bg-surface-container-low transition-all duration-300 shadow-[0_8px_24px_rgba(0,0,0,0.65)] hover:shadow-[0_0_28px_-4px_rgba(169,112,255,0.25)] p-6 sm:p-10 flex flex-col items-center text-center border-2 border-dashed ${
                  isDragging
                    ? 'border-secondary bg-surface-container-high scale-[1.01]'
                    : 'border-outline-variant/30 hover:border-primary/50'
                }`}
              >
                {/* Glow ambient background wash */}
                <div className="absolute -top-16 inset-x-0 h-32 bg-gradient-to-b from-primary-container/15 via-secondary/5 to-transparent blur-2xl pointer-events-none transition-opacity duration-300 group-hover:opacity-100 opacity-60" />

                {/* Top Decorative Technical Badge */}
                <div className="relative z-10 flex items-center justify-between w-full mb-4">
                  <span className="font-code-sm text-code-sm text-on-surface-variant flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[14px] text-secondary">
                      mic_external_on
                    </span>
                    DIRECT_STREAM_INGEST
                  </span>
                  <span className="font-label-sm text-label-sm text-primary bg-surface-container-highest px-2 py-0.5 rounded-full">
                    v4.8 Neural
                  </span>
                </div>

                {/* Center Upload Icon with Aura */}
                <div className="relative z-10 mb-4">
                  <div className="w-20 h-20 p-2.5 rounded-2xl bg-surface-container-highest flex items-center justify-center shadow-[0_0_24px_rgba(171,115,255,0.4)] group-hover:scale-105 transition-transform duration-200 border border-outline-variant/30">
                    <img
                      src="/logo-mark-transparent.png"
                      alt="EchoTag Audio Ingest"
                      className="w-14 h-auto object-contain drop-shadow-[0_0_8px_rgba(171,115,255,0.6)]"
                    />
                  </div>
                </div>

                {/* Animated Waveform SVG Visualizer */}
                <div className="relative z-10 w-full max-w-[280px] h-10 mb-4 flex items-center justify-center">
                  <svg className="w-full h-full" fill="none" preserveAspectRatio="none" viewBox="0 0 280 40">
                    <rect className="animate-pulse" fill="#53E076" height="8" rx="1.5" style={{ animationDuration: '1.1s' }} width="3" x="0" y="16" />
                    <rect className="animate-pulse" fill="#53E076" height="16" rx="1.5" style={{ animationDuration: '0.9s' }} width="3" x="7" y="12" />
                    <rect className="animate-pulse" fill="#53E076" height="28" rx="1.5" style={{ animationDuration: '1.3s' }} width="3" x="14" y="6" />
                    <rect className="animate-pulse" fill="#53E076" height="12" rx="1.5" style={{ animationDuration: '1.0s' }} width="3" x="21" y="14" />
                    <rect className="animate-pulse" fill="#53E076" height="20" rx="1.5" style={{ animationDuration: '1.4s' }} width="3" x="28" y="10" />
                    <rect className="animate-pulse" fill="#53E076" height="32" rx="1.5" style={{ animationDuration: '0.8s' }} width="3" x="35" y="4" />
                    <rect className="animate-pulse" fill="#53E076" height="10" rx="1.5" style={{ animationDuration: '1.2s' }} width="3" x="42" y="15" />
                    <rect className="animate-pulse" fill="#AB73FF" height="24" rx="1.5" style={{ animationDuration: '1.5s' }} width="3" x="49" y="8" />
                    <rect className="animate-pulse" fill="#AB73FF" height="36" rx="1.5" style={{ animationDuration: '0.95s' }} width="3" x="56" y="2" />
                    <rect className="animate-pulse" fill="#AB73FF" height="18" rx="1.5" style={{ animationDuration: '1.25s' }} width="3" x="63" y="11" />
                    <rect className="animate-pulse" fill="#53E076" height="24" rx="1.5" style={{ animationDuration: '1.1s' }} width="3" x="70" y="8" />
                    <rect className="animate-pulse" fill="#53E076" height="34" rx="1.5" style={{ animationDuration: '0.85s' }} width="3" x="77" y="3" />
                    <rect className="animate-pulse" fill="#53E076" height="16" rx="1.5" style={{ animationDuration: '1.3s' }} width="3" x="84" y="12" />
                    <rect className="animate-pulse" fill="#AB73FF" height="28" rx="1.5" style={{ animationDuration: '1.0s' }} width="3" x="91" y="6" />
                    <rect className="animate-pulse" fill="#AB73FF" height="20" rx="1.5" style={{ animationDuration: '1.4s' }} width="3" x="98" y="10" />
                    <rect className="animate-pulse" fill="#53E076" height="32" rx="1.5" style={{ animationDuration: '0.9s' }} width="3" x="105" y="4" />
                  </svg>
                </div>

                <div className="relative z-10 flex flex-col gap-1">
                  <span className="font-headline-sm text-headline-sm text-on-surface font-bold group-hover:text-primary transition-colors">
                    Drop audio files here or browse
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant">
                    Supports MP3, WAV, M4A, FLAC, OGG, AAC up to 500MB
                  </span>
                </div>

                <button
                  type="button"
                  className="relative z-10 mt-5 px-6 py-2.5 rounded-full bg-secondary text-on-secondary font-label-md text-label-md shadow-[0_0_18px_rgba(83,224,118,0.4)] group-hover:scale-105 active:scale-95 transition-all"
                >
                  Select File from Computer
                </button>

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
                    <option value="base">Whisper Base (Fastest • 74M)</option>
                    <option value="medium">Whisper Medium (Balanced • 769M)</option>
                    <option value="large-v3">Whisper Large-v3 (Studio Accuracy • 1.5B)</option>
                  </select>
                </div>

                {/* Diarization Toggle */}
                <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-high/60 border border-outline-variant/20">
                  <div className="flex flex-col">
                    <span className="font-body-sm text-body-sm text-on-surface font-semibold">
                      Speaker Diarization
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      Assign names & turns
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
                      Smart Semantic Chaptering
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      DistilBART topical boundaries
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
                      Filler Words & Highlights
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      Density score & takeaways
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
          </>
        ) : (
          /* ── MODE 2: REAL-TIME PIPELINE PROGRESS TRACKER ─────────── */
          <section className="flex flex-col gap-5">
            <div className="p-6 rounded-xl bg-surface-container border border-outline-variant/20 shadow-2xl flex flex-col gap-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="spinner w-8 h-8 text-secondary" />
                  <div className="flex flex-col">
                    <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
                      {file?.name || 'Session Ingestion'}
                    </span>
                    <span className="font-label-sm text-label-sm text-secondary">
                      Active Step {currentStep} of 5 • {pipelineProgress}% Complete
                    </span>
                  </div>
                </div>

                <span className="font-code-sm text-code-sm px-3 py-1 rounded-full bg-secondary/15 text-secondary font-bold">
                  GPU INFERENCE
                </span>
              </div>

              {/* Progress Bar */}
              <div className="w-full h-2.5 bg-surface-container-highest rounded-full overflow-hidden">
                <div
                  className="h-full bg-secondary shadow-[0_0_12px_rgba(83,224,118,0.7)] transition-all duration-500 rounded-full"
                  style={{ width: `${pipelineProgress}%` }}
                />
              </div>

              {/* Step Checklist */}
              <div className="flex flex-col gap-3 pt-2">
                {[
                  { step: 1, name: 'Audio Normalization & Peak Limiting', detail: '16kHz Mono conversion via FFmpeg' },
                  { step: 2, name: 'Whisper ASR Speech Transcription', detail: 'Token streaming & timestamp alignment' },
                  { step: 3, name: 'Speaker Diarization & Turn Tagging', detail: 'Acoustic voiceprint clustering' },
                  { step: 4, name: 'DistilBART Semantic Chaptering', detail: 'Boundary detection & executive summaries' },
                  { step: 5, name: 'Action Items & Export Indexing', detail: 'Density scoring & highlight clip generation' },
                ].map((s) => {
                  const isDone = currentStep > s.step || pipelineProgress === 100
                  const isCurrent = currentStep === s.step && pipelineProgress < 100
                  return (
                    <div
                      key={s.step}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all ${
                        isCurrent
                          ? 'bg-surface-container-high border border-primary/40 shadow-md'
                          : isDone
                          ? 'bg-surface-container-low/60 text-on-surface'
                          : 'opacity-40'
                      }`}
                    >
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs ${
                          isDone
                            ? 'bg-secondary text-on-secondary'
                            : isCurrent
                            ? 'bg-primary text-on-primary animate-pulse'
                            : 'bg-surface-container-highest text-on-surface-variant'
                        }`}
                      >
                        {isDone ? '✓' : s.step}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="font-body-sm text-body-sm font-semibold text-on-surface">
                          {s.name}
                        </span>
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          {s.detail}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}
      </div>
    </AppLayout>
  )
}
