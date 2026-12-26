import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { ErrorNote, Loading, PageHeading, SignInPrompt } from '../components/PageParts'
import { getMonitoring } from '../api/client'
import { useAuth } from '../context/useAuth'
import { errorMessage } from '../utils/errors'
import { FIELD } from '../utils/ui'
import { formatRelativeTime } from '../utils/formatters'

const REFRESH_MS = 15000
// Checked for colour blindness and contrast on the card colour.
const DONE = '#9b6bef'
const FAILED = '#e8663c'

const STAGES = {
  initialization: 'Starting',
  normalization: 'Preparing the audio',
  transcription: 'Transcribing',
  speaker_tagging: 'Recognising speakers',
  segmentation: 'Finding chapters',
  summarization: 'Summarising',
  audio_analysis: 'Finding pauses and fillers',
  highlight_generation: 'Making the highlight clip',
  lens_generation: 'Notes and thumbnails',
  persistence: 'Saving',
  interrupted: 'Interrupted',
}
const STATUSES = { queued: 'Waiting', processing: 'Processing', transcribing: 'Transcribing', segmenting: 'Finding chapters', summarizing: 'Summarising' }
const CHECKS = {
  ok: { icon: 'check_circle', label: 'OK', className: 'text-secondary' },
  warning: { icon: 'warning', label: 'Warning', className: 'text-amber-300' },
  down: { icon: 'error', label: 'Down', className: 'text-error' },
  off: { icon: 'do_not_disturb_on', label: 'Not used', className: 'text-on-surface-variant' },
}

function formatSeconds(seconds) {
  if (seconds === null || seconds === undefined) return '–'
  if (seconds < 1) return '<1 s'
  if (seconds < 60) return `${Math.round(seconds)} s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ${Math.round(seconds % 60)} s`
  const hours = Math.floor(minutes / 60)
  return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} days`
}

const formatGb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`
const formatMs = (ms) => (ms === null || ms === undefined ? '–' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)
const formatDay = (date, options) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, options)

function Panel({ title, children }) {
  return (
    <section className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-4 min-w-0">
      <h2 className="font-headline-sm font-bold text-on-surface">{title}</h2>
      {children}
    </section>
  )
}

function Tile({ label, value, note }) {
  return (
    <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-1 min-w-0">
      <span className="text-xs text-on-surface-variant">{label}</span>
      <span className="text-2xl font-semibold text-on-surface">{value}</span>
      {note && <span className="text-xs text-on-surface-variant">{note}</span>}
    </div>
  )
}

function DailyChart({ days }) {
  const [active, setActive] = useState(null)
  const highest = Math.max(...days.map((d) => d.done + d.failed))
  // An even top value, so that the middle line is a whole number too.
  const top = Math.max(2, Math.ceil(highest / 2) * 2)
  const isWeek = days.length <= 7
  const labelEvery = isWeek ? 1 : Math.ceil(days.length / 5)
  const shown = active === null ? null : days[active]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-on-surface-variant min-h-[20px]">
        <span className="flex items-center gap-4">
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: DONE }} />Finished</span>
          <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: FAILED }} />Failed</span>
        </span>
        <span aria-live="polite">
          {shown && `${formatDay(shown.date, { weekday: 'short', day: 'numeric', month: 'short' })}: ${shown.done} finished, ${shown.failed} failed`}
        </span>
      </div>
      <div className="flex gap-2">
        <div aria-hidden="true" className="flex flex-col justify-between h-40 leading-4 text-[11px] text-on-surface-variant text-right w-5 -my-2">
          <span>{top}</span><span>{top / 2}</span><span>0</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="relative h-36">
            {[0, 50, 100].map((y) => (
              <div key={y} className="absolute inset-x-0 h-px bg-outline-variant/40" style={{ top: `${y}%` }} />
            ))}
            <div className="absolute inset-0 flex">
              {days.map((day, i) => (
                <button
                  key={day.date}
                  type="button"
                  aria-label={`${formatDay(day.date, { day: 'numeric', month: 'long' })}: ${day.done} finished, ${day.failed} failed`}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="flex-1 min-w-0 h-full px-px flex flex-col items-center justify-end gap-0.5 hover:bg-on-surface/5 focus-visible:bg-on-surface/10 outline-none"
                >
                  {day.failed > 0 && <span className="w-full max-w-[24px] rounded-t" style={{ height: `${(day.failed / top) * 100}%`, background: FAILED }} />}
                  {day.done > 0 && <span className={`w-full max-w-[24px] ${day.failed ? '' : 'rounded-t'}`} style={{ height: `${(day.done / top) * 100}%`, background: DONE }} />}
                </button>
              ))}
            </div>
          </div>
          <div aria-hidden="true" className="flex mt-1.5 text-[11px] text-on-surface-variant">
            {days.map((day, i) => (
              <span key={day.date} className="flex-1 min-w-0 flex justify-center whitespace-nowrap">
                {(days.length - 1 - i) % labelEvery === 0 && formatDay(day.date, isWeek ? { weekday: 'short' } : { day: 'numeric', month: 'short' })}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function Stages({ stages }) {
  const sorted = [...stages].sort((a, b) => b.share - a.share)
  return (
    <table className="w-full text-sm">
      <thead className="text-xs text-on-surface-variant text-left">
        <tr>
          <th className="font-normal pb-2">Step</th>
          <th className="font-normal pb-2 w-1/3">Share of the time</th>
          <th className="font-normal pb-2 text-right">Typical time</th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((s) => (
          <tr key={s.stage} className="border-t border-outline-variant/20">
            <td className="py-2 pr-3 text-on-surface">{STAGES[s.stage] || s.stage}</td>
            <td className="py-2 pr-3">
              <span className="flex items-center gap-2 text-xs text-on-surface-variant">
                <span className="flex-1"><span className="block h-2 rounded-r" style={{ width: `${s.share * 100}%`, minWidth: 2, background: DONE }} /></span>
                <span className="w-9 text-right tabular-nums">{s.share > 0 && s.share < 0.01 ? '<1%' : `${Math.round(s.share * 100)}%`}</span>
              </span>
            </td>
            <td className="py-2 text-right text-on-surface whitespace-nowrap">{formatSeconds(s.median_seconds)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ServerHealth({ server }) {
  const { requests } = server
  return (
    <Panel title="Server">
      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {server.checks.map((check) => {
          const look = CHECKS[check.status]
          return (
            <li key={check.name} className="flex items-start gap-2.5">
              <span aria-hidden="true" className={`material-symbols-outlined text-[20px] ${look.className}`}>{look.icon}</span>
              <span className="flex flex-col min-w-0">
                <span className="text-sm font-bold text-on-surface">{check.name}: {look.label}</span>
                <span className="text-xs text-on-surface-variant">{check.detail}</span>
              </span>
            </li>
          )
        })}
      </ul>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm border-t border-outline-variant/20 pt-4">
        {[
          ['Running for', formatSeconds(server.uptime_seconds)],
          ['Processor', server.cpu_percent === null ? 'Not measured' : `${Math.round(server.cpu_percent)}%`],
          ['EchoTag memory', server.process_memory === null ? 'Not measured' : formatGb(server.process_memory)],
          ['Requests, last hour', requests.count.toLocaleString()],
          ['Server errors', requests.server_errors.toLocaleString()],
          ['Typical response', formatMs(requests.median_ms)],
          ['95% faster than', formatMs(requests.p95_ms)],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-on-surface-variant">{label}</dt>
            <dd className="text-on-surface font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {requests.slowest.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-on-surface-variant">Slowest requests</summary>
          <ul className="mt-2 flex flex-col gap-1">
            {requests.slowest.map((r) => (
              <li key={r.route} className="flex justify-between gap-3 font-mono text-xs text-on-surface">
                <span className="break-all">{r.route}</span>
                <span className="whitespace-nowrap">{formatMs(r.p95_ms)} · {r.count}×</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Panel>
  )
}

export default function MonitoringPage() {
  const { isAuthenticated } = useAuth()
  const [days, setDays] = useState(7)
  const [scope, setScope] = useState('mine')
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async (isCurrent = () => true) => {
    try {
      const next = await getMonitoring(days, scope)
      if (!isCurrent()) return
      setData(next)
      setError(null)
    } catch (err) {
      if (isCurrent()) setError(errorMessage(err, 'The figures could not be loaded. Check that the server is running.'))
    }
  }, [days, scope])

  useEffect(() => {
    if (!isAuthenticated) return undefined
    let current = true
    const isCurrent = () => current
    void load(isCurrent)
    const timer = setInterval(() => {
      if (!document.hidden) void load(isCurrent)
    }, REFRESH_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [isAuthenticated, load])

  const totals = data?.totals
  return (
    <AppLayout subtitle="Monitoring">
      <div className="flex flex-col w-full px-4 sm:px-6 pt-4 pb-36 gap-5">
        <PageHeading
          icon="monitor_heart"
          eyebrow="Monitoring"
          title="Processing and server health"
          actions={isAuthenticated && (
            <>
              {data?.is_admin && (
                <select aria-label="Whose recordings" value={scope} onChange={(e) => setScope(e.target.value)} className={FIELD}>
                  <option value="mine">My recordings</option>
                  <option value="all">All users</option>
                </select>
              )}
              <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className={FIELD}>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>
            </>
          )}
        />
        {!isAuthenticated && <SignInPrompt>Sign in to see how your recordings were processed.</SignInPrompt>}
        {error && <ErrorNote onRetry={() => void load()}>{error}</ErrorNote>}
        {isAuthenticated && !data && !error && <Loading>Loading the figures</Loading>}
        {data && (
          <>
            {totals.runs === 0 ? (
              <p className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 text-sm text-on-surface-variant">
                No recordings were processed in this period. Times are measured from the first recording you add after this page was introduced.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <Tile label="Recordings processed" value={totals.done} note={totals.running > 0 ? `${totals.running} running now` : null} />
                  <Tile
                    label="Succeeded"
                    value={totals.success_rate === null ? '–' : `${Math.round(totals.success_rate * 100)}%`}
                    note={totals.failed === 1 ? '1 failure' : `${totals.failed} failures`}
                  />
                  <Tile label="Typical processing time" value={formatSeconds(totals.median_seconds)} note={totals.done > 1 ? `95% took under ${formatSeconds(totals.p95_seconds)}` : null} />
                  <Tile
                    label="Speed"
                    value={totals.speed === null ? '–' : `${totals.speed.toFixed(1)}×`}
                    note={totals.speed === null ? null : `${formatSeconds(totals.audio_seconds)} of audio`}
                  />
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <Panel title="Recordings per day"><DailyChart days={data.daily} /></Panel>
                  <Panel title="Where the time goes">
                    {data.stages.length > 0
                      ? <Stages stages={data.stages} />
                      : <p className="text-sm text-on-surface-variant">Nothing has finished in this period.</p>}
                  </Panel>
                </div>
              </>
            )}
            {data.active.length > 0 && (
              <Panel title="In progress">
                <ul className="flex flex-col gap-2">
                  {data.active.map((job) => (
                    <li key={job.job_id} className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
                      <span className="text-on-surface break-words min-w-0">{job.title || 'Another user’s recording'}</span>
                      <span className="text-on-surface-variant">
                        {STATUSES[job.status] || job.status}{job.progress !== null && ` ${Math.round(job.progress * 100)}%`}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {data.failures.length > 0 && (
              <Panel title="Latest failures">
                <ul className="flex flex-col divide-y divide-outline-variant/20">
                  {data.failures.map((failure) => (
                    <li key={`${failure.job_id}-${failure.at}`} className="py-2.5 first:pt-0 last:pb-0 flex flex-col gap-0.5 text-sm">
                      <span className="flex flex-wrap justify-between gap-x-3">
                        {failure.title
                          ? <Link to={`/player/${failure.job_id}`} className="text-on-surface font-semibold break-words min-w-0">{failure.title}</Link>
                          : <span className="text-on-surface-variant">{scope === 'all' ? 'Another user’s or a deleted recording' : 'A deleted recording'}</span>}
                        <span className="text-xs text-on-surface-variant">{formatRelativeTime(failure.at)}</span>
                      </span>
                      <span title={failure.error || undefined} className="text-xs text-on-surface-variant break-words line-clamp-2">
                        {STAGES[failure.stage] || failure.stage || 'Unknown step'}{failure.error && `: ${failure.error}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {data.server && <ServerHealth server={data.server} />}
          </>
        )}
      </div>
    </AppLayout>
  )
}
