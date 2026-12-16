import React, { useRef, useEffect, useState, useCallback } from 'react'
import { useStreamMediaSrc } from '../hooks/useStreamMediaSrc'

function formatTime(s) {
  if (!isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}

/**
 * Custom HTML5 audio player with:
 * - Play/pause, seek, time display
 * - Custom scrubber with chapter / filler / dead-air markers
 * - Exposes currentTime via onTimeUpdate callback
 */
export default function AudioPlayer({
  jobId,
  duration,
  chapters = [],
  fillerTimestamps = [],
  deadAirTimestamps = [],
  onTimeUpdate,
  onSeek,
  seekTo,
}) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [audioDuration, setAudioDuration] = useState(duration || 0)
  const [playbackRate, setPlaybackRate] = useState(1.0)
  const scrubberRef = useRef(null)
  const { mediaSrc } = useStreamMediaSrc({ jobId, mediaRef: audioRef })

  // Sync playback speed
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate
    }
  }, [playbackRate])

  // Seek from external (chapter sidebar click)
  useEffect(() => {
    if (seekTo != null && audioRef.current) {
      audioRef.current.currentTime = seekTo
    }
  }, [seekTo])

  const handleTimeUpdate = useCallback(() => {
    const t = audioRef.current?.currentTime ?? 0
    setCurrentTime(t)
    onTimeUpdate?.(t)
  }, [onTimeUpdate])

  const handleLoadedMetadata = useCallback(() => {
    setAudioDuration(audioRef.current?.duration ?? 0)
    if (audioRef.current) audioRef.current.playbackRate = playbackRate
  }, [playbackRate])

  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    if (playing) { audio.pause(); setPlaying(false) }
    else { audio.play(); setPlaying(true) }
  }, [playing])

  const handleScrubberClick = useCallback((e) => {
    const rect = scrubberRef.current?.getBoundingClientRect()
    if (!rect || !audioDuration) return
    const ratio = (e.clientX - rect.left) / rect.width
    const t = ratio * audioDuration
    if (audioRef.current) audioRef.current.currentTime = t
    onSeek?.(t)
  }, [audioDuration, onSeek])

  const progress = audioDuration ? (currentTime / audioDuration) * 100 : 0

  return (
    <div style={{
      borderRadius: 'var(--r-lg)',
      background: 'var(--bg-elevated)',
      border: '1px solid var(--border)',
      padding: '20px 24px',
      display: 'flex', flexDirection: 'column', gap: '16px',
    }}>
      <audio
        ref={audioRef}
        src={mediaSrc || undefined}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={() => setPlaying(false)}
        preload="metadata"
      />

      {/* Scrubber */}
      <div
        ref={scrubberRef}
        id="audio-scrubber"
        onClick={handleScrubberClick}
        style={{
          position: 'relative', height: '36px', cursor: 'pointer',
          display: 'flex', alignItems: 'center',
        }}
      >
        {/* Track */}
        <div style={{
          position: 'absolute', left: 0, right: 0, top: '50%',
          transform: 'translateY(-50%)',
          height: 4, background: 'var(--bg-glass)', borderRadius: 2,
        }}>
          {/* Progress fill */}
          <div style={{
            height: '100%', width: `${progress}%`,
            background: 'linear-gradient(90deg, var(--accent), var(--accent-light))',
            borderRadius: 2, transition: 'width 0.1s linear',
          }} />
        </div>

        {/* Chapter boundary markers */}
        {chapters.slice(1).map((ch, i) => (
          <div key={`ch-${i}`} title={ch.title} style={{
            position: 'absolute',
            left: `${(ch.start / audioDuration) * 100}%`,
            top: '50%', transform: 'translate(-50%, -50%)',
            width: 3, height: 14,
            background: 'rgba(167,139,250,0.7)',
            borderRadius: 1, pointerEvents: 'none',
          }} />
        ))}

        {/* Filler word markers */}
        {fillerTimestamps.map((t, i) => (
          <div key={`f-${i}`} title={`Filler @ ${formatTime(t)}`} style={{
            position: 'absolute',
            left: `${(t / audioDuration) * 100}%`,
            top: '50%', transform: 'translate(-50%, -50%)',
            width: 4, height: 4, borderRadius: '50%',
            background: 'var(--filler-color)',
            pointerEvents: 'none',
          }} />
        ))}

        {/* Dead air markers */}
        {deadAirTimestamps.map((d, i) => (
          <div key={`da-${i}`} title={`Dead air ${formatTime(d.start)}–${formatTime(d.end)}`} style={{
            position: 'absolute',
            left: `${(d.start / audioDuration) * 100}%`,
            width: `${Math.max(((d.end - d.start) / audioDuration) * 100, 0.4)}%`,
            top: '50%', transform: 'translateY(-50%)',
            height: 6, borderRadius: 3,
            background: 'rgba(245,158,11,0.45)',
            pointerEvents: 'none',
          }} />
        ))}

        {/* Playhead thumb */}
        <div style={{
          position: 'absolute',
          left: `${progress}%`, top: '50%',
          transform: 'translate(-50%, -50%)',
          width: 14, height: 14, borderRadius: '50%',
          background: 'var(--accent-light)',
          boxShadow: '0 0 8px var(--accent-glow)',
          transition: 'left 0.1s linear',
          pointerEvents: 'none',
        }} />
      </div>

      {/* Controls row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <button
          id="audio-play-pause"
          onClick={togglePlay}
          style={{
            width: 44, height: 44, borderRadius: '50%',
            background: 'linear-gradient(135deg, var(--accent), #9333ea)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 18, color: '#fff', flexShrink: 0,
            boxShadow: '0 4px 15px var(--accent-glow)',
            transition: 'transform 0.15s ease',
          }}
          onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.08)'}
          onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
        >
          <span className="material-symbols-outlined text-[20px]">
            {playing ? 'pause' : 'play_arrow'}
          </span>
        </button>

        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--text-secondary)', minWidth: 38 }}>
            {formatTime(currentTime)}
          </span>
          <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>/</span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', color: 'var(--text-muted)' }}>
            {formatTime(audioDuration)}
          </span>
        </div>

        {/* Playback speed selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <select
            id="playback-speed-select"
            aria-label="Playback speed"
            value={playbackRate}
            onChange={(e) => setPlaybackRate(parseFloat(e.target.value))}
            className="btn-ghost"
            style={{
              padding: '4px 8px',
              fontSize: '12px',
              fontWeight: 600,
              fontFamily: 'var(--font-mono)',
              background: 'var(--bg-glass)',
              color: 'var(--accent-light)',
              borderRadius: 'var(--r-sm)',
              cursor: 'pointer',
            }}
          >
            <option value="0.5">0.5x</option>
            <option value="0.75">0.75x</option>
            <option value="1">1.0x</option>
            <option value="1.25">1.25x</option>
            <option value="1.5">1.5x</option>
            <option value="2">2.0x</option>
          </select>
        </div>

        {/* Legend */}
        <div style={{ display: 'flex', gap: '12px', fontSize: '11px', color: 'var(--text-muted)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--filler-color)', display: 'inline-block' }} />
            Fillers
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 12, height: 6, borderRadius: 2, background: 'rgba(245,158,11,0.5)', display: 'inline-block' }} />
            Dead air
          </span>
        </div>
      </div>
    </div>
  )
}
