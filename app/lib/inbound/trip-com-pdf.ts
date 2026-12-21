// lib/inbound/trip-com-pdf — read Trip.com's printed reservation sheet.
//
// The email importer already handles Trip.com, but the mail arrives late or not
// at all, so staff print the reservation from the extranet instead. Same
// reservation, different document, and it words the money differently.
//
// THE PRICE. The sheet has no "Original room rate" — the field the email
// importer keys on. What it has is:
//
//   Net rate:  THB275.53   (Includes any applicable taxes and fees)
//   Platinum member 10% off      Net rate discounts THB34.44
//   XPOS(10% off - XPOS - …)     Net rate discounts THB34.44
//
// Adding the discounts back gives 344.41, and 344.41 is exactly what the email
// importer recorded as the selling price for this very reservation
// (1658114189716272 → SANN00224, total 344.41, net 275.53). So the rule is not
// a guess: the selling price is the net rate with Trip.com's own discounts put
// back, and the net rate is what the hotel is paid.
//
// Checked against all 27 Trip.com bookings the email importer has filled in,
// which carry three different discount patterns — and the third is what makes
// the rule safe:
//
//   two discounts  net ÷ gross = 0.80   275.53 + 34.44 + 34.44 = 344.41
//   one discount   net ÷ gross = 0.90   309.97 + 34.44         = 344.41  (SANN00203)
//   none           net ÷ gross = 1.00   gross = net                       (SANN00016/17)
//
// The common 0.80 looks like a flat 20% commission, and dividing by 0.8 would
// match most rows — but it would price SANN00203 at 387.46 instead of 344.41.
// Each discount is 10% of the ORIGINAL rate, printed as an absolute amount, so
// summing them back is the arithmetic that holds in every case.
//
// THE SAME SHEET, PRINTED FROM A PHONE. iOS lays the page out in short
// separately-positioned runs, so a value that reads as one line on a desktop
// print arrives broken up:
//
//   Stay period:          Net rate:          Guest name:
//   Aug                   THB                TAKAHASHI/HIDEAKI
//   24                    275                1
//   ,                     .                  guest(s)
//   2026                  53
//
// Every label still holds and every figure is still there — only the line
// breaks moved. So when the line-based read comes back missing a field, the
// same document is read again as one flat string, where a label's value runs
// up to a known terminator instead of to the end of the line. Desktop prints
// never reach that path, which is what keeps them byte-for-byte unchanged.
import type { OtaReservation, OtaUnit } from './ota-pdf'
import { parseLooseDate } from './ota-pdf'

const money = (s: string | undefined | null): number | null => {
  if (!s) return null
  const n = Number(String(s).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Value on the same line as a label, or on the line after it. */
function after(text: string, label: RegExp): string | null {
  const re = new RegExp(label.source + String.raw`\s*\n?\s*([^\n]+)`, label.flags.replace(/[gy]/g, ''))
  return re.exec(text)?.[1]?.trim() ?? null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** "275 . 53" is one number a phone broke in three. */
const flatMoney = (s: string | undefined | null): number | null =>
  money(String(s ?? '').replace(/\s+/g, ''))

/** A date the layout pulled apart: "Aug 24 , 2026". */
const flatDate = (s: string | undefined | null): string | null =>
  parseLooseDate(String(s ?? '').replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ').trim())

const D = String.raw`[A-Za-z]{3}\s*\d{1,2}\s*,?\s*\d{4}`

/**
 * The same fields, read from the whole sheet as one line.
 * Every value is bounded by something the sheet always prints after it — the
 * guest count, the room count, the next label — so a missing field comes back
 * null instead of swallowing the rest of the document.
 */
function readFlat(t: string) {
  const flat = t.replace(/\s+/g, ' ')
  const stay = new RegExp(`Stay period:\\s*(${D})\\s*-\\s*(${D})`, 'i').exec(flat)
  const roomLine = /Room type:\s*(.+?)\s*\d+\s*room\(s\)/i.exec(flat)
  return {
    reservationNo: /Reservation:\s*(\d+)/i.exec(flat)?.[1] ?? null,
    guestName: /Guest name:\s*(.+?)\s*\d+\s*guest\(s\)/i.exec(flat)?.[1]?.trim() || null,
    checkIn: flatDate(stay?.[1]),
    checkOut: flatDate(stay?.[2]),
    nights: flatMoney(/(\d+)\s*night\(s\)/i.exec(flat)?.[1]),
    unitCount: flatMoney(/(\d+)\s*room\(s\)/i.exec(flat)?.[1]),
    roomName: roomLine?.[1]?.trim() || null,
    adults: flatMoney(/(\d+)\s*adult/i.exec(flat)?.[1]),
    children: flatMoney(/(\d+)\s*child/i.exec(flat)?.[1]),
    netRate: flatMoney(/Net rate:\s*THB\s*([\d,\s]*\d(?:\s*\.\s*\d+)?)/i.exec(flat)?.[1]),
    discounts: [...flat.matchAll(/Net rate discounts\s*THB\s*([\d,\s]*\d(?:\s*\.\s*\d+)?)/gi)]
      .map(m => flatMoney(m[1]) ?? 0),
  }
}

export function parseTripComPdfText(text: string): OtaReservation {
  const t = String(text ?? '').replace(/ /g, ' ').replace(/\r/g, '')

  // "Aug 21, 2026 - Aug 22, 2026 1 night(s)"
  const stay = after(t, /Stay period:/) ?? ''
  const [ciPart, coPart] = stay.split(/\s+-\s+/)
  const checkIn = parseLooseDate(ciPart ?? '')
  const checkOut = parseLooseDate(coPart ?? '')

  // "Bed in Dormitory Room (Male Only) 1 room(s)" — the count is part of the
  // line, so it comes off before the name is used for matching.
  const roomLine = after(t, /Room type:/) ?? ''
  const unitCount = money(/(\d+)\s*room\(s\)/i.exec(roomLine)?.[1]) ?? 1
  const roomName = roomLine.replace(/\s*\d+\s*room\(s\).*$/i, '').trim()

  // The labelled total, not the per-night line that repeats the same words.
  const netRate = money(/Net rate:\s*\n?\s*THB\s*([\d,]+\.?\d*)/i.exec(t)?.[1])
  const discounts = [...t.matchAll(/Net rate discounts\s*THB\s*([\d,]+\.?\d*)/gi)]
    .map(m => money(m[1]) ?? 0)
    .reduce((a, b) => a + b, 0)

  const f = readFlat(t)
  // Money comes from the flat read FIRST. The line-based one does not fail on
  // a phone print — it succeeds with the wrong number, stopping at the line
  // break inside "275 . 53" and reporting 275. A truncated total is worse than
  // a missing one, because nothing downstream can tell it is wrong. Reading the
  // whole sheet as one string sees both spellings, so it is the better source
  // for every layout, and the line-based figure is kept only as a fallback.
  const net = f.netRate ?? netRate
  const disc = f.netRate != null ? f.discounts.reduce((a, b) => a + b, 0) : discounts

  const totalPrice = net != null ? round2(net + disc) : null
  // What Trip.com keeps is the difference; net_amount is derived from it the
  // same way every other channel's is.
  const commission = totalPrice != null && net != null ? round2(totalPrice - net) : null

  const count = unitCount || f.unitCount || 1
  const name = roomName || f.roomName || ''
  const per = totalPrice != null ? round2(totalPrice / Math.max(1, count)) : null
  const units: OtaUnit[] = per != null
    ? Array.from({ length: Math.max(1, count) }, () => ({ roomName: name, amount: per }))
    : []

  const guests = money(/(\d+)\s*guest\(s\)/i.exec(t)?.[1])
  const paymentIncluded = after(t, /Payment\s*\n?\s*included:/) ?? ''

  return {
    reservationNo: /Reservation:\s*(\d+)/i.exec(t)?.[1] ?? f.reservationNo,
    guestName: after(t, /Guest name:/) ?? f.guestName,
    // Trip.com masks the address; the sheet gives a temporary dial-through
    // number instead, which is not the guest's own and is not worth storing.
    guestEmail: null,
    listingName: name || null,
    checkIn: checkIn ?? f.checkIn,
    checkOut: checkOut ?? f.checkOut,
    nights: money(/(\d+)\s*night\(s\)/i.exec(stay)?.[1]) ?? f.nights,
    adults: money(/(\d+)\s*adult/i.exec(paymentIncluded)?.[1]) ?? guests ?? f.adults,
    children: money(/(\d+)\s*child/i.exec(paymentIncluded)?.[1]) ?? f.children,
    unitCount: count,
    units,
    totalPrice,
    commission,
    // The word beside the reservation number is the sheet's own state: New,
    // Modify, Cancel. Anything else in the document that mentions cancelling is
    // the policy text, which every sheet carries.
    cancelled: /Reservation:\s*\d+\s*Cancel/i.test(t) || /Result:\s*\n?\s*Cancell?ed/i.test(t),
  }
}
