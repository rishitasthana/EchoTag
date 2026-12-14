import React, { useEffect, useRef, useState } from 'react'

function formatTime(s) {
  if (!isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}

export default function ChapterSidebar({ chapters = [], currentTime, onChapterClick, onChapterUpdate }) {
  const activeIdx = chapters.findLastIndex?.(ch => ch.start <= currentTime) ?? -1
  const listRef = useRef(null)
  const itemRefs = useRef([])
  const [editingIdx, setEditingIdx] = useState(null)
  const [editTitle, setEditTitle] = useState('')

  // Auto-scroll active chapter into view
  useEffect(() => {
    if (activeIdx >= 0 && itemRefs.current[activeIdx] && editingIdx === null) {
      itemRefs.current[activeIdx].scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [activeIdx, editingIdx])

  const handleSaveTitle = (idx, e) => {
    e.stopPropagation()
    if (editTitle.trim() && onChapterUpdate) {
      onChapterUpdate(idx, editTitle.trim())
    }
    setEditingIdx(null)
  }

  const handleStartEdit = (idx, currentTitle, e) => {
    e.stopPropagation()
    setEditingIdx(idx)
    setEditTitle(currentTitle)
  }

  return (
    <div style={{
      display: 'flex', flexDirection: 'column', height: '100%',
    }}>
      <div style={{
        padding: '12px 16px 8px',
        borderBottom: '1px solid var(--border)',
        flexShrink: 0,
      }}>
        <p style={{
          fontFamily: 'var(--font-heading)', fontSize: '13px', fontWeight: 600,
          color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em',
        }}>
          Chapters · {chapters.length}
        </p>
      </div>

      <div ref={listRef} style={{
        flex: 1, overflowY: 'auto', padding: '8px',
        display: 'flex', flexDirection: 'column', gap: '4px',
      }}>
        {chapters.map((ch, idx) => {
          const isActive = idx === activeIdx
          const duration = ch.end - ch.start

          return (
            <button
              key={idx}
              id={`chapter-${idx}`}
              ref={el => itemRefs.current[idx] = el}
              onClick={() => onChapterClick?.(ch.start)}
              className={isActive ? 'glow-border' : ''}
              style={{
                width: '100%', textAlign: 'left',
                padding: '10px 12px',
                borderRadius: 'var(--r-md)',
                background: isActive
                  ? 'rgba(124,58,237,0.15)'
                  : 'transparent',
                border: isActive
                  ? '1px solid rgba(124,58,237,0.4)'
                  : '1px solid transparent',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
                animation: `fadeIn 0.35s ease both`,
                animationDelay: `${idx * 0.04}s`,
              }}
              onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = 'var(--bg-elevated)' }}
              onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent' }}
            >
              {/* Chapter number + time */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                <span style={{
                  fontFamily: 'var(--font-mono)', fontSize: '11px',
                  color: isActive ? 'var(--accent-light)' : 'var(--text-muted)',
                  minWidth: 38, flexShrink: 0,
                }}>
                  {formatTime(ch.start)}
                </span>
                {isActive && (
                  <span style={{
                    width: 6, height: 6, borderRadius: '50%',
                    background: 'var(--accent-light)',
                    animation: 'pulse 1.5s ease-in-out infinite',
                    flexShrink: 0,
                  }} />
                )}
                <span style={{
                  fontSize: '11px', color: 'var(--text-muted)',
                  marginLeft: 'auto', flexShrink: 0,
                }}>
                  {formatTime(duration)}
                </span>
              </div>

              {/* Title */}
              {editingIdx === idx ? (
                <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }} onClick={e => e.stopPropagation()}>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={e => setEditTitle(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleSaveTitle(idx, e) }}
                    autoFocus
                    style={{
                      flex: 1, fontSize: '12px', padding: '2px 6px',
                      background: 'var(--bg-base)', color: 'var(--text-primary)',
                      border: '1px solid var(--accent-light)', borderRadius: '4px',
                    }}
                  />
                  <button onClick={e => handleSaveTitle(idx, e)} aria-label="Save title" style={{ fontSize: '14px', color: 'var(--success)' }}>
                    <span className="material-symbols-outlined text-[15px]">check</span>
                  </button>
                  <button onClick={e => { e.stopPropagation(); setEditingIdx(null) }} aria-label="Cancel" style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
                    <span className="material-symbols-outlined text-[15px]">close</span>
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                  <p style={{
                    fontSize: '13px', fontWeight: isActive ? 600 : 500,
                    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                    lineHeight: 1.4, marginBottom: '4px', flex: 1,
                    display: '-webkit-box', WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical', overflow: 'hidden',
                  }}>
                    {ch.title || `Chapter ${idx + 1}`}
                  </p>
                  <button
                    title="Edit chapter title"
                    onClick={e => handleStartEdit(idx, ch.title || `Chapter ${idx + 1}`, e)}
                    style={{ fontSize: '12px', color: 'var(--text-muted)', opacity: 0.7, padding: '2px' }}
                  >
                    <span className="material-symbols-outlined text-[14px]">edit</span>
                  </button>
                </div>
              )}

              {/* Summary — only when active */}
              {isActive && ch.summary && (
                <p style={{
                  fontSize: '12px', color: 'var(--text-muted)',
                  lineHeight: 1.5, marginTop: '4px',
                  display: '-webkit-box', WebkitLineClamp: 3,
                  WebkitBoxOrient: 'vertical', overflow: 'hidden',
                }}>
                  {ch.summary}
                </p>
              )}
            </button>
          )
        })}

        {chapters.length === 0 && (
          <p style={{ color: 'var(--text-muted)', fontSize: '13px', padding: '16px', textAlign: 'center' }}>
            No chapters detected.
          </p>
        )}
      </div>
    </div>
  )
}
