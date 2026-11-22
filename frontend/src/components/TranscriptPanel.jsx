import React, { useRef, useEffect, useMemo, useState } from 'react'

/**
 * Renders the transcript with:
 * - Currently-playing sentence highlighted (karaoke-style)
 * - Auto-scroll to keep active sentence visible
 * - Filler words highlighted inline in distinct purple pill wash
 * - Speaker badges (Speaker 1 / Speaker 2)
 * - Click on sentence to seek
 */
export default function TranscriptPanel({ transcript = [], currentTime = 0, onSeek }) {
  const [searchQuery, setSearchQuery] = useState('')
  const activeIdx = useMemo(
    () => transcript.findLastIndex?.((seg) => seg.start <= currentTime) ?? -1,
    [transcript, currentTime]
  )
  const panelRef = useRef(null)
  const itemRefs = useRef([])

  // Auto-scroll to active sentence when not actively searching
  useEffect(() => {
    if (!searchQuery && activeIdx >= 0 && itemRefs.current[activeIdx]) {
      itemRefs.current[activeIdx].scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [activeIdx, searchQuery])

  // Filter matching sentence indices
  const matchingIndices = useMemo(() => {
    if (!searchQuery.trim()) return []
    const q = searchQuery.toLowerCase()
    return transcript
      .map((seg, idx) => (seg.text.toLowerCase().includes(q) ? idx : -1))
      .filter((idx) => idx !== -1)
  }, [transcript, searchQuery])

  function highlightQueryAndFillers(text) {
    if (!searchQuery.trim()) {
      return highlightFillers(text)
    }
    const q = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(${q})`, 'gi')
    const parts = text.split(regex)
    const testRegex = new RegExp(`^(${q})$`, 'i')
    return parts.map((part, i) =>
      testRegex.test(part) ? (
        <mark
          key={i}
          className="bg-secondary/30 text-secondary px-1 py-0.5 rounded font-semibold"
        >
          {part}
        </mark>
      ) : (
        highlightFillers(part)
      )
    )
  }

  function highlightFillers(text) {
    const splitRegex = /\b(um+|uh+|uh-huh|hmm+|hm+|like|you\s+know|basically|literally|honestly|right)\b/gi
    const testRegex = /^(um+|uh+|uh-huh|hmm+|hm+|like|you\s+know|basically|literally|honestly|right)$/i
    const parts = text.split(splitRegex)
    return parts.map((part, i) =>
      testRegex.test(part) ? (
        <mark
          key={i}
          className="bg-primary/20 text-primary-fixed border border-primary/30 px-1 py-0.2 rounded text-[13px] font-medium"
        >
          {part}
        </mark>
      ) : (
        part
      )
    )
  }

  return (
    <div className="flex flex-col h-full flex-1">
      {/* Search Header */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-outline-variant/20 mb-3">
        <div className="relative flex-1 max-w-sm">
          <span className="material-symbols-outlined absolute left-3 top-2.5 text-[18px] text-on-surface-variant">
            search
          </span>
          <input
            type="text"
            placeholder="Search transcript..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-surface-container-high text-xs sm:text-sm text-on-surface pl-9 pr-8 py-2 rounded-lg border border-outline-variant/30 focus:outline-none focus:border-primary/50"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-2 text-on-surface-variant hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          )}
        </div>

        {searchQuery && (
          <span className="font-mono text-xs text-on-surface-variant">
            {matchingIndices.length} {matchingIndices.length === 1 ? 'match' : 'matches'}
          </span>
        )}
      </div>

      {/* Transcript Items */}
      <div ref={panelRef} className="flex-1 overflow-y-auto space-y-1.5 pr-1 max-h-[550px] no-scrollbar">
        {transcript.map((seg, idx) => {
          const isActive = idx === activeIdx
          const isSpeaker2 = seg.speaker && seg.speaker.includes('2')

          return (
            <div
              key={idx}
              ref={(el) => (itemRefs.current[idx] = el)}
              onClick={() => onSeek?.(seg.start)}
              className={`p-2.5 sm:p-3 rounded-xl cursor-pointer transition-all duration-150 flex items-start gap-3 border ${
                isActive
                  ? 'bg-primary/10 border-primary/40 shadow-[0_0_16px_rgba(171,115,255,0.15)]'
                  : 'bg-transparent border-transparent hover:bg-surface-container-high/60'
              }`}
            >
              {/* Timestamp */}
              <span className={`font-mono text-xs pt-0.5 flex-shrink-0 min-w-[36px] ${
                isActive ? 'text-primary font-bold' : 'text-on-surface-variant'
              }`}>
                {formatTime(seg.start)}
              </span>

              {/* Text with speaker badge & filler/query highlighting */}
              <div className="flex-1 min-w-0">
                {seg.speaker && (
                  <span
                    className={`inline-block font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded-full mr-2 border ${
                      isSpeaker2
                        ? 'bg-tertiary/15 text-tertiary border-tertiary/30'
                        : 'bg-primary/15 text-primary border-primary/30'
                    }`}
                  >
                    {seg.speaker}
                  </span>
                )}
                <span
                  className={`font-body text-xs sm:text-sm leading-relaxed ${
                    isActive ? 'text-on-surface font-medium' : 'text-on-surface-variant'
                  }`}
                >
                  {highlightQueryAndFillers(seg.text)}
                </span>
              </div>
            </div>
          )
        })}

        {transcript.length === 0 && (
          <div className="p-8 text-center text-on-surface-variant text-sm font-body">
            Transcript is being synthesized…
          </div>
        )}
      </div>
    </div>
  )
}

function formatTime(s) {
  if (!isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}
