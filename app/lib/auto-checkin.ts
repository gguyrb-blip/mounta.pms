// lib/auto-checkin.ts — the booking says "checked in" once the guest can be.
//
// A guest who finishes the online check-in form gets a working door code, and
// from then on nobody at a desk presses "Check in": it is self check-in. Left
// at "confirmed", the stay is miscounted (in-house, arrivals) and the stay
// pass refuses the guest's own requests. So the booking moves to checked_in:
//
//   · at once, when the form is finished from the day before arrival (the
//     same window the Thungsao self check-in uses), and
//   · on the arrival day, by the daily cron, when it was finished earlier.
//
// actual_check_in_at is the moment the code starts opening the door — the
// property's check-in time — never the moment the form was sent, which can be
// a day early (SANN00411 was once filed as arriving the day before its stay).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { stayOpensAt } from '@/lib/stay-times'

const bangkokToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date())
const shift = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** Check this booking in if its arrival window is open. Returns whether it did. */
export async function markArrived(supabase: any, b: { id: string; property_id: string; status?: string | null; check_in_date: string }): Promise<boolean> {
  if (b.status && b.status !== 'confirmed' && b.status !== 'pending') return false
  const today = bangkokToday()
  if (b.check_in_date > shift(today, 1)) return false
  const { data: prop } = await supabase.from('properties').select('check_in_time').eq('id', b.property_id).maybeSingle()
  const opens = stayOpensAt(b.check_in_date, prop?.check_in_time)
  const at = Date.parse(opens) > Date.now() ? opens : new Date().toISOString()
  const { error } = await supabase.from('bookings')
    .update({ status: 'checked_in', actual_check_in_at: at })
    .eq('id', b.id).in('status', ['confirmed', 'pending'])
  return !error
}

/**
 * Daily: everyone arriving today who finished the online form and holds a
 * door code, still at "confirmed". Returns the booking refs it checked in.
 */
export async function autoCheckinToday(supabase: any): Promise<string[]> {
  const today = bangkokToday()
  const { data } = await supabase.from('bookings')
    .select('id, booking_ref, property_id, status, check_in_date')
    .eq('check_in_date', today).eq('status', 'confirmed')
    .not('checkin_form_completed_at', 'is', null).not('door_code', 'is', null)
  const done: string[] = []
  for (const b of (data ?? []) as any[]) {
    if (await markArrived(supabase, b).catch(() => false)) done.push(b.booking_ref)
  }
  return done
}
