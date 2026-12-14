import React from 'react'

const STAGES = [
  { key: 'queued',       label: 'Queued',           icon: 'schedule' },
  { key: 'transcribing', label: 'Transcribing',     icon: 'mic' },
  { key: 'segmenting',   label: 'Finding chapters', icon: 'segment' },
  { key: 'summarizing',  label: 'Synthesizing',     icon: 'auto_awesome' },
  { key: 'done',         label: 'Complete',         icon: 'check_circle' },
]

const STAGE_ORDER = STAGES.map(s => s.key)

function stageIndex(status) {
  const idx = STAGE_ORDER.indexOf(status)
  return idx === -1 ? 0 : idx
}

export default function StatusPoller({ status, error }) {
  const currentIdx = stageIndex(status)
  const isFailed = status === 'failed'

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      padding: '24px 28px',
      borderRadius: 'var(--r-lg)',
      background: 'var(--bg-elevated)',
      border: '1px solid var(--border)',
      minWidth: '280px',
    }}>
      <p style={{ color: 'var(--text-secondary)', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: 600 }}>
        Processing status
      </p>

      {STAGES.map((stage, idx) => {
        const isDone = !isFailed && idx < currentIdx
        const isActive = !isFailed && idx === currentIdx
        const isPending = idx > currentIdx

        return (
          <div key={stage.key} style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            opacity: isPending ? 0.35 : 1,
            transition: 'all 0.3s ease',
            animation: isActive ? 'fadeIn 0.4s ease' : 'none',
          }}>
            <div style={{
              width: '28px', height: '28px',
              borderRadius: '50%',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '13px',
              background: isDone
                ? 'rgba(16,185,129,0.2)'
                : isActive
                ? 'rgba(124,58,237,0.25)'
                : 'var(--bg-glass)',
              border: isDone
                ? '1px solid rgba(16,185,129,0.5)'
                : isActive
                ? '1px solid var(--accent)'
                : '1px solid var(--border)',
              transition: 'all 0.3s ease',
              flexShrink: 0,
            }}>
              {isDone ? (
                <span className="material-symbols-outlined text-[15px]" style={{ color: 'var(--success)' }}>check</span>
              ) : isActive ? (
                <span className="spinner" style={{ width: 14, height: 14 }} />
              ) : (
                <span className="material-symbols-outlined text-[15px]" style={{ color: 'var(--text-secondary)' }}>{stage.icon}</span>
              )}
            </div>

            <div style={{ flex: 1 }}>
              <p style={{
                fontSize: '14px',
                fontWeight: isActive ? 600 : 400,
                color: isDone
                  ? 'var(--success)'
                  : isActive
                  ? 'var(--accent-light)'
                  : 'var(--text-secondary)',
                transition: 'color 0.3s ease',
              }}>
                {stage.label}
              </p>
            </div>
          </div>
        )
      })}

      {isFailed && (
        <div style={{
          marginTop: '8px',
          padding: '10px 14px',
          background: 'rgba(239,68,68,0.1)',
          border: '1px solid rgba(239,68,68,0.3)',
          borderRadius: 'var(--r-md)',
          color: 'var(--error)',
          fontSize: '13px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}>
          <span className="material-symbols-outlined text-[16px]">warning</span>
          <span>Processing failed: {error || 'Unknown error'}</span>
        </div>
      )}
    </div>
  )
}
