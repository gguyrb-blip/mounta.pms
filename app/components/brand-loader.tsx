// SANN loading states.
//
// The brand mark is a wide wordmark, so spinning it would just show the name
// upside down. The wordmark breathes instead, and the wave it is drawn from
// re-draws itself underneath — the same motif, still readable as SANN.
// Animations are in globals.css so they respect prefers-reduced-motion.
import React from 'react'
import { BRAND_NAME } from '@/lib/brand'

/** The S-A-N-N wave, redrawn as a single stroke. */
function Wave({ width = 132 }: { width?: number }) {
  return (
    <svg className="wave" width={width} height={16} viewBox="0 0 132 16" fill="none" aria-hidden>
      <path
        d="M4 11c6-9 12 5 18-1s12-9 18 0 12 9 18 0 12-9 18 0 12 9 18-1 12-5 18 2"
        stroke="var(--mt-terracotta)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Full-area loader — use where a page or panel has nothing to show yet.
 * `compact` shrinks the mark and the block for guest screens on a phone, where
 * the desktop size would push the real content below the fold.
 */
export function BrandLoader({ label = 'กำลังโหลด…', minHeight, compact }: {
  label?: string | null
  minHeight?: number | string
  compact?: boolean
}) {
  const height = minHeight ?? (compact ? 130 : 220)
  return (
    <div role="status" aria-live="polite"
      style={{ minHeight: height, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: compact ? 14 : 24 }}>
      <div className={`mt-loader${compact ? ' compact' : ''}`}>
        <img className="mark" src="/images/logo.png" alt={BRAND_NAME} />
        <Wave width={compact ? 92 : 132} />
        {label && <div className="label">{label}</div>}
      </div>
    </div>
  )
}

/**
 * Inline spinner for buttons and tight spaces.
 * `light` for use on a filled (terracotta / ink) button, where the default
 * terracotta-on-line ring would be invisible.
 */
export function BrandSpinner({ size = 16, light, style }: {
  size?: number
  light?: boolean
  style?: React.CSSProperties
}) {
  return (
    <span className={`mt-spin-ring${light ? ' light' : ''}`} role="status" aria-label="loading"
      style={{ width: size, height: size, ...style }} />
  )
}

/** Placeholder block for content whose shape is already known. */
export function BrandSkeleton({ height = 14, width = '100%', style }: {
  height?: number | string
  width?: number | string
  style?: React.CSSProperties
}) {
  return <div className="mt-skeleton" style={{ height, width, ...style }} aria-hidden />
}

export default BrandLoader
