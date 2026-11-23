import React, { useState, useRef, useCallback, useEffect } from 'react'
import { getAudioUrl, getResults } from '../api/client'
import { DEMO_SESSIONS } from '../data/demoData'
import { PlayerContext } from './PlayerContextInstance'

export function PlayerProvider({ children }) {
  const [currentJobId, setCurrentJobId] = useState(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1.0)
  const [volume, setVolume] = useState(1.0)
  const [isMuted, setIsMuted] = useState(false)
  const [trackMeta, setTrackMeta] = useState(null)
  const [toastMessage, setToastMessage] = useState(null)

  const audioRef = useRef(null)
  const toastTimeoutRef = useRef(null)
  const synthTimerRef = useRef(null)
  const isDemoRef = useRef(false)

  const showToast = useCallback((msg) => {
    setToastMessage(msg)
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current)
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null)
    }, 2800)
  }, [])

  // ── Synthetic playback timer for demo tracks ───────────────
  useEffect(() => {
    if (isDemoRef.current && isPlaying) {
      synthTimerRef.current = setInterval(() => {
        setCurrentTime((prev) => {
          setDuration((d) => {
            const maxD = d || 3252
            if (prev >= maxD) {
              setIsPlaying(false)
              return maxD
            }
            return maxD
          })
          return prev + 1 * playbackRate
        })
      }, 1000)
    } else {
      if (synthTimerRef.current) clearInterval(synthTimerRef.current)
    }
    return () => {
      if (synthTimerRef.current) clearInterval(synthTimerRef.current)
    }
  }, [isPlaying, playbackRate])

  const loadTrack = useCallback(async (jobId, fallbackMeta = {}) => {
    try {
      setCurrentJobId(jobId)
      setCurrentTime(0)

      // ── Handle Curated Demo Track ───────────────────────────
      if (DEMO_SESSIONS[jobId]) {
        isDemoRef.current = true
        const demo = DEMO_SESSIONS[jobId]
        setTrackMeta({ ...demo, ...fallbackMeta })
        setDuration(demo.duration || 3252)
        setIsPlaying(true)
        showToast(`Loaded: ${demo.title}`)
        return
      }

      // ── Handle Real Backend Upload Track ────────────────────
      isDemoRef.current = false
      let meta = { ...fallbackMeta }
      try {
        const fullJob = await getResults(jobId)
        if (fullJob) {
          meta = {
            title: fullJob.filename ? fullJob.filename.replace(/\.[^/.]+$/, '') : 'Audio Recording',
            filename: fullJob.filename,
            chapters: fullJob.chapters || [],
            transcript: fullJob.transcript || [],
            ...meta,
          }
        }
      } catch {
        // Results not yet available
      }
      setTrackMeta(meta)

      if (audioRef.current) {
        audioRef.current.src = getAudioUrl(jobId)
        audioRef.current.playbackRate = playbackRate
        audioRef.current.volume = volume
        audioRef.current.play()
          .then(() => setIsPlaying(true))
          .catch((err) => {
            console.warn('[PlayerContext] Autoplay blocked or stream pending:', err)
            setIsPlaying(false)
          })
      }
    } catch (err) {
      console.error('[PlayerContext] Failed to load track:', err)
      showToast('Error loading audio stream')
    }
  }, [playbackRate, volume, showToast])

  const togglePlay = useCallback(() => {
    if (!currentJobId) return

    if (isDemoRef.current) {
      setIsPlaying((prev) => !prev)
      return
    }

    if (!audioRef.current) return
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      audioRef.current.play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false))
    }
  }, [currentJobId, isPlaying])

  const seek = useCallback((time) => {
    setCurrentTime(time)
    if (!isDemoRef.current && audioRef.current && isFinite(time)) {
      audioRef.current.currentTime = time
    }
  }, [])

  const setRate = useCallback((rate) => {
    setPlaybackRate(rate)
    if (audioRef.current) {
      audioRef.current.playbackRate = rate
    }
  }, [])

  const handleVolumeChange = useCallback((newVol) => {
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
          if (!isDemoRef.current && audioRef.current) {
            setCurrentTime(audioRef.current.currentTime)
          }
        }}
        onLoadedMetadata={() => {
          if (!isDemoRef.current && audioRef.current) {
            setDuration(audioRef.current.duration)
          }
        }}
        onEnded={() => setIsPlaying(false)}
      />
    </PlayerContext.Provider>
  )
}
