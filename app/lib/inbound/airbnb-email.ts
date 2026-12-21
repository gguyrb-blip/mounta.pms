// lib/inbound/airbnb-email — read an Airbnb "Reservation confirmed" email.
//
// Same reservation as the saved PDF, different document, so this is its own
// parser rather than a branch inside the PDF one: the email is laid out for a
// person skimming a phone, and it prints numbers the PDF does not.
//
// MONEY
//
// Airbnb shows the same stay three ways and only one of them is a sale:
//
//   Guest paid   ฿269.87 x 4 nights ฿1,079.49
//                Guest service fee   ฿177.04   ← Airbnb's fee, charged to the
//                Occupancy taxes      ฿37.18   ← guest, remitted by Airbnb
//                Total (THB)       ฿1,293.71   ← never our price
//   Host payout  4 nights room fee ฿1,349.36
//                Nightly rate adjustment −฿269.87
//                Host service fee (3.0% + VAT) −฿34.65   ← our commission
//                You earn          ฿1,044.84   ← what lands in the bank
//
// The selling price is ฿1,079.49 — the payout plus the host service fee. Taking
// it from that pair is deliberate: both numbers sit in the same block, printed
// by the same side of the transaction, so they cannot disagree about which fees
// are included. Deriving it from the guest side means subtracting two fees that
// are not always both present, and a missing line there would silently overstate
// the sale.
//
// THE YEAR
//
// The email dates the stay as "Sat, Aug 22" and never prints a year. It is
// resolved against the day the mail was sent, which the forwarder passes on —
// see resolveYear.
import { shiftDate } from './ota-pdf'

export interface AirbnbEmailReservation {
  reservationNo: string | null
  guestName: string | null
  roomType: string | null
  checkIn: string | null
  checkOut: string | null
  nights: number | null
  guests: number | null
  /** What the room was sold for, before Airbnb's cut. */
  grossAmount: number | null
  /** What reaches the bank — Airbnb's "You earn". */
  netAmount: number | null
  cancelled: boolean
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}

/** Airbnb writes ฿ as ฿ or ฿; amounts always carry two decimals. */
const AMOUNT = String.raw`(\d[\d,]*\.\d{2})`

const num = (s: string | undefined) =>
  s == null ? null : (Number.isFinite(Number(s.replace(/,/g, ''))) ? Number(s.replace(/,/g, '')) : null)

/** First amount within `gap` characters after `label`. */
function amountAfter(text: string, label: RegExp, gap = 60): number | null {
  const re = new RegExp(label.source + `[\\s\\S]{0,${gap}}?` + AMOUNT, label.flags.replace(/[gy]/g, ''))
  return num(re.exec(text)?.[1])
}

/**
 * "Sat, Aug 22" → 2026-08-22, using the day the mail was sent.
 *
 * A reservation confirmed in December for the 3rd of January is next year, and
 * one confirmed in January for the 28th of December is this year — so the year
 * that puts the stay CLOSEST to the send date wins, looking forward first
 * because a confirmation almost always precedes the stay.
 */
export function resolveYear(month: number, day: number, sentISO: string | null): number {
  const sent = sentISO && !Number.isNaN(Date.parse(sentISO)) ? new Date(sentISO) : new Date()
  const y = sent.getUTCFullYear()
  const candidates = [y, y + 1, y - 1]
  let best = y, bestScore = Infinity
  for (const c of candidates) {
    const d = Date.UTC(c, month - 1, day)
    // Days from the send date; anything in the past is penalised so a stay that
    // has already happened never beats the same date next year.
    const diff = (d - Date.UTC(sent.getUTCFullYear(), sent.getUTCMonth(), sent.getUTCDate())) / 86_400_000
    const score = diff >= -2 ? diff : Math.abs(diff) + 400
    if (score < bestScore) { bestScore = score; best = c }
  }
  return best
}

function parseDayMonth(s: string | null | undefined, sentISO: string | null): string | null {
  if (!s) return null
  // "Sat, Aug 22" · "Aug 22" · "22 Aug" — the weekday is optional noise.
  const md = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})\b/.exec(s)
  const dm = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?/.exec(s)
  const hit = md ? { mon: md[1], day: Number(md[2]) }
    : dm ? { mon: dm[2], day: Number(dm[1]) } : null
  if (!hit) return null
  const m = MONTHS[hit.mon.toLowerCase()]
  if (!m || !hit.day) return null
  // A four-digit year in the same line wins outright.
  const explicit = /\b(20\d{2})\b/.exec(s)?.[1]
  const year = explicit ? Number(explicit) : resolveYear(m, hit.day, sentISO)
  return `${year}-${String(m).padStart(2, '0')}-${String(hit.day).padStart(2, '0')}`
}

/** Text on the same line as a label, or on the next non-empty one. */
function valueAfter(lines: string[], label: RegExp): string | null {
  const i = lines.findIndex(l => label.test(l))
  if (i < 0) return null
  const same = lines[i].replace(label, '').trim()
  if (same) return same
  return lines[i + 1]?.trim() ?? null
}

const MON = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec'
/** A day and a month, in either order, with the year optional. Month names are
 *  spelled out rather than accepting any word, so "3 nights" is not a date. */
const DATEISH = new RegExp(
  String.raw`(?:\d{1,2}\s+(?:${MON})[a-z]*|(?:${MON})[a-z]*\.?\s+\d{1,2})(?:,?\s*20\d{2})?`,
  'gi',
)

/**
 * The two dates that follow the check-in label, in the order they are printed.
 *
 * Airbnb prints arrival and departure as a two-column table, and a mail client
 * may flatten that either way: label, date, label, date — or both labels first
 * and then both dates. valueAfter() reads the first shape and returns the word
 * "Checkout" for the second, which is how HMKPWJPC2W arrived with no dates at
 * all and had to be keyed by hand.
 *
 * Taking the first two dates after the arrival label is right for both, because
 * the arrival is always printed before the departure whichever way the table
 * collapses.
 */
function datePairAfter(text: string, label: RegExp, sent: string | null): [string | null, string | null] {
  const at = text.search(label)
  if (at < 0) return [null, null]
  // Bounded so a table with no dates in it cannot reach down the page and
  // collect the cancellation policy's dates instead.
  const window = text.slice(at, at + 400)
  const seen: string[] = []
  for (const m of window.match(DATEISH) ?? []) {
    const iso = parseDayMonth(m, sent)
    if (iso && !seen.includes(iso)) seen.push(iso)
    if (seen.length === 2) break
  }
  return [seen[0] ?? null, seen[1] ?? null]
}

export function parseAirbnbEmail(input: { subject?: string; text?: string; date?: string }): AirbnbEmailReservation {
  const subject = String(input.subject ?? '')
  // Non-breaking spaces and the thin spaces Airbnb pads currency with would
  // defeat every \s+ below.
  const t = String(input.text ?? '').replace(/[    ]/g, ' ').replace(/\r/g, '')
    // Typographic ligatures. A mail body has none, but a PDF export of the
    // same mail writes "flat" as "ﬂat" and "confirmed" as "conﬁrmed" —
    // and a staff member forwarding a saved copy is a real way in.
    .replace(/ﬀ/g, 'ff').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl')
    .replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl')
  const lines = t.split('\n').map(l => l.trim()).filter(Boolean)
  const sent = input.date ?? null

  const reservationNo =
    /Confirmation code[\s\S]{0,40}?\b([A-Z0-9]{9,12})\b/.exec(t)?.[1]
    ?? /\bconfirmation code\b[\s\S]{0,40}?\b([A-Z0-9]{9,12})\b/i.exec(t)?.[1]
    ?? null

  // The subject carries the full name; the body only ever uses the first.
  const guestName =
    /Reservation confirmed\s*[-–—]\s*(.+?)\s+arrives\b/i.exec(subject)?.[1]?.trim()
    ?? /New booking confirmed!?\s*(.+?)\s+arrives\b/i.exec(t)?.[1]?.trim()
    ?? null

  // Three readings, narrowest first. The label's own line is the most precise
  // when the table survives the plain-text conversion; the date pair covers the
  // layouts where it does not; and the subject is the last resort, because
  // "… arrives 18 Jan" is stated outside the table on every confirmation and is
  // therefore the one place the arrival cannot be lost.
  const pair = datePairAfter(t, /Check-?in\b/i, sent)
  const checkIn =
    parseDayMonth(valueAfter(lines, /^Check-?in\b:?/i), sent)
    ?? pair[0]
    ?? parseDayMonth(/\barrives?\b[\s:]*([^,\n]{0,20})/i.exec(subject)?.[1] ?? null, sent)
  // A departure has to come after the arrival. When the labels flatten
  // together, the line under "Checkout" is the ARRIVAL date, so the precise
  // reading returns a confident wrong answer rather than nothing — and a wrong
  // answer beats every fallback behind it. Ordering is what catches that: ISO
  // dates compare as strings, so a candidate that is not later is discarded.
  const checkOut = [parseDayMonth(valueAfter(lines, /^Check-?out\b:?/i), sent), pair[1]]
    .find((d): d is string => !!d && !!checkIn && d > checkIn) ?? null

  const nights = Number(/(\d+)\s*nights?\b/i.exec(t)?.[1]) || null
  const guests = Number(/(\d+)\s*adults?\b/i.exec(t)?.[1])
    || Number(/(\d+)\s*guests?\b/i.exec(t)?.[1]) || null

  // The listing title sits above the line naming the kind of place.
  //
  // That line was matched against three exact strings, and Airbnb writes far
  // more than three: this account gets "Entire home/flat" — British spelling —
  // which none of them covered, so HME5KWB28P arrived with no listing at all
  // and every room scored zero. Airbnb's place types are open-ended (entire
  // villa, entire rental unit, private room in a house, room in a hostel), so
  // the test is now on how the line STARTS rather than on a list of endings
  // somebody has to keep extending.
  const PLACE_TYPE = /^(entire\b|private room\b|shared room\b|room in\b|hotel room\b|tiny home\b)/i
  const typeAt = lines.findIndex(l => PLACE_TYPE.test(l))
  const roomType = typeAt > 0 ? lines[typeAt - 1] : null

  // Both from the Host payout block — see the header. "You earn" is what Airbnb
  // pays; the host service fee is what it kept.
  const netAmount = amountAfter(t, /You earn/i) ?? amountAfter(t, /Host payout[\s\S]*?Total \(THB\)/i)
  const hostFee = amountAfter(t, /Host service fee/i)
  const grossAmount = netAmount != null && hostFee != null
    ? Math.round((netAmount + hostFee) * 100) / 100
    : null

  return {
    reservationNo,
    guestName,
    roomType,
    checkIn,
    // A stay whose checkout line was unreadable is still exact when the night
    // count is printed, which it always is in the payout block.
    checkOut: checkOut ?? (checkIn && nights ? shiftDate(checkIn, nights) : null),
    nights: nights ?? (checkIn && checkOut
      ? Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000) : null),
    guests,
    grossAmount,
    netAmount,
    // Narrow on purpose: the footer explains the cancellation policy on every
    // confirmation, and matching that would cancel every booking it read.
    cancelled: /reservation\s+(?:is\s+|was\s+|has been\s+)?cancell?ed/i.test(t)
      || /^Reservation cancelled/i.test(subject),
  }
}
