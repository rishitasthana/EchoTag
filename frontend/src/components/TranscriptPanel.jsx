import React, { useRef, useEffect, useMemo } from 'react'

const FILLER_REGEX = /\b(um+|uh+|uh-huh|hmm+|hm+|like|you\s+know|basically|literally|honestly|right)\b/gi

/**
 * Renders the transcript with:
 * - Currently-playing sentence highlighted (karaoke-style)
 * - Auto-scroll to keep active sentence visible
 * - Filler words highlighted inline in a distinct colour
 * - Click on sentence to seek
 */
export default function TranscriptPanel({ transcript = [], currentTime, fillerTimestamps = [], onSeek }) {
  const activeIdx = transcript.findLastIndex?.(seg => seg.start <= currentTime) ?? -1
  const panelRef = useRef(null)
  const itemRefs = useRef([])

  // Auto-scroll
  useEffect(() => {
    if (activeIdx >= 0 && itemRefs.current[activeIdx]) {
      itemRefs.current[activeIdx].scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [activeIdx])

  // Build a Set of filler timestamps (floored to 1 decimal) for fast lookup
  const fillerSet = useMemo(() => new Set(fillerTimestamps.map(t => Math.round(t * 10))), [fillerTimestamps])

  function highlightFillers(text) {
    const parts = text.split(FILLER_REGEX)
    return parts.map((part, i) =>
      FILLER_REGEX.test(part)
        ? <mark key={i} style={{
            background: 'rgba(168,85,247,0.2)',
            color: 'var(--filler-color)',
            borderRadius: '3px', padding: '0 2px',
          }}>{part}</mark>
        : part
    )
  }

  // Reset regex lastIndex between renders (global regex is stateful)
  FILLER_REGEX.lastIndex = 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{
        padding: '12px 16px 8px',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
      }}>
        <p style={{
          fontFamily: 'var(--font-heading)', fontSize: '13px', fontWeight: 600,
          color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em',
        }}>
          Transcript · {transcript.length} sentences
        </p>
      </div>

      <div ref={panelRef} style={{
        flex: 1, overflowY: 'auto',
        padding: '12px 16px',
        display: 'flex', flexDirection: 'column', gap: '6px',
      }}>
        {transcript.map((seg, idx) => {
          const isActive = idx === activeIdx
          FILLER_REGEX.lastIndex = 0
          const hasFiller = FILLER_REGEX.test(seg.text)
          FILLER_REGEX.lastIndex = 0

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

              {/* Text with filler highlighting */}
              <p style={{
                fontSize: '14px', lineHeight: 1.6,
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                fontWeight: isActive ? 500 : 400,
                transition: 'color 0.2s ease',
              }}>
                {highlightFillers(seg.text)}
              </p>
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
