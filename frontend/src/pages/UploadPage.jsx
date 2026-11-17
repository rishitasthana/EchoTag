import React, { useState, useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { uploadAudio, getRecentJobs } from '../api/client'
import { useJobStatus } from '../hooks/useJobStatus'
import StatusPoller from '../components/StatusPoller'

export default function UploadPage() {
  const navigate = useNavigate()
  const [jobId, setJobId] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState(null)
  const [filename, setFilename] = useState(null)
  const [recentJobs, setRecentJobs] = useState([])

  const { status, error: jobError } = useJobStatus(jobId)

  useEffect(() => {
    getRecentJobs()
      .then(data => setRecentJobs(data.jobs || []))
      .catch(() => {})
  }, [])

  // Navigate to player when done
  React.useEffect(() => {
    if (status === 'done' && jobId) {
      setTimeout(() => navigate(`/player/${jobId}`), 800)
    }
  }, [status, jobId, navigate])

  const handleFile = useCallback(async (file) => {
    if (!file) return
    setUploadError(null)
    setFilename(file.name)
    setUploading(true)
    try {
      const res = await uploadAudio(file, (evt) => {
        if (evt.total) setUploadProgress(Math.round((evt.loaded / evt.total) * 100))
      })
      setJobId(res.job_id)
    } catch (err) {
      const msg = err.response?.data?.detail || err.message || 'Upload failed'
      setUploadError(msg)
    } finally {
      setUploading(false)
    }
  }, [])

  const onDrop = useCallback((e) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }, [handleFile])

  const onFileInput = useCallback((e) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
  }, [handleFile])

  const isProcessing = !!jobId && status !== 'done' && status !== 'failed'

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 'var(--sp-xl)',
      position: 'relative',
      overflow: 'hidden',
    }}>
      {/* Background gradient orbs */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden',
      }}>
        <div style={{
          position: 'absolute', top: '-20%', left: '10%',
          width: 600, height: 600, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(124,58,237,0.12) 0%, transparent 70%)',
        }} />
        <div style={{
          position: 'absolute', bottom: '-10%', right: '5%',
          width: 400, height: 400, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(99,102,241,0.1) 0%, transparent 70%)',
        }} />
      </div>

      {/* Header */}
      <div className="anim-fade-up" style={{ textAlign: 'center', marginBottom: 'var(--sp-2xl)' }}>
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: '10px',
          padding: '6px 16px', borderRadius: 'var(--r-full)',
          background: 'rgba(124,58,237,0.12)', border: '1px solid var(--border-bright)',
          marginBottom: '24px', fontSize: '13px', color: 'var(--accent-light)',
          fontWeight: 600, letterSpacing: '0.05em',
        }}>
          <span>🎙</span> AUDIO INTELLIGENCE
        </div>
        <h1 style={{
          fontFamily: 'var(--font-heading)', fontSize: 'clamp(36px, 6vw, 64px)',
          fontWeight: 700, lineHeight: 1.1, marginBottom: '16px',
        }}>
          <span className="gradient-text">EchoTag</span>
        </h1>
        <p style={{
          color: 'var(--text-secondary)', fontSize: 'clamp(15px, 2vw, 18px)',
          maxWidth: '500px', margin: '0 auto',
        }}>
          Upload a podcast, lecture, or meeting recording. Get semantically-chaptered,
          timestamped, interactive transcripts in minutes.
        </p>
      </div>

      {/* Upload zone + status */}
      <div style={{ display: 'flex', gap: 'var(--sp-xl)', alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'center', width: '100%', maxWidth: 900 }}>

        {/* Drop zone */}
        <div
          className={`glass anim-fade-up ${isDragging ? 'glow-border' : ''}`}
          style={{
            flex: '1 1 420px', maxWidth: 480,
            borderRadius: 'var(--r-xl)',
            padding: 'var(--sp-2xl)',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            gap: 'var(--sp-lg)',
            border: isDragging
              ? '2px dashed var(--accent)'
              : uploading || isProcessing
              ? '1px solid var(--border-bright)'
              : '2px dashed rgba(124,58,237,0.25)',
            transition: 'all 0.3s ease',
            cursor: isProcessing ? 'default' : 'pointer',
            animationDelay: '0.1s',
          }}
          onDragOver={(e) => { e.preventDefault(); if (!isProcessing) setIsDragging(true) }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={isProcessing ? undefined : onDrop}
          onClick={() => !isProcessing && !uploading && document.getElementById('file-input').click()}
        >
          {/* Icon */}
          <div style={{
            width: 80, height: 80, borderRadius: 'var(--r-xl)',
            background: 'rgba(124,58,237,0.12)',
            border: '1px solid var(--border-bright)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 36,
            transition: 'transform 0.2s ease',
            transform: isDragging ? 'scale(1.08)' : 'scale(1)',
          }}>
            {uploading ? <span className="spinner" style={{width:36,height:36}} /> : '🎵'}
          </div>

          {!jobId ? (
            <>
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: '18px', fontWeight: 600, marginBottom: '8px' }}>
                  {isDragging ? 'Drop it here!' : 'Drop audio file here'}
                </p>
                <p style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                  MP3, WAV, M4A, FLAC, OGG, WEBM · up to 500 MB
                </p>
              </div>
              {uploading ? (
                <div style={{ width: '100%' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <span>Uploading {filename}</span>
                    <span>{uploadProgress}%</span>
                  </div>
                  <div style={{ height: 4, background: 'var(--bg-elevated)', borderRadius: 2 }}>
                    <div style={{
                      height: '100%', borderRadius: 2,
                      background: 'linear-gradient(90deg, var(--accent), var(--accent-light))',
                      width: `${uploadProgress}%`, transition: 'width 0.2s ease',
                    }} />
                  </div>
                </div>
              ) : (
                <button className="btn-primary" style={{ pointerEvents: 'none' }}>
                  Browse files
                </button>
              )}
              <input
                id="file-input"
                type="file"
                accept="audio/*,video/mp4,video/webm"
                style={{ display: 'none' }}
                onChange={onFileInput}
              />
            </>
          ) : (
            <div style={{ textAlign: 'center' }}>
              <p style={{ fontSize: '16px', fontWeight: 600, marginBottom: '6px' }}>
                {filename}
              </p>
              <p style={{ color: 'var(--text-muted)', fontSize: '13px' }}>
                Job ID: {jobId.slice(0, 8)}…
              </p>
              {status === 'done' && (
                <p style={{ color: 'var(--success)', marginTop: 12, fontWeight: 600 }}>
                  ✅ Redirecting to player…
                </p>
              )}
              {status === 'failed' && (
                <div style={{ marginTop: 12 }}>
                  <p style={{ color: 'var(--error)', fontWeight: 600, marginBottom: 10 }}>
                    ❌ Processing failed
                  </p>
                  <button
                    className="btn-ghost"
                    onClick={() => {
                      setJobId(null)
                      setFilename(null)
                      setUploadError(null)
                      setUploadProgress(0)
                    }}
                  >
                    Try again
                  </button>
                </div>
              )}
            </div>
          )}

          {uploadError && (
            <div style={{
              width: '100%', padding: '10px 14px',
              background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
              borderRadius: 'var(--r-md)', color: 'var(--error)', fontSize: '13px',
            }}>
              ⚠ {uploadError}
            </div>
          )}
        </div>

        {/* Status panel — shown once upload is done */}
        {jobId && (
          <div className="anim-slide-left" style={{ animationDelay: '0.05s' }}>
            <StatusPoller status={status} error={jobError} />
          </div>
        )}
      </div>

      {/* Recent Sessions List */}
      {!jobId && recentJobs.length > 0 && (
        <div className="anim-fade-up" style={{ marginTop: '40px', width: '100%', maxWidth: 700 }}>
          <h3 style={{ fontSize: '14px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px', textAlign: 'center' }}>
            🕒 Recent Sessions
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {recentJobs.slice(0, 5).map((j) => (
              <div
                key={j.job_id}
                onClick={() => navigate(`/player/${j.job_id}`)}
                style={{
                  padding: '10px 16px', borderRadius: 'var(--r-md)',
                  background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  cursor: 'pointer', transition: 'all 0.2s ease',
                }}
                onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--border-bright)'}
                onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span>🎧</span>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)' }}>{j.filename}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span className={`status-badge status-${j.status}`}>{j.status}</span>
                  <span style={{ fontSize: '13px', color: 'var(--accent-light)' }}>Open →</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Feature pills */}
      {!jobId && (
        <div className="anim-fade-up" style={{
          display: 'flex', gap: '12px', marginTop: '36px', flexWrap: 'wrap', justifyContent: 'center',
          animationDelay: '0.25s',
        }}>
          {['Semantic chapters', 'Karaoke transcript', 'Speaker turns', 'Filler word markers', 'Dead air detection'].map(f => (
            <span key={f} style={{
              padding: '6px 14px', borderRadius: 'var(--r-full)',
              background: 'var(--bg-elevated)', border: '1px solid var(--border)',
              fontSize: '13px', color: 'var(--text-secondary)',
            }}>{f}</span>
          ))}
        </div>
      )}
    </div>
  )
}
