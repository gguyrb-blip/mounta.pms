// lib/payout-import — reading a channel's own payout file, so the City Ledger
// is cleared against what the money actually was rather than by hand.
//
// Every channel answers the same three questions in its own dialect: which
// bookings, how much for each, and when it reached the bank. A parser's job is
// to answer those and nothing else — matching to our bookings, deciding what is
// a duplicate and writing anything at all happen later, in one place, the same
// way for all three.
//
// WHAT THE FILES ACTUALLY LOOK LIKE
//
// Each of these was learnt from a real file, and each had something in it that
// could not have been guessed:
//
//   Beam        · Transaction CSV. reference_id carries OUR OWN payment link
//                 reference ("SANN00382-mtwo4k0m"), so matching is exact. Beam
//                 also publishes a "balances" export — that one has no booking
//                 reference at all and must not be used.
//   Booking.com · Payout statement PDF. Dates break across lines differently in
//                 different files ("4 / Sept / 2026" vs "31 Aug / 2026") and a
//                 guest name runs to one line or two, so the block is rejoined
//                 and read with a regex rather than by counting lines.
//   Trip.com    · Prepay statement XLS with TWO tables stacked: reservations,
//                 then a "Campaigns" table with different columns. Reading past
//                 the blank row treats marketing balances as room revenue.
//                 Refunds appear as their own rows with negative amounts, and
//                 Confirmation no. — our booking_ref — is blank on most rows.
//   Airbnb      · Earnings CSV holding EVERY deposit at once, newest first: a
//                 Payout row opens a group and the lines beneath it belong to
//                 it. Carries two dates a week apart (released / arriving) and
//                 a "Gross earnings" that is NOT our selling price.

export type PayoutProvider = 'beam' | 'booking_com' | 'trip_com' | 'airbnb'

/** One line of a payout: money for one booking. */
export interface PayoutLine {
  /** The channel's own reservation number, where it gives one. */
  otaReservationNo: string | null
  /**
   * OUR booking_ref, and ONLY where the channel is echoing back a number we
   * minted — Beam's reference_id is the reference our own payment link was
   * created with, so it is as reliable as a primary key.
   *
   * A number a person typed into the channel's extranet does NOT belong here,
   * however much it looks the same. See `statedRef`.
   */
  bookingRef: string | null
  /**
   * What the file CLAIMS our booking is, unverified — Trip.com's "Confirmation
   * no." is typed into the extranet by an admin to confirm the reservation, so
   * it is a human's note about the booking, not an identifier of it. It is
   * carried to be shown and cross-checked, never to match on: in the file this
   * was learnt from, reservation 1433813599967581 claimed SANN00123, a
   * cancelled direct booking for another guest two years out.
   */
  statedRef?: string | null
  /** What the guest was charged, before the channel's cut. */
  gross: number | null
  /** What actually reaches the bank for this line. Negative for a refund. */
  net: number
  /** The channel's cut, as a positive number. */
  commission: number | null
  fee: number | null
  vat: number | null
  guestName: string | null
  checkIn: string | null
  checkOut: string | null
  /** A refund line, which subtracts from the payout rather than adding. */
  isRefund: boolean
  /** Free text for the preview when a line needs explaining. */
  note?: string | null
}

/** One bank deposit, and the lines that make it up. */
export interface ParsedPayout {
  /** The channel's own identifier for the deposit, where it has one. */
  reference: string | null
  /** The day the money reaches the bank. Null when the file does not say. */
  payoutDate: string | null
  /** What the file says the deposit totals, when it states one. */
  statedTotal: number | null
  lines: PayoutLine[]
}

export interface ParseResult {
  provider: PayoutProvider
  payouts: ParsedPayout[]
  /** Anything the reader wants a human to know before they press confirm. */
  warnings: string[]
  /**
   * Lines the channel has charged the guest for but not yet deposited.
   *
   * They are NOT a payout — there is no bank date to file them under and no
   * money to receive, so they must never reach the City Ledger. But the
   * channel has already stated each one's net, and that is the figure the
   * payment-fee line in P&L is derived from (`gross − net`, see
   * app/api/admin/accounting). Beam settles a day to three days after the
   * guest pays, so without these the fee on everything paid this week is
   * invisible until next week's upload.
   *
   * Only the net is taken, and only onto a booking that has none: this must
   * never argue with a figure a settled payout already wrote.
   */
  netOnly?: { bookingRef: string; gross: number | null; net: number }[]
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/** Sum of a payout's lines — refunds included, because they are negative. */
export const payoutTotal = (p: ParsedPayout) =>
  round2(p.lines.reduce((s, l) => s + l.net, 0))
