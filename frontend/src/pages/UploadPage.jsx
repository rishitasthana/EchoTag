import React, { useState, useRef, useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { uploadAudio } from '../api/client'
import { useJobStatus } from '../hooks/useJobStatus'
import { usePlayer } from '../context/usePlayer'

export default function UploadPage() {
  const navigate = useNavigate()
  const { showToast } = usePlayer()
  const [file, setFile] = useState(null)
  const [jobId, setJobId] = useState(null)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef(null)

  // Live polling for processing stages
  const { status, error: jobError } = useJobStatus(jobId)

  // Redirect to player automatically once job finishes
  useEffect(() => {
    if (status === 'done' && jobId) {
      showToast('Processing complete! Opening Studio…')
      const timer = setTimeout(() => {
        navigate(`/player/${jobId}`)
      }, 1000)
      return () => clearTimeout(timer)
    }
  }, [status, jobId, navigate, showToast])

  const handleFileSelect = (selectedFile) => {
    if (!selectedFile) return
    if (!selectedFile.type.startsWith('audio/') && !selectedFile.type.startsWith('video/') && !selectedFile.name.match(/\.(mp3|wav|m4a|aac|flac|ogg)$/i)) {
      setUploadError('Please select a valid audio file (.mp3, .wav, .m4a, .aac, .flac).')
      return
    }
    setUploadError(null)
    setFile(selectedFile)
  }

  const handleDrop = useCallback((e) => {
    e.preventDefault()
    setIsDragging(false)
    const droppedFile = e.dataTransfer.files[0]
    handleFileSelect(droppedFile)
  }, [])

  const handleDragOver = useCallback((e) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback(() => {
    setIsDragging(false)
  }, [])

  const handleUpload = async () => {
    if (!file || isUploading) return
    setIsUploading(true)
    setUploadError(null)
    setUploadProgress(0)

    try {
      const data = await uploadAudio(file, (progressEvent) => {
        const percent = Math.round((progressEvent.loaded * 100) / (progressEvent.total || 1))
        setUploadProgress(percent)
      })
      setJobId(data.job_id)
      showToast('File uploaded! Starting AI pipeline…')
    } catch (err) {
      console.error('Upload failed:', err)
      setUploadError(err.response?.data?.detail || 'Upload failed. Please check network connection.')
    } finally {
      setIsUploading(false)
    }
  }

  // Pipeline stage calculation for processing view
  const stages = [
    { key: 'queued', label: 'Audio Ingestion & Normalisation', desc: '16kHz mono PCM conversion via FFmpeg' },
    { key: 'transcribing', label: 'Whisper ASR & Word Timestamps', desc: 'Word-level alignment & VAD segmentation' },
    { key: 'segmenting', label: 'Semantic Chapter Segmentation', desc: 'Sentence embeddings & cosine boundary analysis' },
    { key: 'summarizing', label: 'DistilBART Executive Synthesis', desc: 'Abstractive summary & headline generation' },
  ]

  const getStageIndex = (st) => {
    if (!st || st === 'queued') return 0
    if (st === 'transcribing') return 1
    if (st === 'segmenting') return 2
    if (st === 'summarizing') return 3
    if (st === 'done') return 4
    return 0
  }

  const currentStageIdx = getStageIndex(status)
  const overallProgress = status === 'done' ? 100 : Math.round(((currentStageIdx + 0.5) / stages.length) * 100)

  // ── Render Processing Pipeline View ──────────────────────────────
  if (jobId) {
    return (
      <AppLayout subtitle="Pipeline">
        <div className="flex flex-col w-full px-4 sm:px-6 pb-12 gap-6">
          {/* Top Pipeline Header Status */}
          <div className="pt-4 pb-2 flex items-center justify-between">
            <div className="flex flex-col">
              <span className="font-label text-xs uppercase tracking-wider text-primary font-bold">
                Neural Inference Engine
              </span>
              <h1 className="font-headline text-xl sm:text-2xl font-bold text-on-surface">
                AI Processing Pipeline
              </h1>
            </div>
            <div className="flex items-center gap-2 bg-surface-container-high px-3 py-1 rounded-full shadow-sm border border-outline-variant/30">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-secondary opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-secondary" />
              </span>
              <span className="font-mono text-xs text-secondary font-semibold">
                {status === 'done' ? 'Complete • 100%' : `${status || 'Active'} • ${overallProgress}%`}
              </span>
            </div>
          </div>

          {/* Hero Audio Artifact Card */}
          <div className="bg-surface-container rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col gap-4 relative overflow-hidden border border-outline-variant/30">
            <div className="absolute -top-16 -right-16 w-48 h-48 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-16 -left-16 w-48 h-48 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

            <div className="flex gap-4 items-center">
              <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden flex-shrink-0 bg-surface-container-lowest shadow-md flex items-center justify-center">
                <span className="material-symbols-outlined text-[36px] text-primary animate-pulse">
                  graphic_eq
                </span>
                <div className="absolute bottom-1 right-1 bg-surface-container-lowest/90 px-1 py-0.5 rounded text-[9px] font-mono text-tertiary">
                  HD 96k
                </div>
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className="material-symbols-outlined text-[16px] text-primary">psychology</span>
                  <span className="font-mono text-xs text-primary truncate">
                    {file?.name || 'audio_recording.mp3'}
                  </span>
                </div>
                <h2 className="font-headline text-lg sm:text-xl font-bold text-on-surface truncate">
                  {file?.name?.replace(/\.[^/.]+$/, '') || 'Processing Recording'}
                </h2>
                <div className="flex items-center gap-2 mt-1 text-on-surface-variant font-mono text-xs">
                  <span>{file ? (file.size / (1024 * 1024)).toFixed(1) + ' MB' : 'Streaming'}</span>
                  <span>•</span>
                  <span>ID: {jobId.slice(0, 8)}</span>
                </div>
              </div>
            </div>

            {/* Realtime Telemetry Pulse & Circular Radial Arc */}
            <div className="bg-surface-container-low rounded-xl p-4 flex items-center justify-between gap-4 border border-outline-variant/20">
              {/* Left: Waveform Bars */}
              <div className="flex-1 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-label text-xs text-on-surface-variant uppercase font-semibold">
                    Acoustic Telemetry
                  </span>
                  <span className="font-mono text-xs text-secondary">Analyzing 48.0 kHz</span>
                </div>
                <div className="h-10 flex items-end gap-[3px] overflow-hidden pt-1">
                  {[12, 24, 32, 16, 28, 40, 20, 36, 12, 28, 38, 22, 14, 30, 42, 18, 26, 34, 10, 20].map((h, i) => (
                    <div
                      key={i}
                      className={`w-1 rounded-full animate-pulse ${
                        i % 2 === 0 ? 'bg-secondary' : 'bg-primary'
                      }`}
                      style={{
                        height: `${h}px`,
                        animationDuration: `${400 + (i * 45) % 400}ms`,
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Right: Radial Arc */}
              <div className="relative w-16 h-16 flex-shrink-0 flex items-center justify-center">
                <svg className="w-16 h-16 transform -rotate-90" viewBox="0 0 64 64">
                  <circle cx="32" cy="32" r="26" fill="none" stroke="#2a2a2a" strokeWidth="4" />
                  <circle
                    cx="32"
                    cy="32"
                    r="26"
                    fill="none"
                    stroke="#53e076"
                    strokeWidth="4"
                    strokeDasharray={163}
                    strokeDashoffset={163 - (163 * overallProgress) / 100}
                    strokeLinecap="round"
                    className="transition-all duration-500 ease-out"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="font-mono text-xs font-bold text-on-surface">{overallProgress}%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Stepper Pipeline Checklist */}
          <div className="flex flex-col gap-2">
            <h3 className="font-headline text-sm font-bold text-on-surface-variant uppercase tracking-wider px-1">
              Pipeline Execution Sequence
            </h3>
            <div className="flex flex-col gap-2 bg-surface-container rounded-xl p-4 border border-outline-variant/20 shadow-md">
              {stages.map((st, idx) => {
                const isPast = idx < currentStageIdx || status === 'done'
                const isCurrent = idx === currentStageIdx && status !== 'done'

                return (
                  <div key={st.key} className="flex items-center justify-between p-2.5 rounded-lg bg-surface-container-low">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                          isPast
                            ? 'bg-secondary text-on-secondary shadow-[0_0_8px_rgba(83,224,118,0.5)]'
                            : isCurrent
                            ? 'bg-primary text-on-primary animate-pulse'
                            : 'bg-surface-container-highest text-on-surface-variant'
                        }`}
                      >
                        {isPast ? (
                          <span className="material-symbols-outlined text-[16px]">check</span>
                        ) : (
                          idx + 1
                        )}
                      </div>
                      <div className="flex flex-col">
                        <span className={`font-body text-sm font-semibold ${isCurrent ? 'text-primary' : isPast ? 'text-on-surface' : 'text-on-surface-variant'}`}>
                          {st.label}
                        </span>
                        <span className="font-label text-xs text-on-surface-variant">{st.desc}</span>
                      </div>
                    </div>

                    <span className="font-mono text-xs text-on-surface-variant">
                      {isPast ? 'Done' : isCurrent ? 'Active…' : 'Queued'}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Error / Failure Banner */}
          {(jobError || status === 'failed') && (
            <div className="p-4 rounded-xl bg-error/10 border border-error/30 text-error flex flex-col gap-2">
              <div className="flex items-center gap-2 font-bold">
                <span className="material-symbols-outlined">error</span>
                <span>Pipeline execution failed</span>
              </div>
              <p className="font-body text-xs text-on-surface-variant">{jobError || 'An error occurred during audio processing.'}</p>
              <button
                onClick={() => {
                  setJobId(null)
                  setFile(null)
                }}
                className="self-start mt-2 px-4 py-1.5 rounded-full bg-error text-on-error font-label text-xs font-bold"
              >
                Try Again
              </button>
            </div>
          )}

          {/* Direct Jump Button if done */}
          {status === 'done' && (
            <button
              onClick={() => navigate(`/player/${jobId}`)}
              className="w-full py-3.5 rounded-full bg-secondary text-on-secondary font-label text-base font-bold shadow-[0_0_24px_rgba(83,224,118,0.5)] active:scale-95 transition-transform flex items-center justify-center gap-2"
            >
              <span>Open in Inspector Studio</span>
              <span className="material-symbols-outlined text-[20px]">arrow_forward</span>
            </button>
          )}
        </div>
      </AppLayout>
    )
  }

  // ── Render Upload Drop Zone View ─────────────────────────────────
  return (
    <AppLayout subtitle="Upload">
      <div className="flex flex-col w-full px-4 sm:px-6 pb-12 gap-6">
        {/* Header Section */}
        <section className="flex flex-col gap-1.5 pt-2">
          <div className="flex items-center gap-2">
            <span className="font-mono px-2 py-0.5 rounded-full bg-primary/10 text-primary uppercase text-[10px] tracking-wider font-semibold border border-primary/20">
              Studio Engine
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-secondary shadow-[0_0_8px_rgba(83,224,118,0.8)]" />
            <span className="font-label text-xs text-on-surface-variant uppercase tracking-wider">
              Acoustic Pipeline
            </span>
          </div>
          <h1 className="font-headline text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight">
            Upload Recording
          </h1>
          <p className="font-body text-sm text-on-surface-variant leading-relaxed max-w-xl">
            Add raw audio to let EchoTag generate chapters, speakers, and executive summaries.
          </p>
        </section>

        {/* Interactive Drop / Selection Zone */}
        <section className="w-full">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,video/*,.mp3,.wav,.m4a,.aac,.flac,.ogg"
            onChange={(e) => handleFileSelect(e.target.files[0])}
            className="hidden"
          />

          <div
            id="drop-zone"
            onDrop={handleDrop}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onClick={() => fileInputRef.current?.click()}
            className={`relative group cursor-pointer overflow-hidden rounded-2xl bg-surface-container-low transition-all duration-300 shadow-[0_8px_24px_rgba(0,0,0,0.65)] hover:shadow-[0_0_28px_-4px_rgba(169,112,255,0.25)] p-6 sm:p-10 flex flex-col items-center text-center border-2 ${
              isDragging ? 'border-primary bg-surface-container' : 'border-outline-variant/30 hover:border-primary/50'
            }`}
          >
            {/* Glow ambient background wash */}
            <div className="absolute -top-16 inset-x-0 h-32 bg-gradient-to-b from-primary-container/15 via-secondary/5 to-transparent blur-2xl pointer-events-none transition-opacity duration-300 group-hover:opacity-100 opacity-60" />

            {/* Top Decorative Technical Badge */}
            <div className="relative z-10 flex items-center justify-between w-full mb-6">
              <span className="font-mono text-xs text-on-surface-variant flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[14px] text-secondary">mic_external_on</span>
                DIRECT_STREAM_INGEST
              </span>
              <span className="font-label text-xs text-primary bg-surface-container-highest px-2 py-0.5 rounded-full border border-primary/20">
                v4.8 Neural
              </span>
            </div>

            {/* Center Upload Icon with Aura */}
            <div className="relative z-10 mb-5">
              <div className="w-16 h-16 rounded-full bg-surface-container-highest flex items-center justify-center shadow-[0_0_24px_rgba(171,115,255,0.35)] group-hover:scale-105 transition-transform duration-200 border border-primary/30">
                <span className="material-symbols-outlined text-[32px] text-primary">cloud_upload</span>
              </div>
            </div>

            {/* Animated Waveform SVG Visualizer (40 bars from Stitch) */}
            <div className="relative z-10 w-full max-w-[280px] h-10 mb-5 flex items-center justify-center">
              <svg className="w-full h-full" fill="none" preserveAspectRatio="none" viewBox="0 0 280 40">
                {[
                  { x: 0, h: 8, c: '#53E076', d: '1.1s' },
                  { x: 7, h: 16, c: '#53E076', d: '0.9s' },
                  { x: 14, h: 28, c: '#53E076', d: '1.3s' },
                  { x: 21, h: 12, c: '#53E076', d: '1.0s' },
                  { x: 28, h: 20, c: '#53E076', d: '1.4s' },
                  { x: 35, h: 32, c: '#53E076', d: '0.8s' },
                  { x: 42, h: 10, c: '#53E076', d: '1.2s' },
                  { x: 49, h: 24, c: '#AB73FF', d: '1.5s' },
                  { x: 56, h: 36, c: '#AB73FF', d: '0.95s' },
                  { x: 63, h: 18, c: '#AB73FF', d: '1.25s' },
                  { x: 70, h: 26, c: '#AB73FF', d: '1.1s' },
                  { x: 77, h: 14, c: '#AB73FF', d: '1.35s' },
                  { x: 84, h: 34, c: '#AB73FF', d: '0.85s' },
                  { x: 91, h: 22, c: '#AB73FF', d: '1.45s' },
                  { x: 98, h: 6, c: '#AB73FF', d: '1.05s' },
                  { x: 105, h: 20, c: '#53E076', d: '1.15s' },
                  { x: 112, h: 30, c: '#53E076', d: '0.9s' },
                  { x: 119, h: 14, c: '#53E076', d: '1.3s' },
                  { x: 126, h: 24, c: '#53E076', d: '1.0s' },
                  { x: 133, h: 38, c: '#53E076', d: '0.75s' },
                  { x: 140, h: 12, c: '#53E076', d: '1.2s' },
                  { x: 147, h: 28, c: '#AB73FF', d: '1.4s' },
                  { x: 154, h: 18, c: '#AB73FF', d: '1.05s' },
                  { x: 161, h: 34, c: '#AB73FF', d: '0.88s' },
                  { x: 168, h: 16, c: '#AB73FF', d: '1.3s' },
                  { x: 175, h: 24, c: '#AB73FF', d: '1.1s' },
                  { x: 182, h: 8, c: '#AB73FF', d: '0.95s' },
                  { x: 189, h: 30, c: '#53E076', d: '1.25s' },
                  { x: 196, h: 20, c: '#53E076', d: '1.4s' },
                  { x: 203, h: 36, c: '#53E076', d: '0.8s' },
                  { x: 210, h: 12, c: '#53E076', d: '1.1s' },
                  { x: 217, h: 26, c: '#53E076', d: '1.35s' },
                  { x: 224, h: 16, c: '#AB73FF', d: '1.0s' },
                  { x: 231, h: 32, c: '#AB73FF', d: '0.92s' },
                  { x: 238, h: 22, c: '#AB73FF', d: '1.18s' },
                  { x: 245, h: 10, c: '#AB73FF', d: '1.45s' },
                  { x: 252, h: 28, c: '#53E076', d: '0.85s' },
                  { x: 259, h: 18, c: '#53E076', d: '1.2s' },
                  { x: 266, h: 8, c: '#53E076', d: '1.05s' },
                  { x: 273, h: 4, c: '#53E076', d: '1.3s' },
                ].map((bar, i) => (
                  <rect
                    key={i}
                    x={bar.x}
                    y={20 - bar.h / 2}
                    width="3"
                    height={bar.h}
                    rx="1.5"
                    fill={bar.c}
                    className="animate-pulse"
                    style={{ animationDuration: bar.d }}
                  />
                ))}
              </svg>
            </div>

            {/* Copy Block */}
            <h2 className="relative z-10 font-headline text-lg sm:text-xl font-bold text-on-surface mb-1">
              Upload your audio recording
            </h2>
            <p className="relative z-10 font-body text-xs sm:text-sm text-on-surface-variant mb-5 max-w-sm">
              Drag and drop your audio file here, or tap to browse your local device
            </p>

            {/* Browse Button */}
            <button
              type="button"
              className="relative z-10 flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-secondary text-on-secondary shadow-[0_0_20px_rgba(83,224,118,0.4)] active:scale-95 transition-transform font-label text-xs sm:text-sm font-bold uppercase tracking-wider"
            >
              <span className="material-symbols-outlined text-[18px]">folder_open</span>
              <span>Browse Files</span>
            </button>

            {/* Format Chips */}
            <div className="relative z-10 mt-6 flex flex-wrap items-center justify-center gap-1.5">
              {['MP3', 'WAV', 'M4A', 'AAC', 'FLAC'].map((fmt) => (
                <span
                  key={fmt}
                  className="font-mono text-xs text-on-surface-variant bg-surface-container px-2 py-0.5 rounded border border-outline-variant/30"
                >
                  {fmt}
                </span>
              ))}
              <span className="font-label text-xs text-outline ml-1">Up to 500MB</span>
            </div>
          </div>
        </section>

        {/* Error message */}
        {uploadError && (
          <div className="p-4 rounded-xl bg-error/15 border border-error/40 text-error flex items-center gap-2 text-sm">
            <span className="material-symbols-outlined text-[20px]">error</span>
            <span>{uploadError}</span>
          </div>
        )}

        {/* Selected File Preview Card */}
        {file && (
          <section className="w-full flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="font-label text-xs text-on-surface-variant uppercase tracking-wider flex items-center gap-1 font-semibold">
                <span className="material-symbols-outlined text-[14px] text-secondary">check_circle</span>
                Active Buffer Ready
              </span>
              <span className="font-mono text-xs text-primary">PCM Lossless</span>
            </div>

            <div className="w-full bg-surface-container rounded-2xl p-5 shadow-xl flex flex-col gap-4 relative overflow-hidden border border-outline-variant/30">
              <div className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-secondary/40 via-primary/50 to-transparent" />

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-xl bg-surface-container-highest flex items-center justify-center flex-shrink-0">
                    <span className="material-symbols-outlined text-[24px] text-primary">audio_file</span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-body text-sm font-bold text-on-surface truncate">{file.name}</span>
                    <span className="font-mono text-xs text-on-surface-variant">
                      {(file.size / (1024 * 1024)).toFixed(2)} MB • {file.type || 'audio/mpeg'}
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => setFile(null)}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              {/* Upload Progress Bar */}
              {isUploading && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs font-mono text-on-surface-variant">
                    <span>Uploading audio buffer…</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-surface-container-highest rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-primary to-secondary transition-all duration-150"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Start Processing Trigger Button */}
              <button
                onClick={handleUpload}
                disabled={isUploading}
                className="w-full py-3 rounded-full bg-gradient-to-r from-primary-container to-secondary text-on-primary font-label text-sm font-bold shadow-[0_0_24px_rgba(171,115,255,0.4)] hover:scale-[1.01] active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isUploading ? (
                  <>
                    <div className="spinner w-5 h-5 border-2" />
                    <span>Uploading to Studio…</span>
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[20px]">bolt</span>
                    <span>Start Neural Pipeline</span>
                  </>
                )}
              </button>
            </div>
          </section>
        )}
      </div>
    </AppLayout>
  )
}
