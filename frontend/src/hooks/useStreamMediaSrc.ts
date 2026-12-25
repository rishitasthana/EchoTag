import { useState, useEffect, useRef, useCallback, type RefObject } from 'react'
import { getAccessToken, getSharedAudioUrl, getStreamMediaUrl } from '../api/client'

interface PendingRestore {
  time: number
  wasPlaying: boolean
  playbackRate: number
}

export interface UseStreamMediaSrcOptions {
  jobId: string | null | undefined
  isShared?: boolean
  shareToken?: string | null
  mediaRef: RefObject<HTMLMediaElement | null>
  enabled?: boolean
}

export interface UseStreamMediaSrcReturn {
  mediaSrc: string | null
  refreshMediaSrc: (resumeAt?: number, resumePlay?: boolean) => Promise<void>
}

/**
 * Manages a short-lived `stream_token` media URL for `<audio>` / `<video>` elements:
 *  - Uses `share_token` directly for public shared links (`isShared`).
 *  - Proactively refreshes the stream token at 75% of `expiresInS`.
 *  - Automatically re-mints on HTMLMediaElement `error`, restores `currentTime` + `playbackRate`,
 *    and continues playback if it was active.
 */
export function useStreamMediaSrc({
  jobId,
  isShared = false,
  shareToken = null,
  mediaRef,
  enabled = true,
}: UseStreamMediaSrcOptions): UseStreamMediaSrcReturn {
  const [mediaSrc, setMediaSrc] = useState<string | null>(null)
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRestoreRef = useRef<PendingRestore | null>(null)
  const errorRetriesRef = useRef<{ count: number; windowStart: number }>({ count: 0, windowStart: 0 })
  const unmountedRef = useRef(false)
  const refreshFnRef = useRef<((resumeAt?: number, resumePlay?: boolean) => Promise<void>) | null>(null)

  const clearTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = null
    }
  }, [])

  const mintAndSchedule = useCallback(
    async (targetJobId: string, captureCurrent = false, overrideTime?: number, overridePlay?: boolean) => {
      if (!getAccessToken()) return
      const el = mediaRef.current
      if (captureCurrent && el) {
        pendingRestoreRef.current = {
          time: typeof overrideTime === 'number' && isFinite(overrideTime) ? overrideTime : el.currentTime || 0,
          wasPlaying: typeof overridePlay === 'boolean' ? overridePlay : !el.paused && !el.ended,
          playbackRate: el.playbackRate || 1.0,
        }
      }

      try {
        const { url, expiresInS } = await getStreamMediaUrl(targetJobId)
        if (unmountedRef.current) return
        setMediaSrc(url)

        clearTimer()
        const delayMs = Math.max(1000, Math.floor((expiresInS || 300) * 750))
        refreshTimerRef.current = setTimeout(() => {
          void mintAndSchedule(targetJobId, true)
        }, delayMs)
      } catch (err) {
        console.warn('[useStreamMediaSrc] Failed to mint media stream token:', err)
      }
    },
    [mediaRef, clearTimer]
  )

  const refreshMediaSrc = useCallback(
    async (resumeAt?: number, resumePlay?: boolean) => {
      if (!enabled || !jobId || isShared) return
      await mintAndSchedule(jobId, true, resumeAt, resumePlay)
    },
    [enabled, jobId, isShared, mintAndSchedule]
  )

  refreshFnRef.current = refreshMediaSrc

  useEffect(() => {
    unmountedRef.current = false
    clearTimer()
    pendingRestoreRef.current = null
    errorRetriesRef.current = { count: 0, windowStart: 0 }

    if (!enabled) {
      setMediaSrc(null)
      return
    }
    if (isShared && shareToken) {
      setMediaSrc(getSharedAudioUrl(shareToken))
      return
    }
    if (!jobId) {
      setMediaSrc(null)
      return
    }
    void mintAndSchedule(jobId, false)

    return () => {
      unmountedRef.current = true
      clearTimer()
    }
  }, [jobId, isShared, shareToken, enabled, mintAndSchedule, clearTimer])

  // Attach native loadedmetadata & error recovery handlers directly onto mediaRef.current
  useEffect(() => {
    const el = mediaRef.current
    if (!el) return

    const onLoadedMetadata = () => {
      const pending = pendingRestoreRef.current
      if (!pending) return
      pendingRestoreRef.current = null
      if (isFinite(pending.time) && pending.time > 0) {
        el.currentTime = pending.time
      }
      el.playbackRate = pending.playbackRate
      if (pending.wasPlaying) {
        el.play().catch(() => {})
      }
    }

    const onMediaError = () => {
      if (isShared || !enabled || !jobId) return
      const now = Date.now()
      if (now - errorRetriesRef.current.windowStart > 15000) {
        errorRetriesRef.current = { count: 0, windowStart: now }
      }
      if (errorRetriesRef.current.count >= 3) return
      errorRetriesRef.current.count += 1
      const savedTime = el.currentTime || 0
      const wasPlaying = !el.paused && !el.ended
      void refreshFnRef.current?.(savedTime, wasPlaying)
    }

    el.addEventListener('loadedmetadata', onLoadedMetadata)
    el.addEventListener('error', onMediaError)
    return () => {
      el.removeEventListener('loadedmetadata', onLoadedMetadata)
      el.removeEventListener('error', onMediaError)
    }
  }, [mediaRef, mediaSrc, jobId, isShared, enabled])

  return { mediaSrc, refreshMediaSrc }
}
