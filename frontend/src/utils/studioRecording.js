const LAST_OPENED_KEY = 'echotag_last_recording'

/** Remember the recording that is open, so the Studio button can return to it. */
export function rememberRecording(jobId) {
  try {
    localStorage.setItem(LAST_OPENED_KEY, jobId)
  } catch {
    // Storage is blocked or full: Studio opens the newest recording instead
  }
}

export function lastOpenedRecording() {
  try {
    return localStorage.getItem(LAST_OPENED_KEY)
  } catch {
    return null
  }
}

/**
 * The recording the Studio button opens: the preferred one while it still exists and hasn't failed,
 * otherwise the newest finished one, otherwise the newest one still processing. `jobs` is newest first.
 */
export function pickStudioRecording(jobs, preferredId) {
  const usable = jobs.filter((job) => job.status !== 'failed')
  const pick =
    usable.find((job) => job.job_id === preferredId) || usable.find((job) => job.status === 'done') || usable[0]
  return pick ? pick.job_id : null
}
