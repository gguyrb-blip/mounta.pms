// lib/inbound/ota-pdf — one reservation shape for every channel, and the rule
// that decides which channel a saved PDF came from.
//
// Booking.com, Airbnb and the rest all answer the same questions — who, when,
// how many, how much — in completely different words. Normalising them here
// means the importer is written once: the channel decides how to READ the
// document, never what the booking means afterwards.
//
// The parsers stay honest about ignorance: every field may be null, and the
// caller decides which nulls it refuses to act on. Nothing is guessed.
import { parseBookingComPdfText, type BookingComReservation } from './booking-com'
import { parseAirbnbPdfText } from './airbnb'
import { parseTripComPdfText } from './trip-com-pdf'
import { isThaiBookingCom } from './booking-com-th'
import { isThaiAirbnb, airbnbThToEnglish } from './airbnb-th'

export interface OtaUnit {
  /** Room name exactly as the channel sells it. */
  roomName: string
  /** What this unit costs for the whole stay, before commission. */
  amount: number
}

export interface OtaReservation {
  reservationNo: string | null
  guestName: string | null
  guestEmail: string | null
  /** Airbnb shows a phone and no email; Booking.com the reverse. */
  guestPhone?: string | null
  /** The listing/room title as the channel prints it, for room matching. */
  listingName?: string | null
  checkIn: string | null            // YYYY-MM-DD
  checkOut: string | null
  nights: number | null
  adults: number | null
  children: number | null
  /** How many units the channel says were sold. */
  unitCount: number | null
  /** One entry per unit, in the order the document lists them. */
  units: OtaUnit[]
  /** What the property sells the stay for, before the channel's cut. */
  totalPrice: number | null
  /** The channel's cut, so net = totalPrice − commission. */
  commission: number | null
  cancelled: boolean
}

export type OtaChannel = 'booking_com' | 'airbnb' | 'agoda' | 'trip_com' | 'unknown'

export const CHANNEL_NAME: Record<OtaChannel, string> = {
  booking_com: 'Booking.com', airbnb: 'Airbnb', agoda: 'Agoda',
  trip_com: 'Trip.com', unknown: 'ไม่ทราบช่องทาง',
}

/**
 * Whose document is this? Matched on wording only that channel uses.
 *
 * Reading one channel's PDF with another's rules does not fail loudly — it
 * quietly produces a booking with invented dates and money — so an unrecognised
 * document must be refused rather than parsed on a hunch.
 */
export function detectChannel(text: string): OtaChannel {
  // Whitespace-collapsed, because a PDF that draws one word per block splits
  // "Booking number:" across two lines and no marker would ever match.
  const t = String(text ?? '').replace(/\s+/g, ' ').toLowerCase()
  if (/booking\.com|booking number:/.test(t)) return 'booking_com'
  // The extranet exports in whatever language the staff member has it set to,
  // so the same channel arrives with none of its English markers.
  if (isThaiBookingCom(text)) return 'booking_com'
  if (/airbnb|confirmation code/.test(t)) return 'airbnb'
  // Same reason as Booking.com above: the host page carries no Latin "Airbnb"
  // marker once it is exported in Thai.
  if (isThaiAirbnb(text)) return 'airbnb'
  if (/agoda/.test(t)) return 'agoda'
  if (/trip\.com|ctrip/.test(t)) return 'trip_com'
  return 'unknown'
}

/** Both orders seen in the wild: "21 Aug 2026" and "Aug 18, 2026". */
const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
}

export function parseLooseDate(s: string): string | null {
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

/** Shift a YYYY-MM-DD by whole days, in UTC so no timezone can move it. */
export function shiftDate(day: string, days: number): string | null {
  const ms = Date.parse(`${day}T00:00:00Z`)
  if (!Number.isFinite(ms)) return null
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10)
}

/** Amount printed near a label. The channels put the ฿ on its own line. */
export function amountNear(text: string, label: RegExp, gap = 40): number | null {
  const re = new RegExp(label.source + String.raw`[\s\S]{0,${gap}}?(\d[\d,]*\.\d{2})`,
    label.flags.replace(/[gy]/g, ''))
  const m = re.exec(text)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Booking.com's parser predates this shape and already returns it. */
export type { BookingComReservation }

/**
 * Read a saved OTA reservation PDF with the right channel's rules.
 * `reservation` is null when we cannot read that channel yet — the caller says
 * so by name rather than handing back a booking assembled from guesses.
 */
export function parseOtaPdf(text: string): { channel: OtaChannel; reservation: OtaReservation | null } {
  const channel = detectChannel(text)
  if (channel === 'booking_com') return { channel, reservation: parseBookingComPdfText(text) }
  if (channel === 'airbnb') {
    // Translated first when it arrived in Thai, so one Airbnb parser keeps
    // being the only thing that decides what the page means.
    const src = isThaiAirbnb(text) ? airbnbThToEnglish(text) : text
    return { channel, reservation: parseAirbnbPdfText(src) }
  }
  if (channel === 'trip_com') return { channel, reservation: parseTripComPdfText(text) }
  return { channel, reservation: null }
}
