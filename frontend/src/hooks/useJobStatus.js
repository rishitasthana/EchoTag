import { useState, useEffect, useRef, useCallback } from 'react'
import { getStatus, getResults } from '../api/client'
import { DEMO_SESSIONS } from '../data/demoData'

const POLL_INTERVAL_MS = 2000
const TERMINAL_STATUSES = new Set(['done', 'failed'])

/**
 * Polls /status/{jobId} every 2 seconds until the job reaches a terminal state.
 * On 'done', automatically fetches the full results.
 * For 'demo-*' IDs, immediately provides the curated demo session.
 *
 * Returns { status, error, results, isLoading }
 */
export function useJobStatus(jobId) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [results, setResults] = useState(null)
  const [isLoading, setIsLoading] = useState(!!jobId)
  const intervalRef = useRef(null)

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  const poll = useCallback(async () => {
    if (!jobId) return

    // ── Check if this is a curated demo session ─────────────────
    if (DEMO_SESSIONS[jobId]) {
      const demo = DEMO_SESSIONS[jobId]
      setStatus(demo.status)
      setError(null)
      setResults(demo)
      setIsLoading(false)
      stopPolling()
      return
    }

    try {
      const data = await getStatus(jobId)
      setStatus(data.status)
      setError(data.error || null)

      if (TERMINAL_STATUSES.has(data.status)) {
        stopPolling()
        if (data.status === 'done') {
          setIsLoading(true)
          try {
            const fullResults = await getResults(jobId)
            setResults(fullResults)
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
      // If backend 404s, fallback gracefully if demo matches or set error
      if (DEMO_SESSIONS['demo-1'] && jobId?.startsWith('demo')) {
        setResults(DEMO_SESSIONS['demo-1'])
        setStatus('done')
      } else {
        setError('Session not found or server offline')
      }
      setIsLoading(false)
      stopPolling()
    }
  }, [jobId, stopPolling])

  useEffect(() => {
    if (!jobId) return
    setIsLoading(true)
    poll()
    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS)
    return () => stopPolling()
  }, [jobId, poll, stopPolling])

  return { status, error, results, isLoading }
}
