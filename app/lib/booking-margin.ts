// lib/booking-margin — what the gap between the selling price and the money we
// receive actually IS, which is not the same thing on every channel.
//
// Every booking records a gross (what the room sold for) and a net (what lands
// in the bank). The difference used to be posted as one expense called
// "commission" whatever the source — but a walk-in who paid by card at the door
// owes no commission to anybody. That gap is the payment gateway's fee plus 7%
// VAT on the fee, and calling it commission overstates OTA cost and hides the
// cost of taking cards.
//
// Both are real costs and both reduce profit by the same amount, so the P&L
// total is unaffected. What changes is being able to answer "what do the OTAs
// cost us" and "what does card acceptance cost us" separately — which are two
// different decisions.

/** Channels that take a cut of the sale. A travel agent's commission is a
 *  commission in exactly the same sense as Booking.com's. */
const OTA_SOURCES = new Set([
  'airbnb', 'booking_com', 'agoda', 'trip_com', 'expedia', 'travel_agent',
])

export type MarginKind = 'commission' | 'payment_fee'

/**
 * Which expense the gross-to-net gap belongs to.
 *
 * Anything we sold ourselves — direct, the website, walk-in, LINE — is settled
 * through Beam, so its gap is the processing fee and the VAT on it. A booking
 * with no gap contributes nothing either way, which is why cash walk-ins need
 * no special case.
 */
export function marginKind(source: string | null | undefined): MarginKind {
  return OTA_SOURCES.has(String(source ?? '').toLowerCase()) ? 'commission' : 'payment_fee'
}

export const MARGIN_LABEL: Record<MarginKind, string> = {
  commission: 'ค่าคอมมิชชั่น OTA',
  payment_fee: 'ค่าธรรมเนียมรับชำระเงิน + VAT',
}
