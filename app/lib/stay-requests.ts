// lib/stay-requests — what a guest has already asked for today.
//
// Lives here rather than in the route because both the action endpoint and the
// pass itself need it: one to refuse a second request, the other to hand the
// page buttons that already know they have been pressed.
/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Midnight in Bangkok, as an instant.
 *
 * Housekeeping works a day, not a rolling window: a room is made up once today
 * whether the guest asks at 07:00 or at 22:00. A fixed number of hours would
 * let a 23:00 request and an 01:00 one read as "today" to the guest and as two
 * separate days to the office.
 */
export function bangkokDayStart(): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
  return new Date(`${day}T00:00:00+07:00`).toISOString()
}

/**
 * A request the desk has written off as a mis-tap.
 *
 * Marked rather than deleted: the log is the audit trail, and "the guest did
 * press this and we decided it was a mistake" is a different fact from "the
 * guest never pressed anything". Every reader below skips these, so a dismissed
 * request stops raising a notice AND frees the guest to press the button again
 * for real.
 */
const dismissed = (r: any) => !!r?.meta?.dismissed_at

/**
 * One request of each kind per day, with the time the first one landed.
 *
 * Read from the activity log rather than a new table: the log already records
 * who asked for what and when, which is the only thing anyone looks up
 * afterwards — and it cannot drift out of step with the audit trail because it
 * IS the audit trail.
 */
/**
 * Everything the guest has pressed on their pass, over the whole stay.
 *
 * Deliberately NOT day-bounded the way requestsToday is. That one exists to
 * stop a second press, and a housekeeping request really does expire at
 * midnight. This one exists to tell the desk what the guest said, and "I have
 * left and put the key back" sent at 23:40 is the first thing the morning shift
 * needs to know — it must not disappear at Bangkok midnight.
 */
export async function guestNotices(
  supabase: any, bookingId: string,
): Promise<{ kind: string; at: string }[]> {
  try {
    const { data } = await supabase.from('staff_activity_log')
      .select('created_at, meta').eq('action', 'stay.request')
      .eq('meta->>booking_id', bookingId)
      .order('created_at', { ascending: false })
    const seen = new Set<string>()
    const out: { kind: string; at: string }[] = []
    for (const r of (data ?? []) as any[]) {
      if (dismissed(r)) continue
      const kind = r.meta?.kind
      if (!kind || seen.has(kind)) continue
      seen.add(kind)
      out.push({ kind, at: r.created_at })
    }
    return out
  } catch { return [] }
}

/**
 * Which of these bookings have told us they are leaving → when they said it.
 *
 * One query for a whole screen, because the bookings list and the room board
 * both want a mark against every row and neither can afford a lookup each.
 *
 * Read over a window rather than by id: a check-out notice is a rare row, so
 * the last few weeks of them is a handful either way, and this avoids asking
 * PostgREST to match a list against a value inside a JSON column.
 */
export async function checkoutNoticesSince(
  supabase: any, sinceISO: string,
): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.from('staff_activity_log')
      .select('created_at, meta').eq('action', 'stay.request')
      .gte('created_at', sinceISO)
      .order('created_at', { ascending: false })
    const out: Record<string, string> = {}
    for (const r of (data ?? []) as any[]) {
      if (dismissed(r) || r.meta?.kind !== 'checkout') continue
      const id = r.meta?.booking_id
      // Newest first, so the first one seen for a booking is the one to keep.
      if (id && !out[id]) out[id] = r.created_at
    }
    return out
  } catch { return {} }
}

export async function requestsToday(supabase: any, bookingId: string): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.from('staff_activity_log')
      .select('created_at, meta').eq('action', 'stay.request')
      .eq('meta->>booking_id', bookingId)
      .gte('created_at', bangkokDayStart())
      .order('created_at')
    const out: Record<string, string> = {}
    for (const r of (data ?? []) as any[]) {
      if (dismissed(r)) continue
      const kind = r.meta?.kind
      if (kind && !out[kind]) out[kind] = r.created_at
    }
    return out
  } catch { return {} }
}
