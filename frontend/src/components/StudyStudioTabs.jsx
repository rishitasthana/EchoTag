import React, { useState, useMemo, useEffect } from 'react'
import { getJobSummaryVariant } from '../api/client'

function formatTimeShort(secs) {
  if (!isFinite(secs) || isNaN(secs)) return '0:00'
  const m = Math.floor(secs / 60)
  const s = Math.floor(secs % 60)
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

function getGeneratorLabel(generatedBy) {
  if (generatedBy === 'gemini') return 'Generated with Gemini'
  if (generatedBy === 'openai') return 'Generated with OpenAI'
  return 'Generated locally'
}

export function LensStatusHeader({
  lensLabel,
  lensOutput,
  isGenerating,
  isShared = false,
  onGenerate,
}) {
  if (!lensOutput && isShared) return null
  const genLabel = getGeneratorLabel(lensOutput?.generated_by)
  const isStale = Boolean(lensOutput?.stale)

  return (
    <div className="p-3.5 rounded-xl bg-surface-container border border-outline-variant/25 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-label-md font-bold text-on-surface uppercase tracking-wider text-xs">
          {lensLabel} Lens
        </span>
        {lensOutput && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-container-high border border-outline-variant/30 font-mono text-[11px] text-primary">
            <span className="material-symbols-outlined text-[13px]">memory</span>
            {genLabel}
          </span>
        )}
        {isStale && (
          <button
            type="button"
            disabled={isShared || isGenerating}
            onClick={onGenerate}
            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono text-[11px] font-bold hover:bg-amber-500/25 transition-colors disabled:opacity-60"
            title={isShared ? 'Stale output' : 'Chapters were updated — click to regenerate'}
          >
            <span className="material-symbols-outlined text-[13px]">warning</span>
            Stale — regenerate
          </button>
        )}
      </div>

      {!isShared && lensOutput && onGenerate && (
        <button
          type="button"
          disabled={isGenerating}
          onClick={onGenerate}
          className="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-semibold text-on-surface flex items-center gap-1.5 disabled:opacity-50 transition-all"
        >
          <span className={`material-symbols-outlined text-[15px] text-primary ${isGenerating ? 'animate-spin' : ''}`}>
            refresh
          </span>
          {isGenerating ? 'Generating...' : 'Regenerate'}
        </button>
      )}
    </div>
  )
}

export function LensEmptyState({
  lensLabel,
  description,
  icon = 'auto_awesome',
  isGenerating,
  isShared = false,
  onGenerate,
}) {
  return (
    <div className="p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center flex flex-col items-center gap-3">
      <div className="w-12 h-12 rounded-2xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
        <span className={`material-symbols-outlined text-2xl ${isGenerating ? 'animate-spin' : ''}`}>
          {isGenerating ? 'autorenew' : icon}
        </span>
      </div>
      <h3 className="font-headline-sm font-bold text-on-surface">
        {isGenerating ? `Generating ${lensLabel} Lens...` : `${lensLabel} Lens Not Generated Yet`}
      </h3>
      <p className="font-body-sm text-on-surface-variant max-w-md leading-relaxed">
        {description}
      </p>

      {isGenerating ? (
        <div className="w-full max-w-xs h-1.5 rounded-full bg-surface-container-highest overflow-hidden mt-1">
          <div className="h-full w-2/3 bg-secondary rounded-full animate-pulse" />
        </div>
      ) : isShared ? (
        <span className="text-xs font-mono text-on-surface-variant bg-surface-container-high px-3 py-1.5 rounded-full">
          Read-only shared view — generation disabled
        </span>
      ) : (
        <button
          type="button"
          onClick={onGenerate}
          className="mt-1 px-5 py-2.5 rounded-full bg-secondary text-on-secondary text-xs font-bold shadow-[0_0_16px_rgba(83,224,118,0.35)] hover:scale-105 active:scale-95 transition-all flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[17px]">bolt</span>
          Generate {lensLabel} Lens
        </button>
      )}
    </div>
  )
}

export function OverviewLensView({
  jobId,
  results,
  chapters,
  activeChapter,
  actionItems,
  checkedActionItems,
  isPlaying,
  togglePlay,
  onSeek,
  onOpenMeetingLens,
  isShared = false,
  showToast,
}) {
  const defaultSummary =
    results?.lens_outputs?.overview?.items?.summary ||
    results?.summary ||
    chapters[0]?.summary ||
    'Comprehensive recording with semantic chapter transitions and topical summaries.'

  const [summaryLength, setSummaryLength] = useState('tldr')
  const [summaryLang, setSummaryLang] = useState('en')
  const [variantData, setVariantData] = useState(null)
  const [variantLoading, setVariantLoading] = useState(false)

  useEffect(() => {
    if (isShared || !jobId) return
    if (summaryLength === 'tldr' && summaryLang === 'en') {
      setVariantData(null)
      return
    }
    let cancelled = false
    setVariantLoading(true)
    getJobSummaryVariant(jobId, summaryLength, summaryLang)
      .then((res) => {
        if (!cancelled) setVariantData(res)
      })
      .catch(() => {
        if (!cancelled) setVariantData(null)
      })
      .finally(() => {
        if (!cancelled) setVariantLoading(false)
      })
    return () => { cancelled = true }
  }, [jobId, summaryLength, summaryLang, isShared])

  const execSummary = variantData?.summary || defaultSummary
  const summaryBullets = variantData?.bullets || []
  const vocabUsed = results?.vocabulary_used || results?.options?.custom_terms || []

  const completedCount = actionItems.filter((item, idx) => {
    const itemId = item.id || `item-${idx}`
    return Boolean(checkedActionItems[itemId] ?? item.completed ?? item.done)
  }).length

  return (
    <div className="flex flex-col gap-5">
      {/* Highlight Clip Banner */}
      <div className="p-4 rounded-xl bg-gradient-to-r from-primary-container/20 via-surface-container to-secondary-container/20 border border-primary/30 flex items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary/20 flex items-center justify-center text-primary shrink-0">
            <span className="material-symbols-outlined text-[22px]">auto_videocam</span>
          </div>
          <div className="flex flex-col">
            <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
              Highlight Takeaway Clip
            </span>
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              Highest-density chapter • Jump directly to the key takeaway
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            onSeek?.(results?.highlight_clip?.start_time || chapters[0]?.start_time || chapters[0]?.start || 0)
            if (!isPlaying) togglePlay?.()
            showToast?.('Playing highlight segment')
          }}
          className="px-4 py-2 rounded-full bg-secondary text-on-secondary font-label-md text-label-md font-bold shadow-md hover:scale-105 active:scale-95 transition-all flex items-center gap-1.5 shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">play_arrow</span>
          Play Highlight
        </button>
      </div>

      {/* Executive Summary Card */}
      <div className="p-5 sm:p-6 rounded-2xl bg-surface-container relative overflow-hidden shadow-xl border border-outline-variant/30">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary">summarize</span>
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-primary font-bold">
              Executive Overview
            </span>
          </div>

          {!isShared && jobId && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-0.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30">
                {[
                  { id: 'tldr', label: 'TL;DR' },
                  { id: 'bullets', label: '5 Bullets' },
                  { id: 'detailed', label: 'Detailed' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSummaryLength(opt.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                      summaryLength === opt.id
                        ? 'bg-primary text-on-primary'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                aria-label="Summary language"
                value={summaryLang}
                onChange={(e) => setSummaryLang(e.target.value)}
                className="h-7 px-2 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-[11px] font-mono text-on-surface focus:outline-none"
              >
                <option value="en">EN</option>
                <option value="es">ES</option>
                <option value="fr">FR</option>
                <option value="de">DE</option>
                <option value="hi">HI</option>
                <option value="ja">JA</option>
              </select>
            </div>
          )}
        </div>

        {variantLoading ? (
          <div className="flex items-center gap-2 text-xs text-on-surface-variant py-2">
            <div className="spinner w-4 h-4" />
            <span>Building summary variant...</span>
          </div>
        ) : summaryBullets.length > 0 ? (
          <ul className="flex flex-col gap-1.5 list-disc pl-5 text-sm text-on-surface leading-relaxed">
            {summaryBullets.map((b, bIdx) => (
              <li key={bIdx}>{b}</li>
            ))}
          </ul>
        ) : (
          <p className="font-body-md text-body-md text-on-surface leading-relaxed whitespace-pre-line">
            {execSummary}
          </p>
        )}

        {vocabUsed.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-outline-variant/15 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-mono text-on-surface-variant mr-1">
              ASR Vocabulary:
            </span>
            {vocabUsed.map((term) => (
              <span
                key={term}
                className="px-2 py-0.5 rounded-full bg-secondary/15 border border-secondary/25 text-[10px] font-mono text-secondary"
              >
                {term}
              </span>
            ))}
          </div>
        )}
        {activeChapter && (
          <div className="mt-4 pt-3 border-t border-outline-variant/20 flex items-center justify-between">
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              Active Section: <strong className="text-secondary">{activeChapter.title}</strong>
            </span>
            <button
              type="button"
              onClick={() => onSeek?.(activeChapter.start_time ?? activeChapter.start ?? 0)}
              className="font-code-sm text-code-sm text-secondary hover:underline"
            >
              {formatTimeShort(activeChapter.start_time ?? activeChapter.start ?? 0)}
            </button>
          </div>
        )}
      </div>

      {/* Quick Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label-sm uppercase font-semibold">Chapters</span>
            <span className="material-symbols-outlined text-[18px] text-secondary">segment</span>
          </div>
          <span className="font-headline-md font-bold text-on-surface">
            {chapters.length} <span className="font-body-sm text-on-surface-variant font-normal">Topics</span>
          </span>
        </div>

        <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label-sm uppercase font-semibold">Speakers</span>
            <span className="material-symbols-outlined text-[18px] text-primary">record_voice_over</span>
          </div>
          <span className="font-headline-md font-bold text-on-surface">
            {results?.speakers_count || 2} <span className="font-body-sm text-on-surface-variant font-normal">Turns</span>
          </span>
        </div>

        <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label-sm uppercase font-semibold">Action Items</span>
            <span className="material-symbols-outlined text-[18px] text-secondary">task_alt</span>
          </div>
          <span className="font-headline-md font-bold text-on-surface">
            {completedCount}/{actionItems.length} <span className="font-body-sm text-on-surface-variant font-normal">Done</span>
          </span>
        </div>

        <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label-sm uppercase font-semibold">Active Lens</span>
            <span className="material-symbols-outlined text-[18px] text-primary">layers</span>
          </div>
          <span className="font-headline-md font-bold text-on-surface capitalize">
            {results?.lens || 'overview'}
          </span>
        </div>
      </div>

      {/* Action Items Summary Card (Full interactive list lives in Meeting lens) */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-secondary">checklist</span>
            <h3 className="font-headline-sm font-bold text-on-surface">
              Action Items Summary ({actionItems.length})
            </h3>
          </div>
          {onOpenMeetingLens && (
            <button
              type="button"
              onClick={onOpenMeetingLens}
              className="px-3 py-1 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-xs font-bold flex items-center gap-1 transition-colors"
            >
              <span>Open Meeting Lens</span>
              <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
            </button>
          )}
        </div>

        {actionItems.length === 0 ? (
          <p className="text-xs text-on-surface-variant">
            No action items recorded yet. Generate the Meeting lens to extract decisions and follow-ups.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {actionItems.slice(0, 3).map((item, idx) => {
              const itemId = item.id || `item-${idx}`
              const isDone = Boolean(checkedActionItems[itemId] ?? item.completed ?? item.done)
              return (
                <div
                  key={itemId}
                  className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`material-symbols-outlined text-[17px] ${isDone ? 'text-secondary' : 'text-on-surface-variant'}`}>
                      {isDone ? 'check_circle' : 'radio_button_unchecked'}
                    </span>
                    <span className={`text-xs sm:text-sm truncate ${isDone ? 'line-through text-on-surface-variant' : 'text-on-surface'}`}>
                      {item.task || item.text}
                    </span>
                  </div>
                  {item.owner && (
                    <span className="text-[11px] font-mono text-primary shrink-0">{item.owner}</span>
                  )}
                </div>
              )
            })}
            {actionItems.length > 3 && (
              <span className="text-xs text-on-surface-variant">
                +{actionItems.length - 3} more items available in Meeting lens
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function ExplainTab({ studyGuide, summaryFallback, chapters, onSeek }) {
  const explanation = studyGuide?.explanation || {}
  const simpleSummary = explanation.simple_summary || summaryFallback || 'A clear, structured explanation of this session.'
  const takeaways = explanation.key_takeaways || []
  const conceptCards = explanation.concept_cards || []
  const walkthrough = explanation.chapter_walkthrough || []

  return (
    <div className="flex flex-col gap-5">
      <div className="p-5 sm:p-6 rounded-2xl bg-surface-container border border-primary/30 shadow-xl relative overflow-hidden">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary">lightbulb</span>
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-primary font-bold">
              Easy Plain-Language Explanation
            </span>
          </div>
        </div>
        <p className="font-body-md text-body-md text-on-surface leading-relaxed">
          {simpleSummary}
        </p>
      </div>

      {takeaways.length > 0 && (
        <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-secondary">checklist</span>
            <h3 className="font-headline-sm text-headline-sm font-bold text-on-surface">
              Main Ideas to Remember
            </h3>
          </div>
          <div className="flex flex-col gap-2.5">
            {takeaways.map((point, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 p-3 rounded-xl bg-surface-container-low border border-outline-variant/20"
              >
                <span className="w-6 h-6 rounded-full bg-secondary/20 text-secondary font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <span className="font-body-sm text-body-sm text-on-surface leading-relaxed">
                  {point}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {conceptCards.length > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary">hub</span>
            <h3 className="font-headline-sm text-headline-sm font-bold text-on-surface">
              Interactive Concept Breakdown
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {conceptCards.map((card, idx) => (
              <div
                key={idx}
                onClick={() => onSeek?.(card.timestamp ?? card.start ?? 0)}
                className="p-4 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant/25 transition-all cursor-pointer group flex flex-col justify-between gap-3"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-body-md font-bold text-primary group-hover:text-secondary transition-colors">
                      {card.concept}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-container-highest font-mono text-[10px] text-on-surface-variant shrink-0">
                      <span className="material-symbols-outlined text-[12px] text-secondary">play_arrow</span>
                      {card.time_formatted || formatTimeShort(card.timestamp ?? card.start ?? 0)}
                    </span>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
                    {card.simple_explanation}
                  </p>
                </div>
                {card.speaker && (
                  <span className="text-[11px] font-mono text-on-surface-variant/80">
                    Explained by: {card.speaker}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {(walkthrough.length > 0 || chapters.length > 0) && (
        <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-secondary">route</span>
            <h3 className="font-headline-sm text-headline-sm font-bold text-on-surface">
              Step-by-Step Section Guide
            </h3>
          </div>
          <div className="flex flex-col gap-2.5">
            {(walkthrough.length > 0 ? walkthrough : chapters).map((sec, idx) => {
              const start = sec.start ?? sec.start_time ?? 0
              return (
                <div
                  key={idx}
                  onClick={() => onSeek?.(start)}
                  className="p-3.5 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant/20 transition-all cursor-pointer flex items-start justify-between gap-3"
                >
                  <div className="flex flex-col gap-1">
                    <span className="font-body-md font-bold text-on-surface">
                      {idx + 1}. {sec.title}
                    </span>
                    <p className="font-body-sm text-on-surface-variant leading-relaxed">
                      {sec.plain_explanation || sec.summary}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="px-2.5 py-1 rounded-lg bg-primary/15 text-primary font-mono text-xs font-bold shrink-0"
                  >
                    {formatTimeShort(start)}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

export function NotesTab({
  title,
  studyGuide,
  isRegenerating,
  onRegenerate,
  onDownloadFormat,
  onCopySuccess,
}) {
  const notes = studyGuide?.study_notes || {}
  const sections = notes.sections || []
  const keyTerms = notes.key_terms || []

  const copyMarkdownNotes = () => {
    const lines = [
      `# Study Notes: ${title}`,
      '',
      notes.overview || '',
      '',
      ...sections.flatMap((sec) => [
        `## ${sec.heading}${sec.time_range ? ` (${sec.time_range})` : ''}`,
        ...(sec.bullets || []).map((b) => `- ${b}`),
        '',
      ]),
      ...(keyTerms.length > 0
        ? ['## Key Terms', ...keyTerms.map((k) => `- **${k.term}**: ${k.definition}`)]
        : []),
    ]
    navigator.clipboard?.writeText(lines.join('\n'))
    onCopySuccess?.('Structured notes copied to clipboard')
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="font-headline-sm text-headline-sm font-bold text-on-surface">
            Study Notes & Glossary
          </span>
          <span className="font-body-sm text-on-surface-variant">
            Chapter-grounded notes, definitions, and document exports
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={copyMarkdownNotes}
            className="px-3.5 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-semibold text-on-surface flex items-center gap-1.5 transition-all"
          >
            <span className="material-symbols-outlined text-[16px] text-primary">content_copy</span>
            Copy Notes
          </button>
          {onDownloadFormat && (
            <>
              <button
                type="button"
                onClick={() => onDownloadFormat('docx')}
                className="px-3.5 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-semibold text-on-surface flex items-center gap-1.5 transition-all"
              >
                <span className="material-symbols-outlined text-[16px] text-secondary">article</span>
                Word (.docx)
              </button>
              <button
                type="button"
                onClick={() => onDownloadFormat('pptx')}
                className="px-3.5 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-semibold text-on-surface flex items-center gap-1.5 transition-all"
              >
                <span className="material-symbols-outlined text-[16px] text-primary">slideshow</span>
                PowerPoint (.pptx)
              </button>
            </>
          )}
          {onRegenerate && (
            <button
              type="button"
              disabled={isRegenerating}
              onClick={onRegenerate}
              className="px-3.5 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 transition-all"
            >
              <span className={`material-symbols-outlined text-[16px] ${isRegenerating ? 'animate-spin' : ''}`}>
                refresh
              </span>
              {isRegenerating ? 'Generating...' : 'Regenerate'}
            </button>
          )}
        </div>
      </div>

      {notes.overview && (
        <div className="p-5 rounded-2xl bg-surface-container-low border border-outline-variant/20">
          <span className="font-label-sm uppercase tracking-wider text-secondary font-bold block mb-2">
            Session Summary
          </span>
          <p className="font-body-md text-on-surface leading-relaxed">{notes.overview}</p>
        </div>
      )}

      <div className="flex flex-col gap-4">
        {sections.map((sec, idx) => (
          <div
            key={idx}
            className="p-5 rounded-2xl bg-surface-container border border-outline-variant/25 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2 border-b border-outline-variant/20 pb-2.5">
              <h3 className="font-headline-sm font-bold text-on-surface">
                {idx + 1}. {sec.heading}
              </h3>
              {sec.time_range && (
                <span className="px-2.5 py-0.5 rounded-full bg-surface-container-high font-mono text-xs text-primary">
                  {sec.time_range}
                </span>
              )}
            </div>
            <ul className="space-y-2 pl-4 list-disc text-on-surface-variant font-body-sm">
              {(sec.bullets || []).map((b, bIdx) => (
                <li key={bIdx} className="leading-relaxed text-on-surface/90">
                  {b}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {keyTerms.length > 0 && (
        <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary">menu_book</span>
            <h3 className="font-headline-sm font-bold text-on-surface">
              Key Concepts & Definitions
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {keyTerms.map((item, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col gap-1"
              >
                <span className="font-body-md font-bold text-secondary">{item.term}</span>
                <p className="font-body-sm text-on-surface-variant leading-relaxed">
                  {item.definition}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function CueCardsTab({ studyGuide, onSeek }) {
  const initialCards = useMemo(() => studyGuide?.cue_cards || [], [studyGuide?.cue_cards])
  const [cards, setCards] = useState(initialCards)
  const [currentIdx, setCurrentIdx] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [masteredIds, setMasteredIds] = useState({})

  React.useEffect(() => {
    setCards(initialCards)
    setCurrentIdx(0)
    setFlipped(false)
  }, [initialCards])

  if (!cards.length) {
    return (
      <div className="p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center text-on-surface-variant">
        No cue cards generated for this recording yet.
      </div>
    )
  }

  const activeCard = cards[Math.min(currentIdx, cards.length - 1)]
  const masteredCount = Object.values(masteredIds).filter(Boolean).length

  const handleShuffle = () => {
    const shuffled = [...cards].sort(() => Math.random() - 0.5)
    setCards(shuffled)
    setCurrentIdx(0)
    setFlipped(false)
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="font-headline-sm font-bold text-on-surface">
            Study Cue Cards ({currentIdx + 1} / {cards.length})
          </span>
          <span className="px-2.5 py-0.5 rounded-full bg-secondary/15 text-secondary border border-secondary/30 font-mono text-xs font-bold">
            Mastered: {masteredCount}/{cards.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleShuffle}
            className="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-xs font-semibold text-on-surface flex items-center gap-1.5 border border-outline-variant/30"
          >
            <span className="material-symbols-outlined text-[15px] text-primary">shuffle</span>
            Shuffle Deck
          </button>
          <button
            type="button"
            onClick={() => {
              setMasteredIds({})
              setCurrentIdx(0)
              setFlipped(false)
            }}
            className="px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-xs font-semibold text-on-surface-variant"
          >
            Reset Mastery
          </button>
        </div>
      </div>

      <div
        onClick={() => setFlipped((f) => !f)}
        className={`min-h-[260px] p-6 sm:p-8 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between shadow-xl select-none ${
          flipped
            ? 'bg-gradient-to-br from-surface-container-high via-surface-container to-secondary/10 border-secondary/40'
            : 'bg-gradient-to-br from-surface-container-high via-surface-container to-primary/10 border-primary/40'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono uppercase font-bold ${
              flipped
                ? 'bg-secondary/20 text-secondary border border-secondary/30'
                : 'bg-primary/20 text-primary border border-primary/30'
            }`}
          >
            {flipped ? 'Answer & Explanation' : 'Cue Prompt'}
          </span>

          <span className="text-xs text-on-surface-variant flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px]">flip</span>
            Click card to flip
          </span>
        </div>

        <div className="my-6 flex flex-col items-center text-center gap-3">
          {!flipped ? (
            <>
              <p className="font-headline-sm sm:font-headline-md font-bold text-on-surface leading-snug max-w-2xl">
                {activeCard.front}
              </p>
              {activeCard.hint && (
                <span className="text-xs text-on-surface-variant bg-surface-container-lowest/70 px-3 py-1 rounded-full">
                  Hint: {activeCard.hint}
                </span>
              )}
            </>
          ) : (
            <p className="font-body-md text-on-surface leading-relaxed max-w-2xl">
              {activeCard.back}
            </p>
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-outline-variant/20"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => onSeek?.(activeCard.timestamp ?? activeCard.start ?? 0)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-highest hover:bg-primary/20 text-primary font-mono text-xs font-bold transition-colors"
          >
            <span className="material-symbols-outlined text-[15px]">play_circle</span>
            Jump to {formatTimeShort(activeCard.timestamp ?? activeCard.start ?? 0)}
          </button>

          <button
            type="button"
            onClick={() =>
              setMasteredIds((prev) => ({
                ...prev,
                [activeCard.id]: !prev[activeCard.id],
              }))
            }
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
              masteredIds[activeCard.id]
                ? 'bg-secondary text-on-secondary'
                : 'bg-surface-container-highest text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">
              {masteredIds[activeCard.id] ? 'check_circle' : 'radio_button_unchecked'}
            </span>
            {masteredIds[activeCard.id] ? 'Mastered' : 'Mark as Mastered'}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <button
          type="button"
          disabled={currentIdx === 0}
          onClick={() => {
            setCurrentIdx((i) => Math.max(0, i - 1))
            setFlipped(false)
          }}
          className="px-4 py-2 rounded-xl bg-surface-container-high text-on-surface text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_back</span>
          Previous Card
        </button>

        <button
          type="button"
          disabled={currentIdx >= cards.length - 1}
          onClick={() => {
            setCurrentIdx((i) => Math.min(cards.length - 1, i + 1))
            setFlipped(false)
          }}
          className="px-4 py-2 rounded-xl bg-primary text-on-primary text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
        >
          Next Card
          <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
        </button>
      </div>
    </div>
  )
}

export function McqTestTab({ studyGuide, onSeek }) {
  const questions = studyGuide?.mcq_questions || []
  const [selectedAnswers, setSelectedAnswers] = useState({})

  if (!questions.length) {
    return (
      <div className="p-8 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center text-on-surface-variant">
        No practice quiz questions available yet.
      </div>
    )
  }

  const answeredCount = Object.keys(selectedAnswers).length
  const correctCount = questions.reduce((acc, q) => {
    const pick = selectedAnswers[q.id]
    return pick !== undefined && pick === q.correct_index ? acc + 1 : acc
  }, 0)
  const letters = ['A', 'B', 'C', 'D']

  return (
    <div className="flex flex-col gap-5">
      <div className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="font-headline-sm font-bold text-on-surface">
            Interactive MCQ Knowledge Check
          </span>
          <span className="font-body-sm text-on-surface-variant">
            Select an option to verify understanding and jump straight to supporting moments
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="px-3 py-1.5 rounded-full bg-secondary/15 text-secondary border border-secondary/30 font-mono text-xs font-bold">
            Score: {correctCount} / {questions.length} ({answeredCount} answered)
          </span>
          {answeredCount > 0 && (
            <button
              type="button"
              onClick={() => setSelectedAnswers({})}
              className="px-3 py-1.5 rounded-lg bg-surface-container-high text-xs font-bold text-on-surface hover:text-primary"
            >
              Retake Quiz
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {questions.map((q, qIdx) => {
          const picked = selectedAnswers[q.id]
          const isAnswered = picked !== undefined
          const isCorrect = picked === q.correct_index

          return (
            <div
              key={q.id}
              className="p-5 rounded-2xl bg-surface-container border border-outline-variant/25 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-body-md font-bold text-on-surface leading-snug">
                  Q{qIdx + 1}. {q.question}
                </h3>
                <button
                  type="button"
                  onClick={() => onSeek?.(q.timestamp ?? q.start ?? 0)}
                  className="px-2.5 py-1 rounded-lg bg-surface-container-high text-primary font-mono text-xs font-bold shrink-0 flex items-center gap-1"
                >
                  <span className="material-symbols-outlined text-[13px]">play_arrow</span>
                  {formatTimeShort(q.timestamp ?? q.start ?? 0)}
                </button>
              </div>

              <div className="flex flex-col gap-2">
                {(q.options || []).map((opt, optIdx) => {
                  const isThisPicked = picked === optIdx
                  const isThisRight = q.correct_index === optIdx

                  let btnClass = 'bg-surface-container-low border-outline-variant/25 text-on-surface hover:bg-surface-container-high'
                  if (isAnswered) {
                    if (isThisRight) {
                      btnClass = 'bg-secondary/15 border-secondary text-secondary font-semibold'
                    } else if (isThisPicked) {
                      btnClass = 'bg-red-500/15 border-red-400 text-red-300'
                    } else {
                      btnClass = 'bg-surface-container-low/50 border-outline-variant/15 text-on-surface-variant opacity-70'
                    }
                  }

                  return (
                    <button
                      key={optIdx}
                      type="button"
                      disabled={isAnswered}
                      onClick={() => setSelectedAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                      className={`p-3 rounded-xl border text-left text-xs sm:text-sm transition-all flex items-start gap-2.5 ${btnClass}`}
                    >
                      <span className="font-mono font-bold shrink-0">{letters[optIdx] || optIdx + 1}.</span>
                      <span className="flex-1">{opt}</span>
                      {isAnswered && isThisRight && (
                        <span className="material-symbols-outlined text-[18px] text-secondary shrink-0">check_circle</span>
                      )}
                      {isAnswered && isThisPicked && !isThisRight && (
                        <span className="material-symbols-outlined text-[18px] text-red-400 shrink-0">cancel</span>
                      )}
                    </button>
                  )
                })}
              </div>

              {isAnswered && (
                <div
                  className={`p-3 rounded-xl border text-xs leading-relaxed ${
                    isCorrect
                      ? 'bg-secondary/10 border-secondary/30 text-secondary'
                      : 'bg-primary/10 border-primary/30 text-on-surface'
                  }`}
                >
                  <strong>{isCorrect ? 'Correct: ' : 'Explanation: '}</strong>
                  {q.explanation}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function QaBankSection({ studyGuide, onSeek }) {
  const qaPairs = studyGuide?.qa_pairs || []
  const [openMap, setOpenMap] = useState({})

  if (!qaPairs.length) {
    return (
      <div className="p-6 rounded-2xl bg-surface-container border border-dashed border-outline-variant/40 text-center text-on-surface-variant text-sm">
        No Q&A pairs generated yet.
      </div>
    )
  }

  return (
    <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-secondary">quiz</span>
          <h3 className="font-headline-sm font-bold text-on-surface">
            Study Question & Answer Practice Bank ({qaPairs.length})
          </h3>
        </div>
        <span className="text-xs text-on-surface-variant">Click a question to reveal its answer</span>
      </div>

      <div className="flex flex-col gap-2.5">
        {qaPairs.map((item, idx) => {
          const isOpen = !!openMap[item.id || idx]
          return (
            <div
              key={item.id || idx}
              className="rounded-xl bg-surface-container-low border border-outline-variant/20 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setOpenMap((prev) => ({ ...prev, [item.id || idx]: !isOpen }))}
                className="w-full p-3.5 text-left flex items-center justify-between gap-3 hover:bg-surface-container-high transition-colors"
              >
                <span className="font-body-sm font-bold text-on-surface">
                  Q{idx + 1}: {item.question}
                </span>
                <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
                  {isOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>

              {isOpen && (
                <div className="px-3.5 pb-3.5 pt-1 border-t border-outline-variant/15 flex flex-col gap-2">
                  <p className="font-body-sm text-on-surface-variant leading-relaxed">
                    {item.answer}
                  </p>
                  <button
                    type="button"
                    onClick={() => onSeek?.(item.timestamp ?? item.start ?? 0)}
                    className="self-start inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/15 text-primary font-mono text-[11px] font-bold"
                  >
                    <span className="material-symbols-outlined text-[13px]">play_arrow</span>
                    Verify at {item.time_formatted || formatTimeShort(item.timestamp ?? item.start ?? 0)}
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function StudyLensView({
  title,
  lensOutput,
  legacyStudyGuide,
  chapters,
  isGenerating,
  isShared = false,
  onGenerate,
  onSeek,
  onDownloadFormat,
  onCopySuccess,
}) {
  const [subTab, setSubTab] = useState('explain')
  const studyItems = lensOutput?.items || (legacyStudyGuide && Object.keys(legacyStudyGuide).length > 0 ? legacyStudyGuide : null)

  if (!studyItems) {
    return (
      <LensEmptyState
        lensLabel="Study"
        icon="school"
        description="Generate beginner-friendly explanations, chapter-linked study notes, flip cue cards, a practice MCQ quiz, and a Q&A bank."
        isGenerating={isGenerating}
        isShared={isShared}
        onGenerate={onGenerate}
      />
    )
  }

  const subTabs = [
    { id: 'explain', label: 'Explain' },
    { id: 'notes', label: 'Notes' },
    { id: 'cuecards', label: `Cue Cards (${studyItems?.cue_cards?.length || 0})` },
    { id: 'mcq', label: `MCQ Test (${studyItems?.mcq_questions?.length || 0})` },
    { id: 'qabank', label: `Q&A Bank (${studyItems?.qa_pairs?.length || 0})` },
  ]

  return (
    <div className="flex flex-col gap-4">
      <LensStatusHeader
        lensLabel="Study"
        lensOutput={lensOutput || { generated_by: studyItems.engine || 'local', stale: false }}
        isGenerating={isGenerating}
        isShared={isShared}
        onGenerate={onGenerate}
      />

      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
              subTab === t.id
                ? 'bg-secondary text-on-secondary shadow-sm'
                : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'explain' && (
        <ExplainTab
          studyGuide={studyItems}
          summaryFallback={chapters[0]?.summary}
          chapters={chapters}
          onSeek={onSeek}
        />
      )}
      {subTab === 'notes' && (
        <NotesTab
          title={title}
          studyGuide={studyItems}
          isRegenerating={isGenerating}
          onRegenerate={isShared ? null : onGenerate}
          onDownloadFormat={onDownloadFormat}
          onCopySuccess={onCopySuccess}
        />
      )}
      {subTab === 'cuecards' && <CueCardsTab studyGuide={studyItems} onSeek={onSeek} />}
      {subTab === 'mcq' && <McqTestTab studyGuide={studyItems} onSeek={onSeek} />}
      {subTab === 'qabank' && <QaBankSection studyGuide={studyItems} onSeek={onSeek} />}
    </div>
  )
}

export function MeetingLensView({
  lensOutput,
  fallbackActionItems = [],
  checkedActionItems = {},
  isGenerating,
  isShared = false,
  onGenerate,
  onToggleActionItem,
  onSeek,
  onCopySuccess,
}) {
  if (!lensOutput?.items) {
    return (
      <LensEmptyState
        lensLabel="Meeting"
        icon="groups"
        description="Extract key decisions, action items with owner and due dates, open follow-ups, and clean written meeting minutes."
        isGenerating={isGenerating}
        isShared={isShared}
        onGenerate={onGenerate}
      />
    )
  }

  const items = lensOutput.items
  const decisions = items.decisions || []
  const actionItems = (items.action_items && items.action_items.length > 0) ? items.action_items : fallbackActionItems
  const followUps = items.follow_ups || []
  const minutesSections = items.meeting_minutes_sections || []

  return (
    <div className="flex flex-col gap-5">
      <LensStatusHeader
        lensLabel="Meeting"
        lensOutput={lensOutput}
        isGenerating={isGenerating}
        isShared={isShared}
        onGenerate={onGenerate}
      />

      {/* Decisions */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-primary">gavel</span>
          <h3 className="font-headline-sm font-bold text-on-surface">
            Key Decisions ({decisions.length})
          </h3>
        </div>
        {decisions.length === 0 ? (
          <p className="text-xs text-on-surface-variant">No explicit decisions flagged in this session.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {decisions.map((dec) => (
              <div
                key={dec.id}
                onClick={() => onSeek?.(dec.start || 0)}
                className="p-3.5 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant/20 transition-colors cursor-pointer flex items-start justify-between gap-3"
              >
                <div className="flex flex-col gap-1">
                  <p className="font-body-sm text-on-surface leading-relaxed">{dec.decision}</p>
                  {dec.speaker && (
                    <span className="text-[11px] font-mono text-primary">Speaker: {dec.speaker}</span>
                  )}
                </div>
                <span className="px-2 py-0.5 rounded bg-surface-container-highest font-mono text-[11px] text-secondary shrink-0">
                  {formatTimeShort(dec.start || 0)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Interactive Action Items */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-secondary">task_alt</span>
            <h3 className="font-headline-sm font-bold text-on-surface">
              Action Items ({actionItems.length})
            </h3>
          </div>
          {isShared && (
            <span className="text-[11px] font-mono text-on-surface-variant">Read-only</span>
          )}
        </div>
        {actionItems.length === 0 ? (
          <p className="text-xs text-on-surface-variant">No action items found.</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {actionItems.map((item, idx) => {
              const itemId = item.id || `item-${idx}`
              const isDone = Boolean(checkedActionItems[itemId] ?? item.completed ?? item.done)
              return (
                <div
                  key={itemId}
                  onClick={() => !isShared && onToggleActionItem?.(idx, item)}
                  className={`flex items-start gap-3 p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 transition-all ${
                    isShared ? 'cursor-default' : 'hover:bg-surface-container-high cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isShared}
                    checked={isDone}
                    onChange={() => {}}
                    className="mt-1 w-4 h-4 accent-secondary cursor-pointer disabled:cursor-default"
                  />
                  <div className="flex flex-col min-w-0 flex-1">
                    <span className={`font-body-md ${isDone ? 'line-through text-on-surface-variant' : 'text-on-surface font-medium'}`}>
                      {item.task || item.text}
                    </span>
                    <div className="flex flex-wrap items-center gap-3 mt-1">
                      {item.owner && (
                        <span className="font-label-sm text-primary">Owner: {item.owner}</span>
                      )}
                      {item.due_date && (
                        <span className="font-mono text-[11px] px-2 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          Due: {item.due_date}
                        </span>
                      )}
                    </div>
                  </div>
                  {item.start != null && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onSeek?.(item.start || 0)
                      }}
                      className="px-2 py-0.5 rounded bg-surface-container-highest font-mono text-[11px] text-secondary shrink-0"
                    >
                      {formatTimeShort(item.start || 0)}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Follow-Ups */}
      {followUps.length > 0 && (
        <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary">event_repeat</span>
            <h3 className="font-headline-sm font-bold text-on-surface">
              Open Follow-Ups ({followUps.length})
            </h3>
          </div>
          <div className="flex flex-col gap-2">
            {followUps.map((fu) => (
              <div
                key={fu.id}
                onClick={() => onSeek?.(fu.start || 0)}
                className="p-3 rounded-xl bg-surface-container-low hover:bg-surface-container-high border border-outline-variant/20 cursor-pointer flex items-start justify-between gap-3"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-bold text-primary">{fu.topic}</span>
                  <span className="text-xs text-on-surface-variant">{fu.details}</span>
                </div>
                <span className="font-mono text-[11px] text-secondary shrink-0">
                  {formatTimeShort(fu.start || 0)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Meeting Minutes */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-secondary">description</span>
            <h3 className="font-headline-sm font-bold text-on-surface">Meeting Minutes</h3>
          </div>
          {items.meeting_minutes && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(items.meeting_minutes)
                onCopySuccess?.('Meeting minutes copied to clipboard')
              }}
              className="px-3 py-1 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-xs font-semibold text-on-surface flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[14px] text-primary">content_copy</span>
              Copy Minutes
            </button>
          )}
        </div>
        {minutesSections.length > 0 ? (
          <div className="flex flex-col gap-3">
            {minutesSections.map((sec, idx) => (
              <div key={idx} className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20">
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-sm text-on-surface">{sec.heading}</span>
                  <span className="font-mono text-[11px] text-primary">{sec.time_range}</span>
                </div>
                <p className="font-body-sm text-on-surface-variant leading-relaxed">{sec.summary}</p>
              </div>
            ))}
          </div>
        ) : (
          <pre className="whitespace-pre-wrap font-body-sm text-on-surface-variant">{items.meeting_minutes}</pre>
        )}
      </div>
    </div>
  )
}

export function PodcastLensView({
  lensOutput,
  isGenerating,
  isShared = false,
  onGenerate,
  onSeek,
  onCopySuccess,
}) {
  if (!lensOutput?.items) {
    return (
      <LensEmptyState
        lensLabel="Podcast"
        icon="podcasts"
        description="Produce ready-to-publish show notes, a copyable YouTube chapter list (00:00 Title), and verbatim quotable moments."
        isGenerating={isGenerating}
        isShared={isShared}
        onGenerate={onGenerate}
      />
    )
  }

  const items = lensOutput.items
  const chapterListText = items.chapter_list_text || (items.chapter_list || []).join('\n')
  const chapterNotes = items.chapter_notes || []
  const quotes = items.quotable_moments || []

  return (
    <div className="flex flex-col gap-5">
      <LensStatusHeader
        lensLabel="Podcast"
        lensOutput={lensOutput}
        isGenerating={isGenerating}
        isShared={isShared}
        onGenerate={onGenerate}
      />

      {/* Show Notes */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-primary">article</span>
            <h3 className="font-headline-sm font-bold text-on-surface">Episode Show Notes</h3>
          </div>
          {items.show_notes && (
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(items.show_notes)
                onCopySuccess?.('Show notes copied to clipboard')
              }}
              className="px-3 py-1 rounded-lg bg-surface-container-high hover:bg-surface-container-highest text-xs font-semibold text-on-surface flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[14px] text-primary">content_copy</span>
              Copy Show Notes
            </button>
          )}
        </div>
        <pre className="whitespace-pre-wrap font-body-sm text-on-surface leading-relaxed">
          {items.show_notes}
        </pre>
      </div>

      {/* Copyable YouTube-Style Chapter List */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-secondary">format_list_numbered</span>
            <h3 className="font-headline-sm font-bold text-on-surface">
              Chapter Timestamps (YouTube Ready)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(chapterListText)
              onCopySuccess?.('Chapter timestamps copied to clipboard')
            }}
            className="px-3 py-1 rounded-lg bg-secondary/15 hover:bg-secondary/25 text-secondary border border-secondary/30 text-xs font-bold flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[14px]">content_copy</span>
            Copy Chapter List
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-surface-container-lowest border border-outline-variant/25 font-mono text-xs text-on-surface flex flex-col gap-1.5">
          {chapterNotes.length > 0 ? (
            chapterNotes.map((c, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSeek?.(c.start || 0)}
                className="text-left hover:text-secondary transition-colors flex items-center gap-2"
              >
                <span className="text-primary font-bold">{c.timestamp_str}</span>
                <span>{c.title}</span>
              </button>
            ))
          ) : (
            (items.chapter_list || []).map((line, idx) => <div key={idx}>{line}</div>)
          )}
        </div>
      </div>

      {/* Verbatim Quotable Moments */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-primary">format_quote</span>
          <h3 className="font-headline-sm font-bold text-on-surface">
            Verbatim Quotable Moments ({quotes.length})
          </h3>
        </div>
        {quotes.length === 0 ? (
          <p className="text-xs text-on-surface-variant">No verbatim quotable moments extracted yet.</p>
        ) : (
          <div className="flex flex-col gap-3">
            {quotes.map((q) => (
              <div
                key={q.id}
                className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex flex-col gap-1">
                  <p className="font-body-md text-on-surface italic leading-relaxed">
                    "{q.quote}"
                  </p>
                  <span className="text-[11px] font-mono text-primary">
                    {q.speaker} • {q.time_formatted || formatTimeShort(q.timestamp || 0)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onSeek?.(q.timestamp ?? q.start ?? 0)}
                  className="px-3.5 py-2 rounded-full bg-secondary text-on-secondary text-xs font-bold flex items-center gap-1 shrink-0 self-start sm:self-center"
                >
                  <span className="material-symbols-outlined text-[15px]">play_arrow</span>
                  Play Clip
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function ExportTabView({
  results,
  activeLens = 'overview',
  onDownloadFormat,
  onCopySuccess,
  redactPii = false,
  onToggleRedactPii,
  onPushIntegration,
  isShared = false,
}) {
  const [lensScope, setLensScope] = useState('all')
  const redactionCounts = results?.pii_redaction?.counts || null

  const lensGroups = [
    {
      id: 'overview',
      title: 'Overview Exports',
      icon: 'dashboard',
      subtitle: 'Transcripts, subtitles, printable reports & structured data',
      formats: [
        { label: 'Printable Report (HTML/PDF)', desc: 'Browser-ready executive report & print stylesheet', fmt: 'html', icon: 'picture_as_pdf' },
        { label: 'Markdown Summary (.md)', desc: 'Clean GitHub Flavored Markdown brief & chapters', fmt: 'md', icon: 'markdown' },
        { label: 'SubRip Subtitles (.srt)', desc: 'Universal timestamped subtitle track', fmt: 'srt', icon: 'subtitles' },
        { label: 'WebVTT Subtitles (.vtt)', desc: 'HTML5 native caption track', fmt: 'vtt', icon: 'closed_caption' },
        { label: 'Timestamped Text (.txt)', desc: 'Plain-text transcript with chapter headings', fmt: 'txt', icon: 'description' },
        { label: 'Full JSON Document (.json)', desc: 'Complete structured API data payload', fmt: 'json', icon: 'code' },
      ],
    },
    {
      id: 'study',
      title: 'Study Exports',
      icon: 'school',
      subtitle: 'Study decks & Word workbooks with chapter keyframes embedded',
      formats: [
        { label: 'Word Study Report (.docx)', desc: 'Formatted study notes, cue cards, quiz & chapter visuals', fmt: 'docx', icon: 'article' },
        { label: 'PowerPoint Slides (.pptx)', desc: 'Slide deck from study takeaways & chapter thumbnails', fmt: 'pptx', icon: 'slideshow' },
        { label: 'Cue Cards for Anki / Quizlet (.txt)', desc: 'One card per line, ready to import into a flashcard app', fmt: 'cards', icon: 'style' },
      ],
    },
    {
      id: 'meeting',
      title: 'Meeting Exports',
      icon: 'groups',
      subtitle: 'Action items, decisions, follow-ups & structured minutes',
      formats: [
        { label: 'Meeting Minutes (.docx)', desc: 'Word document with decisions, owners & action items', fmt: 'meeting/docx', icon: 'assignment' },
        { label: 'Meeting Minutes (.md)', desc: 'Shareable Markdown minutes with decision log', fmt: 'meeting/md', icon: 'markdown' },
      ],
    },
    {
      id: 'podcast',
      title: 'Podcast Exports',
      icon: 'podcasts',
      subtitle: 'Episode show notes, quotable moments & YouTube chapters',
      formats: [
        { label: 'Show Notes (.md)', desc: 'Markdown episode notes, highlights & verbatim quotes', fmt: 'podcast/md', icon: 'podcasts' },
        { label: 'Plain Chapter List (.txt)', desc: 'Copyable 00:00 Title timestamp list for YouTube/feeds', fmt: 'podcast/chapters', icon: 'format_list_numbered' },
      ],
    },
  ]

  const visibleGroups = lensScope === 'active'
    ? lensGroups.filter((g) => g.id === (activeLens || 'overview'))
    : lensGroups

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-surface-container border border-outline-variant/25">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[16px] text-primary">download</span>
            Formats Grouped by Lens
          </span>
          {typeof onToggleRedactPii === 'function' && (
            <label className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-xs font-semibold text-on-surface cursor-pointer">
              <input
                type="checkbox"
                checked={redactPii}
                onChange={(e) => onToggleRedactPii(e.target.checked)}
                className="accent-secondary"
              />
              <span>Redact PII in Exports</span>
              {redactPii && redactionCounts && (
                <span className="px-1.5 py-0.2 rounded bg-secondary/15 text-secondary font-mono text-[10px]">
                  {redactionCounts.total || 0} masked
                </span>
              )}
            </label>
          )}
        </div>
        <div className="inline-flex p-0.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30">
          <button
            type="button"
            onClick={() => setLensScope('all')}
            className={`px-3 py-1 rounded-md text-xs font-bold transition-colors ${
              lensScope === 'all' ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            All Lenses
          </button>
          <button
            type="button"
            onClick={() => setLensScope('active')}
            className={`px-3 py-1 rounded-md text-xs font-bold capitalize transition-colors ${
              lensScope === 'active' ? 'bg-secondary text-on-secondary' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Active: {activeLens || 'overview'}
          </button>
        </div>
      </div>

      {visibleGroups.map((group) => {
        const isCurrentLens = group.id === (activeLens || 'overview')
        return (
          <div
            key={group.id}
            className={`p-5 rounded-2xl border flex flex-col gap-3 ${
              isCurrentLens
                ? 'bg-surface-container-high/50 border-primary/40 shadow-md'
                : 'bg-surface-container border-outline-variant/25'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-primary">{group.icon}</span>
                <div className="flex flex-col">
                  <span className="font-headline-sm text-sm font-bold text-on-surface flex items-center gap-2">
                    {group.title}
                    {isCurrentLens && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary/15 text-secondary border border-secondary/30">
                        Active Lens
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-on-surface-variant">{group.subtitle}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {group.formats.map((item) => (
                <button
                  key={item.fmt}
                  type="button"
                  onClick={() => onDownloadFormat?.(item.fmt, group.id)}
                  className="p-3.5 rounded-xl bg-surface-container-lowest/80 hover:bg-surface-container-high border border-outline-variant/25 transition-all text-left flex items-center justify-between gap-3 group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-body-md text-sm font-bold text-on-surface group-hover:text-primary transition-colors truncate">
                        {item.label}
                      </span>
                      <span className="font-body-sm text-xs text-on-surface-variant truncate">
                        {item.desc}
                      </span>
                    </div>
                  </div>
                  <span className="material-symbols-outlined text-[18px] text-secondary shrink-0">download</span>
                </button>
              ))}
            </div>
          </div>
        )
      })}

      {/* Raw JSON Data Preview (moved here from top tabs) */}
      <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-headline-sm text-headline-sm text-on-surface font-bold">
            Raw Data (JSON)
          </span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(JSON.stringify(results, null, 2))
              onCopySuccess?.('Full JSON copied to clipboard')
            }}
            className="px-3 py-1.5 rounded-full bg-surface-container-high text-xs font-label-md text-secondary hover:bg-surface-container-highest flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[14px]">content_copy</span>
            Copy JSON
          </button>
        </div>
        <pre className="p-4 rounded-xl bg-surface-container-lowest border border-outline-variant/30 text-xs font-code-sm text-on-surface overflow-x-auto max-h-[420px]">
          {JSON.stringify(results, null, 2)}
        </pre>
      </div>

      {!isShared && typeof onPushIntegration === 'function' && (
        <div className="p-5 rounded-2xl bg-surface-container border border-outline-variant/30 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-headline-sm text-sm font-bold text-on-surface flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-secondary">send</span>
              Send to Connected Integrations
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onPushIntegration('email')}
              className="px-3.5 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-bold text-on-surface flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px] text-primary">mail</span>
              Email Digest
            </button>
            <button
              type="button"
              onClick={() => onPushIntegration('slack')}
              className="px-3.5 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-bold text-on-surface flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px] text-secondary">forum</span>
              Post to Slack
            </button>
            <button
              type="button"
              onClick={() => onPushIntegration('notion')}
              className="px-3.5 py-2 rounded-xl bg-surface-container-high hover:bg-surface-container-highest border border-outline-variant/30 text-xs font-bold text-on-surface flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[16px] text-primary">article</span>
              Export to Notion
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
