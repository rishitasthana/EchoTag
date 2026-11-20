import React, { useState, useRef, useCallback } from 'react'
import { getAudioUrl, getResults } from '../api/client'
import { PlayerContext } from './PlayerContextInstance'

export function PlayerProvider({ children }) {
  const [currentJobId, setCurrentJobId] = useState(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1.0)
  const [volume, setVolume] = useState(1.0)
  const [trackMeta, setTrackMeta] = useState(null)
  const [toastMessage, setToastMessage] = useState(null)
  const audioRef = useRef(null)
  const toastTimeoutRef = useRef(null)

  const showToast = useCallback((msg) => {
    setToastMessage(msg)
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current)
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage(null)
    }, 2500)
  }, [])

  const loadTrack = useCallback(async (jobId, fallbackMeta = {}) => {
    try {
      setCurrentJobId(jobId)
      // Attempt to fetch full job metadata if available
      let meta = { ...fallbackMeta }
      try {
        const fullJob = await getResults(jobId)
        if (fullJob) {
          meta = {
            title: fullJob.filename || 'Audio Recording',
            filename: fullJob.filename,
            chapters: fullJob.chapters || [],
            transcript: fullJob.transcript || [],
            ...meta,
          }
        }
      } catch {
        // Fallback meta used if results not ready
      }
      setTrackMeta(meta)

      if (audioRef.current) {
        audioRef.current.src = getAudioUrl(jobId)
        audioRef.current.playbackRate = playbackRate
        audioRef.current.volume = volume
        audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false))
      }
    } catch (err) {
      console.error('[PlayerContext] Failed to load track:', err)
      showToast('Error loading audio stream')
    }
  }, [playbackRate, volume, showToast])

  const togglePlay = useCallback(() => {
    if (!audioRef.current || !currentJobId) return
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      audioRef.current.play().then(() => setIsPlaying(true)).catch((e) => console.error(e))
    }
  }, [isPlaying, currentJobId])

  const seek = useCallback((time) => {
    if (!audioRef.current) return
    const clamped = Math.max(0, Math.min(time, duration || Infinity))
    audioRef.current.currentTime = clamped
    setCurrentTime(clamped)
  }, [duration])

  const skip = useCallback((seconds) => {
    if (!audioRef.current) return
    seek(audioRef.current.currentTime + seconds)
  }, [seek])

  const changeRate = useCallback((rate) => {
    setPlaybackRate(rate)
    if (audioRef.current) {
      audioRef.current.playbackRate = rate
    }
    showToast(`Speed: ${rate}x`)
  }, [showToast])

  const changeVolume = useCallback((val) => {
    const v = Math.max(0, Math.min(1, val))
    setVolume(v)
    if (audioRef.current) {
      audioRef.current.volume = v
    }
  }, [])

  return (
    <PlayerContext.Provider
      value={{
        currentJobId,
        isPlaying,
        currentTime,
        duration,
        playbackRate,
        volume,
        trackMeta,
        audioRef,
        loadTrack,
        togglePlay,
        seek,
        skip,
        changeRate,
        changeVolume,
        showToast,
        setTrackMeta,
      }}
    >
      <audio
        ref={audioRef}
        onTimeUpdate={() => audioRef.current && setCurrentTime(audioRef.current.currentTime)}
        onLoadedMetadata={() => audioRef.current && setDuration(audioRef.current.duration)}
        onEnded={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />
      {children}
      {/* Toast Notification */}
      <div
        className={`fixed top-20 inset-x-4 z-50 pointer-events-none flex justify-center transition-all duration-300 transform ${
          toastMessage ? 'translate-y-0 opacity-100' : '-translate-y-16 opacity-0'
        }`}
      >
        <div className="px-4 py-2 rounded-full bg-surface-container-highest/95 backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.8)] border border-outline-variant/30 flex items-center gap-2">
          <span className="material-symbols-outlined text-secondary text-[18px]">check_circle</span>
          <span className="font-label-md text-sm text-on-surface font-medium">{toastMessage}</span>
        </div>
      </div>
    </PlayerContext.Provider>
  )
}
