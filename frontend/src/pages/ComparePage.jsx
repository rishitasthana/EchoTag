import React, { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { compareRecordings, getRecentJobs } from '../api/client'
import { useAuth } from '../context/useAuth'
import { formatDuration } from '../utils/formatters'

export default function ComparePage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { isAuthenticated, loginDemoAccount } = useAuth()

  const paramA = searchParams.get('a') || ''
  const paramB = searchParams.get('b') || ''

  const [jobs, setJobs] = useState([])
  const [selectedA, setSelectedA] = useState(paramA)
  const [selectedB, setSelectedB] = useState(paramB)
  const [comparison, setComparison] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isAuthenticated) return
    getRecentJobs()
      .then((res) => {
        const done = (res.jobs || []).filter((j) => j.status === 'done')
        setJobs(done)
      })
      .catch(() => {})
  }, [isAuthenticated])

  useEffect(() => {
    setSelectedA(paramA)
    setSelectedB(paramB)
  }, [paramA, paramB])

  useEffect(() => {
    if (!isAuthenticated || !selectedA || !selectedB || selectedA === selectedB) {
      setComparison(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    compareRecordings(selectedA, selectedB)
      .then((data) => {
        if (!cancelled) setComparison(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err.response?.data?.detail || err.message || 'Comparison failed')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [isAuthenticated, selectedA, selectedB])

  const handleRunCompare = () => {
    if (!selectedA || !selectedB || selectedA === selectedB) return
    setSearchParams({ a: selectedA, b: selectedB })
  }

  return (
    <AppLayout subtitle="Compare">
      <div className="flex flex-col w-full px-4 sm:px-6 pt-4 pb-36 gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit text-[10px] font-mono uppercase tracking-wider">
              <span className="material-symbols-outlined text-[13px]">compare_arrows</span>
              Side-by-Side Analysis
            </div>
            <h1 className="font-headline-lg text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight">
              Compare Two Recordings
            </h1>
            <p className="text-sm text-on-surface-variant">
              Inspect shared themes, unique concepts, and embedding-aligned chapters between any two recordings.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-3.5 py-2 rounded-lg bg-surface-container-high border border-outline-variant/30 text-xs font-bold text-on-surface"
          >
            Back to Library
          </button>
        </div>

        {!isAuthenticated ? (
          <div className="p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-4xl text-primary">compare_arrows</span>
            <h2 className="font-headline-sm font-bold text-on-surface">Sign in to compare your recordings</h2>
            <button
              type="button"
              onClick={loginDemoAccount}
              className="px-5 py-2 rounded-full bg-secondary text-on-secondary text-xs font-bold"
            >
              Try Demo Account
            </button>
          </div>
        ) : (
          <>
            {/* Selector bar */}
            <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5 flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-on-surface-variant">Recording A</label>
                <select
                  value={selectedA}
                  onChange={(e) => setSelectedA(e.target.value)}
                  className="h-10 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
                >
                  <option value="">Select first recording...</option>
                  {jobs.map((j) => (
                    <option key={j.job_id} value={j.job_id}>{j.title}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-5 flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-on-surface-variant">Recording B</label>
                <select
                  value={selectedB}
                  onChange={(e) => setSelectedB(e.target.value)}
                  className="h-10 px-3 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs text-on-surface"
                >
                  <option value="">Select second recording...</option>
                  {jobs.map((j) => (
                    <option key={j.job_id} value={j.job_id}>{j.title}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  disabled={!selectedA || !selectedB || selectedA === selectedB || loading}
                  onClick={handleRunCompare}
                  className="w-full h-10 px-4 rounded-lg bg-secondary text-on-secondary text-xs font-bold disabled:opacity-40"
                >
                  {loading ? 'Comparing...' : 'Compare'}
                </button>
              </div>
            </div>

            {selectedA && selectedB && selectedA === selectedB && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                Choose two distinct recordings to compare.
              </div>
            )}

            {error && (
              <div className="p-4 rounded-xl bg-[#201114] border border-red-500/40 text-xs text-red-200">
                {error}
              </div>
            )}

            {comparison && (
              <div className="flex flex-col gap-5">
                {/* Diff Summary */}
                <div className="p-5 rounded-2xl bg-surface-container border border-primary/30 flex flex-col gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-primary font-bold">
                    Comparison Summary
                  </span>
                  <p className="text-sm text-on-surface leading-relaxed">
                    {comparison.diff_summary}
                  </p>
                  {comparison.shared_topics?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-2">
                      <span className="text-[11px] font-mono text-secondary mr-1">Shared Topics:</span>
                      {comparison.shared_topics.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded-full bg-secondary/15 border border-secondary/30 text-[11px] text-secondary font-medium"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Two-Column Recording Breakdown */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[
                    { side: comparison.a, unique: comparison.unique_to_a, badge: 'Recording A' },
                    { side: comparison.b, unique: comparison.unique_to_b, badge: 'Recording B' },
                  ].map(({ side, unique, badge }) => (
                    <div key={side.job_id} className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase text-primary font-bold">{badge}</span>
                        <span className="text-xs font-mono text-on-surface-variant">
                          {formatDuration(side.duration)} • {side.chapters_count} chapters
                        </span>
                      </div>
                      <h2 className="font-headline-sm text-lg font-bold text-on-surface">
                        {side.title}
                      </h2>
                      <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-semibold text-on-surface-variant">Unique Topics</span>
                        <div className="flex flex-wrap gap-1.5">
                          {(unique || []).length === 0 ? (
                            <span className="text-xs text-on-surface-variant">None uniquely detected</span>
                          ) : (
                            unique.map((t) => (
                              <span
                                key={t}
                                className="px-2 py-0.5 rounded-full bg-primary/10 border border-primary/25 text-[11px] text-on-surface"
                              >
                                {t}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Aligned Chapters */}
                <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
                  <span className="font-headline-sm text-sm font-bold text-on-surface">
                    Aligned Chapters ({comparison.aligned_chapters?.length || 0})
                  </span>
                  {(comparison.aligned_chapters || []).length === 0 ? (
                    <span className="text-xs text-on-surface-variant">
                      No chapters crossed the alignment similarity threshold between these recordings.
                    </span>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {comparison.aligned_chapters.map((pair, idx) => (
                        <div
                          key={idx}
                          className="p-3.5 rounded-xl bg-surface-container-high/50 border border-outline-variant/25 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
                        >
                          <button
                            type="button"
                            onClick={() => navigate(`/player/${comparison.a.job_id}?tab=chapters&t=${Math.floor(pair.a_chapter.start || 0)}`)}
                            className="md:col-span-5 text-left p-2 rounded-lg hover:bg-surface-container transition-colors"
                          >
                            <div className="text-[10px] font-mono text-primary">{pair.a_chapter.time_formatted}</div>
                            <div className="text-xs font-bold text-on-surface">{pair.a_chapter.title}</div>
                            <div className="text-[11px] text-on-surface-variant line-clamp-2">{pair.a_chapter.summary}</div>
                          </button>

                          <div className="md:col-span-2 flex justify-center">
                            <span className="px-2.5 py-1 rounded-full bg-secondary/15 border border-secondary/30 font-mono text-[11px] font-bold text-secondary">
                              {Math.round((pair.similarity || 0) * 100)}% match
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => navigate(`/player/${comparison.b.job_id}?tab=chapters&t=${Math.floor(pair.b_chapter.start || 0)}`)}
                            className="md:col-span-5 text-left p-2 rounded-lg hover:bg-surface-container transition-colors"
                          >
                            <div className="text-[10px] font-mono text-primary">{pair.b_chapter.time_formatted}</div>
                            <div className="text-xs font-bold text-on-surface">{pair.b_chapter.title}</div>
                            <div className="text-[11px] text-on-surface-variant line-clamp-2">{pair.b_chapter.summary}</div>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppLayout>
  )
}
