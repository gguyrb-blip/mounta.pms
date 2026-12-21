// lib/stay-hold — which nights a booking still holds its bed or room.
//
// A booking holds its unit from check-in to check-out. Except a guest who has
// been checked out is gone, whatever the dates say: a stay booked as a night
// but used for the day, a guest who left a night early. Their booking keeps
// its dates — they are what was sold and paid for, and the reports count them
// — but the unit is free again from the day they actually left, so the desk
// can sell it tonight. SANN00948 (bed 108) checked in and out on 21 Nov 2026
// and kept the bed blocked for a night nobody was going to sleep in it.
//
// The room board already read a checked-out guest as gone (app/api/admin/
// room-board). This is the same rule, for everything that decides whether a
// unit can be sold: the booking engine, the walk-in screen, Sasani, the admin's
// own new-booking check and the calendar.
//
// An "undo check-out" puts the hold back, because it puts the status back.

/** The Bangkok calendar date of a moment, "YYYY-MM-DD". */
export const bangkokDate = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(iso))

export interface HoldFields {
  status?: string | null
  check_in_date: string
  check_out_date: string
  actual_check_out_at?: string | null
}

/**
 * The first night the unit is free again: the booked check-out date, or the
 * day a checked-out guest actually left when that came sooner.
 */
export function holdEnd(b: HoldFields): string {
  if (b.status === 'checked_out' && b.actual_check_out_at) {
    const left = bangkokDate(b.actual_check_out_at)
    if (left < b.check_out_date) return left < b.check_in_date ? b.check_in_date : left
  }
  return b.check_out_date
}

/** Does this booking keep its unit on any night from `from` up to (not incl.) `to`? */
export const holdsBetween = (b: HoldFields, from: string, to: string) =>
  b.check_in_date < to && holdEnd(b) > from

/** The columns a bookings query must select for holdsBetween. */
export const HOLD_COLUMNS = 'status, check_in_date, check_out_date, actual_check_out_at'
