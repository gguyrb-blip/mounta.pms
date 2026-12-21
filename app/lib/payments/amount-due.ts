// lib/payments/amount-due — what a guest still owes, in one place.
//
// Four paths asked this question and all four answered it by summing
// total_amount: the pay link in the confirmation email, the PromptPay charge at
// self check-in, the amount shown on the pay screen, and the walk-in's own
// check. That is the right answer only while paid_amount is zero.
//
// A direct booking is often taken on a deposit — half up front, the rest on
// arrival — and for those the sum is the price of the stay, not the debt. It
// billed a guest who had already wired 50% for the whole thing again.
//
// 'paid_online' is settled even though no money reached us from the guest: an
// OTA collected it and pays us on its own cycle. Charging that guest at the
// desk takes their money twice.
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Payment states where nothing more is owed by the guest. */
export const SETTLED_PAYMENT = new Set(['paid', 'paid_online', 'refunded'])

export interface Billable {
  total_amount?: number | string | null
  paid_amount?: number | string | null
  payment_status?: string | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * What is still owed on ONE booking.
 *
 * Never negative: an overpayment is a refund to be handled by a human, not a
 * credit that quietly cancels out the next room's charge.
 */
export function balanceOf(b: Billable): number {
  if (SETTLED_PAYMENT.has(String(b.payment_status ?? ''))) return 0
  const total = Number(b.total_amount) || 0
  const paid = Number(b.paid_amount) || 0
  return Math.max(0, round2(total - paid))
}

/** What is still owed across a group paid together. */
export function amountDue(rows: Billable[] | null | undefined): number {
  return round2((rows ?? []).reduce((s, b) => s + balanceOf(b), 0))
}

/** The rows with something left to pay. */
export function unpaidRows<T extends Billable>(rows: T[] | null | undefined): T[] {
  return (rows ?? []).filter(b => balanceOf(b) > 0)
}
