// lib/booking-status — which bookings actually occupy a unit on their dates.
//
// This list was written out by hand in fifteen different files, and every one
// of them meant the same thing: "a real stay, on these dates". Adding
// `open_date` proved how brittle that is — the accounting was updated, the
// operational screens were not, and a booking with no agreed dates appeared on
// the housekeeping calendar as a check-out the next morning.
//
// So it lives once. A status belongs here when the booking will NOT put a
// person in that unit on those nights:
//
//   cancelled  — called off
//   no_show    — nobody came (the money may still be ours; that is accounting's
//                question, not housekeeping's)
//   pending    — an unpaid hold, usually abandoned at the payment screen
//   open_date  — paid, but the dates on it are a placeholder until the guest
//                names real ones
//
// PostgREST `in` syntax, ready to hand to .not('status', 'in', …).
export const NOT_A_STAY = '(cancelled,no_show,pending,open_date)'

/** The same set, for filtering rows already in memory. */
export const NOT_A_STAY_SET = new Set(['cancelled', 'no_show', 'pending', 'open_date'])

/** Does this booking put someone in a unit on its dates? */
export const isRealStay = (status: string | null | undefined): boolean =>
  !NOT_A_STAY_SET.has(String(status ?? ''))

// ── "Is it revenue?" is a DIFFERENT question from "did anyone sleep here?" ──
//
// A no-show delivered no night and still kept the money: the room was held, the
// guest never came, and the terms let us keep the payment. That is a sale. The
// dashboards have booked it as one since ฿344.65 reached the bank and appeared
// nowhere in the accounts — the export did not, and the two disagreed.
//
// So the rule lives here, next to the operational one, because the difference
// between them is the whole point: no_show is out of one list and in the other.
//
// Out of BOTH, whatever was paid:
//   cancelled  — no sale
//   pending    — an abandoned payment hold
//   open_date  — paid, but no night delivered and the dates are a placeholder.
//                Money received in advance; booking it to the placeholder month
//                books the sale in a month chosen at random.
export const NOT_REVENUE = '(cancelled,pending,open_date)'

/** Payment states where the money is ours to account for. */
export const KEPT_MONEY = new Set(['paid', 'paid_online', 'refunded'])

/**
 * Does this booking belong in the accounts?
 *
 * Apply to rows already narrowed by NOT_REVENUE — all it judges is whether a
 * no-show was paid for.
 */
export const isRevenue = (b: { status?: string | null; payment_status?: string | null }): boolean =>
  b.status !== 'no_show' || KEPT_MONEY.has(String(b.payment_status ?? ''))
