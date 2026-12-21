// lib/bed-status — keep beds.status honest by DERIVING it.
//
// The flag used to be toggled by hand, and only on the paths someone
// remembered: check-in and walk-in set it to occupied, no-show and undo-checkin
// cleared it. Cancelling, checking out and deleting never did — so beds sat at
// "occupied" with no booking behind them, and a bed checked in through a path
// that skipped the toggle sat at "available" with a guest asleep in it.
//
// Recomputing from the bookings removes the whole class of bug: whoever changes
// a booking calls this with the bed, and the flag follows the truth instead of
// remembering to agree with it.
/* eslint-disable @typescript-eslint/no-explicit-any */

const bangkokToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())

/**
 * Occupied means a guest is in it TONIGHT — checked in, arrival reached,
 * departure not yet. A future reservation does not make a bed occupied; it
 * makes it booked, which is a different question the calendar answers.
 *
 * Never touches a bed under maintenance: that is a decision about the bed
 * itself, not about who is sleeping in it.
 */
export async function syncBedStatus(supabase: any, bedId: string | null | undefined): Promise<void> {
  if (!bedId) return
  try {
    const today = bangkokToday()
    const { data } = await supabase.from('bookings').select('id')
      .eq('bed_id', bedId)
      .eq('status', 'checked_in')
      .lte('check_in_date', today).gt('check_out_date', today)
      .limit(1)
    await supabase.from('beds')
      .update({ status: data?.length ? 'occupied' : 'available' })
      .eq('id', bedId).neq('status', 'maintenance')
  } catch (e) {
    // Housekeeping showing a stale flag must never fail the booking change
    // that prompted the update.
    console.error('[bed-status] sync failed (non-fatal)', e)
  }
}

/** Every bed of a property, brought back in line with its bookings. */
export async function syncAllBedStatuses(supabase: any, propertyId: string): Promise<number> {
  const { data: rooms } = await supabase.from('rooms').select('id').eq('property_id', propertyId)
  const roomIds = (rooms ?? []).map((r: { id: string }) => r.id)
  if (!roomIds.length) return 0
  const { data: beds } = await supabase.from('beds').select('id').in('room_id', roomIds)
  for (const b of (beds ?? []) as { id: string }[]) await syncBedStatus(supabase, b.id)
  return (beds ?? []).length
}
