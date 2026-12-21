// lib/expense-categories — what an expense can be, in one place.
//
// This list used to live in six: the dropdown, the POST whitelist, the cashflow
// labels, the financials labels, the CSV export and the daily report. Adding a
// category meant editing all six, and missing one did not fail — it produced an
// expense that saved fine and then showed up as a bare key like
// "water_dispenser" in whichever report was forgotten, or was rejected by the
// API while the dropdown happily offered it.
//
// Both properties share the list. Expenses are already scoped by property_id,
// so what a cost can BE is a question about the business, not about a building.
export interface ExpenseCategory {
  key: string
  label: string
  /**
   * Can it be attached to one booking, rather than being a running cost?
   *
   * False whenever one payment covers several stays — either because the
   * property sells beds, or because the supplier bills monthly. Both make a
   * per-booking figure a guess dressed up as a number.
   */
  perBooking: boolean
  /**
   * Money that leaves the bank without being a cost of trading.
   *
   * A rental deposit is the case this exists for: it is refundable at the end
   * of the lease, so the business still owns it — a non-current ASSET sitting
   * with the landlord, not an expense. Recording it as rent understated profit
   * by the full amount and made Thungsao read as loss-making for its first
   * three months when it was not.
   *
   * It still belongs in this table: the cash really did go out on a date, from
   * a payer, with a receipt. So cash-flow and director-advance reports count it
   * exactly as before, and only the figures that claim to be PROFIT leave it
   * out. It becomes an expense on the day it is forfeited, not before.
   */
  capital?: boolean
}

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  { key: 'water',           label: 'ค่าน้ำ',                      perBooking: false },
  { key: 'electricity',     label: 'ค่าไฟ',                       perBooking: false },
  { key: 'telecom',         label: 'ค่าโทรศัพท์และอินเตอร์เน็ต',    perBooking: false },
  // Keyed on what it is, not who makes it: the Coway name belongs in the label
  // so a change of supplier does not orphan a year of history.
  { key: 'water_dispenser', label: 'ค่าเครื่องกดน้ำ Coway',        perBooking: false },
  { key: 'rent',            label: 'ค่าเช่าบ้าน',                  perBooking: false },
  // Paid alongside the rent and easily mistaken for it — the Thungsao lease
  // took its deposit as three instalments bundled into the Jul–Sep rent lines.
  // Keyed separately so it can never be bundled again.
  { key: 'deposit',         label: 'เงินประกัน / เงินมัดจำ',         perBooking: false, capital: true },
  // A space held for the property, paid by the period — so one payment covers
  // every stay in it. Flip perBooking to true if it turns out to be bought for
  // individual guests instead.
  { key: 'reserved_parking', label: 'ค่าที่จอดรถ',                  perBooking: false },
  // Settled monthly at both properties since 2026-08, so one bill covers many
  // stays and cannot honestly be charged to any single one. Historical laundry
  // rows that already carry a booking keep it — what happened, happened.
  { key: 'laundry',         label: 'ค่าซักผ้า',                    perBooking: false },
  { key: 'cleaning',        label: 'ค่าทำความสะอาด',               perBooking: true  },
  { key: 'supply_amenity',  label: 'Supply & Amenity',            perBooking: true  },
  { key: 'maintenance',     label: 'ค่าซ่อมบำรุง',                 perBooking: false },
  { key: 'other',           label: 'ค่าใช้จ่ายอื่นๆ',               perBooking: false },
]

/** Every key the API will accept. */
export const EXPENSE_KEYS: string[] = EXPENSE_CATEGORIES.map(c => c.key)

/**
 * key → Thai label, for every screen that prints one.
 *
 * `commission` is included but is NOT a category anyone can pick: OTA
 * commission is derived from the bookings, never keyed in, so it appears in
 * reports and must never appear in the dropdown.
 */
export const EXPENSE_LABEL: Record<string, string> = {
  ...Object.fromEntries(EXPENSE_CATEGORIES.map(c => [c.key, c.label])),
  // Derived from the bookings, never keyed in — so they carry labels but stay
  // out of EXPENSE_CATEGORIES and therefore out of the dropdown.
  commission: 'ค่าคอมมิชชั่น OTA',
  payment_fee: 'ค่าธรรมเนียมรับชำระเงิน + VAT',
}

export const EXPENSE_PER_BOOKING: Record<string, boolean> =
  Object.fromEntries(EXPENSE_CATEGORIES.map(c => [c.key, c.perBooking]))

/**
 * Keys that are NOT a cost of trading — see `capital` above.
 *
 * A Set rather than a list because the check runs inside per-row loops over
 * every expense in the period.
 */
export const CAPITAL_KEYS: ReadonlySet<string> =
  new Set(EXPENSE_CATEGORIES.filter(c => c.capital).map(c => c.key))

/**
 * Does this row belong in a profit figure?
 *
 * Use it wherever expenses are summed into a P&L, a margin or a net. Do NOT
 * use it in cash-flow, bank-balance or director-advance reports: the money
 * moved, and those reports are about money moving.
 */
export const isOperating = (key: string | null | undefined): boolean =>
  !CAPITAL_KEYS.has(String(key ?? ''))

/** A label that never comes back blank — an unknown key prints as itself. */
export const expenseLabel = (key: string | null | undefined): string =>
  EXPENSE_LABEL[String(key ?? '')] ?? String(key ?? '—')
