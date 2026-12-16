import { useState, useRef, useCallback, useEffect, type ReactNode } from 'react'
import { getResults, getStreamMediaUrl } from '../api/client'
import { PlayerContext, type TrackMeta } from './PlayerContextInstance'

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [currentJobId, setCurrentJobId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const [currentTime, setCurrentTime] = useState<number>(0)
  const [duration, setDuration] = useState<number>(0)
  const [playbackRate, setPlaybackRate] = useState<number>(1.0)
  const [volume, setVolume] = useState<number>(1.0)
  const [isMuted, setIsMuted] = useState<boolean>(false)
  const [trackMeta, setTrackMeta] = useState<TrackMeta | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const streamRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRestoreRef = useRef<{ time: number; wasPlaying: boolean; rate: number } | null>(null)
  const streamErrorRetriesRef = useRef<{ count: number; windowStart: number }>({ count: 0, windowStart: 0 })

  const clearStreamTimer = useCallback(() => {
    if (streamRefreshTimerRef.current) {
      clearTimeout(streamRefreshTimerRef.current)
      streamRefreshTimerRef.current = null
    }
  }, [])

  useEffect(() => () => clearStreamTimer(), [clearStreamTimer])

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg)
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current)
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null)
    }, 2800)
  }, [])

  const applyFreshMediaToken = useCallback(
    async (jobId: string, preservePosition: boolean) => {
      const el = audioRef.current
      if (preservePosition && el) {
        pendingRestoreRef.current = {
          time: el.currentTime || 0,
          wasPlaying: !el.paused && !el.ended,
          rate: el.playbackRate || playbackRate,
        }
      }
      const { url, expiresInS } = await getStreamMediaUrl(jobId)
      if (!audioRef.current) return
      audioRef.current.src = url
      audioRef.current.playbackRate = playbackRate
      audioRef.current.volume = isMuted ? 0 : volume
      if (!preservePosition) {
        audioRef.current
          .play()
          .then(() => setIsPlaying(true))
          .catch((err) => {
            console.warn('[PlayerContext] Autoplay blocked or stream pending:', err)
            setIsPlaying(false)
          })
      }
      clearStreamTimer()
      const delayMs = Math.max(1000, Math.floor((expiresInS || 300) * 750))
      streamRefreshTimerRef.current = setTimeout(() => {
        void applyFreshMediaToken(jobId, true)
      }, delayMs)
    },
    [playbackRate, volume, isMuted, clearStreamTimer]
  )

  const loadTrack = useCallback(
    async (jobId: string, fallbackMeta: TrackMeta = {}) => {
      try {
        clearStreamTimer()
        pendingRestoreRef.current = null
        streamErrorRetriesRef.current = { count: 0, windowStart: 0 }
        setCurrentJobId(jobId)
        setCurrentTime(0)

        let meta: TrackMeta = { ...fallbackMeta }
        try {
          const fullJob = await getResults(jobId)
          if (fullJob) {
            meta = {
              title:
                fullJob.title ||
                (fullJob.filename ? fullJob.filename.replace(/\.[^/.]+$/, '') : 'Recording'),
              filename: fullJob.filename,
              chapters: fullJob.chapters || [],
              transcript: fullJob.transcript || [],
              cover_art: fullJob.cover_art,
              ...meta,
            }
          }
        } catch {
          // Results not yet available
        }
        setTrackMeta(meta)
        await applyFreshMediaToken(jobId, false)
      } catch (err) {
        console.error('[PlayerContext] Failed to load track:', err)
        showToast('Error loading media stream')
      }
    },
    [applyFreshMediaToken, clearStreamTimer, showToast]
  )

  const togglePlay = useCallback(() => {
    if (!currentJobId || !audioRef.current) return
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false))
    }
  }, [currentJobId, isPlaying])

  const seek = useCallback((time: number) => {
    setCurrentTime(time)
    if (audioRef.current && isFinite(time)) {
      audioRef.current.currentTime = time
    }
  }, [])

  const setRate = useCallback((rate: number) => {
    setPlaybackRate(rate)
    if (audioRef.current) {
      audioRef.current.playbackRate = rate
    }
  }, [])

  const handleVolumeChange = useCallback((newVol: number) => {
    setVolume(newVol)
    setIsMuted(newVol === 0)
    if (audioRef.current) {
      audioRef.current.volume = newVol
    }
  }, [])

  const toggleMute = useCallback(() => {
    if (isMuted) {
      setIsMuted(false)
      if (audioRef.current) audioRef.current.volume = volume || 1.0
    } else {
      setIsMuted(true)
      if (audioRef.current) audioRef.current.volume = 0
    }
  }, [isMuted, volume])

  return (
    <PlayerContext.Provider
      value={{
        currentJobId,
        isPlaying,
        currentTime,
        duration,
        playbackRate,
        volume,
        isMuted,
        trackMeta,
        toastMessage,
        loadTrack,
        togglePlay,
        seek,
        setPlaybackRate: setRate,
        setVolume: handleVolumeChange,
        toggleMute,
        showToast,
      }}
    >
      {children}
      {/* Hidden global audio element */}
      <audio
        ref={audioRef}
        onTimeUpdate={() => {
          if (audioRef.current) {
            setCurrentTime(audioRef.current.currentTime)
          }
        }}
        onLoadedMetadata={() => {
          const el = audioRef.current
          if (!el) return
          setDuration(el.duration)
          const pending = pendingRestoreRef.current
          if (pending) {
            pendingRestoreRef.current = null
            if (isFinite(pending.time) && pending.time > 0) {
              el.currentTime = pending.time
            }
            el.playbackRate = pending.rate
            if (pending.wasPlaying) {
              el.play()
                .then(() => setIsPlaying(true))
                .catch(() => setIsPlaying(false))
            }
          }
        }}
        onError={() => {
          if (!currentJobId) return
          const now = Date.now()
          if (now - streamErrorRetriesRef.current.windowStart > 15000) {
            streamErrorRetriesRef.current = { count: 0, windowStart: now }
          }
          if (streamErrorRetriesRef.current.count >= 3) return
          streamErrorRetriesRef.current.count += 1
          void applyFreshMediaToken(currentJobId, true)
        }}
        onEnded={() => setIsPlaying(false)}
      />
    </PlayerContext.Provider>
  )
}
