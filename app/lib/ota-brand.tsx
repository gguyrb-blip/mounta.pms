// lib/ota-brand — which channel a booking came from, drawn the same way
// everywhere.
//
// Six screens had grown their own copy of this list — the room board, the
// booking list, accounting, rates, housekeeping, the guest experience page —
// each with slightly different labels and, where they had colour at all,
// different colours. So "Booking" and "Booking.com" were the same channel on
// two screens sitting next to each other, and a source added to one list was
// invisible on the other five.
//
// DRAWN, NOT DOWNLOADED
//
// Each mark is inline SVG, or a letter in the channel's own colour. Nothing is
// fetched: a chip has to render at 15px inside a room-board cell, and again
// inside an email and a PDF, and a dozen image requests that can each fail on
// their own is the wrong shape for something this small. The OTA marks follow
// each company's own artwork closely enough to be recognised at a glance.
//
// Direct and walk-in are letters too — D and W. A pictogram has to be
// guessed at, and two little drawings among six wordmarks reads as a second
// language on the same row.
import React from 'react'

export type OtaSegment = 'ota' | 'direct' | 'partner' | 'comp'

/**
 * Channels by kind, in the order a legend lists them. A channel added to
 * OTA_BRAND but not here still shows everywhere a booking is drawn; it just
 * has no place in a legend until it is given one.
 */
export const OTA_SEGMENTS: { key: OtaSegment; label: string; sources: string[] }[] = [
  { key: 'ota',     label: 'OTA',       sources: ['booking_com', 'agoda', 'trip_com', 'airbnb'] },
  { key: 'direct',  label: 'Direct',    sources: ['direct', 'walk_in', 'line_oa'] },
  { key: 'partner', label: 'Partner',   sources: ['travel_agent'] },
  { key: 'comp',    label: 'No charge', sources: ['complimentary'] },
]

export interface OtaBrand {
  /** What the channel is called in full. */
  label: string
  /** Fallback when there is no drawing: one or two characters. */
  mark: string
  /** The channel's own colour, behind the mark. */
  color: string
  /** A tint of it, for a pill sitting on a light background. */
  tint: string
  /** Text in the channel's colour on its tint, darkened where the brand colour
   *  itself is too light to read there (Airbnb's coral, LINE's green). */
  ink: string
  /** Which kind of channel — how a legend groups them. */
  segment: OtaSegment
  /** True when the money arrives via that channel's payout, not from us. */
  ota: boolean
  /** Drawn on a 24×24 grid. Given the pixel size, because a wordmark that
   *  fits at 40px is a smudge at 15 and has to fall back to its initial. */
  art?: (size: number) => React.ReactNode
}

/** Airbnb's bélo: the outer arch, and the loop inside it. */
const Belo = () => (
  <g fill="none" stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3c-.6 0-1.1.4-1.5 1.1-.7 1.3-2 3.8-3.4 6.6-1.3 2.7-2.3 4.8-2.3 6.2 0 2 1.5 3.4 3.4 3.4 1.6 0 2.9-1 3.8-2.3.9 1.3 2.2 2.3 3.8 2.3 1.9 0 3.4-1.4 3.4-3.4 0-1.4-1-3.5-2.3-6.2-1.4-2.8-2.7-5.3-3.4-6.6C13.1 3.4 12.6 3 12 3Z" />
    <path d="M12 10.9c1.1 1.7 1.9 3.2 1.9 4.3 0 1.2-.8 2-1.9 2s-1.9-.8-1.9-2c0-1.1.8-2.6 1.9-4.3Z" />
  </g>
)

/**
 * Trip.com's square carries the whole "Trip." wordmark with its orange full
 * stop. Five characters are unreadable in a room-board cell, so the wordmark
 * appears where there is room for it and shrinks to the T and the stop — the
 * part that survives — below that.
 */
const TripMark = (size: number) => size >= 30
  ? (
    <g>
      {/* textLength pins the word to 13.5 units so the orange stop always
          lands clear of the p, whatever font the browser actually has. */}
      <text x="3.2" y="16.2" fill="#fff" textLength="13.5" lengthAdjust="spacingAndGlyphs"
        style={{ font: '800 10px system-ui, sans-serif' }}>Trip</text>
      <circle cx="19.4" cy="14.4" r="2" fill="#FFA300" />
    </g>
  ) : (
    <g>
      <text x="9.4" y="17.4" textAnchor="middle" fill="#fff"
        style={{ font: '800 16px system-ui, sans-serif' }}>T</text>
      <circle cx="17.8" cy="15.4" r="2.4" fill="#FFA300" />
    </g>
  )

/** Booking.com's B, with its full stop. */
const BookingB = () => (
  <g>
    <text x="9.2" y="17.5" textAnchor="middle" fill="#fff"
      style={{ font: '800 16.5px system-ui, sans-serif' }}>B</text>
    <circle cx="17.6" cy="15.6" r="2.3" fill="#fff" />
  </g>
)

// One palette, used by every screen that shows where a booking came from.
//
// OTAs wear their own colour, so a bar on the timeline says "Booking.com"
// before the name is read. Brand guides differ on exact values; these are
// chosen so that no two channels look alike side by side:
//   Booking.com  navy — the wordmark's blue
//   Agoda        purple — one of the six dots in Agoda's own logo, and the
//                only one that does not collide with Airbnb's red or LINE's green
//   Trip.com     bright blue — far lighter than Booking's navy
//   Airbnb       Rausch coral
// Our own channels share the SANN terracotta family — direct (the website,
// email, phone) in the brand colour itself, walk-in a shade darker — and LINE
// keeps LINE's green. The travel agent, a partner, is amber. A complimentary
// stay is teal: not money, and nothing like any channel that is.
export const OTA_BRAND: Record<string, OtaBrand> = {
  booking_com:   { label: 'Booking.com',   mark: 'B',  color: '#003580', tint: '#E6EDF7', ink: '#003580', segment: 'ota', ota: true, art: BookingB },
  agoda:         { label: 'Agoda',         mark: 'ag', color: '#B01E8D', tint: '#FAE9F5', ink: '#8C176F', segment: 'ota', ota: true },
  trip_com:      { label: 'Trip.com',      mark: 'T',  color: '#287DFA', tint: '#E8F1FE', ink: '#1A5BC4', segment: 'ota', ota: true, art: TripMark },
  airbnb:        { label: 'Airbnb',        mark: 'A',  color: '#FF5A5F', tint: '#FFE9EA', ink: '#C8333A', segment: 'ota', ota: true, art: Belo },
  direct:        { label: 'Direct',        mark: 'D',  color: '#1774ED', tint: '#FBEDE6', ink: '#1774ED', segment: 'direct', ota: false },
  walk_in:       { label: 'Walk-in',       mark: 'W',  color: '#7F1D1D', tint: '#F6E8E8', ink: '#7F1D1D', segment: 'direct', ota: false },
  line_oa:       { label: 'LINE OA',       mark: 'L',  color: '#06C755', tint: '#E6F8ED', ink: '#047A35', segment: 'direct', ota: false },
  travel_agent:  { label: 'Travel agent',  mark: 'TA', color: '#B45309', tint: '#FDF1E3', ink: '#92400E', segment: 'partner', ota: true },
  // Not a channel anybody booked through — the room was given away. It sits
  // here because that is the question this field answers on every screen
  // ("where did this stay come from"), and a giveaway has to be visible as one
  // wherever a booking is listed.
  complimentary: { label: 'Complimentary', mark: 'C',  color: '#0F766E', tint: '#E4F3F1', ink: '#0F766E', segment: 'comp', ota: false },
}

/** Never blank, never a raw key with an underscore in it. */
export function otaBrand(source: string | null | undefined): OtaBrand {
  const k = String(source ?? '').toLowerCase()
  return OTA_BRAND[k] ?? {
    label: k ? k.replace(/_/g, ' ') : 'ไม่ระบุ',
    mark: (k[0] || '?').toUpperCase(),
    color: '#5B6B82', tint: '#F2EDE7', ink: '#5F534A', segment: 'direct', ota: false,
  }
}

export const otaLabel = (source: string | null | undefined) => otaBrand(source).label

/**
 * The square chip. Sized in one number so a room-board cell can ask for 15px
 * and a booking header for 26 without either having to know the proportions.
 */
export function OtaBadge({ source, size = 18, title }: {
  source: string | null | undefined; size?: number; title?: string
}) {
  const b = otaBrand(source)
  return (
    <span
      title={title ?? b.label}
      aria-label={b.label}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: size, height: size, borderRadius: Math.round(size * 0.26),
        background: b.color, color: '#fff', flexShrink: 0, overflow: 'hidden',
      }}
    >
      {b.art
        ? <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>{b.art(size)}</svg>
        : <span style={{
            fontSize: Math.round(size * (b.mark.length > 2 ? 0.31 : b.mark.length > 1 ? 0.42 : 0.56) * 10) / 10,
            fontWeight: 800, lineHeight: 1,
            letterSpacing: b.mark.length > 2 ? '-.04em' : b.mark.length > 1 ? '-.02em' : 0,
            fontFamily: 'var(--ff-sans, system-ui), sans-serif',
          }}>{b.mark}</span>}
    </span>
  )
}

/** Chip plus name, for anywhere with room for the word. */
export function OtaPill({ source, size = 16 }: {
  source: string | null | undefined; size?: number
}) {
  const b = otaBrand(source)
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '3px 9px 3px 3px', borderRadius: 999,
      background: b.tint, color: b.ink, border: `1px solid ${b.color}22`,
      fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
    }}>
      <OtaBadge source={source} size={size} />
      {b.label}
    </span>
  )
}
