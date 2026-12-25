import React, { useRef, useEffect, useMemo, useState } from 'react'

/**
 * Renders the transcript with:
 * - Currently-playing sentence highlighted (karaoke-style)
 * - Auto-scroll to keep active sentence visible
 * - Filler words highlighted inline
 * - Speaker badge with interactive click-to-rename
 * - Inline sentence text editing
 * - Click on sentence to seek
 */
export default function TranscriptPanel({
  transcript = [],
  currentTime = 0,
  onSeek,
  onRenameSpeaker,
  onEditSentence,
  readOnly = false,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [editingSpeaker, setEditingSpeaker] = useState(null) // e.g. "Speaker 1"
  const [newSpeakerName, setNewSpeakerName] = useState('')
  const [editingSentenceIdx, setEditingSentenceIdx] = useState(null)
  const [editingSentenceText, setEditingSentenceText] = useState('')

  const activeIdx = useMemo(
    () => transcript.findLastIndex?.((seg) => seg.start <= currentTime) ?? -1,
    [transcript, currentTime]
  )
  const panelRef = useRef(null)
  const itemRefs = useRef([])

  // Auto-scroll to active sentence when not actively searching
  useEffect(() => {
    if (!searchQuery && activeIdx >= 0 && itemRefs.current[activeIdx] && editingSentenceIdx === null) {
      itemRefs.current[activeIdx].scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [activeIdx, searchQuery, editingSentenceIdx])

  // Filter matching sentence indices
  const matchingIndices = useMemo(() => {
    if (!searchQuery.trim()) return []
    const q = searchQuery.toLowerCase()
    return transcript
      .map((seg, idx) => (seg.text.toLowerCase().includes(q) ? idx : -1))
      .filter((idx) => idx !== -1)
  }, [transcript, searchQuery])

  function handleStartRename(e, speaker) {
    e.stopPropagation()
    setEditingSpeaker(speaker)
    setNewSpeakerName(speaker)
  }

  function handleSaveRename(e) {
    e.stopPropagation()
    if (newSpeakerName.trim() && newSpeakerName.trim() !== editingSpeaker) {
      onRenameSpeaker?.(editingSpeaker, newSpeakerName.trim())
    }
    setEditingSpeaker(null)
  }

  function handleStartEditSentence(e, idx, text) {
    e.stopPropagation()
    setEditingSentenceIdx(idx)
    setEditingSentenceText(text)
  }

  function handleSaveEditSentence(e, idx) {
    e.stopPropagation()
    if (editingSentenceText.trim()) {
      onEditSentence?.(idx, editingSentenceText.trim())
    }
    setEditingSentenceIdx(null)
  }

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
      {/* Search Header & Rename Modal Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-outline-variant/20 mb-3">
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

        <div className="flex items-center gap-2">
          {searchQuery && (
            <span className="font-mono text-xs text-on-surface-variant">
              {matchingIndices.length} {matchingIndices.length === 1 ? 'match' : 'matches'}
            </span>
          )}
          {!readOnly && (
            <span className="font-label-sm text-[11px] text-on-surface-variant bg-surface-container px-2 py-1 rounded border border-outline-variant/30">
              Click speaker badge to rename • Click pencil to edit text
            </span>
          )}
        </div>
      </div>

      {/* Speaker Rename Inline Modal */}
      {editingSpeaker && (
        <div className="mb-3 p-3 rounded-xl bg-surface-container-high border border-primary/40 flex items-center justify-between gap-3 animate-fadeIn">
          <div className="flex items-center gap-2 flex-1">
            <span className="text-xs font-semibold text-primary">Rename "{editingSpeaker}":</span>
            <input
              type="text"
              value={newSpeakerName}
              onChange={(e) => setNewSpeakerName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSaveRename(e)}
              placeholder="e.g. Prof. Rao, Dr. Nair, Host"
              className="bg-surface-container-lowest text-xs text-on-surface px-3 py-1.5 rounded-lg border border-primary/50 outline-none flex-1 max-w-xs focus:ring-1 focus:ring-primary"
              autoFocus
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleSaveRename}
              className="px-3 py-1 rounded-lg bg-primary text-on-primary text-xs font-bold"
            >
              Update All
            </button>
            <button
              onClick={() => setEditingSpeaker(null)}
              className="px-2.5 py-1 rounded-lg bg-surface-container text-on-surface-variant text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Transcript Items */}
      <div ref={panelRef} className="flex-1 overflow-y-auto space-y-1.5 pr-1 max-h-[550px] no-scrollbar">
        {transcript.map((seg, idx) => {
          const isActive = idx === activeIdx
          const isSpeaker2 = seg.speaker && (seg.speaker.includes('2') || seg.speaker.includes('Guest'))
          const isEditingThis = editingSentenceIdx === idx

          return (
            <div
              key={idx}
              ref={(el) => (itemRefs.current[idx] = el)}
              onClick={() => !isEditingThis && onSeek?.(seg.start)}
              className={`p-2.5 sm:p-3 rounded-xl transition-all duration-150 flex items-start gap-3 border group ${
                isEditingThis
                  ? 'bg-surface-container-high border-primary/50 cursor-default'
                  : isActive
                  ? 'bg-primary/10 border-primary/40 shadow-[0_0_16px_rgba(171,115,255,0.15)] cursor-pointer'
                  : 'bg-transparent border-transparent hover:bg-surface-container-high/60 cursor-pointer'
              }`}
            >
              {/* Timestamp */}
              <span
                className={`font-mono text-xs pt-0.5 flex-shrink-0 min-w-[36px] ${
                  isActive ? 'text-primary font-bold' : 'text-on-surface-variant'
                }`}
              >
                {formatTime(seg.start)}
              </span>

              {/* Text with interactive speaker badge & filler/query highlighting */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  {seg.speaker && (
                    readOnly ? (
                      <span
                        className={`font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                          isSpeaker2
                            ? 'bg-tertiary/15 text-tertiary border-tertiary/30'
                            : 'bg-primary/15 text-primary border-primary/30'
                        }`}
                      >
                        <span>{seg.speaker}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleStartRename(e, seg.speaker)}
                        title="Click to rename speaker across all occurrences"
                        className={`font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border transition-all hover:scale-105 active:scale-95 flex items-center gap-1 ${
                          isSpeaker2
                            ? 'bg-tertiary/15 text-tertiary border-tertiary/30 hover:border-tertiary'
                            : 'bg-primary/15 text-primary border-primary/30 hover:border-primary'
                        }`}
                      >
                        <span>{seg.speaker}</span>
                        <span className="material-symbols-outlined text-[10px] opacity-60">edit</span>
                      </button>
                    )
                  )}

                  {!readOnly && !isEditingThis && (
                    <button
                      type="button"
                      onClick={(e) => handleStartEditSentence(e, idx, seg.text)}
                      className="opacity-0 group-hover:opacity-80 hover:!opacity-100 text-on-surface-variant hover:text-primary transition-opacity p-0.5"
                      title="Edit this sentence"
                    >
                      <span className="material-symbols-outlined text-[14px]">edit_note</span>
                    </button>
                  )}
                </div>

                {isEditingThis ? (
                  <div className="flex flex-col gap-2 mt-1">
                    <textarea
                      value={editingSentenceText}
                      onChange={(e) => setEditingSentenceText(e.target.value)}
                      rows={2}
                      className="w-full bg-surface-container-lowest text-xs sm:text-sm text-on-surface p-2 rounded-lg border border-primary/60 outline-none focus:ring-1 focus:ring-primary font-body"
                    />
                    <div className="flex items-center gap-2 self-end">
                      <button
                        onClick={(e) => handleSaveEditSentence(e, idx)}
                        className="px-2.5 py-1 rounded bg-primary text-on-primary text-xs font-bold"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => setEditingSentenceIdx(null)}
                        className="px-2 py-1 rounded bg-surface-container text-on-surface-variant text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <span
                    className={`font-body text-xs sm:text-sm leading-relaxed block ${
                      isActive ? 'text-on-surface font-medium' : 'text-on-surface-variant'
                    }`}
                  >
                    {highlightQueryAndFillers(seg.text)}
                  </span>
                )}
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
