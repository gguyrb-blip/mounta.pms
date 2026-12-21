'use client'
import React, { useState } from 'react'

export type RateLine = { date: string; rate: number }

export function RateBreakdownEditor({
  rateLines, channelRate, onChange,
}: {
  rateLines: RateLine[]
  channelRate: number
  onChange: (lines: RateLine[]) => void
}) {
  const [bulkRate, setBulkRate] = useState('')

  if (rateLines.length === 0) {
    return (
      <div style={{
        padding: 14,
        border: '1px dashed var(--sann-line)',
        borderRadius: 8,
        background: 'var(--sann-bg-2)',
        color: 'var(--sann-muted)',
        fontSize: 'var(--fs-caption)',
        textAlign: 'center',
      }}>
        Pick check-in & check-out dates to see the rate breakdown
      </div>
    )
  }

  function updateLine(idx: number, rate: number) {
    onChange(rateLines.map((r, i) => i === idx ? { ...r, rate } : r))
  }

  function applyBulk() {
    const n = Number(bulkRate)
    if (!n || isNaN(n)) return
    onChange(rateLines.map(r => ({ ...r, rate: n })))
    setBulkRate('')
  }

  function applyToWeekends() {
    const n = Number(bulkRate)
    if (!n || isNaN(n)) return
    onChange(rateLines.map(r => {
      const day = new Date(r.date + 'T00:00:00Z').getUTCDay()
      const isWeekend = day === 5 || day === 6 // Fri or Sat
      return isWeekend ? { ...r, rate: n } : r
    }))
    setBulkRate('')
  }

  const total = rateLines.reduce((s, r) => s + (Number(r.rate) || 0), 0)
  const avg = total / rateLines.length

  return (
    <div style={{ border: '1px solid var(--sann-line)', borderRadius: 10, overflow: 'hidden', background: 'var(--sann-bg-2)' }}>
      {/* Bulk-apply row */}
      <div style={{
        padding: '10px 14px',
        background: 'var(--sann-card)',
        borderBottom: '1px solid var(--sann-line)',
        display: 'flex',
        gap: 8,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}>
        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>Quick apply:</span>
        <input
          type="number"
          placeholder="฿"
          value={bulkRate}
          onChange={e => setBulkRate(e.target.value)}
          style={{
            width: 110, padding: '5px 10px', fontSize: 'var(--fs-caption)',
            border: '1px solid var(--sann-line)', borderRadius: 6,
            background: 'var(--sann-bg)', fontFamily: 'var(--ff-mono)',
          }}
        />
        <button type="button" onClick={applyBulk} disabled={!bulkRate}
          style={{ padding: '5px 10px', fontSize: 'var(--fs-caption)', fontWeight: 600, background: 'var(--sann-ink)', color: '#fff', border: 'none', borderRadius: 6, cursor: bulkRate ? 'pointer' : 'not-allowed', opacity: bulkRate ? 1 : 0.4 }}>
          All nights
        </button>
        <button type="button" onClick={applyToWeekends} disabled={!bulkRate}
          style={{ padding: '5px 10px', fontSize: 'var(--fs-caption)', fontWeight: 600, background: '#CA8A04', color: '#fff', border: 'none', borderRadius: 6, cursor: bulkRate ? 'pointer' : 'not-allowed', opacity: bulkRate ? 1 : 0.4 }}>
          Weekends only (Fri+Sat)
        </button>
      </div>

      {/* Lines */}
      <div style={{ maxHeight: 280, overflowY: 'auto' }}>
        {rateLines.map((line, i) => {
          const d = new Date(line.date + 'T00:00:00Z')
          const dayName = d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
          const dayNum  = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
          const isWeekend = d.getUTCDay() === 5 || d.getUTCDay() === 6
          const diff = channelRate > 0 ? Math.round(((line.rate - channelRate) / channelRate) * 100) : 0
          return (
            <div key={line.date} className="rate-line" style={{
              display: 'grid',
              gridTemplateColumns: '50px 1fr 120px 60px',
              gap: 10,
              padding: '8px 14px',
              alignItems: 'center',
              borderBottom: i < rateLines.length - 1 ? '1px solid var(--sann-line)' : 'none',
              background: isWeekend ? 'rgba(202, 138, 4, 0.06)' : 'transparent',
            }}>
              <span style={{
                fontSize: 'var(--fs-caption)',
                fontWeight: 700,
                color: isWeekend ? '#CA8A04' : 'var(--sann-muted)',
                fontFamily: 'var(--ff-mono)',
              }}>
                {dayName}
              </span>
              <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-ink)' }}>{dayNum}</span>
              <input
                type="number"
                value={line.rate}
                onChange={e => updateLine(i, Number(e.target.value) || 0)}
                style={{
                  padding: '6px 10px',
                  border: '1px solid var(--sann-line)',
                  borderRadius: 6,
                  fontSize: 'var(--fs-small)',
                  background: 'var(--sann-bg)',
                  fontFamily: 'var(--ff-mono)',
                  textAlign: 'right',
                }}
              />
              <span style={{
                fontSize: 'var(--fs-caption)',
                fontFamily: 'var(--ff-mono)',
                textAlign: 'right',
                color: diff > 0 ? '#16A34A' : diff < 0 ? '#B91C1C' : 'var(--sann-muted)',
              }}>
                {diff === 0 ? '=' : (diff > 0 ? '+' : '') + diff + '%'}
              </span>
            </div>
          )
        })}
      </div>

      {/* Total row */}
      <div style={{
        padding: '12px 14px',
        background: 'var(--sann-card)',
        borderTop: '1px solid var(--sann-line)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'baseline',
      }}>
        <span style={{ fontSize: 'var(--fs-caption)', color: 'var(--sann-muted)' }}>
          {rateLines.length} {rateLines.length === 1 ? 'night' : 'nights'} · avg ฿{Math.round(avg).toLocaleString()}/night
        </span>
        <span style={{ fontSize: 'var(--fs-heading)', fontWeight: 700, fontFamily: 'var(--ff-mono)' }}>
          ฿{total.toLocaleString()}
        </span>
      </div>
    </div>
  )
}
