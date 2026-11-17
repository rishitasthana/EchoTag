import React, { useRef, useEffect, useMemo, useState } from 'react'


/**
 * Renders the transcript with:
 * - Currently-playing sentence highlighted (karaoke-style)
 * - Auto-scroll to keep active sentence visible
 * - Filler words highlighted inline in a distinct colour
 * - Click on sentence to seek
 */
export default function TranscriptPanel({ transcript = [], currentTime, _fillerTimestamps = [], onSeek }) {
  const [searchQuery, setSearchQuery] = useState('')
  const activeIdx = useMemo(
    () => transcript.findLastIndex?.(seg => seg.start <= currentTime) ?? -1,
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
      .filter(idx => idx !== -1)
  }, [transcript, searchQuery])

  function highlightQueryAndFillers(text) {
    if (!searchQuery.trim()) {
      return highlightFillers(text)
    }
    const q = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(${q})`, 'gi')
    const parts = text.split(regex)
    // Use a fresh (non-global) test regex to avoid stateful lastIndex bug
    const testRegex = new RegExp(`^(${q})$`, 'i')
    return parts.map((part, i) =>
      testRegex.test(part)
        ? <mark key={i} style={{
            background: 'rgba(245, 158, 11, 0.35)',
            color: '#fbbf24',
            borderRadius: '3px', padding: '0 3px', fontWeight: 600,
          }}>{part}</mark>
        : highlightFillers(part)
    )
  }

  function highlightFillers(text) {
    // Use a non-global regex for split to avoid capturing group issues, then
    // re-test each part with a fresh non-global regex to avoid lastIndex state bug.
    const splitRegex = /\b(um+|uh+|uh-huh|hmm+|hm+|like|you\s+know|basically|literally|honestly|right)\b/gi
    const testRegex = /^(um+|uh+|uh-huh|hmm+|hm+|like|you\s+know|basically|literally|honestly|right)$/i
    const parts = text.split(splitRegex)
    return parts.map((part, i) =>
      testRegex.test(part)
        ? <mark key={i} style={{
            background: 'rgba(168,85,247,0.2)',
            color: 'var(--filler-color)',
            borderRadius: '3px', padding: '0 2px',
          }}>{part}</mark>
        : part
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header & Search Bar */}
      <div style={{
        padding: '12px 16px 8px',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
        display: 'flex', flexDirection: 'column', gap: '8px',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <p style={{
            fontFamily: 'var(--font-heading)', fontSize: '13px', fontWeight: 600,
            color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em',
          }}>
            Transcript · {transcript.length} sentences
          </p>
          {searchQuery.trim() && (
            <span style={{ fontSize: '11px', color: 'var(--accent-light)', fontWeight: 600 }}>
              {matchingIndices.length} {matchingIndices.length === 1 ? 'match' : 'matches'}
            </span>
          )}
        </div>

        {/* Search input */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <input
            type="text"
            placeholder="🔍 Search transcript..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '6px 28px 6px 10px',
              fontSize: '12px',
              background: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--r-md)',
              outline: 'none',
            }}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              style={{
                position: 'absolute', right: 8, color: 'var(--text-muted)',
                fontSize: '12px', cursor: 'pointer',
              }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      <div ref={panelRef} style={{
        flex: 1, overflowY: 'auto',
        padding: '12px 16px',
        display: 'flex', flexDirection: 'column', gap: '6px',
      }}>
        {transcript.map((seg, idx) => {
          const isActive = idx === activeIdx

          return (
            <div
              key={idx}
              ref={el => itemRefs.current[idx] = el}
              id={`transcript-seg-${idx}`}
              onClick={() => onSeek?.(seg.start)}
              style={{
                padding: '8px 12px',
                borderRadius: 'var(--r-md)',
                cursor: 'pointer',
                background: isActive
                  ? 'rgba(124,58,237,0.12)'
                  : 'transparent',
                border: isActive
                  ? '1px solid rgba(124,58,237,0.35)'
                  : '1px solid transparent',
                transition: 'all 0.2s ease',
                animation: isActive ? 'karaoke-glow 2s ease-in-out infinite' : 'none',
                display: 'flex', gap: '10px', alignItems: 'flex-start',
              }}
              onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = 'var(--bg-elevated)' }}
              onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent' }}
            >
              {/* Timestamp */}
              <span style={{
                fontFamily: 'var(--font-mono)', fontSize: '11px',
                color: isActive ? 'var(--accent-light)' : 'var(--text-muted)',
                flexShrink: 0, paddingTop: '2px', minWidth: 34,
              }}>
                {formatTime(seg.start)}
              </span>

              {/* Text with speaker badge & filler/query highlighting */}
              <div style={{ flex: 1 }}>
                {seg.speaker && (
                  <span style={{
                    fontSize: '10px',
                    padding: '1px 6px',
                    borderRadius: '4px',
                    background: seg.speaker.includes('2') ? 'rgba(59, 130, 246, 0.2)' : 'rgba(124, 58, 237, 0.2)',
                    color: seg.speaker.includes('2') ? '#60a5fa' : 'var(--accent-light)',
                    fontFamily: 'var(--font-mono)',
                    marginRight: '6px',
                    fontWeight: 600,
                    display: 'inline-block',
                  }}>
                    {seg.speaker}
                  </span>
                )}
                <span style={{
                  fontSize: '14px', lineHeight: 1.6,
                  color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: isActive ? 500 : 400,
                  transition: 'color 0.2s ease',
                }}>
                  {highlightQueryAndFillers(seg.text)}
                </span>
              </div>
            </div>
          )
        })}

        {transcript.length === 0 && (
          <p style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '16px', textAlign: 'center' }}>
            Transcript will appear here.
          </p>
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
