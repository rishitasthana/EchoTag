import React, { useEffect, useState } from 'react'
import { detectSpeakers, getSpeakerDetection } from '../api/client'
import { errorMessage } from '../utils/errors'
import { BUTTON, FIELD } from '../utils/ui'

const POLL_MS = 1500

/** Labels who said what by comparing voices, and follows the work until it is finished. */
export default function RecogniseSpeakers({ jobId, initial, hasNames, onDone }) {
  const [detection, setDetection] = useState(initial || { status: 'idle' })
  const [speakers, setSpeakers] = useState('')
  const [error, setError] = useState(null)
  const isRunning = detection.status === 'running'

  useEffect(() => {
    if (!isRunning) return undefined
    let current = true
    const timer = setInterval(async () => {
      try {
        const next = await getSpeakerDetection(jobId)
        if (!current) return
        setDetection(next)
        if (next.status === 'done') onDone()
      } catch {
        // The server may be busy or restarting: the next check tries again
      }
    }, POLL_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [isRunning, jobId, onDone])

  async function start() {
    if (hasNames && !window.confirm('Recognise the speakers again? Names you gave to speakers are replaced.')) return
    setError(null)
    try {
      await detectSpeakers(jobId, speakers ? Number(speakers) : null)
      setDetection({ status: 'running', progress: 0 })
    } catch (err) {
      setError(errorMessage(err, 'The speakers could not be recognised. Check that the server is running.'))
    }
  }

  const problem = error || (detection.status === 'failed' && (detection.error || 'The speakers could not be recognised.'))
  return (
    <div className="p-3 rounded-xl bg-surface-container border border-outline-variant/30 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-on-surface-variant max-w-md">
          {isRunning ? 'Comparing the voices. You can leave this page.' : 'Work out who said what by comparing the voices.'}
        </span>
        {isRunning ? (
          <span role="status" className="flex items-center gap-2 text-sm text-on-surface">
            <span className="spinner w-4 h-4" />
            {Math.round((detection.progress || 0) * 100)}%
          </span>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <select aria-label="Number of speakers" value={speakers} onChange={(e) => setSpeakers(e.target.value)} className={FIELD}>
              <option value="">Find the number of speakers</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>{n === 1 ? '1 speaker' : `${n} speakers`}</option>
              ))}
            </select>
            <button type="button" onClick={() => void start()} className={BUTTON.quiet}>Recognise speakers</button>
          </span>
        )}
      </div>
      {problem && !isRunning && <p role="alert" className="text-xs text-error">{problem}</p>}
    </div>
  )
}
