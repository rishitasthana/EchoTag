import { useState, useEffect, useRef, useCallback } from 'react'
import { getStatus, getResults } from '../api/client'

const POLL_INTERVAL_MS = 2000
const TERMINAL_STATUSES = new Set(['done', 'failed'])

/**
 * Polls /status/{jobId} every 2 seconds until the job reaches a terminal state.
 * On 'done', automatically fetches the full results.
 *
 * Returns { status, error, results, isLoading }
 */
export function useJobStatus(jobId) {
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [results, setResults] = useState(null)
  // Start as true when we have a jobId so PlayerPage shows spinner until first poll completes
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
          // failed — clear loading
          setIsLoading(false)
        }
      } else {
        // Still processing — clear the initial loading spinner (StatusPoller handles display)
        setIsLoading(false)
      }
    } catch (err) {
      console.error('[useJobStatus] poll error:', err)
      setIsLoading(false)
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
