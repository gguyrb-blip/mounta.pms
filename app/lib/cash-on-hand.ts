// lib/cash-on-hand — cash taken at the desk that has not reached the bank.
//
// The Cash Flow is one book for the bank and the till together: a cash payment
// at check-in is posted as money in on the day it was taken. That is right for
// the business and wrong for the bank statement — SANN00611 paid cash, the
// notes sat in the drawer, and the "balance that should match the statement"
// was over by exactly that much until someone carried it to the bank.
//
// Cash rows are the ones whose label ends in "· เงินสด": a folio settlement
// in cash, a refund paid from the till, and the till side of a bank deposit.
// What is in hand is the cash taken minus the cash paid out or deposited; the
// bank is everything else. A deposit is two rows — out of the till, into the
// bank — so it moves money between the two and leaves the total untouched.

export const CASH_SUFFIX = '· เงินสด'
export const DEPOSIT_LABEL = 'นำเงินสดฝากธนาคาร'

export const isCashRow = (label: string | null | undefined) => String(label ?? '').trim().endsWith(CASH_SUFFIX)

export function cashOnHand(rows: { date: string; direction: string; amount: unknown; label: string | null }[], asOf: string): number {
  let s = 0
  for (const r of rows) {
    if (r.date > asOf || !isCashRow(r.label)) continue
    s += (r.direction === 'in' ? 1 : -1) * (Number(r.amount) || 0)
  }
  return Math.round(s * 100) / 100
}
