// lib/special-requests — the handful of things a guest asks for that change
// what somebody has to do.
//
// Not free text. `notes` already exists and is where anything unusual goes;
// what it cannot do is be counted, filtered, or noticed. "ขอเข้าก่อนบ่ายสาม"
// buried in a sentence is invisible on the room board at 11am, which is the
// only moment it matters. A fixed list of four can be a tag on every screen
// the request affects.
//
// Each one exists because a DIFFERENT person has to act on it:
//
//   early check-in   → housekeeping, the room has to be ready sooner
//   late check-in    → the desk, the guest arrives after anyone is there
//   late check-out   → housekeeping again, the room is not free when planned
//   early check-out  → housekeeping, the room comes free ahead of the plan
//   extra bed        → housekeeping, a bed to carry up and linen to send
//   lower bed        → the desk, a dorm guest who must sleep on a lower bunk
//
// Adding a sixth means adding a line here and running one migration to widen
// the CHECK. Deliberately not a table: these are fixed operational facts, not
// a list anybody should be maintaining through a settings screen.
import React from 'react'

export interface SpecialRequest {
  key: string
  /** What the desk reads. */
  label: string
  /** Two or three letters for the room board, where the word will not fit. */
  short: string
  color: string
  tint: string
  /** Who has to do something about it — shown on the booking page. */
  who: string
}

export const SPECIAL_REQUESTS: SpecialRequest[] = [
  { key: 'early_checkin',  label: 'Early Check-in',  short: 'ECI', color: '#0F766E', tint: '#E6F4F2', who: 'Housekeeping — the room has to be ready sooner' },
  { key: 'late_checkin',   label: 'Late Check-in',   short: 'LCI', color: '#7C3AED', tint: '#F1EBFC', who: 'Front desk — arriving after hours, needs the door code' },
  { key: 'late_checkout',  label: 'Late Check-out',  short: 'LCO', color: '#B45309', tint: '#FDF3E3', who: 'Housekeeping — the room frees up later than planned' },
  { key: 'early_checkout', label: 'Early Check-out', short: 'ECO', color: '#0369A1', tint: '#E4F1F8', who: 'Housekeeping — the room frees up early and can be turned over sooner' },
  { key: 'extra_bed',      label: 'Extra Bed',       short: 'XB',  color: '#BE185D', tint: '#FCEBF2', who: 'Housekeeping — a bed to carry up and linen to send' },
  { key: 'lower_bed',      label: 'Lower Bed',       short: 'LBD', color: '#4D7C0F', tint: '#EEF5E4', who: 'Front desk — give this guest a lower bunk, not an upper one' },
]

export const SPECIAL_REQUEST_KEYS = SPECIAL_REQUESTS.map(r => r.key)
const BY_KEY = Object.fromEntries(SPECIAL_REQUESTS.map(r => [r.key, r]))

/** Unknown keys survive as themselves rather than vanishing from a booking. */
export const specialRequest = (key: string): SpecialRequest =>
  BY_KEY[key] ?? { key, label: key.replace(/_/g, ' '), short: '?', color: '#5B6B82', tint: '#F2EDE7', who: '' }

/** Only keys we know, no duplicates, in the order this file lists them. */
export function cleanRequests(raw: unknown): string[] {
  const set = new Set(Array.isArray(raw) ? raw.map(String) : [])
  return SPECIAL_REQUEST_KEYS.filter(k => set.has(k))
}

/**
 * The short tag, for a room-board cell or a list row.
 *
 * `full` spells the request out where there is room for it; without it the tag
 * is two letters, which is all a cell holding a name, a reference and a price
 * can spare.
 */
export function RequestTag({ k, full = false, size = 11 }: {
  k: string; full?: boolean; size?: number
}) {
  const r = specialRequest(k)
  return (
    <span
      title={r.label}
      style={{
        display: 'inline-flex', alignItems: 'center',
        padding: full ? '2px 9px' : '1px 5px',
        borderRadius: full ? 999 : 4,
        background: r.tint, color: r.color,
        border: `1px solid ${r.color}33`,
        fontSize: size, fontWeight: 700, lineHeight: 1.5, whiteSpace: 'nowrap',
      }}
    >{full ? r.label : r.short}</span>
  )
}

/** Every tag on a booking, or nothing at all when there are none. */
export function RequestTags({ requests, full = false, size = 11, gap = 4 }: {
  requests: string[] | null | undefined; full?: boolean; size?: number; gap?: number
}) {
  const list = cleanRequests(requests)
  if (!list.length) return null
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap, alignItems: 'center' }}>
      {list.map(k => <RequestTag key={k} k={k} full={full} size={size} />)}
    </span>
  )
}
