// lib/inbound/airbnb — read an Airbnb "Reservation details" page saved as PDF.
//
// Airbnb prints THREE totals and only one of them is a sale:
//
//   Guest paid   ฿6,030.00 room + ฿400.00 cleaning + ฿1,138.89 guest service fee
//                Total (THB) ฿7,568.89   ← includes Airbnb's own fee, never ours
//   Host payout  Total (THB) ฿6,223.60   ← what lands in the bank, after their cut
//
// The selling price is what the guest paid FOR THE STAY — ฿6,430.00 — which is
// the guest total less the service fee Airbnb charges on its own behalf and
// keeps. That matches the rule the other channels follow: total_amount is the
// price before commission, and commission (here ฿206.40, the host service fee)
// is what separates it from the payout.
//
// Pure text in, plain object out, so a real saved PDF can be replayed against
// this without touching the database.
import type { OtaReservation, OtaUnit } from './ota-pdf'
import { amountNear, parseLooseDate, shiftDate } from './ota-pdf'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Value on the line after a label — the PDF puts each on its own line. */
function after(text: string, label: RegExp): string | null {
  const re = new RegExp(label.source + String.raw`\s*\n([^\n]+)`, label.flags.replace(/[gy]/g, ''))
  return re.exec(text)?.[1]?.trim() ?? null
}

/**
 * The guest's name, which Airbnb prints above the listing with no label.
 *
 * "About <first name>" appears further down and is the only labelled anchor, so
 * find the first name there and then the line that opens with it. Falling back
 * to the line under the stay-status heading covers a document without it.
 */
function guestName(lines: string[], text: string): string | null {
  const first = /About\s+([^\s\n]+)/.exec(text)?.[1]
  if (first) {
    const re = new RegExp(`^${escapeRe(first)}\\b`)
    const hit = lines.find(l => l !== `About ${first}` && re.test(l))
    if (hit) return hit
  }
  // "Review guest" is the heading on a page saved after the stay — the only one
  // left once the About block is gone, and the one every Thai export lands on.
  const i = lines.findIndex(l =>
    /^(Currently hosting|Arriving soon|Upcoming|Checking out|Checked out|Past guest|Review guest)$/i.test(l))
  return i >= 0 ? (lines[i + 1] ?? null) : null
}

export function parseAirbnbPdfText(text: string): OtaReservation {
  const t = String(text ?? '').replace(/ /g, ' ').replace(/\r/g, '')
  const lines = t.split('\n').map(l => l.trim()).filter(Boolean)

  // "Aug 16 – 18 (2 nights)" — the summary line, which also sits directly under
  // the listing title.
  const spanAt = lines.findIndex(l => /\(\s*\d+\s*nights?\s*\)/i.test(l))
  const listingName = spanAt > 0 ? lines[spanAt - 1] : null

  const nights = Number(/\(\s*(\d+)\s*nights?\s*\)/i.exec(t)?.[1])
    || Number(/(\d+)\s*nights?\s+room fee/i.exec(t)?.[1])
    || null

  // Either date can read "Today · 3:00 PM", which dates nothing — Airbnb writes
  // the relative word for whichever end happens to be today, so the page saved
  // on arrival day loses the check-in and the page saved on departure day loses
  // the check-out. Each is recovered by counting nights from the other; the
  // night count comes from the summary line and the payout block, which both
  // print it as a number.
  const rawIn = parseLooseDate(after(t, /Check-in/) ?? '')
  const rawOut = parseLooseDate(after(t, /Checkout/) ?? '')
  const checkIn = rawIn ?? (rawOut && nights ? shiftDate(rawOut, -nights) : null)
  const checkOut = rawOut ?? (rawIn && nights ? shiftDate(rawIn, nights) : null)

  // Money lives in two blocks that reuse the same labels ("Cleaning fee",
  // "Total (THB)"), so read each block on its own.
  const gi = t.indexOf('Guest paid')
  const hi = t.indexOf('Host payout')
  const guestBlock = gi >= 0 ? t.slice(gi, hi > gi ? hi : undefined) : ''
  const hostBlock = hi >= 0 ? t.slice(hi) : ''

  const guestTotal = amountNear(guestBlock, /Total \(THB\)/i)
  const serviceFee = amountNear(guestBlock, /Guest service fee/i)
  const accommodation = amountNear(guestBlock, /x\s*\d+\s*nights?/i)
  const cleaning = amountNear(guestBlock, /Cleaning fee/i)
  const payout = amountNear(hostBlock, /Total \(THB\)/i)

  // Selling price: everything the guest paid us for the stay, excluding the fee
  // Airbnb charges the guest for itself. Both readings of the document agree on
  // this figure; the components are the fallback when a total is missing.
  const round2 = (n: number) => Math.round(n * 100) / 100
  const totalPrice =
    guestTotal != null && serviceFee != null ? round2(guestTotal - serviceFee)
    : accommodation != null ? round2(accommodation + (cleaning ?? 0))
    : null

  // What separates the sale from the payout is the channel's cut.
  const commission = totalPrice != null && payout != null && payout <= totalPrice
    ? round2(totalPrice - payout) : null

  // Airbnb sells one listing per reservation; the document itemises nothing else.
  const units: OtaUnit[] = totalPrice != null
    ? [{ roomName: listingName ?? '', amount: totalPrice }] : []

  return {
    reservationNo: after(t, /Confirmation code/)?.match(/[A-Z0-9]{6,}/)?.[0] ?? null,
    guestName: guestName(lines, t),
    // Airbnb never exposes the guest's address; it gives a phone instead.
    guestEmail: null,
    guestPhone: /Phone:\s*([+\d][\d\s().+\-‐-―]{5,})/.exec(t)?.[1]?.trim() ?? null,
    listingName,
    checkIn,
    checkOut,
    nights,
    adults: Number(/(\d+)\s*adults?/i.exec(t)?.[1]) || null,
    children: Number(/(\d+)\s*(?:children|child)\b/i.exec(t)?.[1]) || null,
    unitCount: 1,
    units,
    totalPrice,
    commission,
    // Narrow on purpose: this page carries whole paragraphs about cancelling
    // that say nothing about THIS reservation's state.
    cancelled: /reservation\s+(?:is\s+|was\s+)?cancell?ed/i.test(t),
  }
}
