import { useState, useEffect, useRef, useCallback } from 'react'
import { getStatus, getResults } from '../api/client'
import { cacheOfflineRecording, getOfflineRecording } from '../utils/offlineCache'

const POLL_INTERVAL_MS = 2000
const TERMINAL_STATUSES = new Set(['done', 'failed'])

/**
 * Polls /status/{jobId} every 2 seconds until the job reaches a terminal state.
 * Caches finished transcripts/chapters/notes locally for read-only offline viewing.
 *
 * Returns { status, error, results, isLoading, isOfflineFallback, reloadResults }
 */
export function useJobStatus(jobId) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [results, setResults] = useState(null)
  const [isLoading, setIsLoading] = useState(!!jobId)
  const [isOfflineFallback, setIsOfflineFallback] = useState(false)
  const intervalRef = useRef(null)

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  const poll = useCallback(async () => {
    if (!jobId) return

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const cached = getOfflineRecording(jobId)
      if (cached) {
        setStatus('done')
        setError(null)
        setResults(cached)
        setIsOfflineFallback(true)
        setIsLoading(false)
        stopPolling()
        return
      }
    }

    try {
      const data = await getStatus(jobId)
      setStatus(data.status)
      setError(data.error || null)
      setIsOfflineFallback(false)

      if (TERMINAL_STATUSES.has(data.status)) {
        stopPolling()
        if (data.status === 'done') {
          setIsLoading(true)
          try {
            const fullResults = await getResults(jobId)
            setResults(fullResults)
            cacheOfflineRecording(fullResults)
          } finally {
            setIsLoading(false)
          }
        } else {
          setIsLoading(false)
        }
      } else {
        setIsLoading(false)
      }
    } catch (err) {
      console.error('[useJobStatus] poll error:', err)
      const cached = getOfflineRecording(jobId)
      if (cached) {
        setStatus('done')
        setError(null)
        setResults(cached)
        setIsOfflineFallback(true)
        setIsLoading(false)
        stopPolling()
        return
      }
      setError('Recording not found or server offline')
      setIsLoading(false)
      stopPolling()
    }
  }, [jobId, stopPolling])

  const reloadResults = useCallback(async () => {
    if (!jobId) return
    try {
      const fullResults = await getResults(jobId)
      setResults(fullResults)
      setIsOfflineFallback(false)
      cacheOfflineRecording(fullResults)
    } catch (err) {
      console.error('[useJobStatus] reload error:', err)
    }
  }, [jobId])

  useEffect(() => {
    if (!jobId) return
    setIsLoading(true)
    poll()
    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS)
    return () => stopPolling()
  }, [jobId, poll, stopPolling])

  return { status, error, results, isLoading, isOfflineFallback, reloadResults }
}
