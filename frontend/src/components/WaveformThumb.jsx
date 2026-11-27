import React from 'react'

export default function WaveformThumb({
  seed = 'echotag',
  status = 'done',
  className = 'w-14 h-14',
  barCount = 14,
}) {
  // Deterministic pseudo-random bar heights from seed string
  const bars = React.useMemo(() => {
    let hash = 0
    for (let i = 0; i < seed.length; i++) {
      hash = (hash << 5) - hash + seed.charCodeAt(i)
      hash |= 0
    }
    const heights = []
    for (let i = 0; i < barCount; i++) {
      // Linear congruential generator step
      hash = Math.imul(hash ^ (hash >>> 16), 2246822507) >>> 0
      const val = 20 + (hash % 75) // height percentage between 20% and 95%
      heights.push(val)
    }
    return heights
  }, [seed, barCount])

  const isFailed = status === 'failed'
  const isProcessing = ['queued', 'transcribing', 'segmenting', 'summarizing'].includes(status)

  const gradientId = `wave-grad-${seed.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)}`

  return (
    <div
      className={`relative rounded-lg overflow-hidden flex items-center justify-center p-1.5 border border-outline-variant/30 ${
        isFailed
          ? 'bg-gradient-to-br from-[#3b1219] to-surface-container-lowest'
          : isProcessing
          ? 'bg-gradient-to-br from-surface-container-high to-surface-container-lowest animate-pulse'
          : 'bg-gradient-to-br from-[#1b1724] via-surface-container to-surface-container-lowest'
      } ${className}`}
    >
      <svg
        viewBox="0 0 100 60"
        className="w-full h-full"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            {isFailed ? (
              <>
                <stop offset="0%" stopColor="#ff5449" />
                <stop offset="100%" stopColor="#93000a" />
              </>
            ) : isProcessing ? (
              <>
                <stop offset="0%" stopColor="#d6baff" />
                <stop offset="100%" stopColor="#ab73ff" />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="#ab73ff" />
                <stop offset="50%" stopColor="#68d3ff" />
                <stop offset="100%" stopColor="#53e076" />
              </>
            )}
          </linearGradient>
        </defs>

        {bars.map((h, i) => {
          const width = 100 / (barCount * 1.5)
          const gap = width * 0.5
          const x = i * (width + gap) + gap / 2
          const y = (60 - (h * 60) / 100) / 2
          const barHeight = (h * 60) / 100

          return (
            <rect
              key={i}
              x={x}
              y={y}
              width={width}
              height={barHeight}
              rx={width / 2}
              fill={`url(#${gradientId})`}
              opacity={0.85}
            />
          )
        })}
      </svg>
    </div>
  )
}
