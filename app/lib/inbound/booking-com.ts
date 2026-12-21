// lib/inbound/booking-com — read a Booking.com "Reservation details" PDF.
//
// Booking.com's new-booking email carries only a number and a link; everything
// else lives behind the extranet login. Staff open the reservation, save the
// page as PDF, and drop the file in — which needs no credentials shared with
// anyone and no scraping.
//
// Pure text in, plain object out, so a real saved PDF can be replayed against
// this without touching the database. Every field is optional; the caller
// decides what it refuses to act on and never guesses a missing one.

import { isThaiBookingCom, thaiBookingComToEnglish } from './booking-com-th'

export interface BookingComUnit {
  /** Room name exactly as Booking.com sells it. */
  roomName: string
  /** What this unit costs for the whole stay, before commission. */
  amount: number
}

export interface BookingComReservation {
  reservationNo: string | null
  guestName: string | null
  guestEmail: string | null
  checkIn: string | null            // YYYY-MM-DD
  checkOut: string | null
  nights: number | null
  adults: number | null
  children: number | null
  /** How many units Booking.com says were sold. */
  unitCount: number | null
  /** One entry per unit, in the order the document lists them. */
  units: BookingComUnit[]
  /** Total the guest pays, before commission — the selling price. */
  totalPrice: number | null
  commission: number | null
  cancelled: boolean
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
}

/**
 * "Fri 21 Aug 2026" → "2026-08-21", and "Fri, Aug 28, 2026" too: the extranet
 * page writes the day first, the confirmation PDF the month. Null on anything
 * else — never a guess.
 */
export function parseBookingComDate(s: string): string | null {
  const t = String(s ?? '').trim()
  const dmy = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/.exec(t)
  if (dmy) {
    const mo = MONTHS[dmy[2].toLowerCase()]
    return mo ? `${dmy[3]}-${mo}-${dmy[1].padStart(2, '0')}` : null
  }
  const mdy = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(t)
  if (mdy) {
    const mo = MONTHS[mdy[1].toLowerCase()]
    return mo ? `${mdy[3]}-${mo}-${mdy[2].padStart(2, '0')}` : null
  }
  return null
}

const money = (s: string | undefined | null): number | null => {
  if (!s) return null
  const n = Number(String(s).replace(/[^\d.]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Value on the line(s) after a label — the PDF puts each on its own line. */
function after(text: string, label: RegExp): string | null {
  const re = new RegExp(label.source + String.raw`\s*\n([^\n]+)`, label.flags.replace('g', ''))
  const m = re.exec(text)
  return m?.[1]?.trim() ?? null
}

/**
 * Every room name Booking.com might list, matched loosely: the document names
 * rooms as the CHANNEL sells them ("Bunk Bed in Male Dormitory Room"), which is
 * never what we call them. Mapping to our rooms happens later, in matchRoom.
 */
const UNIT_LINE = /^\s*(.*(?:Room|Bed|Suite|Apartment|Dorm)[^\n]*?)\s*\nTHB\s*([\d,]+\.?\d*)\s*$/gim

/**
 * Booking.com prints its confirmation PDF one WORD per text block, so the raw
 * extraction is a column of single words. The writer gives away where the
 * visual lines break: a word that continues its line carries its trailing
 * space, and the last word of a line does not. A hyphen or a slash continues a
 * line too — "Check-" + "in:", "units/" + "rooms:".
 */
function reflow(text: string): string {
  const out: string[] = []
  let cur = ''
  for (const raw of String(text ?? '').split('\n')) {
    cur += raw
    if (/[ \u00a0\-/]$/.test(raw)) continue   // the line goes on
    out.push(cur.trim()); cur = ''
  }
  if (cur.trim()) out.push(cur.trim())
  return out.join('\n')
}

/**
 * A promotion name trailing after a comma — "4BR Cozy Home, Getaway Deal".
 * Only stripped when the tail actually reads like a rate plan: "Deluxe Room,
 * Sea View" is a room name, and cutting it would lose half the room.
 */
const DEAL_SUFFIX =
  /,\s*[^,]*\b(deal|rate|refundable|promo\w*|discount|saver|flexible|getaway|mobile|genius|non-?refund\w*)\b[^,]*$/i

/**
 * "Non-refundable Rate - 4BR Cozy Home, Getaway Deal" → "4BR Cozy Home", or
 * null when the rate line names no room at all — which is the common case:
 * "Non-refundable Rate, (Non-refundable Rate -15%)" is a plan and a discount
 * and nothing else.
 */
function roomNameFromRateLine(line: string): string | null {
  const parts = line.split(/\s+[-\u2013]\s+/)
  if (parts.length < 2) return null
  const room = parts.slice(1).join(' - ').trim()
  return room.replace(DEAL_SUFFIX, '').trim() || room
}

/** The line that opens a unit block is followed by its meal plan. */
const MEAL_LINE = /^(No meal|Breakfast|Half board|Full board|All[- ]inclusive|Dinner|Lunch)\b/i

/**
 * The room, for one unit block.
 *
 * Two layouts, both live. The app's PDF puts the room on its own line above
 * the meal plan — "Bunk Bed in Male Dormitory Room" — and leaves the rate line
 * to the plan alone. The extranet's puts the room INSIDE the rate line and
 * gives the header the listing's tagline instead ("4BR Cozy Home - 4 min to
 * Leegarden"), so where the rate line names a room, that wording is the
 * cleaner of the two.
 */
function roomNameForUnit(lines: string[], rateLineIdx: number): string {
  const rateLine = (lines[rateLineIdx] ?? '').trim()
  const fromRate = roomNameFromRateLine(rateLine)
  if (fromRate) return fromRate
  for (let i = rateLineIdx; i >= 0; i--) {
    if (MEAL_LINE.test(lines[i].trim()) && i > 0) return lines[i - 1].trim()
  }
  return rateLine.replace(DEAL_SUFFIX, '').trim() || rateLine
}

/**
 * The confirmation PDF ("Booking number: … Commissionable amount: …"), which
 * words everything differently from the extranet's Reservation details page:
 * "Guest information" not "Guest name", "Aug 28, 2026" not "28 Aug 2026",
 * "Total units/rooms" not "Total units".
 */
function parseConfirmationLayout(text: string): BookingComReservation {
  const t = reflow(text)

  const guests = after(t, /Total guests:/) ?? ''
  // "Non-refundable Rate - 4BR Cozy Home, Getaway Deal" — the rate plan is the
  // prefix, the room as Booking.com sells it is what follows the dash.
  const units: BookingComUnit[] = []
  // Line index of every character position, so a unit block can be read
  // backwards from its price to the header that opened it.
  const lines = t.split('\n')
  const lineAt = (pos: number) => {
    let seen = 0
    for (let i = 0; i < lines.length; i++) {
      seen += lines[i].length + 1
      if (pos < seen) return i
    }
    return lines.length - 1
  }
  const rateLines = [...t.matchAll(/\n([^\n]+)\n(\d+)\s*x\s*THB\s*([\d,]+\.?\d*)/g)]
  rateLines.forEach((m, i) => {
    const next = rateLines[i + 1]?.index ?? t.length
    // What the unit costs is "Total unit/room price", not the nightly rate line:
    // the cleaning fee sits between them, and billing the rate line alone would
    // drop it from the sale.
    const block = t.slice(m.index ?? 0, next)
    const unitTotal = money(/Total unit\/room price\s*\nTHB\s*([\d,]+\.?\d*)/i.exec(block)?.[1])
    const amount = unitTotal ?? money(m[3])
    if (amount == null) return
    units.push({ roomName: roomNameForUnit(lines, lineAt((m.index ?? 0) + 1)), amount })
  })

  return {
    reservationNo: after(t, /Booking number:/)?.replace(/\D/g, '') || null,
    guestName: after(t, /Guest information:/),
    guestEmail: /([\w.+-]+@[\w.-]+\.\w+)/.exec(t)?.[1] ?? null,
    checkIn: parseBookingComDate(after(t, /Check-in:/) ?? ''),
    checkOut: parseBookingComDate(after(t, /Check-out:/) ?? ''),
    nights: money(/Length of stay:\s*\n\s*(\d+)/i.exec(t)?.[1]),
    adults: money(/(\d+)\s*adult/i.exec(guests)?.[1]),
    children: money(/(\d+)\s*child/i.exec(guests)?.[1]),
    unitCount: money(/Total units\/rooms:\s*\n\s*(\d+)/i.exec(t)?.[1]),
    units,
    // "Total price" is the whole reservation including the cleaning fee — the
    // selling price, before Booking.com takes its cut.
    totalPrice: money(/Total price:\s*\nTHB\s*([\d,]+\.?\d*)/i.exec(t)?.[1]),
    commission: money(/Commission:\s*\nTHB\s*([\d,]+\.?\d*)/i.exec(t)?.[1]),
    cancelled: /\bcancelled\b/i.test(t) && !/Request to cancel/i.test(t),
  }
}

export function parseBookingComPdfText(rawText: string): BookingComReservation {
  // A Thai export is the same document with different labels, so it is
  // translated into the wording below rather than parsed separately — one
  // reservation parser stays the single source of truth about what a
  // Booking.com PDF means. reflow() runs first because the extranet breaks
  // "จำนวนยูนิต/" away from "ห้องพักทั้งหมด:", and no label can match until the
  // writer's own line breaks are undone; reflow of reflowed text is a no-op.
  const text = isThaiBookingCom(rawText)
    ? thaiBookingComToEnglish(reflow(rawText))
    : rawText
  // Two layouts in circulation, and the wording tells them apart. Reading one
  // with the other's rules produces a booking with no dates and no price.
  // "Guest information:" vs "Guest name:" is the one label the two layouts do
  // not share — both print "Commissionable amount:", which is why that is not
  // the test.
  const flat = String(text ?? '').replace(/\s+/g, ' ')
  if (/Guest information:/i.test(flat)) {
    return parseConfirmationLayout(text)
  }

  const t = String(text ?? '').replace(/ /g, ' ').replace(/\r/g, '')

  const guests = after(t, /Total guests:/) ?? ''
  const adults = money(/(\d+)\s*adult/i.exec(guests)?.[1])
  const children = money(/(\d+)\s*child/i.exec(guests)?.[1])

  const units: BookingComUnit[] = []
  for (const m of t.matchAll(UNIT_LINE)) {
    const name = m[1].trim()
    // The summary block also pairs a label with a THB figure; those are not units.
    if (/^(Total|Commission|Commissionable|Guest|Booked|Max)/i.test(name)) continue
    const amount = money(m[2])
    if (amount == null) continue
    units.push({ roomName: name, amount })
  }

  return {
    reservationNo: after(t, /Booking number:/)?.replace(/\D/g, '') || null,
    guestName: after(t, /Guest name:/),
    guestEmail: /([\w.+-]+@[\w.-]+\.\w+)/.exec(t)?.[1] ?? null,
    checkIn: parseBookingComDate(after(t, /Check-in/) ?? ''),
    checkOut: parseBookingComDate(after(t, /Check-out/) ?? ''),
    nights: money(/Length of stay:\s*\n\s*(\d+)/i.exec(t)?.[1]),
    adults,
    children,
    unitCount: money(/Total units\s*\n\s*(\d+)/i.exec(t)?.[1]),
    units,
    // "Total price" is what the guest pays — the selling price, before
    // Booking.com takes its cut. The cut is reported separately.
    totalPrice: money(/Total price\s*\nTHB\s*([\d,]+\.?\d*)/i.exec(t)?.[1]),
    commission: money(/Commission and charges:\s*\nTHB\s*([\d,]+\.?\d*)/i.exec(t)?.[1]),
    cancelled: /\bcancelled\b/i.test(t) && !/Request to cancel/i.test(t),
  }
}
