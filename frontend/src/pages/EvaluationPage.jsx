import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import AppLayout from '../components/AppLayout'
import { getEvaluationMetrics } from '../api/client'

export default function EvaluationPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [evalState, setEvalState] = useState(null)
  const [error, setError] = useState(null)

  const loadMetrics = async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getEvaluationMetrics()
      setEvalState(data)
    } catch (err) {
      setError(err.response?.data?.detail || err.message || 'Could not reach evaluation API')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMetrics()
  }, [])

  const results = evalState?.available ? evalState.results : null

  return (
    <AppLayout subtitle="Evaluation">
      <div className="flex flex-col w-full px-4 sm:px-6 pt-4 pb-36 gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/10 border border-primary/20 text-primary w-fit text-[10px] font-mono uppercase tracking-wider">
              <span className="material-symbols-outlined text-[13px]">analytics</span>
              Benchmark Suite
            </div>
            <h1 className="font-headline-lg text-2xl sm:text-3xl font-extrabold text-on-surface tracking-tight">
              Pipeline Evaluation Metrics
            </h1>
            <p className="text-sm text-on-surface-variant max-w-2xl">
              Stored Word Error Rate (WER), Pk, and WindowDiff segmentation scores computed by the backend benchmark module.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadMetrics}
              className="px-3.5 py-2 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-on-surface text-xs font-bold flex items-center gap-1.5 border border-outline-variant/30"
            >
              <span className="material-symbols-outlined text-[16px]">refresh</span>
              Refresh
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-3.5 py-2 rounded-lg bg-primary text-on-primary text-xs font-bold"
            >
              Back to Library
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 rounded-2xl bg-surface-container border border-outline-variant/30 flex items-center gap-3 text-sm text-on-surface-variant">
            <div className="spinner w-5 h-5" />
            <span>Checking stored evaluation benchmark output...</span>
          </div>
        ) : error ? (
          <div className="p-6 rounded-2xl bg-[#201114] border border-red-500/40 text-red-200 text-sm">
            {error}
          </div>
        ) : !results ? (
          <div className="p-6 sm:p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]">science</span>
              </div>
              <div className="flex flex-col">
                <h2 className="font-headline-sm text-lg font-bold text-on-surface">
                  Run the benchmark
                </h2>
                <span className="text-xs text-on-surface-variant">
                  {evalState?.instructions || 'No stored benchmark result JSON file was found yet.'}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/30 font-mono text-xs text-secondary select-all">
              {evalState?.command || 'cd backend && python -m pipeline.evaluation'}
            </div>

            <p className="text-xs text-on-surface-variant leading-relaxed">
              This command evaluates ASR transcription fidelity (WER) and TextTiling chapter boundary accuracy (Pk and WindowDiff) across reference cases and writes the stored JSON file without synthetic placeholder numbers.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-1">
                <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
                  Word Error Rate (WER)
                </span>
                <span className="text-3xl font-extrabold text-secondary font-mono">
                  {(results.wer * 100).toFixed(2)}%
                </span>
                <span className="text-xs text-on-surface-variant">
                  Raw score: {results.wer} (lower is better)
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-1">
                <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
                  Segmentation Pk
                </span>
                <span className="text-3xl font-extrabold text-primary font-mono">
                  {results.pk.toFixed(4)}
                </span>
                <span className="text-xs text-on-surface-variant">
                  Beeferman sliding window penalty
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-1">
                <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
                  WindowDiff
                </span>
                <span className="text-3xl font-extrabold text-primary font-mono">
                  {results.windowdiff.toFixed(4)}
                </span>
                <span className="text-xs text-on-surface-variant">
                  Boundary count divergence metric
                </span>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-headline-sm text-sm font-bold text-on-surface">
                  {results.benchmark_name || 'Benchmark Cases'} ({results.cases?.length || 0})
                </span>
                {results.generated_at && (
                  <span className="text-[11px] font-mono text-on-surface-variant">
                    Generated: {results.generated_at}
                  </span>
                )}
              </div>

              {Array.isArray(results.cases) && results.cases.length > 0 && (
                <div className="flex flex-col gap-2">
                  {results.cases.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-xl bg-surface-container-high/60 border border-outline-variant/20 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex flex-col">
                        <span className="font-semibold text-on-surface">{c.title}</span>
                        <span className="text-[11px] text-on-surface-variant">
                          {c.ref_words} reference words evaluated
                        </span>
                      </div>
                      <div className="flex items-center gap-3 font-mono text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-secondary/15 text-secondary">
                          WER {(c.wer * 100).toFixed(1)}%
                        </span>
                        <span className="px-2 py-0.5 rounded bg-primary/15 text-primary">
                          Pk {c.pk.toFixed(3)}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-primary/15 text-primary">
                          WD {c.windowdiff.toFixed(3)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  )
}
