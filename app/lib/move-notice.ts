// lib/move-notice — a guest moved to another bed or room AFTER being told
// which one was theirs, and not yet told about the move.
//
// SANN00674 checked in, was emailed bed 107 and its key box, and was then
// moved to another bed. Nobody told them, so they slept in 107. The move itself
// was right; what was missing was anything that remembered the guest still
// believed the old number.
//
// Derived from what is already recorded, so nothing new has to be kept in step:
//
//   booking.move              the move, with meta.guest_informed set when the
//                             guest had already checked in or been sent the
//                             check-in email (see the move route)
//   booking_emails            a check-in email sent AFTER the move tells them
//   booking.move.notified     staff told them another way (LINE, a call)
//
// A move is pending until one of the last two comes after it, and only while
// the stay is still running — a notice about a stay that has ended helps no one.
/* eslint-disable @typescript-eslint/no-explicit-any */

export interface MoveNotice {
  bookingId: string
  bookingRef: string | null
  at: string
  from: string
  to: string
  /** The key box the guest may still be holding a key from. */
  oldBox: string | null
}

const bangkokToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

/**
 * Pending notices, newest move per booking.
 *
 * `bookingIds` narrows it to those bookings (the booking page); without it,
 * every move of the last week (the admin bell).
 */
export async function pendingMoveNotices(
  supabase: any, bookingIds?: string[],
): Promise<MoveNotice[]> {
  try {
    let q = supabase.from('staff_activity_log')
      .select('target_id, created_at, meta')
      .eq('action', 'booking.move')
      .gte('created_at', new Date(Date.now() - 7 * 86_400_000).toISOString())
      .order('created_at', { ascending: false })
      .limit(200)
    if (bookingIds?.length) q = q.in('target_id', bookingIds)
    const { data: moves } = await q

    // The newest move per booking is the one that matters: two moves in a row
    // leave the guest needing the last bed, and one message covers both.
    const latest = new Map<string, any>()
    for (const m of (moves ?? []) as any[]) {
      if (m.target_id && !latest.has(m.target_id)) latest.set(m.target_id, m)
    }
    const told = [...latest.values()].filter(m => m.meta?.guest_informed)
    if (!told.length) return []
    const ids = told.map(m => String(m.target_id))

    const [{ data: emails }, { data: notified }, { data: stays }] = await Promise.all([
      supabase.from('booking_emails').select('booking_id, created_at')
        .in('booking_id', ids).eq('kind', 'checkin_complete').neq('status', 'failed'),
      supabase.from('staff_activity_log').select('target_id, created_at')
        .eq('action', 'booking.move.notified').in('target_id', ids),
      supabase.from('bookings').select('id, status, check_out_date').in('id', ids),
    ])
    const today = bangkokToday()
    const live = new Set((stays ?? [])
      .filter((b: any) => (b.status === 'confirmed' || b.status === 'checked_in') && b.check_out_date >= today)
      .map((b: any) => b.id))
    const after = (rows: any[] | null, key: string, id: string, at: string) =>
      (rows ?? []).some(r => String(r[key]) === id && Date.parse(r.created_at) > Date.parse(at))

    return told
      .filter(m => {
        const id = String(m.target_id)
        return live.has(id)
          && !after(emails, 'booking_id', id, m.created_at)
          && !after(notified, 'target_id', id, m.created_at)
      })
      .map(m => ({
        bookingId: String(m.target_id),
        bookingRef: m.meta?.booking_ref ?? null,
        at: m.created_at,
        from: m.meta?.from ?? '—',
        to: m.meta?.to ?? '—',
        oldBox: m.meta?.from_box ?? null,
      }))
  } catch {
    // A notice that cannot be worked out must never take the page down with it.
    return []
  }
}

/**
 * Has this guest already been told which bed or room is theirs?
 *
 * Checked in — they have the pass and the email — or sent the check-in email
 * ahead of arrival. Either way they are holding a number.
 */
export async function guestKnowsUnit(
  supabase: any, booking: { id: string; status: string },
): Promise<{ informed: boolean; checkedIn: boolean; emailedAt: string | null }> {
  const checkedIn = booking.status === 'checked_in'
  const { data } = await supabase.from('booking_emails').select('created_at')
    .eq('booking_id', booking.id).eq('kind', 'checkin_complete').neq('status', 'failed')
    .order('created_at', { ascending: false }).limit(1)
  const emailedAt = data?.[0]?.created_at ?? null
  return { informed: checkedIn || !!emailedAt, checkedIn, emailedAt }
}
