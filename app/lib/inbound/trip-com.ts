import { OWN_REF_HASH } from '@/lib/booking-ref'
// lib/inbound/trip-com — read a Trip.com reservation email into fields.
//
// Pure text in, plain object out: no network, no database, so the parser can be
// exercised against real emails without touching anything. Every field is
// optional in the result — the caller decides what it refuses to act on, and
// never guesses a missing one.
//
// Trip.com's templates share a "Label:value" body, so the same parser handles
// the new-reservation mail and the acceptance mail. The acceptance mail also
// carries the property confirmation number (our SANN####), which is what makes
// reconciling an already-keyed booking possible.

export interface TripReservation {
  reservationNo: string | null      // Trip.com's own number
  propertyRef: string | null        // our SANN####, when Trip.com echoes it
  hotelName: string | null
  guestName: string | null
  roomType: string | null
  rooms: number | null
  checkIn: string | null            // YYYY-MM-DD
  checkOut: string | null
  nights: number | null
  guests: number | null
  netAmount: number | null          // what the hotel actually receives
  grossAmount: number | null        // before Trip.com's discounts
  cancelled: boolean
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
}

/** "Sep 17, 2026" → "2026-09-17". Null on anything else — never a guess. */
export function parseTripDate(s: string): string | null {
  const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s.trim())
  if (!m) return null
  const mo = MONTHS[m[1].toLowerCase()]
  if (!mo) return null
  return `${m[3]}-${mo}-${m[2].padStart(2, '0')}`
}

const num = (s: string | undefined | null) => {
  if (!s) return null
  const n = Number(String(s).replace(/[^\d.]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** First capture group of the first pattern that matches. */
function pick(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const m = re.exec(text)
    if (m?.[1]) return m[1].trim()
  }
  return null
}

export function parseTripEmail(input: { subject?: string; text: string }): TripReservation {
  // Emails arrive with hard-wrapped lines and non-breaking spaces; flatten both
  // so a label and its value are always adjacent.
  const text = String(input.text ?? '').replace(/ /g, ' ').replace(/\r/g, '')
  const subject = String(input.subject ?? '').replace(/ /g, ' ')
  const all = `${subject}\n${text}`

  // Whole line, because the night count lives after the pipe:
  //   "Staying period:Sep 17, 2026 - Sep 19, 2026 | 2 night(s)"
  const stayLine = pick(text, [/Staying period[:\s]*([^\n]+)/i, /วันที่เข้าพัก[:\s]*([^\n]+)/i])
  const dateSpan = stayLine ? stayLine.split('|')[0] : null
  let checkIn: string | null = null, checkOut: string | null = null
  if (dateSpan) {
    const parts = dateSpan.split(/\s*[-–—]\s*/)
    if (parts.length >= 2) { checkIn = parseTripDate(parts[0]); checkOut = parseTripDate(parts[1]) }
  }

  const roomLine = pick(text, [/Room Type[:\s]*([^\n]+)/i, /ประเภทห้อง[:\s]*([^\n]+)/i])
  // "Family Room with Private Bathroom Non-Refundable-Room Only-Prepay | 1 room(s)"
  const roomType = roomLine ? roomLine.split('|')[0].trim() : null

  /**
   * How many units the guest bought.
   *
   * Read from the WHOLE email with newlines flattened, not from the Room Type
   * line alone. Trip.com hard-wraps that line, and reservation 1433814530776440
   * wrapped between the number and the word:
   *
   *     Bed in Dormitory Room (Male Only) …-Prepay | 2
   *     room(s)
   *
   * The old pattern needed "2 room" adjacent on one line, found nothing, and a
   * missing count was read as one — so a two-bed booking became one booking
   * holding both beds' money, and the second bed stayed on sale.
   *
   * Several independent statements of the same number appear in every email, so
   * all of them are collected and they have to agree. Disagreement means the
   * format has moved again, and that is for a human to look at, not for us to
   * pick a winner from.
   */
  const flat = all.replace(/\s+/g, ' ')
  const counts = [
    // "…-Prepay | 2 room(s)"          the Room Type line
    /\|\s*(\d+)\s*room\(?s?\)?/i,
    // "Room rate 2 room(s) × 1 night(s)"
    /Room rate\s*(\d+)\s*room\(?s?\)?/i,
    // "Sep 18 (2 room(s))"            the per-night breakdown
    /\(\s*(\d+)\s*room\(?s?\)?\s*\)/i,
    // Thai column: "จำนวนห้อง 2"
    /จำนวนห้อง[:\s]*(\d+)/,
  ]
    .map(re => num(re.exec(flat)?.[1]))
    .filter((n): n is number => n != null && n > 0)

  const rooms = counts.length === 0 ? null
    : counts.every(n => n === counts[0]) ? counts[0]
    : null

  return {
    reservationNo: pick(all, [
      /Reservation no\.?\s*[:：]?\s*(\d{8,})/i,
      /Booking no\.?\s*#?(\d{8,})#?/i,
      /หมายเลขการจอง\s*#?(\d{8,})#?/i,
    ]),
    propertyRef: pick(all, [/Property confirmation no\.?\s*[:：]?\s*([A-Z]{2,}\d{3,})/i, OWN_REF_HASH]),
    hotelName: pick(text, [/^\s*(Sann[^\n–—-]*)/im]),
    guestName: pick(text, [/Guest Name[:\s]*([^\n]+)/i, /ชื่อผู้เข้าพัก[:\s]*([^\n]+)/i]),
    roomType,
    rooms,
    checkIn,
    checkOut,
    nights: num(/\|\s*(\d+)\s*night/i.exec(stayLine ?? '')?.[1]),
    guests: num(pick(text, [/Guests?\s*\(estimated\)[:\s]*(\d+)/i, /Guests?[:\s]*(\d+)\s*adult/i])),
    // The net (post-discount) figure is what the hotel is actually paid, and is
    // the one the manual keying gets wrong.
    // [^\d]{0,40} rather than [^\n\d]*: the amounts sit in their own table cell,
    // and a mail client rendering that table to plain text puts them on the next
    // line. Bounded so the pattern can't wander off to an unrelated number.
    netAmount: num(pick(text, [/Final room rate[^\d]{0,40}([\d,]+\.?\d*)/i, /Net rate[^\d]{0,40}([\d,]+\.?\d*)/i])),
    grossAmount: num(pick(text, [/Original room rate[^\d]{0,40}([\d,]+\.?\d*)/i])),
    // Only a signal to raise with staff — this parser never cancels anything.
    cancelled: /\b(cancell?ed|cancellation)\b/i.test(subject) || /ยกเลิกการจอง/.test(subject),
  }
}

// ── Room matching ───────────────────────────────────────────────────────
//
// The OTA's room name is never ours. Trip.com sells our "10-Bed Male Dormitory
// Room" as "Bed in Dormitory Room (Male Only)" and appends the rate plan
// ("Non-Refundable-Room Only-Prepay"), so comparing whole strings fails on the
// one room type that sells most.
//
// Matching is by distinctive WORDS instead, weighted by how many of our rooms
// use each word: "dormitory" or "family" identifies a room on its own, while
// "private"/"bathroom" appear in two of them and prove little. A match must beat
// the runner-up outright — a near-tie is handed to staff rather than guessed,
// because putting a guest in the wrong room type is worse than keying one in.

/** Rate-plan and marketing words that say nothing about which room it is. */
const NOISE = new Set([
  'non', 'refundable', 'nonrefundable', 'refund', 'prepay', 'prepaid', 'pay',
  'room', 'rooms', 'only', 'with', 'in', 'the', 'a', 'and', 'or', 'of',
  'breakfast', 'free', 'cancellation', 'cancel', 'standard', 'deluxe', 'superior',
  'per', 'night', 'nights', 'rate', 'plan', 'book', 'now', 'special', 'offer',
])

const tokens = (name: string): string[] =>
  String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\u0e00-\u0e7f]+/g, ' ')
    .split(' ')
    .filter(w => w.length > 1 && !NOISE.has(w))

export interface RoomLike { id: string; room_number: string }

export interface RoomMatch {
  room: RoomLike | null
  score: number
  runnerUp: number
  /** Every candidate's score, for the email we send staff when it gives up. */
  scores: { room_number: string; score: number }[]
}

/**
 * Pick which of OUR rooms an OTA room name refers to.
 * Returns room: null when nothing scores, or when the top two are too close to
 * separate — the caller then asks a human.
 */
export function matchRoom(otaRoomName: string | null, rooms: RoomLike[]): RoomMatch {
  const want = new Set(tokens(otaRoomName ?? ''))
  const roomTokens = rooms.map(r => ({ room: r, toks: new Set(tokens(r.room_number)) }))

  // A word shared by several of our rooms cannot identify one of them.
  const spread = new Map<string, number>()
  for (const rt of roomTokens) for (const t of rt.toks) spread.set(t, (spread.get(t) ?? 0) + 1)

  const scores = roomTokens.map(rt => {
    let score = 0
    for (const t of rt.toks) {
      if (!want.has(t)) continue
      score += 1 / (spread.get(t) ?? 1)
    }
    return { room: rt.room, score }
  }).sort((a, b) => b.score - a.score)

  const top = scores[0]
  const second = scores[1]
  const clear = !!top && top.score > 0 && (!second || top.score > second.score + 0.01)
  return {
    room: clear ? top.room : null,
    score: top?.score ?? 0,
    runnerUp: second?.score ?? 0,
    scores: scores.map(s => ({ room_number: s.room.room_number, score: Math.round(s.score * 100) / 100 })),
  }
}
