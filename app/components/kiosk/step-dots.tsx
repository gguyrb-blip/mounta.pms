import React from 'react'

interface StepDotsProps {
  total: number
  current: number
  labels?: string[]
}

export default function StepDots({ total, current, labels }: StepDotsProps) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {Array.from({ length: total }, (_, i) => (
        <div key={i} style={{
          height: 6,
          width: i === current ? 22 : 6,
          borderRadius: 999,
          background: i < current
            ? 'var(--sann-success)'
            : i === current
              ? 'var(--sann-terracotta)'
              : 'var(--sann-line)',
          transition: 'width .2s ease, background .2s ease',
        }} title={labels?.[i]} />
      ))}
    </div>
  )
}
