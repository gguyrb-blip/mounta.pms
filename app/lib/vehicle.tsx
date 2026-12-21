// lib/vehicle — the cars a guest brings, as a tag.
//
// Kept out of special-requests on purpose. Those are a fixed list of five keys
// with a CHECK constraint behind them; this carries a COUNT and the plates
// themselves, which is data, not a key. Mixing them would have meant inventing
// `one_car`, `two_cars`, … and the plates still having nowhere to live.
//
// The tag exists because of a specific moment: somebody is at the gate, 200 m
// from the house, looking at a car they cannot place. The count on the booking
// list says whether that booking should have a car there at all; the plates on
// the booking page say which.
import React from 'react'

/** Trimmed, de-duplicated, order preserved — bay order is meaningful. */
export function cleanPlates(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of raw) {
    const s = String(v ?? '').trim()
    if (!s) continue
    const key = s.replace(/\s+/g, '').toUpperCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}

/**
 * 🚗 ×2 — or nothing at all when the guest arrived without a car, because a
 * tag that is always there stops being a signal.
 *
 * `full` spells out the plates, for the one place with room for them.
 */
export function VehicleTag({ plates, full = false, size = 11 }: {
  plates: string[] | null | undefined; full?: boolean; size?: number
}) {
  const list = cleanPlates(plates)
  if (!list.length) return null
  const label = list.length === 1 ? '1 คัน' : `${list.length} คัน`
  return (
    <span
      title={`${label} · ${list.join(' · ')}`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        padding: full ? '2px 9px' : '1px 5px',
        borderRadius: full ? 999 : 4,
        background: '#EAF2F8', color: '#1D4E7A', border: '1px solid #1D4E7A33',
        fontSize: size, fontWeight: 700, lineHeight: 1.5, whiteSpace: 'nowrap',
      }}
    >
      🚗 {full ? list.join(' · ') : `×${list.length}`}
    </span>
  )
}
