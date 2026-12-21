// Minimal iCal (RFC 5545) parser — just enough for Airbnb / Booking.com / Agoda calendars.
// Only extracts VEVENT entries with DTSTART, DTEND, SUMMARY, UID, DESCRIPTION.

export interface ICalEvent {
  uid: string
  start: string         // YYYY-MM-DD
  end: string           // YYYY-MM-DD (exclusive per iCal spec, but we keep as-is)
  summary: string
  description: string
}

function unfoldLines(ics: string): string[] {
  // RFC 5545: lines folded with CRLF + space/tab
  const raw = ics.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  for (const line of raw) {
    if (line.startsWith(' ') || line.startsWith('\t')) {
      out[out.length - 1] = (out[out.length - 1] ?? '') + line.slice(1)
    } else {
      out.push(line)
    }
  }
  return out
}

function parseDate(value: string): string {
  // Accepts "20260530" or "20260530T140000Z" → "2026-05-30"
  const m = value.match(/^(\d{4})(\d{2})(\d{2})/)
  if (!m) return value
  return `${m[1]}-${m[2]}-${m[3]}`
}

export function parseICal(ics: string): ICalEvent[] {
  const lines = unfoldLines(ics)
  const events: ICalEvent[] = []
  let cur: Partial<ICalEvent> | null = null

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      cur = {}
    } else if (line === 'END:VEVENT') {
      if (cur?.uid && cur.start && cur.end) {
        events.push({
          uid: cur.uid,
          start: cur.start,
          end: cur.end,
          summary: cur.summary ?? '',
          description: cur.description ?? '',
        })
      }
      cur = null
    } else if (cur) {
      // Split "KEY[;PARAMS]:VALUE"
      const colonIdx = line.indexOf(':')
      if (colonIdx === -1) continue
      const head = line.slice(0, colonIdx)
      const value = line.slice(colonIdx + 1)
      const key = head.split(';')[0]

      if (key === 'UID') cur.uid = value.trim()
      else if (key === 'DTSTART') cur.start = parseDate(value)
      else if (key === 'DTEND')   cur.end   = parseDate(value)
      else if (key === 'SUMMARY') cur.summary = value
      else if (key === 'DESCRIPTION') cur.description = value
    }
  }
  return events
}

/**
 * Decide booking_source from event content & calendar URL.
 */
export function detectSource(url: string, ev: ICalEvent): 'airbnb' | 'booking_com' | 'agoda' | 'direct' {
  const u = url.toLowerCase()
  if (u.includes('airbnb')) return 'airbnb'
  if (u.includes('booking.com') || u.includes('admin.booking.com')) return 'booking_com'
  if (u.includes('agoda')) return 'agoda'
  // Fallback: check UID / description
  const blob = (ev.uid + ev.description + ev.summary).toLowerCase()
  if (blob.includes('airbnb')) return 'airbnb'
  if (blob.includes('booking.com')) return 'booking_com'
  if (blob.includes('agoda')) return 'agoda'
  return 'direct'
}

/**
 * Some calendars mark blocked dates with summary like "CLOSED - Not available" or "Unavailable".
 * Real reservations from Airbnb usually say "Reserved" or contain "Booking" in description.
 * Returns true if this event looks like an actual reservation (not just a block).
 *
 * NOTE: Booking.com's iCal exports BOTH real reservations AND owner-closed /
 * not-yet-open availability with the SAME "CLOSED - Not available" summary (no
 * guest name) — there is no reliable field to tell them apart. Auto-creating
 * bookings from it produced phantom reservations whose date ranges shift as
 * availability changes, so we DO NOT create bookings from the Booking.com feed.
 * Real Booking.com reservations are entered manually (from the extranet).
 */
export function isReservation(ev: ICalEvent, source?: string): boolean {
  if (source === 'booking_com') return false
  // Trip.com: the same "RoomStatus Fully booked" for a guest and for a closed
  // room. Its real reservations arrive by email (/api/inbound/trip).
  if (source === 'trip_com' || /^\s*roomstatus\b/i.test(ev.summary)) return false
  const blob = (ev.summary + ' ' + ev.description).toLowerCase()
  if (blob.includes('not available') || blob.includes('unavailable') || blob.includes('blocked')) return false
  if (blob.includes('reserved') || blob.includes('booking') || blob.includes('confirmed')) return true
  // If summary is empty or just dates, treat as reservation by default (Airbnb is conservative)
  return ev.summary.length > 0
}

/**
 * Compute nights from start/end (iCal DTEND is exclusive).
 */
export function nightsBetween(start: string, end: string): number {
  const s = new Date(start)
  const e = new Date(end)
  return Math.max(1, Math.round((+e - +s) / 86_400_000))
}
