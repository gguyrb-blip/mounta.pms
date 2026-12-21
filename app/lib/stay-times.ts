// lib/stay-times — when a stay opens, in one place.
//
// The check-in hour was written as a literal in a dozen files, and not always
// the same literal: most said 15:00, but the door-code window and the admin
// re-issue form said 14:00. Both properties carry 15:00 in the database, so the
// disagreement never surfaced — it was waiting for a property to be added
// without a check_in_time, at which point the door would have opened an hour
// before the check-in the guest was told about.

/** Used only when a property has no check_in_time of its own. */
export const DEFAULT_CHECK_IN_TIME = '15:00'

/**
 * The instant a stay opens: the arrival date at the property's check-in time,
 * read as Bangkok local.
 *
 * Built from a date and a wall-clock time rather than from "now", because that
 * is the question being asked — when may this guest be inside — and the answer
 * is the same whether it is computed a day early or on the morning itself.
 */
export function stayOpensAt(checkInDate: string, checkInTime?: string | null): string {
  const hhmm = (checkInTime ?? DEFAULT_CHECK_IN_TIME).slice(0, 5)
  return new Date(`${checkInDate}T${hhmm}:00+07:00`).toISOString()
}
